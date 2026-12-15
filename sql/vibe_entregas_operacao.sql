-- Script revisável após avulsas_agendamento e avulsas_excluir. Apenas consultas.
BEGIN;
-- O entregador só recebe instruções e solicitante das suas próprias AV.
CREATE OR REPLACE FUNCTION public.ve_listar_agendadas(p_busca text, p_offset integer, p_filtro text, p_modalidade text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT coalesce(jsonb_agg(CASE WHEN a.id IS NULL THEN item ELSE item || jsonb_build_object(
    'tipo',a.tipo,'agendada_em',a.agendada_em,'informacoes',CASE WHEN r.proposta IS NOT NULL THEN a.informacoes END,
    'solicitante_login',nullif(btrim(u.email),'')) END ORDER BY pos),'[]'::jsonb)
  FROM jsonb_array_elements(public.ve_listar_modalidades(p_busca,p_offset,p_filtro,p_modalidade))
       WITH ORDINALITY AS itens(item,pos)
  LEFT JOIN public.vibe_entregas_registros r ON r.proposta=(item->>'chave')::uuid AND r.entregador=auth.uid()
  LEFT JOIN public.vibe_entregas_avulsas a ON a.id=(item->>'chave')::uuid AND item->'avulsa'='true'::jsonb
  LEFT JOIN auth.users u ON u.id=a.autor AND r.proposta IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION public.ve_admin_otimizacao(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE ctx jsonb;
BEGIN
  IF public.ve_admin_edita() IS NOT TRUE THEN RAISE EXCEPTION 'Edicao necessaria'; END IF;
  ctx := public.ve_previsao_contexto(p_id,true);
  RETURN ctx || jsonb_build_object(
    'retorno',(SELECT retorno FROM public.vibe_entregas_rotas WHERE id=p_id),
    'paradas',(SELECT jsonb_agg(p || jsonb_build_object('agendada_em',a.agendada_em) ORDER BY pos)
      FROM jsonb_array_elements(ctx->'paradas') WITH ORDINALITY AS itens(p,pos)
      LEFT JOIN public.vibe_entregas_avulsas a ON a.id=(p->>'chave')::uuid));
END $$;

CREATE OR REPLACE FUNCTION public.ve_resumo_dia()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE inicio timestamptz := date_trunc('day',now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo';
BEGIN
  IF public.ve_e_gestor() IS NOT TRUE THEN RAISE EXCEPTION 'Consulta nao autorizada'; END IF;
  RETURN jsonb_build_object(
    'concluidas',(SELECT count(*) FROM public.vibe_entregas_registros WHERE concluida_em>=inicio AND concluida_em<=now()),
    'tentativas',(SELECT count(*) FROM public.vibe_entregas_tentativas WHERE registrada_em>=inicio AND registrada_em<=now()));
END $$;

-- Pesquisa exata no mesmo universo de modalidades do acompanhamento administrativo.
CREATE OR REPLACE FUNCTION public.ve_buscar_referencia(p_busca text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE busca text := upper(trim(p_busca));
BEGIN
  IF public.ve_e_gestor() IS NOT TRUE THEN RAISE EXCEPTION 'Consulta nao autorizada'; END IF;
  IF busca IS NULL OR busca !~ '^(AV-)?[0-9]{1,24}$' THEN RAISE EXCEPTION 'Referencia invalida'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object(
    'pedido',busca,'chave',p.id,'avulsa',p.avulsa,'cliente',p.cliente,'empresa',p.empresa,
    'modalidade',public.ve_modalidade(p.frete_escolhido,p.categoria_frete),'status_erp',p.status_interno,
    'tipo',a.tipo,'informacoes',a.informacoes,'agendada_em',a.agendada_em,'solicitante_login',u.email,
    'entregador_id',r.entregador,'entregador',r.entregador_nome,'assumida_em',r.assumida_em,
    'tipo_conclusao',r.tipo_conclusao,'concluida_em',r.concluida_em,'prevista_em',r.prevista_em,
    'recebedor',r.recebedor,'observacao',r.observacao,'foto',r.foto,
    'tentativas',(SELECT jsonb_agg(t ORDER BY t.registrada_em DESC) FROM
       (SELECT registrada_em,motivo,observacao FROM public.vibe_entregas_tentativas
        WHERE proposta=p.id ORDER BY registrada_em DESC LIMIT 50) t)
  ) ORDER BY p.id),'[]'::jsonb)
  FROM public.ve_itens_entrega p
  LEFT JOIN public.vibe_entregas_registros r ON r.proposta=p.id
  LEFT JOIN public.vibe_entregas_avulsas a ON p.avulsa AND a.id=p.id
  LEFT JOIN auth.users u ON u.id=a.autor
  WHERE public.ve_modalidade(p.frete_escolhido,p.categoria_frete) IS NOT NULL
    AND ((NOT p.avulsa AND p.id_int::text=busca) OR (p.avulsa AND 'AV-'||a.numero=busca)));
END $$;
REVOKE ALL ON FUNCTION public.ve_listar_agendadas(text,integer,text,text), public.ve_admin_otimizacao(uuid),
  public.ve_resumo_dia(), public.ve_buscar_referencia(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ve_listar_agendadas(text,integer,text,text), public.ve_admin_otimizacao(uuid),
  public.ve_resumo_dia(), public.ve_buscar_referencia(text) TO authenticated;
COMMIT;
