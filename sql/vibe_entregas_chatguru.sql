-- Aplicar após vibe_entregas_pwa_prazos, contatos do Guru e reservas de diálogos.
-- A Edge Function identifica o entregador pela sessão. O celular não chama esta RPC.
BEGIN;
CREATE FUNCTION public.ve_pwa_chatguru(
  p_usuario uuid, p_operacao uuid, p_proposta uuid, p_chave text,
  p_dialogo text, p_destino text DEFAULT NULL, p_revisao text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  numero bigint;
  cliente text;
  contato record;
  registro public.imposition_whatsapp_artes%ROWTYPE;
  referencia text := 'entrega:' || p_proposta::text || ':' || p_operacao::text;
  revisao text;
  reserva text;
BEGIN
  IF p_usuario IS NULL OR p_operacao IS NULL OR p_proposta IS NULL OR p_chave IS NULL OR p_chave !~ '^[a-f0-9]{64}$'
      OR p_dialogo IS NULL OR p_dialogo !~ '^[a-f0-9]{24}$'
      OR (p_destino IS NULL) <> (p_revisao IS NULL)
      OR p_destino !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Operação inválida';
  END IF;
  IF p_destino IS NOT NULL THEN
    -- Revalidar o vínculo antes da reserva, inclusive se a rota já encerrou.
    PERFORM pg_advisory_xact_lock(hashtextextended(p_usuario::text,0));
    PERFORM 1 FROM public.propostas WHERE id=p_proposta FOR UPDATE;
    PERFORM 1 FROM public.vibe_entregas_registros WHERE proposta=p_proposta FOR UPDATE;
  END IF;

  SELECT p.id_int,p.id_cliente::text INTO numero,cliente
  FROM public.vibe_entregas_registros v
  JOIN public.vibe_entregas_entregadores d ON d.usuario=v.entregador AND d.ativo
  JOIN public.propostas p ON p.id=v.proposta
  WHERE v.proposta=p_proposta AND v.entregador=p_usuario AND v.operacao=p_operacao
    AND v.concluida_em BETWEEN now() - interval '10 minutes' AND now()
    AND v.foto=p_usuario::text||'/'||p_proposta::text||'/'||p_operacao::text||'.jpg'
    AND v.pedido_erp=p.id AND v.entrega_avulsa IS NULL AND v.tipo_conclusao='entrega'
    AND p.status_interno='ENTREGUE'
    AND EXISTS(SELECT 1 FROM public.clientes c
               WHERE c.id_cliente=p.id_cliente AND c.ativo AND c.recebe_whatsapp)
    AND public.ve_modalidade(p.frete_escolhido,p.categoria_frete::text)='motoboy'
    AND EXISTS(SELECT 1 FROM public.ve_acessos_entrega a
               WHERE a.usuario=p_usuario AND a.ativo AND a.empresa=p.empresa);
  IF numero IS NULL OR numero<=0 OR cliente IS NULL THEN
    RETURN jsonb_build_object('estado','indisponivel');
  END IF;

  -- A mesma resolução de comprador e conversa da Lista de Arte, sem contato livre.
  BEGIN
    SELECT * INTO STRICT contato FROM public.imposition_arte_guru_ler(ARRAY[numero]);
  EXCEPTION WHEN no_data_found OR too_many_rows THEN
    RETURN jsonb_build_object('estado','sem_contato');
  END;
  IF contato.pedido IS DISTINCT FROM numero OR contato.codigo_cliente IS DISTINCT FROM cliente
    OR contato.valido IS NOT TRUE OR contato.guru_disponivel IS NOT TRUE
    OR nullif(btrim(contato.contato_id),'') IS NULL
    OR contato.whatsapp IS NULL OR contato.whatsapp !~ '^[1-9][0-9]{10,14}$' THEN
    RETURN jsonb_build_object('estado','sem_contato');
  END IF;

  SELECT * INTO registro FROM public.imposition_whatsapp_artes WHERE chave=p_chave;
  IF FOUND THEN
    RETURN jsonb_build_object('estado',CASE WHEN registro.os_id=referencia THEN registro.estado ELSE 'indisponivel' END);
  END IF;
  revisao := encode(sha256(convert_to(jsonb_build_array(referencia,p_usuario,numero,cliente,
    contato.contato_id,contato.whatsapp,p_dialogo)::text,'UTF8')),'hex');
  IF p_destino IS NULL THEN
    RETURN jsonb_build_object('estado','novo','whatsapp',contato.whatsapp,'revisao',revisao);
  END IF;
  IF revisao IS DISTINCT FROM p_revisao THEN RETURN jsonb_build_object('estado','alterado'); END IF;
  -- A referência prefixada separa o histórico do PWA das aprovações de arte.
  reserva := public.imposition_whatsapp_dialogo_reservar(p_chave,p_destino,referencia,p_usuario,
    p_dialogo,false);
  RETURN jsonb_build_object('estado',reserva);
END $$;
REVOKE ALL ON FUNCTION public.ve_pwa_chatguru(uuid,uuid,uuid,text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ve_pwa_chatguru(uuid,uuid,uuid,text,text,text,text) TO service_role;
COMMIT;
