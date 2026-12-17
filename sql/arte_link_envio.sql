-- Lista de Arte. Aplicar antes do painel e da web. Não deduzir envios históricos.
BEGIN;
ALTER TABLE public.pedidos_links_cliente ADD COLUMN arte_enviada_em timestamptz;
COMMENT ON COLUMN public.pedidos_links_cliente.arte_enviada_em IS
  'Primeiro aceite do envio do link da versão atual. Não comprova entrega nem abertura.';

CREATE FUNCTION public.imposition_arte_proteger_envio() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        NEW.arte_enviada_em := NULL;
    ELSIF (NEW.os_id,NEW.numero_pedido,NEW.token,NEW.ativo,NEW.arte_pronta_em)
        IS DISTINCT FROM (OLD.os_id,OLD.numero_pedido,OLD.token,OLD.ativo,OLD.arte_pronta_em) THEN
        NEW.arte_enviada_em := NULL;
    ELSIF NEW.arte_enviada_em IS DISTINCT FROM OLD.arte_enviada_em AND current_user <> 'service_role' THEN
        RAISE EXCEPTION 'Somente o serviço de envio pode registrar o aceite';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.imposition_arte_proteger_envio() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER imposition_arte_proteger_envio BEFORE INSERT OR UPDATE ON public.pedidos_links_cliente
FOR EACH ROW EXECUTE FUNCTION public.imposition_arte_proteger_envio();

-- O servidor confere a mesma versão antes do disparo e após o aceite.
CREATE FUNCTION public.imposition_arte_link_envio(p_os_id text, p_numero bigint, p_token text,
    p_pronta_em timestamptz, p_registrar boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE
    alvo public.pedidos_links_cliente.id%TYPE;
    recebido timestamptz;
BEGIN
    SELECT l.id, l.arte_enviada_em INTO alvo, recebido
    FROM public.pedidos_links_cliente l
    WHERE l.ativo AND l.os_id = p_os_id AND l.numero_pedido = p_numero::text
      AND l.token = p_token AND l.arte_pronta_em = p_pronta_em;
    IF alvo IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.pedidos_modelos m WHERE m.id_int = p_numero
        HAVING count(*) > 0 AND bool_and(upper(btrim(coalesce(m.status_arte,''))) IN
          ('PRONTO','AGUARDANDO_CLIENTE','APROVADO','APROVADA','APROVADA_CLIENTE','LIBERADA','ARTE_APROVADA','ARTE APROVADA','DADOS PENDENTES'))
    ) THEN RETURN false; END IF;
    IF p_registrar IS NOT TRUE OR recebido IS NOT NULL THEN RETURN true; END IF;
    UPDATE public.pedidos_links_cliente SET arte_enviada_em = clock_timestamp()
    WHERE id = alvo AND ativo AND os_id = p_os_id AND numero_pedido = p_numero::text
      AND token = p_token AND arte_pronta_em = p_pronta_em AND arte_enviada_em IS NULL;
    RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.imposition_arte_link_envio(text,bigint,text,timestamptz,boolean)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.imposition_arte_link_envio(text,bigint,text,timestamptz,boolean)
    TO service_role;

CREATE OR REPLACE FUNCTION public.imposition_card_arte_calcular(p_global text, p_entrega text, p_status text, p_interno text, p_abriu boolean, p_modelos jsonb)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
    g text := upper(btrim(coalesce(p_global,'')));
    e text := upper(btrim(coalesce(p_entrega,'')));
    s text := upper(btrim(coalesce(p_status,'')));
    si text := upper(btrim(coalesce(p_interno,'')));
    aprovados text[] := ARRAY['APROVADO','APROVADA','APROVADA_CLIENTE','LIBERADA','ARTE_APROVADA','ARTE APROVADA','DADOS PENDENTES'];
    reprovados text[] := ARRAY['REPROVADO','REPROVADA','REPROVADA_CLIENTE','EM ALTERAÇÃO','EM ALTERACAO','ARTE_EM_CORRECAO'];
    em_aprovacao text[] := ARRAY['ENVIAR ARTE','ARTE PRONTA','EM APROVAÇÃO','EM APROVACAO','AGUARD. APROVAÇÃO','AGUARD. APROVACAO','AGUARDANDO_APROVACAO','AGUARD. APROVAÇAO'];
    saiu text[] := ARRAY['EM PRODUCAO','EM PRODUÇÃO','PRODUCAO','PRODUÇÃO','EM IMPRESSAO','EM IMPRESSÃO','IMPRESSO','EM ACABAMENTO','REVISAO PRODUCAO','REVISÃO PRODUÇÃO','EXPEDICAO','EXPEDIÇÃO','EM TRANSITO','EM TRÂNSITO','A RETIRAR','RETIRADO','ENTREGUE','FINALIZADA','FINALIZADO'];
    total integer; aprovadas integer; incompleto boolean; reprova boolean; correcao boolean;
    alteracao boolean; status_calculado text;
