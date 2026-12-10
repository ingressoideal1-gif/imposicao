BEGIN;

CREATE FUNCTION public.ve_admin_excluir_avulsa(p_id uuid, p_entregador_anterior uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  situacao text;
  rota_ativa uuid;
  registro public.vibe_entregas_registros%ROWTYPE;
  retirada jsonb;
BEGIN
  IF public.ve_admin_edita() IS NOT TRUE THEN
    RAISE EXCEPTION 'Edicao de entregas necessaria';
  END IF;
  IF p_id IS NULL THEN
    RAISE EXCEPTION 'Informe a entrega avulsa';
  END IF;

  -- A retirada e as atribuições travam primeiro o entregador e a rota.
  IF p_entregador_anterior IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(p_entregador_anterior::text, 0));
    SELECT id INTO rota_ativa FROM public.vibe_entregas_rotas
      WHERE usuario = p_entregador_anterior AND ativa FOR UPDATE;
  END IF;
  SELECT status INTO situacao FROM public.vibe_entregas_avulsas WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR EXISTS (SELECT 1 FROM public.propostas WHERE id = p_id) THEN
    RAISE EXCEPTION 'Entrega avulsa nao encontrada';
  END IF;
  SELECT * INTO registro FROM public.vibe_entregas_registros WHERE proposta = p_id FOR UPDATE;
  IF registro.proposta IS NOT NULL AND (
    registro.entrega_avulsa IS DISTINCT FROM p_id OR registro.pedido_erp IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Origem da entrega inconsistente; atualize a lista';
  END IF;
  IF situacao = 'ENTREGUE' OR registro.concluida_em IS NOT NULL THEN
    RAISE EXCEPTION 'Uma entrega ou coleta concluida nao pode ser excluida';
  END IF;
  IF situacao <> 'CANCELADO' AND registro.entregador IS DISTINCT FROM p_entregador_anterior THEN
    RAISE EXCEPTION 'Entregador alterado; atualize a lista';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.vibe_entregas_rotas r
      WHERE r.ativa AND (p_id = ANY(r.pedidos) OR p_id = ANY(r.ordem) OR r.ultima_entrega = p_id)
        AND (situacao = 'CANCELADO' OR r.id IS DISTINCT FROM rota_ativa
          OR r.ultima_entrega = p_id OR (p_id = ANY(r.pedidos)) IS NOT TRUE
          OR (p_id = ANY(r.ordem)) IS NOT TRUE)
  ) THEN
    RAISE EXCEPTION 'Vinculo com rota inconsistente; atualize a lista';
  END IF;
  IF situacao = 'CANCELADO' AND registro.entregador IS NULL THEN
    RETURN jsonb_build_object('confirmado', true, 'id', p_id);
  END IF;
  IF situacao <> 'EXPEDICAO' AND (situacao <> 'EM TRANSITO' OR p_entregador_anterior IS NULL) THEN
    RAISE EXCEPTION 'Entrega avulsa indisponivel para exclusao';
  END IF;
  IF p_entregador_anterior IS NOT NULL THEN
    retirada := public.ve_admin_retirar_entregador(p_id, p_entregador_anterior);
    IF retirada->>'confirmado' IS DISTINCT FROM 'true' THEN
      RAISE EXCEPTION 'Retirada de entregador nao confirmada';
    END IF;
  END IF;
  IF situacao = 'EM TRANSITO' THEN
    UPDATE public.vibe_entregas_rotas SET previsao_revisao = previsao_revisao + 1
      WHERE id = rota_ativa AND ativa;
  END IF;

  UPDATE public.vibe_entregas_avulsas SET status = 'CANCELADO'
    WHERE id = p_id AND status = 'EXPEDICAO';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Exclusao nao persistida';
  END IF;
  INSERT INTO public.vibe_entregas_auditoria(autor, acao, alvo)
    VALUES (auth.uid(), 'entrega_avulsa_excluida', p_id);
  RETURN jsonb_build_object('confirmado', true, 'id', p_id);
END;
$$;

REVOKE ALL ON FUNCTION public.ve_admin_excluir_avulsa(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ve_admin_excluir_avulsa(uuid, uuid) TO authenticated;

COMMIT;
