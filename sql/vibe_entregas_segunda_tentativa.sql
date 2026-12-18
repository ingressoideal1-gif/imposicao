-- Após vibe_entregas_historico_ordem.sql. Sem conversão de tentativas antigas.
BEGIN;
SET LOCAL lock_timeout='4s';
SET LOCAL statement_timeout='25s';
ALTER TABLE public.vibe_entregas_tentativas
 ADD COLUMN rota_origem uuid,
 ADD COLUMN autor uuid,
 ADD COLUMN canal text CHECK (canal IN ('painel','pwa')),
 ADD COLUMN entregador_nome text,
 ADD COLUMN tentativa integer CHECK (tentativa>0);
CREATE UNIQUE INDEX ve_tentativa_rota ON public.vibe_entregas_tentativas(proposta,rota_origem)
 WHERE rota_origem IS NOT NULL;

-- Só as RPCs autorizadas abaixo consultam os detalhes. O PWA recebe a orientação
-- apenas após a atribuição, nunca na consulta dos pedidos disponíveis.
CREATE FUNCTION public.ve_ultima_devolucao(p_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT jsonb_build_object('numero',t.tentativa+1,'hora',t.registrada_em,'motivo',t.motivo,
   'observacao',t.observacao,'entregador',t.entregador_nome,'operacao',t.operacao)
 FROM public.vibe_entregas_tentativas t WHERE t.proposta=p_id AND t.rota_origem IS NOT NULL
 ORDER BY t.tentativa DESC LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.ve_ultima_devolucao(uuid) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.ve_devolver_fila(p_proposta uuid,p_rota uuid,p_entregador uuid,p_operacao uuid,
 p_motivo text,p_observacao text,p_canal text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
 autor_id uuid:=auth.uid(); rt vibe_entregas_rotas%ROWTYPE; v vibe_entregas_registros%ROWTYPE;
 t vibe_entregas_tentativas%ROWTYPE; p ve_itens_entrega%ROWTYPE; e expedicoes%ROWTYPE;
 numero integer; pendentes boolean; obs text:=regexp_replace(p_observacao,'^[[:space:]]+|[[:space:]]+$','','g');
BEGIN
 IF autor_id IS NULL OR p_canal IS NULL OR p_canal NOT IN ('pwa','painel')
    OR p_entregador IS NULL OR p_proposta IS NULL OR p_rota IS NULL OR p_operacao IS NULL
    OR (p_canal='painel' AND ve_admin_edita() IS NOT TRUE)
    OR (p_canal='pwa' AND (p_entregador<>autor_id OR NOT EXISTS(
      SELECT 1 FROM vibe_entregas_entregadores WHERE usuario=autor_id AND ativo)))
 THEN RAISE EXCEPTION 'Acesso ou identificação da rota inválidos'; END IF;
 IF p_motivo IS NULL OR p_motivo NOT IN ('ausente','endereco','recusa')
    OR coalesce(length(obs),0) NOT BETWEEN 1 AND 500 OR translate(obs,chr(8203)||chr(65279),'') !~ '[^[:space:]]'
 THEN RAISE EXCEPTION 'Informe o motivo e uma observação de até 500 caracteres'; END IF;

 PERFORM pg_advisory_xact_lock(hashtextextended(p_entregador::text,0));
 SELECT * INTO rt FROM vibe_entregas_rotas WHERE id=p_rota AND usuario=p_entregador FOR UPDATE;
 PERFORM ve_travar_item(p_proposta);
 SELECT * INTO STRICT p FROM ve_itens_entrega WHERE id=p_proposta;
 IF NOT EXISTS(SELECT 1 FROM ve_acessos_entrega a WHERE a.usuario=p_entregador AND a.empresa=p.empresa AND a.ativo)
 THEN RAISE EXCEPTION 'Entregador sem acesso à empresa'; END IF;
 -- A repetição precisa funcionar mesmo após encerrar a rota ou reatribuir a OS.
 SELECT * INTO t FROM vibe_entregas_tentativas WHERE operacao=p_operacao;
 IF FOUND THEN
   IF (t.autor,t.canal,t.proposta,t.entregador,t.rota_origem,t.motivo,t.observacao)
      IS DISTINCT FROM (autor_id,p_canal,p_proposta,p_entregador,p_rota,p_motivo,obs)
   THEN RAISE EXCEPTION 'Operação divergente. Atualize a lista'; END IF;
   RETURN jsonb_build_object('confirmada',true,'devolvida',true,'hora',t.registrada_em,'numero',t.tentativa+1);
 END IF;
 IF rt.ativa IS NOT TRUE OR rt.iniciada_em IS NULL OR NOT (p.id=ANY(rt.ordem))
    OR p.status_interno IS DISTINCT FROM 'EM TRANSITO'
    OR ve_modalidade(p.frete_escolhido,p.categoria_frete) IS DISTINCT FROM 'motoboy'
    OR EXISTS(SELECT 1 FROM vibe_entregas_avulsas WHERE id=p.id AND tipo='coleta')
    OR ve_pwa_conferir(rt.id) IS NOT FALSE
 THEN RAISE EXCEPTION 'Confira o pedido e a rota com a expedição. Atualize a lista'; END IF;
 SELECT * INTO e FROM expedicoes WHERE id_int=p.id_int FOR UPDATE;
 SELECT * INTO STRICT v FROM vibe_entregas_registros WHERE proposta=p.id FOR UPDATE;
 IF v.entregador IS DISTINCT FROM p_entregador OR v.concluida_em IS NOT NULL
    OR e.data_entrega IS NOT NULL OR (v.expedicao IS NOT NULL AND v.expedicao IS DISTINCT FROM e.id)
    OR (SELECT count(*) FROM expedicoes WHERE id_int=p.id_int)>1
 THEN RAISE EXCEPTION 'Atribuição ou baixa alterada. Atualize a lista'; END IF;

 SELECT coalesce(max(tentativa),0)+1 INTO numero FROM vibe_entregas_tentativas WHERE proposta=p.id AND rota_origem IS NOT NULL;
 INSERT INTO vibe_entregas_tentativas(operacao,proposta,entregador,motivo,observacao,autor,canal,rota_origem,entregador_nome,tentativa)
 VALUES(p_operacao,p.id,v.entregador,p_motivo,obs,autor_id,p_canal,rt.id,v.entregador_nome,numero) RETURNING * INTO STRICT t;
 UPDATE vibe_entregas_registros SET entregador=NULL,entregador_nome=NULL,assumida_em=NULL,prevista_em=NULL,operacao=NULL
 WHERE proposta=p.id AND entregador=p_entregador AND concluida_em IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Retirada não persistida'; END IF;
 UPDATE ve_itens_entrega SET status_interno='EXPEDICAO' WHERE id=p.id AND status_interno='EM TRANSITO';
 IF NOT FOUND THEN RAISE EXCEPTION 'Retorno não persistido'; END IF;
 UPDATE vibe_entregas_registros SET prevista_em=NULL
 WHERE proposta=ANY(rt.ordem) AND proposta<>p.id AND entregador=rt.usuario AND concluida_em IS NULL;
 pendentes:=FOUND;
 UPDATE vibe_entregas_rotas SET pedidos=array_remove(pedidos,p.id),ordem=array_remove(ordem,p.id),
   ativa=pendentes,previsao_revisao=previsao_revisao+1 WHERE id=rt.id AND ativa;
 IF NOT FOUND THEN RAISE EXCEPTION 'Rota não atualizada'; END IF;
 INSERT INTO vibe_entregas_auditoria(autor,acao,alvo) VALUES(autor_id,'pedido_nao_entregue:'||p_canal,p.id);
 RETURN jsonb_build_object('confirmada',true,'devolvida',true,'hora',t.registrada_em,'numero',numero+1);
END $$;
REVOKE ALL ON FUNCTION public.ve_devolver_fila(uuid,uuid,uuid,uuid,text,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ve_devolver_fila(uuid,uuid,uuid,uuid,text,text,text) TO authenticated;

-- Modificações pontuais nas definições instaladas. Uma assinatura ou trecho
-- ausente/ambíguo aborta a transação. CREATE OR REPLACE conserva OID e ACL.
DO $mudancas$
DECLARE f regprocedure; antes text; depois text; trecho text; novo text;
BEGIN
 FOR f,trecho,novo IN SELECT * FROM (VALUES
  ('public.ve_admin_mapa_modalidades(uuid,text)'::regprocedure,
   $a$SELECT p.id,jsonb_build_object($a$,
   $b$SELECT p.id,jsonb_build_object('nova_tentativa',public.ve_ultima_devolucao(p.id),$b$),
  ('public.ve_acompanhar_modalidades(text,text,date,date,integer,text)'::regprocedure,
   $a$'entregador_id',r.entregador,$a$,
   $b$'entregador_id',r.entregador,'nova_tentativa',CASE WHEN r.concluida_em IS NULL THEN public.ve_ultima_devolucao(p.id) END,
      'rota_id',CASE WHEN p.status_interno='EM TRANSITO' THEN (SELECT rt.id FROM vibe_entregas_rotas rt
       WHERE rt.ativa AND rt.usuario=r.entregador AND rt.iniciada_em IS NOT NULL AND p.id=ANY(rt.ordem)
       AND NOT public.ve_pwa_conferir(rt.id)) END,$b$),
  ('public.ve_acompanhar_modalidades(text,text,date,date,integer,text)'::regprocedure,
   $a$'observacao',te.observacao)$a$,
   $b$'observacao',te.observacao,'canal',te.canal,'entregador',te.entregador_nome,'tentativa',te.tentativa)$b$),
  ('public.ve_listar_modalidades(text,integer,text,text)'::regprocedure,
   $a$'estado',CASE WHEN r.concluida_em$a$,
   $b$'nova_tentativa',CASE WHEN r.entregador=auth.uid() AND r.concluida_em IS NULL THEN public.ve_ultima_devolucao(p.id) END,
      'estado',CASE WHEN r.concluida_em$b$),
  ('public.ve_pwa_listar(text,integer,text,text,text)'::regprocedure,
   $a$AND ex.data_entrega IS NULL AND r.entregador IS NULL$a$,
   $b$AND public.ve_ultima_devolucao(p.id) IS NULL AND ex.data_entrega IS NULL AND r.entregador IS NULL$b$),
  ('public.ve_assumir(uuid)'::regprocedure,
   $a$IF r.entregador=motorista AND p.id=ANY(rota.ordem)$a$,
   $b$IF r.entregador IS NULL AND public.ve_ultima_devolucao(p.id) IS NOT NULL THEN
    RAISE EXCEPTION 'A nova tentativa deve ser atribuída pela expedição';
  END IF;
  IF r.entregador=motorista AND p.id=ANY(rota.ordem)$b$),
  ('public.ve_registrar(uuid,uuid,text,text,text,text,boolean)'::regprocedure,
   $a$IF p_resultado IN ('ausente','endereco','recusa') THEN$a$,
   $b$IF p_resultado IN ('ausente','endereco','recusa') THEN
    IF NOT EXISTS(SELECT 1 FROM public.vibe_entregas_avulsas WHERE id=p.id AND tipo='coleta') THEN
      RAISE EXCEPTION 'Atualize o Vibe Entregas para registrar uma devolução';
    END IF;$b$),
  ('public.ve_admin_pedidos_rota_modalidades(uuid,text,integer,text)'::regprocedure,
   $a$AND (r.entregador IS NULL OR (r.entregador=p_usuario$a$,
   $b$AND ((r.entregador IS NULL AND public.ve_ultima_devolucao(p.id) IS NULL) OR (r.entregador=p_usuario$b$),
  ('public.ve_admin_salvar_rota(uuid,uuid,uuid[],uuid,boolean)'::regprocedure,
   $a$IF registro.proposta IS NULL THEN INSERT$a$,
   $b$IF registro.entregador IS NULL AND public.ve_ultima_devolucao(p.id) IS NOT NULL THEN
     RAISE EXCEPTION 'Confirme a nova tentativa pela fila ou em Pedidos';
   END IF;
   IF registro.proposta IS NULL THEN INSERT$b$),
  ('public.ve_admin_atribuir_rota(uuid,uuid,uuid)'::regprocedure,
   $a$IF registro.concluida_em IS NOT NULL THEN$a$,
   $b$IF registro.entregador IS NULL AND public.ve_ultima_devolucao(p.id)->>'operacao' IS NOT NULL
     AND public.ve_ultima_devolucao(p.id)->>'operacao' IS DISTINCT FROM current_setting('ve.confirmacao_volume',true)
  THEN RAISE EXCEPTION 'Confirme a disponibilidade do volume. Atualize a fila'; END IF;
  IF registro.concluida_em IS NOT NULL THEN$b$)
 ) AS ajustes(funcao,origem,destino)
 LOOP
   antes:=pg_get_functiondef(f);
   IF array_length(string_to_array(antes,trecho),1) IS DISTINCT FROM 2 THEN
     RAISE EXCEPTION 'Contrato inesperado em %',f;
   END IF;
   depois:=replace(antes,trecho,novo);
   EXECUTE depois;
 END LOOP;
END $mudancas$;

-- A confirmação corresponde à última tentativa que o operador viu.
CREATE FUNCTION public.ve_admin_reatribuir(p_proposta uuid,p_usuario uuid,p_tentativa uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE salvo jsonb;
BEGIN
 IF ve_admin_edita() IS NOT TRUE OR p_tentativa IS NULL OR
    ve_ultima_devolucao(p_proposta)->>'operacao' IS DISTINCT FROM p_tentativa::text
 THEN RAISE EXCEPTION 'Confira a nova tentativa e atualize a fila'; END IF;
 PERFORM set_config('ve.confirmacao_volume',p_tentativa::text,true);
 salvo:=ve_admin_atribuir_rota(p_proposta,p_usuario,NULL);
 PERFORM set_config('ve.confirmacao_volume','',true);
 RETURN salvo;
END $$;
REVOKE ALL ON FUNCTION public.ve_admin_reatribuir(uuid,uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ve_admin_reatribuir(uuid,uuid,uuid) TO authenticated;
-- Uma solicitação por rota ativa. Nenhuma trilha de deslocamento.
-- Não há leitura direta nem coordenadas em auditoria. A resposta expira em 60 s.
CREATE UNLOGGED TABLE public.vibe_entregas_posicao (
 rota uuid PRIMARY KEY, pedido uuid NOT NULL, solicitante uuid NOT NULL,
 criada timestamptz NOT NULL, expira timestamptz NOT NULL,
 estado text NOT NULL, latitude float8, longitude float8, precisao float8, medida timestamptz
);
ALTER TABLE public.vibe_entregas_posicao ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vibe_entregas_posicao FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.ve_posicao(p_rota uuid,p_acao text,p_pedido uuid DEFAULT NULL,
 p_estado text DEFAULT NULL,p_lat float8 DEFAULT NULL,p_lng float8 DEFAULT NULL,p_precisao float8 DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE r vibe_entregas_rotas%ROWTYPE; s vibe_entregas_posicao%ROWTYPE;
 uid uuid:=auth.uid(); agora timestamptz:=clock_timestamp();
BEGIN
 IF uid IS NULL OR p_acao IS NULL OR p_acao NOT IN ('solicitar','consultar','pendente','responder')
 THEN RAISE EXCEPTION 'Acesso inválido'; END IF;
 -- A sondagem do celular sem solicitação deve ser barata.
 IF p_acao='pendente' AND NOT EXISTS (SELECT 1 FROM vibe_entregas_posicao
     WHERE rota=p_rota AND estado='aguardando' AND expira>agora)
 THEN RETURN '{}'::jsonb; END IF;
 SELECT * INTO r FROM vibe_entregas_rotas WHERE id=p_rota AND ativa AND iniciada_em IS NOT NULL FOR SHARE;
 IF r.id IS NULL OR NOT EXISTS(SELECT 1 FROM vibe_entregas_registros WHERE proposta=ANY(r.ordem)
    AND entregador=r.usuario AND concluida_em IS NULL) OR ve_pwa_conferir(r.id) IS NOT FALSE
 THEN RAISE EXCEPTION 'Rota indisponível para localização'; END IF;
 IF p_acao IN ('solicitar','consultar') THEN
   IF ve_admin_edita() IS NOT TRUE THEN RAISE EXCEPTION 'Acesso da expedição necessário'; END IF;
 ELSIF uid<>r.usuario OR NOT EXISTS(SELECT 1 FROM vibe_entregas_entregadores WHERE usuario=uid AND ativo)
 THEN RAISE EXCEPTION 'Acesso restrito ao celular da rota'; END IF;
 IF p_acao='solicitar' THEN
   INSERT INTO vibe_entregas_posicao AS anterior(rota,pedido,solicitante,criada,expira,estado)
    VALUES(r.id,gen_random_uuid(),uid,agora,agora+interval '60 seconds','aguardando')
    ON CONFLICT(rota) DO UPDATE SET pedido=excluded.pedido,solicitante=uid,criada=agora,expira=excluded.expira,
      estado='aguardando',latitude=NULL,longitude=NULL,precisao=NULL,medida=NULL
    WHERE anterior.expira<=agora OR (anterior.estado<>'aguardando' AND anterior.criada<agora-interval '15 seconds')
    RETURNING * INTO s;
   IF NOT FOUND THEN RAISE EXCEPTION 'Já existe uma consulta recente. Aguarde para tentar novamente'; END IF;
   RETURN jsonb_build_object('pedido',s.pedido,'estado',s.estado);
 END IF;
 SELECT * INTO s FROM vibe_entregas_posicao WHERE rota=r.id AND expira>agora;
 IF p_acao='pendente' THEN
   IF s.estado='aguardando' THEN RETURN jsonb_build_object('pedido',s.pedido); END IF;
   RETURN '{}'::jsonb;
 END IF;
 IF s.pedido IS NULL OR s.pedido IS DISTINCT FROM p_pedido THEN RETURN '{"estado":"expirada"}'::jsonb; END IF;
 IF p_acao='consultar' THEN
   IF s.solicitante<>uid THEN RAISE EXCEPTION 'Solicitação de outro operador'; END IF;
   RETURN jsonb_build_object('estado',s.estado,'lat',s.latitude,'lng',s.longitude,
     'precisao',s.precisao,'hora',s.medida,'expira',s.expira);
 END IF;
 IF p_estado IS NULL OR p_estado NOT IN ('ok','bloqueada','indisponivel','tempo')
    OR (p_estado='ok' AND (p_lat IS NULL OR p_lng IS NULL OR p_precisao IS NULL OR
      p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180 OR p_precisao NOT BETWEEN 0 AND 100000))
 THEN RAISE EXCEPTION 'Posição inválida'; END IF;
 UPDATE vibe_entregas_posicao SET estado=p_estado,medida=agora,expira=agora+interval '60 seconds',
   latitude=CASE WHEN p_estado='ok' THEN p_lat END,longitude=CASE WHEN p_estado='ok' THEN p_lng END,
   precisao=CASE WHEN p_estado='ok' THEN p_precisao END
 WHERE rota=r.id AND pedido=p_pedido AND estado='aguardando' AND expira>clock_timestamp();
 RETURN jsonb_build_object('confirmada',FOUND);
END $$;
REVOKE ALL ON FUNCTION public.ve_posicao(uuid,text,uuid,text,float8,float8,float8) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ve_posicao(uuid,text,uuid,text,float8,float8,float8) TO authenticated;

-- No Vibe o pg_cron está instalado. O PostgreSQL em memória não possui extensões de agenda.
DO $limpeza$
BEGIN
 IF EXISTS (SELECT 1 FROM pg_extension WHERE extname='pg_cron') THEN
   PERFORM cron.schedule('ve-expirar-posicao','* * * * *',
     'UPDATE public.vibe_entregas_posicao SET latitude=NULL,longitude=NULL,precisao=NULL WHERE expira<=now() AND latitude IS NOT NULL');
 END IF;
END $limpeza$;

NOTIFY pgrst,'reload schema';
COMMIT;
