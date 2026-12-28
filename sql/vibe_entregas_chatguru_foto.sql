-- Após vibe_entregas_chatguru.sql. Nenhum processamento retroativo.
BEGIN;
SET LOCAL lock_timeout='4s';
SET LOCAL statement_timeout='20s';

CREATE TABLE public.vibe_entregas_whatsapp_fotos (
  chave text PRIMARY KEY REFERENCES public.imposition_whatsapp_artes(chave),
  proposta uuid NOT NULL,
  operacao uuid NOT NULL,
  estado text NOT NULL DEFAULT 'preparando'
    CHECK (estado IN ('preparando','aceita','recusada','indisponivel','desconhecida')),
  criada_em timestamptz NOT NULL DEFAULT now(),
  finalizada_em timestamptz,
  UNIQUE(proposta,operacao)
);
ALTER TABLE public.vibe_entregas_whatsapp_fotos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vibe_entregas_whatsapp_fotos FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.ve_pwa_chatguru_foto_reservar(
 p_usuario uuid,p_operacao uuid,p_proposta uuid,p_chave text,p_dialogo text,p_revisao text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  ref text := 'entrega:'||p_proposta::text||':'||p_operacao::text;
  numero bigint;
  comprador record;
  revisao text;
BEGIN
  IF p_dialogo IS DISTINCT FROM '6b22821c42721fb8a250a4a9' OR p_revisao IS NULL THEN
    RETURN jsonb_build_object('estado','indisponivel');
  END IF;
  -- Somente o diálogo Motoboy aceito nesta baixa. Uma reserva nunca permite novo disparo.
  PERFORM 1 FROM public.imposition_whatsapp_artes w
   WHERE w.chave=p_chave AND w.os_id=ref AND w.autor=p_usuario AND w.dialogo_id=p_dialogo
     AND w.estado='aguardando' AND w.dialogo_executado FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('estado','indisponivel'); END IF;
  IF EXISTS(SELECT 1 FROM public.vibe_entregas_whatsapp_fotos WHERE chave=p_chave) THEN
    RETURN jsonb_build_object('estado','existente');
  END IF;
  SELECT id_int INTO numero FROM public.propostas WHERE id=p_proposta FOR UPDATE;
  PERFORM 1 FROM public.vibe_entregas_registros WHERE proposta=p_proposta FOR UPDATE;
  -- Reutiliza os critérios de usuário, empresa, modalidade, foto, consentimento e janela da baixa.
  IF (public.ve_pwa_chatguru(p_usuario,p_operacao,p_proposta,p_chave,p_dialogo)->>'estado')
      IS DISTINCT FROM 'aguardando' THEN RETURN jsonb_build_object('estado','indisponivel'); END IF;
  -- A revisão do primeiro disparo deve continuar identificando exatamente o mesmo comprador.
  SELECT * INTO STRICT comprador FROM public.imposition_arte_guru_ler(ARRAY[numero]);
  revisao := encode(sha256(convert_to(jsonb_build_array(ref,p_usuario,numero,comprador.codigo_cliente,
    comprador.contato_id,comprador.whatsapp,p_dialogo)::text,'UTF8')),'hex');
  IF revisao IS DISTINCT FROM p_revisao OR comprador.valido IS NOT TRUE OR comprador.guru_disponivel IS NOT TRUE THEN
    RETURN jsonb_build_object('estado','alterado');
  END IF;
  INSERT INTO public.vibe_entregas_whatsapp_fotos(chave,proposta,operacao)
    VALUES(p_chave,p_proposta,p_operacao) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN jsonb_build_object('estado','existente'); END IF;
  RETURN jsonb_build_object('estado','reservado','os',numero::text);
END $$;

CREATE FUNCTION public.ve_pwa_chatguru_foto_finalizar(p_chave text,p_estado text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  UPDATE public.vibe_entregas_whatsapp_fotos SET estado=p_estado,finalizada_em=clock_timestamp()
    WHERE chave=p_chave AND estado='preparando'
      AND p_estado IN ('aceita','recusada','indisponivel','desconhecida');
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.ve_pwa_chatguru_foto_reservar(uuid,uuid,uuid,text,text,text),
 public.ve_pwa_chatguru_foto_finalizar(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ve_pwa_chatguru_foto_reservar(uuid,uuid,uuid,text,text,text),
 public.ve_pwa_chatguru_foto_finalizar(text,text) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
