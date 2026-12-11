-- Associa o primeiro mapa conhecido ao produto. Entradas posteriores têm documento próprio.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- A reserva começa somente quando o administrador habilita um pedido ou a chave global (0).
-- A configuração particular prevalece sobre a global. Pausar preserva os produtos já adotados.
CREATE TABLE public.imposition_tracedraw_ativacao (
    pedido integer PRIMARY KEY CHECK (pedido >= 0),
    habilitado boolean NOT NULL
);
ALTER TABLE public.imposition_tracedraw_ativacao ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.imposition_tracedraw_ativacao FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.imposition_tracedraw_ativacao_configurada(p_pedido integer)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
    SELECT coalesce((SELECT a.habilitado FROM public.imposition_tracedraw_ativacao a
                      WHERE a.pedido IN (0, p_pedido) ORDER BY a.pedido DESC LIMIT 1), false);
$$;
REVOKE ALL ON FUNCTION public.imposition_tracedraw_ativacao_configurada(integer) FROM PUBLIC, anon, authenticated;

CREATE TABLE public.imposition_tracedraw_escopos (
    pedido integer NOT NULL,
    produto bigint NOT NULL,
    modelos_originais bigint[] NOT NULL CHECK (cardinality(modelos_originais) > 0),
    exige_v2 boolean NOT NULL DEFAULT false,
    reservado_em timestamptz NOT NULL DEFAULT clock_timestamp(),
    reservado_por uuid NOT NULL,
    PRIMARY KEY (pedido, produto)
);
ALTER TABLE public.imposition_tracedraw_escopos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.imposition_tracedraw_escopos FROM PUBLIC, anon, authenticated;