BEGIN
    IF g = 'IGNORAR' THEN RETURN NULL; END IF;
    SELECT count(*), count(*) FILTER (WHERE upper(btrim(coalesce(m->>'status_arte',''))) = ANY(aprovados)),
           coalesce(bool_or(upper(btrim(coalesce(m->>'status_arte',''))) <> ALL(aprovados)
             AND upper(btrim(coalesce(m->>'status_arte',''))) NOT IN ('PRONTO','AGUARDANDO_CLIENTE')),false),
           coalesce(bool_or(upper(btrim(coalesce(m->>'status_arte',''))) = ANY(reprovados)),false),
           coalesce(bool_or(upper(btrim(coalesce(m->>'status_impressao',''))) IN ('CORRIGIR ARTE','CORRIGIR_ARTE','CORRIGIR-ARTE')),false)
      INTO total, aprovadas, incompleto, reprova, correcao FROM jsonb_array_elements(coalesce(p_modelos,'[]'::jsonb)) m;
    IF si IN ('CANCELADO','CANCELADA') THEN RETURN 'concluidos'; END IF;
    IF correcao THEN RETURN 'fila'; END IF;
    IF g = 'EM ARTE' AND NOT (s = ANY(saiu) OR si = ANY(saiu)) THEN RETURN 'fila'; END IF;
    IF s = ANY(saiu) OR si = ANY(saiu) THEN RETURN 'concluidos'; END IF;
    alteracao := (s = ANY(reprovados) OR g = ANY(reprovados) OR reprova) AND NOT (total > 0 AND aprovadas = total);
    IF alteracao THEN status_calculado := 'Em Alteração';
    ELSIF s = ANY(aprovados) OR g = ANY(aprovados) OR (total > 0 AND aprovadas = total) THEN status_calculado := 'Aprovada';
    ELSIF (s IN ('ENVIAR ARTE','ARTE PRONTA') OR g IN ('ENVIAR ARTE','ARTE PRONTA')) AND NOT coalesce(p_abriu,false) THEN status_calculado := 'Enviar Arte';
    ELSIF coalesce(p_abriu,false) OR s = ANY(em_aprovacao) OR g = ANY(em_aprovacao) THEN status_calculado := 'Em Aprovação';
    ELSE status_calculado := coalesce(p_status,'Em Arte'); END IF;
    IF e = 'CORRIGIR' OR s IN ('PENDENTE INFORMAÇÃO','PENDENTE INFORMACAO') OR g IN ('PENDENTE INFORMAÇÃO','PENDENTE INFORMACAO') THEN RETURN 'pendente'; END IF;
    IF incompleto OR (total = 0 AND status_calculado <> 'Aprovada') THEN RETURN 'fila'; END IF;
    IF status_calculado = 'Aprovada' THEN
        RETURN CASE WHEN e = 'APROVADO' THEN 'aprovados' ELSE 'aprovacao' END;
    END IF;
    IF NOT alteracao AND aprovadas > 0 THEN RETURN 'aprovacao'; END IF;
    IF status_calculado IN ('Enviar Arte','Em Aprovação','Arte Pronta','Dados Pendentes','Apr Parcial') THEN RETURN 'aprovacao'; END IF;
    RETURN 'fila';
END $function$;

COMMIT;