-- Após vibe_entregas_categoria_aereo.sql. Somente leitura da fila administrativa.
-- Exige OS aberta em propostas_os, mesmo sem prazo. O painel aplica o período.
BEGIN;
SET LOCAL lock_timeout='4s';
CREATE OR REPLACE FUNCTION public.ve_admin_mapa_modalidades(p_apos uuid DEFAULT NULL,p_modalidade text DEFAULT 'motoboy') RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF p_modalidade IS NULL OR p_modalidade NOT IN ('todas','motoboy','veppo','aereo') THEN RAISE EXCEPTION 'Modalidade invalida'; END IF;
 IF NOT ve_e_gestor() THEN RAISE EXCEPTION 'Acesso ADM necessario'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(x.item ORDER BY x.id),'[]'::jsonb) FROM (
  SELECT p.id,jsonb_build_object(
   'empresa',p.empresa,'modalidade',ve_modalidade(p.frete_escolhido,p.categoria_frete::text),'avulsa',p.avulsa,'chave',p.id,'pedido',ve_item_rotulo(p.id,p.id_int),'cliente',p.cliente,'entregador_id',v.entregador,
   'entregador',v.entregador_nome,'status_erp',p.status_interno,'prevista_em',v.prevista_em,
   'endereco',ve_previsao_endereco(p.id),
   'endereco_completo',ve_previsao_endereco(p.id) IS NOT NULL,
   'rota_id',rt.id,'ordem',array_position(rt.ordem,p.id),'retorno',rt.retorno,'iniciada_em',rt.iniciada_em
  ) item FROM ve_itens_entrega p
  LEFT JOIN vibe_entregas_registros v ON v.proposta=p.id
  LEFT JOIN LATERAL (SELECT ex.id_endereco_entrega FROM expedicoes ex WHERE ex.id_int=p.id_int ORDER BY ex.id LIMIT 1) ex ON true
  LEFT JOIN enderecos en ON en.id::text=coalesce(ex.id_endereco_entrega::text,p.id_endereco_ent)
  LEFT JOIN LATERAL (SELECT r.id,r.ordem,r.retorno,r.iniciada_em FROM vibe_entregas_rotas r
    WHERE r.ativa AND r.confirmada_em IS NOT NULL AND r.usuario=v.entregador AND p.id=ANY(r.ordem)
    ORDER BY r.confirmada_em DESC,r.id LIMIT 1) rt ON true
  WHERE (p_apos IS NULL OR p.id>p_apos) AND ((p.status_interno='EXPEDICAO' OR (p.status_interno IN ('NOVO','AGUARDANDO','EM PRODUCAO') AND (
        (v.entregador IS NULL AND EXISTS (SELECT 1 FROM public.propostas_os o WHERE o.id_int=p.id_int))
        OR (v.entregador IS NOT NULL AND ve_expedicao_hoje(p.id_int))
      )))
      OR (p.status_interno='EM TRANSITO' AND v.entregador IS NOT NULL AND rt.iniciada_em IS NOT NULL))
    AND (ve_modalidade(p.frete_escolhido,p.categoria_frete::text) IS NOT NULL AND (p_modalidade='todas' OR ve_modalidade(p.frete_escolhido,p.categoria_frete::text)=p_modalidade)) AND v.concluida_em IS NULL
    AND (SELECT count(*) FROM expedicoes e WHERE e.id_int=p.id_int)<=1
    AND NOT EXISTS(SELECT 1 FROM expedicoes e WHERE e.id_int=p.id_int AND e.data_entrega IS NOT NULL)
  ORDER BY p.id LIMIT 201
 ) x);
END $$;
COMMIT;
