-- Após vibe_entregas_segunda_tentativa.sql. Apenas a visualização administrativa.
BEGIN;
SET LOCAL lock_timeout='4s';
SET LOCAL statement_timeout='25s';

CREATE TABLE public.vibe_entregas_pontos_mapa (
 rota uuid NOT NULL REFERENCES public.vibe_entregas_rotas(id),
 destino text NOT NULL,
 endereco_hash bytea NOT NULL,
 latitude double precision CHECK (latitude BETWEEN -90 AND 90),
 longitude double precision CHECK (longitude BETWEEN -180 AND 180),
 revisao uuid NOT NULL DEFAULT gen_random_uuid(),
 autor uuid NOT NULL,
 alterado_em timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(rota,destino),
 CHECK ((latitude IS NULL)=(longitude IS NULL))
);
ALTER TABLE public.vibe_entregas_pontos_mapa ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vibe_entregas_pontos_mapa FROM PUBLIC,anon,authenticated;

-- Veppo e Aéreo têm um único destino fixo por modalidade na rota.
-- Nos demais itens a correção pertence à OS/AV, mesmo se o endereço coincidir.
CREATE OR REPLACE FUNCTION public.ve_admin_rotas() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF public.ve_e_gestor() IS NOT TRUE THEN RAISE EXCEPTION 'Acesso ADM necessario'; END IF;
 RETURN (
   SELECT coalesce(jsonb_agg(j.item || jsonb_build_object('usuario',r.usuario,'pontos_mapa',
      coalesce((
        SELECT jsonb_object_agg(p->>'chave',jsonb_build_object('lat',m.latitude,'lng',m.longitude,'revisao',m.revisao))
        FROM jsonb_array_elements(nullif(j.item->'paradas','null'::jsonb)) p
        JOIN public.vibe_entregas_pontos_mapa m ON m.rota=r.id
         AND m.destino=CASE WHEN p->>'modalidade' IN ('veppo','aereo') THEN p->>'modalidade' ELSE p->>'chave' END
         AND m.endereco_hash=sha256(convert_to(coalesce(p->>'endereco',''),'UTF8'))
         AND m.latitude IS NOT NULL
      ),'{}'::jsonb)) ORDER BY j.ord),'[]'::jsonb)
   FROM jsonb_array_elements(public.ve_rotas_status()) WITH ORDINALITY j(item,ord)
   JOIN public.vibe_entregas_rotas r ON r.id=(j.item->>'id')::uuid
 );
END $$;

CREATE FUNCTION public.ve_admin_corrigir_ponto(p_rota uuid,p_proposta uuid,p_endereco text,
 p_revisao uuid,p_lat double precision,p_lng double precision)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
 rt vibe_entregas_rotas%ROWTYPE; atual vibe_entregas_pontos_mapa%ROWTYPE;
 destino_item text; endereco_atual text; assinatura bytea; nova uuid:=gen_random_uuid();
BEGIN
 IF auth.uid() IS NULL OR ve_admin_edita() IS NOT TRUE THEN RAISE EXCEPTION 'Edição da expedição necessária'; END IF;
 IF (p_lat IS NULL)<>(p_lng IS NULL) OR p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180
    OR (p_lat IS NULL AND p_revisao IS NULL) THEN RAISE EXCEPTION 'Ponto inválido'; END IF;
 SELECT * INTO rt FROM vibe_entregas_rotas WHERE id=p_rota AND ativa FOR UPDATE;
 IF rt.id IS NULL OR p_proposta IS NULL OR (p_proposta=ANY(rt.ordem)) IS NOT TRUE
    OR ve_pwa_conferir(rt.id) IS NOT FALSE
    OR NOT EXISTS(SELECT 1 FROM vibe_entregas_registros v WHERE v.proposta=ANY(rt.ordem)
       AND v.entregador=rt.usuario AND v.concluida_em IS NULL)
 THEN RAISE EXCEPTION 'Rota alterada ou em conferência. Atualize a operação'; END IF;
 SELECT CASE WHEN m IN ('veppo','aereo') THEN m ELSE p_proposta::text END, ve_previsao_endereco(p_proposta)
 INTO STRICT destino_item,endereco_atual
 FROM (SELECT ve_modalidade(frete_escolhido,categoria_frete) m FROM ve_itens_entrega WHERE id=p_proposta) item;
 IF endereco_atual IS DISTINCT FROM p_endereco THEN RAISE EXCEPTION 'Endereço alterado. Atualize a operação'; END IF;
 assinatura:=sha256(convert_to(coalesce(endereco_atual,''),'UTF8'));
 SELECT * INTO atual FROM vibe_entregas_pontos_mapa WHERE rota=p_rota AND destino=destino_item FOR UPDATE;
 IF (CASE WHEN atual.endereco_hash=assinatura AND atual.latitude IS NOT NULL THEN atual.revisao END)
      IS DISTINCT FROM p_revisao THEN RAISE EXCEPTION 'Outro operador alterou o ponto. Atualize a operação'; END IF;

 -- Par nulo com revisão confirmada volta ao endereço automático sem excluir a auditoria.
 INSERT INTO vibe_entregas_pontos_mapa(rota,destino,endereco_hash,latitude,longitude,revisao,autor)
 VALUES(p_rota,destino_item,assinatura,p_lat,p_lng,nova,auth.uid())
 ON CONFLICT(rota,destino) DO UPDATE SET endereco_hash=excluded.endereco_hash,
   latitude=excluded.latitude,longitude=excluded.longitude,revisao=excluded.revisao,
   autor=excluded.autor,alterado_em=clock_timestamp();
 INSERT INTO vibe_entregas_auditoria(autor,acao,alvo)
 VALUES(auth.uid(),CASE WHEN p_lat IS NULL THEN 'mapa_automatico:' ELSE 'mapa_manual:' END || p_rota::text,p_proposta);
 RETURN jsonb_build_object('confirmado',true,'revisao',nova,'manual',p_lat IS NOT NULL);
END $$;
REVOKE ALL ON FUNCTION public.ve_admin_corrigir_ponto(uuid,uuid,text,uuid,double precision,double precision) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ve_admin_corrigir_ponto(uuid,uuid,text,uuid,double precision,double precision) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
