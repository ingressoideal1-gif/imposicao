-- Somente novas confirmações. O acerto das cinco OS identificadas é separado.
BEGIN;
SET LOCAL lock_timeout='4s';
CREATE TABLE public.vibe_entregas_baixas_erp (
  proposta uuid PRIMARY KEY,
  expedicao bigint NOT NULL,
  data_entrega timestamptz NOT NULL,
  sincronizada_em timestamptz NOT NULL DEFAULT clock_timestamp(),
  expedicao_anterior bigint,
  prevista_anterior timestamptz,
  rota_encerrada uuid
);
ALTER TABLE public.vibe_entregas_baixas_erp ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vibe_entregas_baixas_erp FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.ve_confirmar_baixa_erp(p_numero bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  item record;
  rota uuid;
BEGIN
  -- Serializa o status e a data mesmo quando o ERP os grava em transações distintas.
  IF p_numero IS NULL OR p_numero<=0 THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ve_baixa_erp:'||p_numero::text,0));
  BEGIN
    SELECT p.id,e.id AS expedicao,e.data_entrega,v.entregador,v.expedicao AS anterior,v.prevista_em
      INTO STRICT item
    FROM public.propostas p
    JOIN public.expedicoes e ON e.id_int=p.id_int
    JOIN public.vibe_entregas_registros v ON v.proposta=p.id AND v.pedido_erp=p.id
    WHERE p.id_int=p_numero AND p.status_interno='ENTREGUE' AND e.data_entrega IS NOT NULL
      AND v.entrega_avulsa IS NULL AND v.entregador IS NOT NULL AND v.concluida_em IS NULL
      AND v.tipo_conclusao='entrega' AND v.foto IS NULL AND v.operacao IS NULL
      AND (v.expedicao IS NULL OR v.expedicao=e.id)
      AND NOT EXISTS(SELECT 1 FROM public.propostas o WHERE o.id_int=p_numero AND o.id<>p.id)
      AND NOT EXISTS(SELECT 1 FROM public.expedicoes x WHERE x.id_int=p_numero AND x.id<>e.id)
      AND NOT EXISTS(SELECT 1 FROM public.vibe_entregas_registros x WHERE x.expedicao=e.id AND x.proposta<>p.id)
    FOR UPDATE OF v;
  EXCEPTION WHEN no_data_found OR too_many_rows THEN RETURN false;
  END;

  -- Nunca produzir foto, recebedor, operação do celular ou repasse à transportadora.
  INSERT INTO public.vibe_entregas_baixas_erp(proposta,expedicao,data_entrega,expedicao_anterior,prevista_anterior)
  VALUES(item.id,item.expedicao,item.data_entrega,item.anterior,item.prevista_em)
  ON CONFLICT(proposta) DO NOTHING;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE public.vibe_entregas_registros
     SET expedicao=item.expedicao,concluida_em=item.data_entrega,prevista_em=NULL
   WHERE proposta=item.id AND concluida_em IS NULL AND operacao IS NULL AND foto IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Baixa ERP não persistida'; END IF;

  -- Não inverter a ordem de bloqueio de um entregador que esteja operando a rota.
  SELECT r.id INTO rota FROM public.vibe_entregas_rotas r
   WHERE r.usuario=item.entregador AND r.ativa AND item.id=ANY(r.ordem)
     AND r.pedidos @> r.ordem AND r.ordem @> r.pedidos
   FOR UPDATE SKIP LOCKED;
  IF rota IS NOT NULL THEN
    UPDATE public.vibe_entregas_rotas r SET ativa=false
     WHERE r.id=rota AND r.ativa AND NOT EXISTS (
       SELECT 1 FROM unnest(r.ordem) u(id)
       LEFT JOIN public.vibe_entregas_registros v ON v.proposta=u.id
       WHERE v.concluida_em IS NULL OR v.entregador IS DISTINCT FROM r.usuario);
    IF FOUND THEN
      UPDATE public.vibe_entregas_baixas_erp SET rota_encerrada=rota WHERE proposta=item.id;
    END IF;
  END IF;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.ve_confirmar_baixa_erp(bigint) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.ve_observar_baixa_erp()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF TG_TABLE_NAME='expedicoes' AND TG_OP='UPDATE' THEN
    IF OLD.data_entrega IS NOT DISTINCT FROM NEW.data_entrega THEN RETURN NEW; END IF;
  END IF;
  PERFORM public.ve_confirmar_baixa_erp(NEW.id_int);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.ve_observar_baixa_erp() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER ve_baixa_erp_status AFTER UPDATE OF status_interno ON public.propostas
  FOR EACH ROW WHEN (NEW.status_interno='ENTREGUE' AND OLD.status_interno IS DISTINCT FROM NEW.status_interno)
  EXECUTE FUNCTION public.ve_observar_baixa_erp();
CREATE TRIGGER ve_baixa_erp_data AFTER INSERT OR UPDATE OF data_entrega ON public.expedicoes
  FOR EACH ROW WHEN (NEW.data_entrega IS NOT NULL)
  EXECUTE FUNCTION public.ve_observar_baixa_erp();
COMMIT;
