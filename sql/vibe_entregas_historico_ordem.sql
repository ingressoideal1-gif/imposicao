-- Após vibe_entregas_categoria_aereo.sql. A consulta agendada preserva a ordem deste JSON.
-- A 51ª linha indica a próxima página. Desempate idêntico na página e no agregado.
BEGIN;
SET LOCAL lock_timeout='4s';
CREATE OR REPLACE FUNCTION public.ve_acompanhar_modalidades(p_busca text DEFAULT '',p_filtro text DEFAULT 'disponivel',p_de date DEFAULT current_date,p_ate date DEFAULT current_date,p_offset integer DEFAULT 0,p_modalidade text DEFAULT 'motoboy')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE resultado jsonb; inicio timestamptz; fim timestamptz;
BEGIN
 IF p_modalidade IS NULL OR p_modalidade NOT IN ('todas','motoboy','veppo','aereo') THEN RAISE EXCEPTION 'Modalidade invalida'; END IF;
  IF NOT public.ve_e_gestor() THEN RAISE EXCEPTION 'Acesso de gestor nao autorizado'; END IF;
  IF p_busca IS NULL OR length(p_busca)>30 OR p_offset IS NULL OR p_offset<0 OR p_filtro IS NULL OR p_filtro NOT IN ('disponivel','minha','deslocamento','concluida','tentativa') OR p_de IS NULL OR p_ate IS NULL OR p_de>p_ate OR p_ate-p_de>366 THEN RAISE EXCEPTION 'Filtros invalidos'; END IF;
  inicio := p_de::timestamp AT TIME ZONE 'America/Sao_Paulo';
  fim := (p_ate+1)::timestamp AT TIME ZONE 'America/Sao_Paulo';
  SELECT coalesce(jsonb_agg(x.item ORDER BY x.confirmacao DESC NULLS LAST,x.numero,x.chave),'[]'::jsonb) INTO resultado FROM (
    SELECT CASE WHEN p_filtro='concluida' THEN r.concluida_em END AS confirmacao,
           p.id AS chave,p.id_int AS numero,jsonb_build_object('modalidade',ve_modalidade(p.frete_escolhido,p.categoria_frete::text),'avulsa',p.avulsa,'chave',p.id,'empresa',p.empresa,'entregador_id',r.entregador,'pedido',ve_item_rotulo(p.id,p.id_int),'cliente',p.cliente,'status_erp',p.status_interno,
      'entregador',r.entregador_nome,'assumida_em',r.assumida_em,'tipo_conclusao',r.tipo_conclusao,'concluida_em',r.concluida_em,
      'prevista_em',r.prevista_em,'recebedor',r.recebedor,'observacao',r.observacao,'foto',r.foto,
      'tentativas',coalesce((SELECT jsonb_agg(t.item ORDER BY t.momento DESC) FROM (
        SELECT te.registrada_em AS momento,jsonb_build_object('registrada_em',te.registrada_em,'motivo',te.motivo,'observacao',te.observacao) AS item
        FROM vibe_entregas_tentativas te WHERE te.proposta=p.id ORDER BY te.registrada_em DESC LIMIT 50
      ) t),'[]'::jsonb)) AS item
    FROM ve_itens_entrega p LEFT JOIN vibe_entregas_registros r ON r.proposta=p.id
    WHERE public.ve_e_gestor()
      AND (ve_modalidade(p.frete_escolhido,p.categoria_frete::text) IS NOT NULL AND (p_modalidade='todas' OR ve_modalidade(p.frete_escolhido,p.categoria_frete::text)=p_modalidade))
      AND (p_filtro IN ('concluida','tentativa') OR (
        r.concluida_em IS NULL AND (p.status_interno='EXPEDICAO'
          OR (p.status_interno IN ('NOVO','AGUARDANDO','EM PRODUCAO') AND ve_expedicao_hoje(p.id_int))
          OR (p.status_interno='EM TRANSITO' AND EXISTS(SELECT 1 FROM vibe_entregas_rotas rt WHERE rt.usuario=r.entregador AND rt.ativa AND rt.iniciada_em IS NOT NULL AND p.id=ANY(rt.ordem))))
        AND (SELECT count(*) FROM expedicoes ex WHERE ex.id_int=p.id_int)<=1
        AND NOT EXISTS(SELECT 1 FROM expedicoes ex WHERE ex.id_int=p.id_int AND ex.data_entrega IS NOT NULL)))
      AND (p_busca='' OR upper(ve_item_rotulo(p.id,p.id_int)#>>'{}')=upper(p_busca))
      AND (
        (p_filtro='disponivel' AND r.entregador IS NULL AND r.concluida_em IS NULL AND (p.status_interno='EXPEDICAO' OR (p.status_interno IN ('NOVO','AGUARDANDO','EM PRODUCAO') AND ve_expedicao_hoje(p.id_int))) AND (ve_modalidade(p.frete_escolhido,p.categoria_frete::text) IS NOT NULL AND (p_modalidade='todas' OR ve_modalidade(p.frete_escolhido,p.categoria_frete::text)=p_modalidade))
          AND (SELECT count(*) FROM expedicoes ex WHERE ex.id_int=p.id_int)<=1
          AND NOT EXISTS(SELECT 1 FROM expedicoes ex WHERE ex.id_int=p.id_int AND ex.data_entrega IS NOT NULL))
        OR (p_filtro='minha' AND r.entregador IS NOT NULL AND r.concluida_em IS NULL)
        OR (p_filtro='deslocamento' AND r.entregador IS NOT NULL AND r.concluida_em IS NULL AND p.status_interno='EM TRANSITO')
        OR (p_filtro='concluida' AND r.concluida_em>=inicio AND r.concluida_em<fim)
        OR (p_filtro='tentativa' AND EXISTS(SELECT 1 FROM vibe_entregas_tentativas te WHERE te.proposta=p.id AND te.registrada_em>=inicio AND te.registrada_em<fim))
      )
    ORDER BY confirmacao DESC NULLS LAST,p.id_int,p.id LIMIT 51 OFFSET p_offset
  ) x;
  RETURN resultado;
END $$;
COMMIT;
