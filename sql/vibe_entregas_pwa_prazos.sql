-- Após vibe_entregas_operacao.sql. Sem escrita em tabelas durante a implantação.
BEGIN;

-- Texto civil de Brasília. Uma data sem hora só vence no dia seguinte.
CREATE FUNCTION public.ve_pwa_prazo(p_id uuid, p_numero bigint) RETURNS text
LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT CASE WHEN p_numero IS NULL THEN
    (SELECT to_char(agendada_em AT TIME ZONE 'America/Sao_Paulo','YYYY-MM-DD"T"HH24:MI:SS')
     FROM public.vibe_entregas_avulsas WHERE id=p_id)
  ELSE
    (SELECT to_char(o.data_termino::date,'YYYY-MM-DD') ||
       coalesce((SELECT 'T'||left(s.hora::text,5)||':00' FROM public.propostas_os_setores s
         WHERE s.id_int=p_numero AND s.hora IS NOT NULL
           AND s.hora::text ~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9]([.][0-9]+)?)?$' LIMIT 1),'')
     FROM public.propostas_os o WHERE o.id_int=p_numero AND o.data_termino IS NOT NULL LIMIT 1)
  END;
$$;

CREATE FUNCTION public.ve_pwa_periodo(p_prazo text) RETURNS text
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE WHEN p_prazo IS NULL THEN 'sem_data'
    WHEN left(p_prazo,10)>left(agora,10) THEN 'futuro'
    WHEN p_prazo<left(agora,length(p_prazo)) THEN 'atrasados'
    ELSE 'hoje' END
  FROM (SELECT to_char(now() AT TIME ZONE 'America/Sao_Paulo','YYYY-MM-DD"T"HH24:MI:SS') agora) t;
$$;

-- Verificar a ordem original, inclusive itens omitidos pelos JOINs das telas.
CREATE FUNCTION public.ve_pwa_conferir(p_rota uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.vibe_entregas_rotas r WHERE r.id=p_rota AND (
      r.confirmada_em IS NULL OR coalesce(cardinality(r.ordem),0)=0
      OR cardinality(r.ordem)<>cardinality(r.pedidos)
      OR NOT (r.ordem @> r.pedidos AND r.pedidos @> r.ordem)
      OR cardinality(r.ordem)<>(SELECT count(DISTINCT x) FROM unnest(r.ordem) x)
    )
  ) OR EXISTS (
    SELECT 1 FROM public.vibe_entregas_rotas rt
    CROSS JOIN LATERAL unnest(rt.ordem) u(id)
    LEFT JOIN public.ve_itens_entrega p ON p.id=u.id
    LEFT JOIN public.vibe_entregas_registros v ON v.proposta=u.id
    WHERE rt.id=p_rota AND (
      v.entregador IS DISTINCT FROM rt.usuario OR p.id IS NULL
      OR NOT EXISTS (SELECT 1 FROM public.ve_acessos_entrega a
                     WHERE a.usuario=rt.usuario AND a.empresa=p.empresa AND a.ativo)
      OR (v.concluida_em IS NULL AND (
        p.status_interno IS DISTINCT FROM CASE WHEN rt.iniciada_em IS NULL THEN 'EXPEDICAO' ELSE 'EM TRANSITO' END
        OR public.ve_modalidade(p.frete_escolhido,p.categoria_frete) IS NULL
        OR (SELECT count(*) FROM public.expedicoes e WHERE e.id_int=p.id_int)>1
        OR EXISTS (SELECT 1 FROM public.expedicoes e WHERE e.id_int=p.id_int AND e.data_entrega IS NOT NULL)
        -- Inclui autoatribuições antigas e mudança do prazo pelo ERP depois de assumir.
        OR (rt.iniciada_em IS NULL AND public.ve_pwa_periodo(public.ve_pwa_prazo(p.id,p.id_int))='futuro'
            AND EXISTS (SELECT 1 FROM public.vibe_entregas_auditoria a
                        WHERE a.acao='pedido_autoatribuido' AND a.alvo=u.id
                          AND a.autor=rt.usuario AND a.registrada_em=v.assumida_em))
      ))
    )
  );