-- A primeira abertura do avulso já lhe dá identidade própria, mesmo sem um backup.
CREATE TABLE public.imposition_tracedraw_avulsos (
    pedido integer NOT NULL,
    produto bigint NOT NULL,
    modelo bigint NOT NULL CHECK (modelo > 0),
    reservado_em timestamptz NOT NULL DEFAULT clock_timestamp(),
    reservado_por uuid NOT NULL,
    PRIMARY KEY (pedido, produto, modelo),
    FOREIGN KEY (pedido, produto) REFERENCES public.imposition_tracedraw_escopos(pedido, produto)
);
ALTER TABLE public.imposition_tracedraw_avulsos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.imposition_tracedraw_avulsos FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.imposition_tracedraw_pedido_habilitado(p_pedido integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE modelo_id bigint;
BEGIN
    IF auth.uid() IS NULL OR p_pedido IS NULL OR p_pedido <= 0 THEN
        RAISE EXCEPTION 'Pedido ou permissão não confirmado' USING ERRCODE = '42501';
    END IF;
    SELECT id INTO modelo_id FROM public.pedidos_modelos WHERE id_int = p_pedido ORDER BY id LIMIT 1;
    IF modelo_id IS NULL THEN RAISE EXCEPTION 'Pedido sem modelos disponíveis'; END IF;
    PERFORM public.imposition_tracedraw_estado(p_pedido, modelo_id);
    RETURN public.imposition_tracedraw_ativacao_configurada(p_pedido) OR EXISTS (
        SELECT 1 FROM public.imposition_tracedraw_escopos e WHERE e.pedido = p_pedido
    );
END;
$$;
REVOKE ALL ON FUNCTION public.imposition_tracedraw_pedido_habilitado(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.imposition_tracedraw_pedido_habilitado(integer) TO authenticated;

-- A associação também pode mudar pela linha comercial. Use a trava do pedido
-- somente em operações que mudem essa identidade, sem tocar nos espelhos de arte.
CREATE TRIGGER aaaa_tracedraw_identidade_produto
    BEFORE INSERT OR DELETE ON public.produtos_proposta
    FOR EACH ROW EXECUTE FUNCTION public.arte_transicao_travar();
CREATE TRIGGER aaaa_tracedraw_alterar_identidade_produto
    BEFORE UPDATE OF id, id_int, id_produto ON public.produtos_proposta
    FOR EACH ROW WHEN ((OLD.id, OLD.id_int, OLD.id_produto) IS DISTINCT FROM (NEW.id, NEW.id_int, NEW.id_produto))
    EXECUTE FUNCTION public.arte_transicao_travar();

-- Antes da primeira reserva, use as melhores fontes comprovadas de cada editor.
-- Uma revisão publicada vence um rascunho e continua válida com backup pendente.
CREATE FUNCTION public.imposition_tracedraw_mapa_original(p_pedido integer, p_produto bigint)
RETURNS bigint[] LANGUAGE plpgsql STABLE SET search_path = pg_catalog AS $$
DECLARE
    produto_doc text := 'produto-' || p_produto;
    fontes_invalidas integer;
    mapas_distintos integer;
    ids_confirmados bigint[];
    fontes_confirmadas boolean;
BEGIN
    WITH fontes AS (
        SELECT b.documento, b.metadata, b.publicado_em AS instante, b.id::text AS chave,
               b.modelo AS ancora, b.sha256 AS digest, 1 AS prioridade
          FROM public.imposition_tracedraw_backups b
         WHERE b.pedido = p_pedido AND b.publicado_em IS NOT NULL
           AND b.documento IN (produto_doc, produto_doc || '-coreldraw')
           AND EXISTS (SELECT 1 FROM public.imposition_tracedraw_revisoes r
                        WHERE r.pedido = b.pedido AND r.restauracao_de IS NULL
                          AND r.manifesto->>'backup_job_id' = b.id::text
                          AND r.manifesto->>'native_sha256' = b.sha256)
        UNION ALL
        SELECT o.registro->>'document', d.native_metadata, o.criado_em, o.drive_id,
               NULL::bigint, o.registro->>'sha256', 2
          FROM public.imposition_ponte_drive_objetos o
          JOIN public.imposition_ponte_drive_documentos d ON d.native_id = o.drive_id
         WHERE o.registro->>'order' = p_pedido::text AND o.registro->>'kind' = 'native'
           AND o.registro->>'id' = o.drive_id
           AND o.registro->>'document' IN (produto_doc, produto_doc || '-coreldraw')
        UNION ALL
        SELECT b.documento, b.metadata, b.criado_em, b.id::text, b.modelo,
               CASE WHEN b.caminho ~ ('^' || p_pedido || '/' || b.id || '/' || b.sha256 || '\.(deferred-cdr|drive-cdr|local-cdr|cdr|tdraw)$')
                    THEN b.sha256 END, 3
          FROM public.imposition_tracedraw_backups b
         WHERE b.pedido = p_pedido AND b.estado = 'staged' AND b.publicado_em IS NULL
           AND b.documento IN (produto_doc, produto_doc || '-coreldraw')
    ), escolhidas AS (
        SELECT *, row_number() OVER (PARTITION BY documento ORDER BY prioridade, instante DESC, chave DESC) AS ordem
          FROM fontes
         WHERE prioridade < 3 OR NOT EXISTS (SELECT 1 FROM fontes WHERE prioridade < 3)
    ), classificados AS (
        SELECT f.prioridade, f.ordem,
               CASE WHEN f.digest ~ '^[a-f0-9]{64}$' AND mapa.total > 0 AND mapa.total = mapa.unicos
                      AND mapa.grupo_valido AND (f.ancora IS NULL OR f.ancora = ANY(mapa.ids))
                    THEN mapa.ids END AS ids
          FROM escolhidas f
          CROSS JOIN LATERAL (
              SELECT array_agg(id ORDER BY id) AS ids, count(*) AS total, count(DISTINCT id) AS unicos,
                     bool_and(coalesce(m->>'pedido' = p_pedido::text AND m->>'produto' = p_produto::text
                         AND (m->>'multipaginas') IS DISTINCT FROM 'true', false)) AS grupo_valido
                FROM jsonb_array_elements(CASE WHEN jsonb_typeof(f.metadata->'models') = 'array'
                                             THEN f.metadata->'models' ELSE '[]'::jsonb END) AS m
                CROSS JOIN LATERAL (SELECT CASE WHEN m->>'id' ~ '^[1-9][0-9]{0,17}$'
                                          THEN (m->>'id')::bigint END AS id) modelo
          ) mapa
    )
    SELECT count(*) FILTER (WHERE ids IS NULL AND (ordem = 1 OR prioridade = 3)), count(DISTINCT ids),
           coalesce(bool_or(prioridade < 3), false),
           (SELECT array_agg(DISTINCT id ORDER BY id) FROM classificados CROSS JOIN LATERAL unnest(ids) AS id)
      INTO fontes_invalidas, mapas_distintos, fontes_confirmadas, ids_confirmados FROM classificados;
    -- Este conjunto representa o pertencimento histórico, não a ordem das páginas de um editor.
    IF fontes_invalidas > 0 OR (NOT fontes_confirmadas AND mapas_distintos > 1) THEN
        RAISE EXCEPTION 'O mapa anterior do produto é divergente. Confira o documento salvo antes de abrir.';
    END IF;
    IF ids_confirmados IS NULL AND (
        EXISTS (SELECT 1 FROM public.imposition_tracedraw_backups b WHERE b.pedido = p_pedido
                 AND b.documento IN (produto_doc, produto_doc || '-coreldraw'))
        OR EXISTS (SELECT 1 FROM public.imposition_ponte_drive_objetos o
                    WHERE o.registro->>'order' = p_pedido::text AND o.registro->>'kind' = 'native'
                      AND o.registro->>'document' IN (produto_doc, produto_doc || '-coreldraw'))
    ) THEN
        RAISE EXCEPTION 'Há um documento anterior sem mapa confirmado. Confira o nativo antes de abrir.';
    END IF;
    RETURN ids_confirmados;
END;
$$;
REVOKE ALL ON FUNCTION public.imposition_tracedraw_mapa_original(integer,bigint) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.imposition_tracedraw_documento_resolver(
    p_pedido integer, p_modelo bigint, p_reservar boolean DEFAULT false
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    alvo public.pedidos_modelos;
    produto_id bigint;
    atuais bigint[];
    anteriores bigint[];
    grupo bigint[];
    apos_particao boolean;
    habilitado boolean;
    empresas integer;
BEGIN
    IF p_pedido IS NULL OR p_pedido <= 0 OR p_modelo IS NULL OR p_modelo <= 0 THEN
        RAISE EXCEPTION 'Pedido ou modelo inválido';
    END IF;
    PERFORM public.imposition_tracedraw_estado(p_pedido, p_modelo);
    IF p_reservar IS TRUE THEN
        PERFORM pg_advisory_xact_lock(251112, p_pedido);
    END IF;
    SELECT * INTO STRICT alvo FROM public.pedidos_modelos WHERE id = p_modelo AND id_int = p_pedido;
    habilitado := public.imposition_tracedraw_ativacao_configurada(p_pedido);
    IF alvo.modo_pdf IS TRUE THEN
        RETURN jsonb_build_object('documento', 'modelo-' || p_modelo, 'escopo', 'modelo',
                                  'modelos', ARRAY[p_modelo], 'exige_v2', false, 'habilitado', habilitado);
    END IF;
    SELECT p.id_produto INTO produto_id FROM public.produtos_proposta p
     WHERE p.id = alvo.id_produto_proposta_origem AND p.id_int = p_pedido;
    IF produto_id IS NULL OR produto_id <= 0 THEN
        RAISE EXCEPTION 'Vínculo do produto não confirmado';
    END IF;
    SELECT array_agg(m.id ORDER BY m.id), count(DISTINCT coalesce(to_jsonb(m)->>'empresa_id',''))
      INTO atuais, empresas
      FROM public.pedidos_modelos m
      JOIN public.produtos_proposta p ON p.id = m.id_produto_proposta_origem AND p.id_int = m.id_int
     WHERE m.id_int = p_pedido AND m.modo_pdf IS NOT TRUE AND p.id_produto = produto_id;
    IF NOT coalesce(p_modelo = ANY(atuais), false) OR empresas <> 1 THEN
        RAISE EXCEPTION 'Grupo do produto não confirmado';
    END IF;
    SELECT e.modelos_originais, e.exige_v2 INTO anteriores, apos_particao
      FROM public.imposition_tracedraw_escopos e WHERE e.pedido = p_pedido AND e.produto = produto_id;
    IF anteriores IS NULL AND NOT habilitado THEN
        RETURN jsonb_build_object('documento', 'produto-' || produto_id, 'escopo', 'produto',
                                  'modelos', atuais, 'exige_v2', false, 'habilitado', false);
    END IF;
    anteriores := coalesce(anteriores, public.imposition_tracedraw_mapa_original(p_pedido, produto_id), atuais);
    apos_particao := coalesce(apos_particao, false) OR anteriores IS DISTINCT FROM atuais;
    IF p_reservar IS TRUE THEN
        INSERT INTO public.imposition_tracedraw_escopos AS e
            (pedido, produto, modelos_originais, exige_v2, reservado_por)
            VALUES (p_pedido, produto_id, anteriores, apos_particao, auth.uid())
            ON CONFLICT (pedido, produto) DO UPDATE SET exige_v2 = true
            WHERE EXCLUDED.exige_v2 AND NOT e.exige_v2;
    END IF;
    IF NOT p_modelo = ANY(anteriores) THEN
        IF NOT habilitado AND NOT EXISTS (
            SELECT 1 FROM public.imposition_tracedraw_avulsos a
             WHERE a.pedido = p_pedido AND a.produto = produto_id AND a.modelo = p_modelo
        ) THEN
            IF p_reservar IS TRUE THEN
                RAISE EXCEPTION 'Novas aberturas de modelos separados estão pausadas neste pedido.' USING ERRCODE = '40001';
            END IF;
            RETURN jsonb_build_object('documento', 'modelo-' || p_modelo, 'escopo', 'modelo',
                                      'modelos', ARRAY[p_modelo], 'exige_v2', true, 'habilitado', true,
                                      'nova_reserva_pausada', true);
        END IF;
        IF p_reservar IS TRUE THEN
            INSERT INTO public.imposition_tracedraw_avulsos (pedido, produto, modelo, reservado_por)
            VALUES (p_pedido, produto_id, p_modelo, auth.uid()) ON CONFLICT (pedido, produto, modelo) DO NOTHING;
        END IF;
        RETURN jsonb_build_object('documento', 'modelo-' || p_modelo, 'escopo', 'modelo',
                                  'modelos', ARRAY[p_modelo], 'exige_v2', true, 'habilitado', true);
    END IF;
    SELECT array_agg(id ORDER BY id) INTO grupo FROM unnest(atuais) AS id WHERE id = ANY(anteriores);
    RETURN jsonb_build_object('documento', 'produto-' || produto_id, 'escopo', 'produto',
                              'modelos', grupo, 'exige_v2', apos_particao, 'habilitado', true);
END;
$$;
REVOKE ALL ON FUNCTION public.imposition_tracedraw_documento_resolver(integer,bigint,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.imposition_tracedraw_documento_resolver(integer,bigint,boolean) TO authenticated;

-- Preserve o publicador existente e suas validações de arquivos, recibos, espelho e auditoria.
-- A entrada antiga é recusada para produtos divididos, inclusive uma chamada isolada de cliente antigo.
ALTER FUNCTION public.imposition_tracedraw_publicar(uuid,integer,bigint,jsonb,jsonb,jsonb,uuid)
    RENAME TO imposition_tracedraw_publicar_interno;
REVOKE ALL ON FUNCTION public.imposition_tracedraw_publicar_interno(uuid,integer,bigint,jsonb,jsonb,jsonb,uuid)
    FROM PUBLIC, anon, authenticated, service_role;

-- Reutiliza o publicador instalado também para uma arte sem titularidade exclusiva no espelho.
-- Os dois blocos se referem à leitura e à gravação em produtos_proposta. Falhe se a fonte mudar.
DO $$
DECLARE
    fonte text := pg_get_functiondef('public.imposition_tracedraw_publicar_interno(uuid,integer,bigint,jsonb,jsonb,jsonb,uuid)'::regprocedure);
    cabecalho text := 'FUNCTION public.imposition_tracedraw_publicar_interno(';
    guarda text := 'IF[[:space:]]+m\.id_produto_proposta_origem[[:space:]]+IS[[:space:]]+NOT[[:space:]]+NULL[[:space:]]+THEN';
BEGIN
    IF strpos(fonte, cabecalho) = 0 OR (SELECT count(*) FROM regexp_matches(fonte, guarda, 'gi')) <> 2
       OR (SELECT count(*) FROM regexp_matches(fonte, 'public\.produtos_proposta', 'gi')) <> 2 THEN
        RAISE EXCEPTION 'Publicador diferente da versão esperada para preservar o espelho comercial';
    END IF;
    fonte := replace(fonte, cabecalho, 'FUNCTION public.imposition_tracedraw_publicar_sem_espelho(');
    EXECUTE regexp_replace(fonte, guarda, 'IF false THEN', 'gi');
END;
$$;
REVOKE ALL ON FUNCTION public.imposition_tracedraw_publicar_sem_espelho(uuid,integer,bigint,jsonb,jsonb,jsonb,uuid)
    FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.imposition_tracedraw_publicar(
    p_operacao uuid, p_pedido integer, p_modelo bigint, p_base jsonb,
    p_arquivos jsonb, p_manifesto jsonb, p_restaurar uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE escopo jsonb;
BEGIN
    PERFORM public.imposition_tracedraw_estado(p_pedido, p_modelo);
    PERFORM pg_advisory_xact_lock(251112, p_pedido);
    escopo := public.imposition_tracedraw_documento_resolver(p_pedido, p_modelo);
    IF (escopo->>'exige_v2')::boolean THEN
        RAISE EXCEPTION 'Documento com modelos separados. Atualize a Ponte e reabra pelo modelo.' USING ERRCODE = '40001';
    END IF;
    RETURN public.imposition_tracedraw_publicar_interno(p_operacao, p_pedido, p_modelo, p_base,
                                                       p_arquivos, p_manifesto, p_restaurar);
END;
$$;
REVOKE ALL ON FUNCTION public.imposition_tracedraw_publicar(uuid,integer,bigint,jsonb,jsonb,jsonb,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.imposition_tracedraw_publicar(uuid,integer,bigint,jsonb,jsonb,jsonb,uuid) TO authenticated;

CREATE FUNCTION public.imposition_tracedraw_atualizar_documento_v2(
    p_pedido integer, p_modelo bigint, p_documento text, p_esperados jsonb, p_itens jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    escopo jsonb;
    ids bigint[];
    ids_esperados bigint[];
    alterados bigint[];
    operacoes uuid[];
    quantidade integer;
    confirmadas integer;
    protegidos bigint[];
    native_hash text;
    job_id uuid;
    editor text;
    espelho_compartilhado boolean;
    item jsonb;
    esperado jsonb;
    atual jsonb;
    estado_atual jsonb;
    resultado jsonb := '[]'::jsonb;
    campos_edicao CONSTANT text[] := ARRAY[
        'id', 'id_int', 'empresa_id', 'ordem', 'id_produto_proposta_origem', 'id_produto',
        'arte_url', 'verso_arte_url', 'amostra_arte_base64', 'verso_amostra_arte_base64',
        'modo_pdf',
        'frente_verso', 'verso_tipo', 'quantidade', 'padrao', 'gabarito_operacional', 'amostra_cor_id',
        'amostra_num_id', 'id_cor', 'cor_id', 'numeracao_id', 'numeracao_inicio', 'numeracao_fim',
        'formato_id', 'largura', 'altura', 'mapa_teatro_snapshot', 'mapa_teatro_revisao',
        'mapa_teatro_setor_id', 'mapa_teatro_id', 'csv_selecao'
    ];
    campos_status CONSTANT text[] := ARRAY['status_arte', 'status_impressao', 'status_producao', 'reprovacao_acao'];
    campos_arquivo CONSTANT text[] := ARRAY[
        'arte_url', 'verso_arte_url', 'amostra_arte_base64', 'verso_amostra_arte_base64'
    ];
BEGIN
    IF jsonb_typeof(p_esperados) IS DISTINCT FROM 'array' OR jsonb_typeof(p_itens) IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Lote inválido';
    END IF;
    IF jsonb_array_length(p_esperados) NOT BETWEEN 1 AND 100 OR jsonb_array_length(p_itens) NOT BETWEEN 1 AND 100 THEN
        RAISE EXCEPTION 'Tamanho de lote inválido';
    END IF;
    escopo := public.imposition_tracedraw_documento_resolver(p_pedido, p_modelo, true);
    IF (escopo->>'habilitado')::boolean IS NOT TRUE THEN
        RAISE EXCEPTION 'Documentos por modelo ainda não habilitados neste pedido' USING ERRCODE = '40001';
    END IF;
    IF escopo->>'documento' IS DISTINCT FROM p_documento THEN
        RAISE EXCEPTION 'O documento do modelo mudou. Reabra antes de publicar.' USING ERRCODE = '40001';
    END IF;
    SELECT array_agg(value::bigint ORDER BY value::bigint) INTO ids FROM jsonb_array_elements_text(escopo->'modelos');
    SELECT array_agg((e->>'id')::bigint ORDER BY (e->>'id')::bigint) INTO ids_esperados FROM jsonb_array_elements(p_esperados) e;
    IF ids_esperados IS DISTINCT FROM ids OR EXISTS (
        SELECT 1 FROM jsonb_array_elements(p_esperados) e WHERE (e->>'id_int')::integer IS DISTINCT FROM p_pedido
    ) THEN RAISE EXCEPTION 'Mapa do documento mudou' USING ERRCODE = '40001'; END IF;
    IF EXISTS (
        SELECT 1 FROM jsonb_array_elements(p_esperados) e
         WHERE NOT (e ? '_arte_operacao') OR (e->'_arte_operacao' <> 'null'::jsonb AND (
            jsonb_typeof(e->'_arte_operacao') <> 'string'
            OR (e->>'_arte_operacao') !~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
         ))
    ) THEN RAISE EXCEPTION 'Revisão de arte ausente ou inválida. Reabra o documento.' USING ERRCODE = '40001'; END IF;
    SELECT array_agg((i->>'p_modelo')::bigint ORDER BY (i->>'p_modelo')::bigint),
           array_agg((i->>'p_operacao')::uuid), count(DISTINCT i->>'p_modelo')
      INTO alterados, operacoes, quantidade FROM jsonb_array_elements(p_itens) i;
    IF quantidade <> jsonb_array_length(p_itens) OR NOT alterados <@ ids OR NOT p_modelo = ANY(ids)
       OR (SELECT count(DISTINCT op) FROM unnest(operacoes) AS op) <> quantidade
    THEN RAISE EXCEPTION 'Partes do documento divergentes'; END IF;

    native_hash := p_itens->0->'p_manifesto'->>'native_sha256';
    job_id := (p_itens->0->'p_manifesto'->>'backup_job_id')::uuid;
    editor := p_itens->0->'p_manifesto'->>'editor';
    IF coalesce(native_hash, '') !~ '^[a-f0-9]{64}$' OR job_id IS NULL
       OR coalesce(editor, '') NOT IN ('coreldraw','tracedraw') OR EXISTS (
        SELECT 1 FROM jsonb_array_elements(p_itens) i
         WHERE (i->>'p_pedido')::integer IS DISTINCT FROM p_pedido OR i->>'p_restaurar' IS NOT NULL
           OR i->'p_manifesto'->>'native_sha256' IS DISTINCT FROM native_hash
           OR (i->'p_manifesto'->>'backup_job_id')::uuid IS DISTINCT FROM job_id
           OR i->'p_manifesto'->>'editor' IS DISTINCT FROM editor
    ) THEN RAISE EXCEPTION 'Origem do lote divergente'; END IF;

    PERFORM id FROM public.pedidos_modelos WHERE id_int = p_pedido AND id = ANY(ids) ORDER BY id FOR UPDATE;
    PERFORM p.id FROM public.produtos_proposta p WHERE p.id_int = p_pedido AND EXISTS (
        SELECT 1 FROM public.pedidos_modelos m WHERE m.id = ANY(ids) AND m.id_produto_proposta_origem = p.id
    ) ORDER BY p.id FOR UPDATE;
    IF public.imposition_tracedraw_documento_resolver(p_pedido, p_modelo) IS DISTINCT FROM escopo THEN
        RAISE EXCEPTION 'Mapa do documento mudou' USING ERRCODE = '40001';
    END IF;
    PERFORM b.id FROM public.imposition_tracedraw_backups b
         WHERE b.id = job_id AND b.pedido = p_pedido AND b.modelo = ANY(ids) AND b.sha256 = native_hash
           AND b.documento = p_documento || CASE WHEN editor = 'coreldraw' THEN '-coreldraw' ELSE '' END
           AND b.metadata->>'editor' = editor
           AND (SELECT array_agg(id ORDER BY id)
                  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(b.metadata->'models') = 'array'
                                               THEN b.metadata->'models' ELSE '[]'::jsonb END) m
                  CROSS JOIN LATERAL (SELECT CASE WHEN (m->>'id') ~ '^[1-9][0-9]{0,17}$'
                                                    AND m->>'pedido' = p_pedido::text
                                             THEN (m->>'id')::bigint END AS id) mapa) = ids
     FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Backup do documento divergente'; END IF;

    SELECT count(*) INTO confirmadas FROM public.imposition_tracedraw_revisoes WHERE operacao = ANY(operacoes);
    IF confirmadas NOT IN (0, quantidade) THEN RAISE EXCEPTION 'Operações de lotes diferentes'; END IF;
    SELECT coalesce(array_agg(m.id), ARRAY[]::bigint[]) INTO protegidos FROM public.pedidos_modelos m
     WHERE m.id = ANY(ids) AND m.id_int = p_pedido AND (
        upper(btrim(coalesce(m.status_arte,''))) IN ('APROVADA','APROVADO','APROVADA_CLIENTE','ARTE_APROVADA',
                                                     'ARTE APROVADA','LIBERADA','DADOS PENDENTES')
        OR upper(btrim(coalesce(nullif(m.status_impressao,''),m.status_producao,''))) = 'IMPRESSO'
     );
    IF confirmadas = 0 THEN
        IF alterados && protegidos THEN
            RAISE EXCEPTION 'Lote inclui modelo aprovado ou impresso' USING ERRCODE = '40001';
        END IF;
        FOR esperado IN SELECT value FROM jsonb_array_elements(p_esperados) LOOP
            SELECT to_jsonb(m) INTO STRICT atual FROM public.pedidos_modelos m
             WHERE m.id = (esperado->>'id')::bigint AND m.id_int = p_pedido;
            IF EXISTS (SELECT 1 FROM unnest(campos_edicao) AS campo WHERE atual->campo IS DISTINCT FROM esperado->campo)
               OR ((esperado->>'id')::bigint = ANY(alterados) AND EXISTS (
                   SELECT 1 FROM unnest(campos_status) AS campo WHERE atual->campo IS DISTINCT FROM esperado->campo
               )) THEN
                RAISE EXCEPTION 'O modelo % mudou durante a preparação', (esperado->>'id') USING ERRCODE = '40001';
            END IF;
            estado_atual := public.imposition_tracedraw_estado(p_pedido, (esperado->>'id')::bigint);
            IF (estado_atual->>'operation')::uuid IS DISTINCT FROM (esperado->>'_arte_operacao')::uuid THEN
                RAISE EXCEPTION 'A revisão de arte do modelo % mudou durante a preparação', (esperado->>'id') USING ERRCODE = '40001';
            END IF;
            IF NOT (esperado->>'id')::bigint = ANY(alterados || protegidos) THEN
                -- A página omitida conserva a arte e o nativo da revisão anterior.
                IF nullif(atual->>'arte_url','') IS NULL OR nullif(atual->>'amostra_arte_base64','') IS NULL
                   OR (nullif(atual->>'verso_arte_url','') IS NULL) <> (nullif(atual->>'verso_amostra_arte_base64','') IS NULL) THEN
                    RAISE EXCEPTION 'Falta publicar uma página do documento';
                END IF;
            END IF;
        END LOOP;
    END IF;

    FOR item IN SELECT value FROM jsonb_array_elements(p_itens) ORDER BY (value->>'p_modelo')::bigint LOOP
        SELECT to_jsonb(m) INTO STRICT atual FROM public.pedidos_modelos m
         WHERE m.id = (item->>'p_modelo')::bigint AND m.id_int = p_pedido;
        IF confirmadas > 0 THEN
            estado_atual := public.imposition_tracedraw_estado(p_pedido, (item->>'p_modelo')::bigint);
            IF (estado_atual->>'operation')::uuid IS DISTINCT FROM (item->>'p_operacao')::uuid OR EXISTS (
                SELECT 1 FROM unnest(campos_arquivo) AS campo WHERE atual->>campo IS DISTINCT FROM item->'p_arquivos'->>campo
            ) THEN RAISE EXCEPTION 'Publicação antiga já substituída' USING ERRCODE = '40001'; END IF;
        END IF;
        SELECT EXISTS (
            SELECT 1 FROM public.pedidos_modelos m
             WHERE m.id_int = p_pedido AND m.id <> (item->>'p_modelo')::bigint
               AND m.id_produto_proposta_origem = (atual->>'id_produto_proposta_origem')::bigint
        ) AND NOT EXISTS (
            -- A combinação vigente de PDF e amostra identifica um titular somente se for única.
            SELECT 1 FROM public.produtos_proposta p
             WHERE p.id_int = p_pedido AND p.id = (atual->>'id_produto_proposta_origem')::bigint
               AND nullif(p.arte_url,'') = atual->>'arte_url'
               AND nullif(p.amostra_arte_base64,'') = atual->>'amostra_arte_base64'
               AND NOT EXISTS (
                   SELECT 1 FROM public.pedidos_modelos m WHERE m.id_int = p_pedido
                     AND m.id <> (item->>'p_modelo')::bigint AND m.id_produto_proposta_origem = p.id
                     AND m.arte_url = p.arte_url AND m.amostra_arte_base64 = p.amostra_arte_base64
               )
        ) INTO espelho_compartilhado;
        IF espelho_compartilhado THEN
            resultado := resultado || jsonb_build_array(public.imposition_tracedraw_publicar_sem_espelho(
                (item->>'p_operacao')::uuid, p_pedido, (item->>'p_modelo')::bigint, atual,
                item->'p_arquivos', item->'p_manifesto', NULL));
        ELSE
            resultado := resultado || jsonb_build_array(public.imposition_tracedraw_publicar_interno(
                (item->>'p_operacao')::uuid, p_pedido, (item->>'p_modelo')::bigint, atual,
                item->'p_arquivos', item->'p_manifesto', NULL));
        END IF;
    END LOOP;
    RETURN resultado;
END;
$$;
REVOKE ALL ON FUNCTION public.imposition_tracedraw_atualizar_documento_v2(integer,bigint,text,jsonb,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.imposition_tracedraw_atualizar_documento_v2(integer,bigint,text,jsonb,jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