$$;
REVOKE ALL ON FUNCTION public.ve_pwa_prazo(uuid,bigint), public.ve_pwa_periodo(text),
  public.ve_pwa_conferir(uuid) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.ve_pwa_rotas() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE rota uuid; dados jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM public.vibe_entregas_entregadores WHERE usuario=auth.uid() AND ativo)
    THEN RAISE EXCEPTION 'Entregador sem acesso ativo'; END IF;
  SELECT id INTO rota FROM public.vibe_entregas_rotas WHERE usuario=auth.uid() AND ativa;
  IF rota IS NULL THEN RETURN '[]'::jsonb; END IF;
  SELECT item INTO dados FROM jsonb_array_elements(public.ve_rotas_status()) item
    WHERE item->>'id'=rota::text AND item->'minha'='true'::jsonb;
  IF dados IS NULL OR dados->'paradas'='null'::jsonb THEN
    RETURN jsonb_build_array(jsonb_build_object('minha',true,'conferir',true,'paradas','[]'::jsonb));
  END IF;
  RETURN jsonb_build_array(dados || jsonb_build_object('conferir',public.ve_pwa_conferir(rota)));
END $$;

CREATE FUNCTION public.ve_pwa_listar(p_busca text,p_offset integer,p_filtro text,p_modalidade text,p_periodo text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE resultado jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM public.ve_acessos_entrega WHERE usuario=auth.uid() AND ativo)
    THEN RAISE EXCEPTION 'Entregador sem acesso ativo'; END IF;
  IF p_periodo IS NULL OR p_periodo NOT IN ('dia','atrasados','hoje','futuro','todos')
    OR p_modalidade IS NULL OR p_modalidade NOT IN ('todas','motoboy','veppo','aereo')
    OR p_offset IS NULL OR p_offset<0 OR p_busca IS NULL OR length(p_busca)>30
    THEN RAISE EXCEPTION 'Filtros inválidos'; END IF;
  IF p_filtro IS DISTINCT FROM 'disponivel' THEN
    SELECT coalesce(jsonb_agg(item || jsonb_build_object('prazo',prazo,'periodo',public.ve_pwa_periodo(prazo))
                              ORDER BY pos),'[]'::jsonb) INTO resultado
    FROM jsonb_array_elements(public.ve_listar_agendadas(p_busca,p_offset,p_filtro,p_modalidade))
         WITH ORDINALITY AS itens(item,pos)
    CROSS JOIN LATERAL (SELECT public.ve_pwa_prazo((item->>'chave')::uuid,
                          CASE WHEN item->>'avulsa'='false' THEN (item->>'id')::bigint END) prazo OFFSET 0) t;
    RETURN resultado;
  END IF;

  -- Mesmo universo de ve_listar_modalidades. Filtrar e ordenar ANTES do limite de 50 + 1.
  WITH fila AS MATERIALIZED (
    SELECT p.id,p.id_int,p.avulsa,p.cliente,p.obs_entrega,p.status_interno,
      public.ve_modalidade(p.frete_escolhido,p.categoria_frete) modalidade,
      public.ve_item_rotulo(p.id,p.id_int)#>>'{}' rotulo, ex.qtd_volumes,
      a.tipo,a.agendada_em,public.ve_pwa_prazo(p.id,p.id_int) prazo
    FROM public.ve_itens_entrega p
    LEFT JOIN public.expedicoes ex ON ex.id_int=p.id_int
    LEFT JOIN public.vibe_entregas_registros r ON r.proposta=p.id
    LEFT JOIN public.vibe_entregas_avulsas a ON p.avulsa AND a.id=p.id
    WHERE EXISTS (SELECT 1 FROM public.ve_acessos_entrega e WHERE e.usuario=auth.uid() AND e.ativo AND e.empresa=p.empresa)
      AND public.ve_modalidade(p.frete_escolhido,p.categoria_frete) IS NOT NULL
      AND (p_modalidade='todas' OR public.ve_modalidade(p.frete_escolhido,p.categoria_frete)=p_modalidade)
      AND (p.status_interno='EXPEDICAO' OR (p.status_interno IN ('NOVO','AGUARDANDO','EM PRODUCAO') AND public.ve_expedicao_hoje(p.id_int)))
      AND ex.data_entrega IS NULL AND r.entregador IS NULL AND r.concluida_em IS NULL
      AND (SELECT count(*) FROM public.expedicoes e WHERE e.id_int=p.id_int)<=1
      AND (p_busca='' OR upper(public.ve_item_rotulo(p.id,p.id_int)#>>'{}')=upper(p_busca))
  ), pagina AS (
    SELECT *,public.ve_pwa_periodo(prazo) periodo,
      CASE WHEN length(prazo)=10 THEN prazo||'T24:00:00' ELSE prazo END ordem
    FROM fila WHERE p_periodo='todos'
      -- O filtro Hoje inclui os horários já vencidos.
      OR (p_periodo='dia' AND public.ve_pwa_periodo(prazo)<>'futuro')
      OR (p_periodo='hoje' AND left(prazo,10)=to_char(now() AT TIME ZONE 'America/Sao_Paulo','YYYY-MM-DD'))
      OR public.ve_pwa_periodo(prazo)=p_periodo
    ORDER BY ordem NULLS LAST,id_int,id LIMIT 51 OFFSET p_offset
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'chave',id,'id',rotulo,'estado','disponivel','status_erp',status_interno,'nome',cliente,
    'endereco',public.ve_previsao_endereco(id),'volumes',qtd_volumes,'nota',coalesce(obs_entrega,''),
    'modalidade',modalidade,'avulsa',avulsa,'tipo',tipo,'agendada_em',agendada_em,
    'prazo',prazo,'periodo',periodo) ORDER BY ordem NULLS LAST,id_int,id),'[]'::jsonb)
  INTO resultado FROM pagina;
  RETURN resultado;
END $$;
REVOKE ALL ON FUNCTION public.ve_pwa_rotas(), public.ve_pwa_listar(text,integer,text,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ve_pwa_rotas(), public.ve_pwa_listar(text,integer,text,text,text) TO authenticated;

-- Preservar contratos e permissões de categoria_aereo, inclusive clientes antigos.
CREATE OR REPLACE FUNCTION public.ve_assumir(p_proposta uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE p ve_itens_entrega%ROWTYPE; r vibe_entregas_registros%ROWTYPE; rota vibe_entregas_rotas%ROWTYPE;
  motorista uuid:=auth.uid(); nome text; ordem uuid[]; nova uuid; gravado uuid;
BEGIN
  IF motorista IS NULL OR NOT EXISTS(SELECT 1 FROM vibe_entregas_entregadores WHERE usuario=motorista AND ativo) THEN RAISE EXCEPTION 'Entregador sem acesso ativo'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(motorista::text,0));
  SELECT * INTO rota FROM vibe_entregas_rotas WHERE usuario=motorista AND ativa FOR UPDATE;
  IF rota.id IS NOT NULL AND public.ve_pwa_conferir(rota.id) THEN
    RAISE EXCEPTION 'Confira a rota com a expedição antes de assumir outra parada';
  END IF;
  PERFORM ve_travar_item(p_proposta);
  SELECT * INTO STRICT p FROM ve_itens_entrega WHERE id=p_proposta;
  SELECT a.nome INTO nome FROM ve_acessos_entrega a WHERE a.usuario=motorista AND a.empresa=p.empresa AND a.ativo;
  IF nome IS NULL THEN RAISE EXCEPTION 'Pedido sem acesso'; END IF;
  SELECT * INTO r FROM vibe_entregas_registros WHERE proposta=p.id FOR UPDATE;
  IF r.concluida_em IS NOT NULL OR (r.entregador IS NOT NULL AND r.entregador<>motorista) THEN RAISE EXCEPTION 'Pedido ja atribuido ou concluido; atualize a lista'; END IF;
  IF p.status_interno NOT IN ('EXPEDICAO','EM TRANSITO') OR p.status_interno IS NULL
    OR ve_modalidade(p.frete_escolhido,p.categoria_frete::text) IS NULL
    OR (SELECT count(*) FROM expedicoes WHERE id_int=p.id_int)>1
    OR EXISTS(SELECT 1 FROM expedicoes WHERE id_int=p.id_int AND data_entrega IS NOT NULL) THEN RAISE EXCEPTION 'Pedido indisponivel'; END IF;
  IF r.entregador=motorista AND p.id=ANY(rota.ordem) THEN RETURN jsonb_build_object('confirmado',true,'id',rota.id); END IF;
  IF p.status_interno IS DISTINCT FROM 'EXPEDICAO' THEN RAISE EXCEPTION 'Pedido indisponivel'; END IF;
  IF public.ve_pwa_periodo(public.ve_pwa_prazo(p.id,p.id_int))='futuro' THEN
    RAISE EXCEPTION 'Somente a expedição pode antecipar esta parada';
  END IF;
  IF rota.iniciada_em IS NOT NULL THEN
    IF EXISTS(SELECT 1 FROM vibe_entregas_registros WHERE proposta=ANY(rota.pedidos) AND concluida_em IS NULL) THEN RAISE EXCEPTION 'Finalize a rota em deslocamento antes de assumir outra entrega'; END IF;
    UPDATE vibe_entregas_rotas SET ativa=false WHERE id=rota.id;
    rota:=NULL;
  END IF;
  ordem:=coalesce(rota.ordem,ARRAY[]::uuid[]);
  IF NOT p.id=ANY(ordem) THEN ordem:=array_append(ordem,p.id); END IF;
  ordem:=ve_agrupar_paradas(ordem);
  IF cardinality(ordem)>20 THEN RAISE EXCEPTION 'Limite de 20 paradas por rota'; END IF;
  IF r.proposta IS NULL THEN
    INSERT INTO vibe_entregas_registros(proposta,expedicao,entregador,entregador_nome)
      VALUES(p.id,(SELECT id FROM expedicoes WHERE id_int=p.id_int),motorista,nome) RETURNING proposta INTO gravado;
  ELSE
    UPDATE vibe_entregas_registros SET entregador=motorista,entregador_nome=nome,assumida_em=now(),prevista_em=NULL
      WHERE proposta=p.id AND concluida_em IS NULL AND (entregador IS NULL OR entregador=motorista) RETURNING proposta INTO gravado;
  END IF;
  IF gravado IS DISTINCT FROM p.id THEN RAISE EXCEPTION 'Atribuicao nao persistida'; END IF;
  UPDATE vibe_entregas_rotas SET ativa=false WHERE id=rota.id;
  nova:=gen_random_uuid();
  INSERT INTO vibe_entregas_rotas(id,usuario,pedidos,ordem,retorno,confirmada_em,ativa)
    VALUES(nova,motorista,ordem,ordem,coalesce(rota.retorno,false),now(),true);
  INSERT INTO vibe_entregas_auditoria(autor,acao,alvo) VALUES(motorista,'pedido_autoatribuido',p.id);
  RETURN jsonb_build_object('confirmado',true,'id',nova);
END $$;

CREATE OR REPLACE FUNCTION public.ve_previsao_contexto(p_id uuid,p_iniciar boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE r vibe_entregas_rotas%ROWTYPE; paradas jsonb;
BEGIN
 SELECT * INTO STRICT r FROM vibe_entregas_rotas WHERE id=p_id AND ativa;
 IF p_iniciar THEN
  IF r.iniciada_em IS NOT NULL OR NOT (ve_admin_edita() OR (r.usuario=auth.uid() AND EXISTS(SELECT 1 FROM vibe_entregas_entregadores WHERE usuario=auth.uid() AND ativo) AND NOT EXISTS(SELECT 1 FROM unnest(r.ordem) u(id) JOIN ve_itens_entrega p ON p.id=u.id WHERE NOT EXISTS(SELECT 1 FROM ve_acessos_entrega a WHERE a.usuario=auth.uid() AND a.empresa=p.empresa AND a.ativo)))) THEN RAISE EXCEPTION 'Inicio ADM indisponivel'; END IF;
  IF public.ve_pwa_conferir(r.id) THEN RAISE EXCEPTION 'Confira a rota com a expedição antes de sair'; END IF;
 ELSE
  IF r.iniciada_em IS NULL OR NOT (ve_admin_edita() OR (r.usuario=auth.uid() AND NOT EXISTS(SELECT 1 FROM unnest(r.ordem) u(id) LEFT JOIN ve_itens_entrega p ON p.id=u.id WHERE p.id IS NULL OR NOT EXISTS(SELECT 1 FROM ve_acessos_entrega a WHERE a.usuario=auth.uid() AND a.empresa=p.empresa AND a.ativo)))) THEN RAISE EXCEPTION 'Acesso nao permitido'; END IF;
 END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('modalidade',ve_modalidade(p.frete_escolhido,p.categoria_frete::text),'avulsa',p.avulsa,'chave',p.id,'pedido',ve_item_rotulo(p.id,p.id_int),'endereco',ve_previsao_endereco(p.id)) ORDER BY u.pos),'[]') INTO paradas
 FROM unnest(r.ordem) WITH ORDINALITY u(id,pos) JOIN ve_itens_entrega p ON p.id=u.id JOIN vibe_entregas_registros v ON v.proposta=p.id
 WHERE v.concluida_em IS NULL AND v.entregador=r.usuario;
 IF EXISTS(SELECT 1 FROM unnest(r.ordem) u(id) LEFT JOIN vibe_entregas_registros v ON v.proposta=u.id WHERE v.entregador IS DISTINCT FROM r.usuario) THEN RAISE EXCEPTION 'Atribuicao alterada'; END IF;
 RETURN jsonb_build_object('id',r.id,'revisao',r.previsao_revisao,'agora',now(),'pendente',jsonb_array_length(paradas)>0 AND r.previsao_revisao<>r.previsao_calculada_revisao,
 'origem',CASE WHEN r.ultima_entrega IS NULL THEN 'Rua Felizardo de Farias, 81, Medianeira, Porto Alegre, RS, 90660-130, Brasil' ELSE ve_previsao_endereco(r.ultima_entrega) END,'paradas',paradas);
END $$;

COMMIT;
