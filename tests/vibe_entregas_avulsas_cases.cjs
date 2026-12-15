const assert=require('node:assert/strict');
module.exports=async({db,query,uuid})=>{
 await db.exec('BEGIN');
 const dados={nome:'Local sintético',cep:'90000-000',numero:'10',logradouro:'Rua Teste',complemento:'Sala 2',bairro:'Centro',cidade:'Cidade Teste',uf:'RS'};
 const criar=(id,local=null,d=dados)=>query('SELECT ve_admin_criar_avulsa($1,$2,$3) dados',[id,local,d]);
 const agendamento='2026-12-15T23:10';
 const informacoes='Coletar na portaria.\nPedir o protocolo.';
 const agendar=(id,local=null,endereco=dados,horario=agendamento,tipo='coleta',info=informacoes)=>
  query('SELECT ve_admin_criar_avulsa_agendada($1,$2,$3,$4,$5,$6) dados',[id,local,endereco,horario,tipo,info]);
 const acompanhar=(busca,filtro='disponivel')=>query(
  "SELECT ve_acompanhar_modalidades_agendadas($1,$2,current_date,current_date,0,'todas') dados",[busca,filtro]);
 const excluir=(id,entregador=null)=>
  query('SELECT ve_admin_excluir_avulsa($1,$2) dados',[id,entregador]);
 const primeira=await agendar(uuid(201));
 assert.equal(primeira.confirmado,true);
 assert.deepEqual(await agendar(uuid(201)),primeira);
 assert.equal((await criar(uuid(201))).id,primeira.id);
 // Excecoes esperadas precisam de savepoint dentro desta transacao.
 async function recusa(fn,re){await db.exec('SAVEPOINT falha');await assert.rejects(fn,re);await db.exec('ROLLBACK TO SAVEPOINT falha');}
 await recusa(()=>criar(uuid(1)),/Identificador ja utilizado/);
 await recusa(()=>criar(uuid(201),null,{...dados,numero:'20'}),/Operacao ja utilizada/);
 await recusa(()=>agendar(primeira.id,null,dados,'2026-12-16T23:10'),/Operacao ja utilizada/);
 await recusa(()=>agendar(primeira.id,null,dados,agendamento,'entrega'),/Operacao ja utilizada/);
 await recusa(()=>agendar(primeira.id,null,dados,agendamento,'coleta','Mudança na retirada'),/Operacao ja utilizada/);
 const locais=await query("SELECT ve_admin_buscar_locais('sintético',0) dados");
 assert.equal(locais.length,1);
 assert.equal((await query("SELECT ve_admin_buscar_locais('90000',0) dados")).length,1);
 const outra=await agendar(uuid(202),locais[0].id,null,agendamento,'entrega',null);
 assert.equal(outra.local,primeira.local);
 assert.deepEqual(await agendar(uuid(202),locais[0].id,null,agendamento,'entrega',null),outra);
 const legada=await criar(uuid(203));
 assert.deepEqual(await criar(uuid(203)),legada);
 const coleta=(await acompanhar(`AV-${primeira.numero}`))[0];
 assert.equal(coleta.tipo,'coleta');
 assert.equal(new Date(coleta.agendada_em).toISOString(),'2026-12-16T02:10:00.000Z');
 assert.equal(coleta.informacoes,informacoes);
 assert.equal(coleta.solicitante_login,'autor@example.invalid');
 assert.equal(coleta.prevista_em,null);
 const entrega=(await acompanhar(`AV-${outra.numero}`))[0];
 assert.equal(entrega.tipo,'entrega');
 assert.equal(new Date(entrega.agendada_em).toISOString(),'2026-12-16T02:10:00.000Z');
 assert.equal(entrega.informacoes,null);
 const antiga=(await acompanhar(`AV-${legada.numero}`))[0];
 assert.equal(antiga.tipo,'entrega');
 assert.equal(antiga.agendada_em,null);
 const pedido=(await acompanhar('1001'))[0];
 for(const chave of ['tipo','agendada_em','informacoes','solicitante_login']) assert.equal(Object.hasOwn(pedido,chave),false);
 const disponiveisGestor=await query("SELECT ve_acompanhar_modalidades('','disponivel',current_date,current_date,0,'todas') dados");
 assert.deepEqual((await acompanhar('')).map(p=>p.chave),disponiveisGestor.map(p=>p.chave));
 await recusa(()=>excluir(uuid(1)),/avulsa/i);
 const exclusaoLegada={confirmado:true,id:legada.id};
 assert.deepEqual(await excluir(legada.id),exclusaoLegada);
 assert.deepEqual(await excluir(legada.id),exclusaoLegada);
 assert.deepEqual(await acompanhar(`AV-${legada.numero}`),[]);
 assert.equal((await query("SELECT ve_admin_buscar_locais('',0) dados"))[0].id,legada.local);
 const enderecoInvalido={...dados,nome:'Endereço que não deve ser gravado'};
 for(const horario of [null,'2026-12-15','2026-12-15T23:10Z','2026-02-30T14:00','2026-12-15T24:00']){
  await recusa(()=>agendar(uuid(208),null,enderecoInvalido,horario),/Informe uma data e hora validas/);
 }
 await recusa(()=>agendar(uuid(208),null,enderecoInvalido,agendamento,'retirada'),/Selecione Entrega ou Coleta/);
 await recusa(()=>agendar(uuid(208),null,enderecoInvalido,agendamento,'entrega','x'.repeat(501)),/Ate 500|ate 500/);
 assert.equal((await query("SELECT ve_admin_buscar_locais('',0) dados")).length,1);
 await recusa(()=>criar(uuid(204),null,{...dados,cep:'123'}),/check constraint/);
 const disponivel=(await query("SELECT ve_listar_agendadas('',0,'disponivel','todas') dados")).find(p=>p.chave===primeira.id);
 assert.equal(disponivel.tipo,'coleta');
 assert.equal(disponivel.solicitante_login,null);
 assert.equal(disponivel.informacoes,null);
 const disponiveis=await query("SELECT ve_listar_modalidades('',0,'disponivel','todas') dados");
 assert.ok(disponiveis.some(p=>p.chave===primeira.id&&p.id.startsWith('AV-')&&p.endereco.includes('Sala 2')));
 const mapa=await query("SELECT ve_admin_mapa_modalidades(NULL,'todas') dados");
 assert.ok(mapa.some(p=>p.chave===primeira.id&&p.endereco_completo&&p.pedido.startsWith('AV-')));
 const selecao=await query("SELECT ve_admin_pedidos_rota_modalidades($1,'',0,'todas') dados",[uuid(91)]);
 assert.ok(selecao.some(p=>p.chave===primeira.id));
 for(const itens of [disponiveis,mapa,selecao]) assert.ok(!itens.some(p=>p.chave===legada.id));
 const emRota=await agendar(uuid(209),primeira.local,null);
 await db.query('SELECT ve_admin_salvar_rota($1,$2,$3,NULL,false)',[uuid(205),uuid(91),[uuid(1),primeira.id,emRota.id]]);
 await recusa(()=>excluir(emRota.id),/entregador/i);
 await recusa(()=>excluir(emRota.id,uuid(92)),/entregador/i);
 const previsoes={
  [uuid(1)]:new Date(Date.now()+600000).toISOString(),
  [primeira.id]:new Date(Date.now()+1200000).toISOString(),
  [emRota.id]:new Date(Date.now()+1800000).toISOString()
 };
 const contexto=await query('SELECT ve_previsao_contexto($1,true) dados',[uuid(205)]);
 assert.equal(contexto.paradas.length,3);
 const otimizar=()=>query('SELECT ve_admin_otimizacao($1) dados',[uuid(205)]);
 const plano=await otimizar();
 assert.equal(plano.retorno,false);
 assert.equal(new Date(plano.paradas[1].agendada_em).toISOString(),'2026-12-16T02:10:00.000Z');
 const minhas=await query("SELECT ve_listar_agendadas('',0,'minha','todas') dados");
 const coletaPwa=minhas.find(p=>p.chave===primeira.id);
 assert.equal(coletaPwa.tipo,'coleta');
 assert.equal(coletaPwa.informacoes,informacoes);
 assert.equal(coletaPwa.solicitante_login,'autor@example.invalid');
 const localizar=q=>query('SELECT ve_buscar_referencia($1) dados',[q]);
 assert.equal((await localizar('1005'))[0].chave,uuid(5));
 assert.equal((await localizar('1006'))[0].status_erp,'CANCELADO');
 assert.deepEqual(await localizar('98765'),[]);
 await recusa(()=>localizar('AV-'),/invalida/);
 await db.query('SELECT ve_admin_iniciar_deslocamento($1,$2)',[uuid(205),previsoes]);
 const contextoEmRota=()=>query('SELECT ve_previsao_contexto($1,false) dados',[uuid(205)]);
 const revisaoAntes=(await contextoEmRota()).revisao;
 await db.exec(`RESET ROLE;
  CREATE FUNCTION recusar_auditoria_exclusao() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
   IF NEW.acao='entrega_avulsa_excluida' THEN RAISE EXCEPTION 'falha simulada na auditoria'; END IF;
   RETURN NEW;
  END $$;
  CREATE TRIGGER recusar_auditoria_exclusao BEFORE INSERT ON vibe_entregas_auditoria
   FOR EACH ROW EXECUTE FUNCTION recusar_auditoria_exclusao();
  SET ROLE authenticated;`);
 await recusa(()=>excluir(emRota.id,uuid(91)),/falha simulada na auditoria/);
 const tentativaSemConfirmacao=(await acompanhar(`AV-${emRota.numero}`,'deslocamento'))[0];
 assert.equal(tentativaSemConfirmacao?.entregador_id,uuid(91));
 const rotaPreservada=(await query('SELECT ve_rotas_status() dados')).find(rota=>rota.id===uuid(205));
 assert.deepEqual(rotaPreservada?.paradas.map(parada=>parada.chave),[uuid(1),primeira.id,emRota.id]);
 assert.equal((await contextoEmRota()).revisao,revisaoAntes);
 await db.exec('RESET ROLE; DROP TRIGGER recusar_auditoria_exclusao ON vibe_entregas_auditoria; SET ROLE authenticated');
 const exclusaoEmRota={confirmado:true,id:emRota.id};
 assert.deepEqual(await excluir(emRota.id,uuid(91)),exclusaoEmRota);
 assert.deepEqual(await excluir(emRota.id,uuid(91)),exclusaoEmRota);
 assert.deepEqual(await acompanhar(`AV-${emRota.numero}`,'deslocamento'),[]);
 const rotaPendente=(await query('SELECT ve_rotas_status() dados')).find(rota=>rota.id===uuid(205));
 assert.equal(rotaPendente.previsao_pendente,true);
 assert.equal((await contextoEmRota()).revisao,revisaoAntes+1);
 const op=uuid(206),foto=`${uuid(91)}/${primeira.id}/${op}.jpg`;
 await db.query(`INSERT INTO storage.objects VALUES('vibe-entregas-comprovantes',$1,'{"size":100,"mimetype":"image/jpeg"}')`,[foto]);
 const confirmar=()=>query("SELECT ve_registrar($1,$2,'entregue','Recebedor',$3,'',true) dados",[primeira.id,op,foto]);
 assert.equal((await confirmar()).confirmada,true);
 assert.equal((await confirmar()).confirmada,true);
 assert.equal((await localizar('AV-'+primeira.numero))[0].tipo,'coleta');
 assert.equal((await localizar('AV-'+emRota.numero))[0].status_erp,'CANCELADO');
 assert.ok((await query('SELECT ve_resumo_dia() dados')).concluidas>=1);
 await recusa(()=>excluir(primeira.id,uuid(91)),/conclu[ií]da/i);
 await db.exec('RESET ROLE');
 const concluida=(await db.query('SELECT status,tipo,agendada_em,informacoes FROM vibe_entregas_avulsas WHERE id=$1',[primeira.id])).rows[0];
 assert.equal(concluida.status,'ENTREGUE');
 assert.equal(concluida.tipo,'coleta');
 assert.equal(new Date(concluida.agendada_em).toISOString(),'2026-12-16T02:10:00.000Z');
 assert.equal(concluida.informacoes,informacoes);
 assert.equal((await db.query('SELECT count(*)::int n FROM vibe_entregas_avulsas WHERE id=$1',[uuid(208)])).rows[0].n,0);
 assert.equal((await db.query("SELECT count(*)::int n FROM vibe_entregas_auditoria WHERE acao='entrega_avulsa_criada' AND alvo=$1",[primeira.id])).rows[0].n,1);
 assert.equal((await db.query('SELECT count(*)::int n FROM propostas')).rows[0].n,7);
 assert.equal((await db.query("SELECT status_interno FROM propostas WHERE id=$1",[uuid(1)])).rows[0].status_interno,'EM TRANSITO');
 const registro=(await db.query('SELECT pedido_erp,entrega_avulsa FROM vibe_entregas_registros WHERE proposta=$1',[primeira.id])).rows[0];
 assert.equal(registro.pedido_erp,null);assert.equal(registro.entrega_avulsa,primeira.id);
 const canceladas=(await db.query('SELECT id,status,local_id FROM vibe_entregas_avulsas WHERE id=ANY($1) ORDER BY id',[[legada.id,emRota.id]])).rows;
 assert.deepEqual(canceladas,[legada,emRota].map(({id,local})=>({id,status:'CANCELADO',local_id:local})));
 const rotaDepois=(await db.query('SELECT ativa,ordem FROM vibe_entregas_rotas WHERE id=$1',[uuid(205)])).rows[0];
 assert.deepEqual(rotaDepois,{ativa:true,ordem:[uuid(1),primeira.id]});
 const registroCancelado=(await db.query('SELECT entregador,prevista_em FROM vibe_entregas_registros WHERE proposta=$1',[emRota.id])).rows[0];
 assert.deepEqual(registroCancelado,{entregador:null,prevista_em:null});
 const auditoriaExclusao=(await db.query(
  "SELECT alvo,autor FROM vibe_entregas_auditoria WHERE acao='entrega_avulsa_excluida' ORDER BY alvo")).rows;
 assert.deepEqual(auditoriaExclusao,[legada,emRota].map(({id})=>({alvo:id,autor:uuid(91)})));
 await db.exec('CREATE TABLE perfis(id uuid PRIMARY KEY,slug text,ativo boolean); CREATE TABLE usuarios(user_id uuid,id_perfil uuid)');
 await db.exec(require('node:fs').readFileSync(require('node:path').join(__dirname,'../sql/vibe_entregas_perfis.sql'),'utf8').replace('BEGIN;','').replace('COMMIT;',''));
 for(const [role,id] of [['financeiro',210],['expedidor',211]]){
  await db.exec(`UPDATE imposition_user_permissions SET role='${role}' WHERE user_id='${uuid(91)}'; SET ROLE authenticated`);
  assert.equal((await agendar(uuid(id),primeira.local,null)).confirmado,true);
  await db.exec('RESET ROLE');
 }
 await db.exec(`INSERT INTO imposition_user_permissions VALUES('${uuid(92)}','atendimento',false,false);
   SELECT set_config('request.jwt.claim.sub','${uuid(92)}',false); SET ROLE authenticated`);
 await recusa(otimizar,/Edicao/);
 await recusa(()=>query("SELECT ve_listar_agendadas('',0,'minha','todas') dados"),/autorizado/);
 await recusa(()=>criar(uuid(212)),/Edicao de entregas/);
 await recusa(()=>agendar(uuid(212)),/Edicao de entregas/);
 await recusa(()=>excluir(outra.id),/edi[cç][aã]o|acesso/i);
 const consultaAtendimento=(await acompanhar(`AV-${outra.numero}`))[0];
 assert.equal(consultaAtendimento.tipo,'entrega');
 assert.equal(consultaAtendimento.solicitante_login,'autor@example.invalid');
 await db.exec('RESET ROLE');
 await db.exec(`UPDATE imposition_user_permissions SET role='operador',perm_admin_view=false,perm_admin_edit=false WHERE user_id='${uuid(91)}';
   SELECT set_config('request.jwt.claim.sub','${uuid(91)}',false); SET ROLE authenticated`);
 await recusa(()=>criar(uuid(207)),/Edicao de entregas/);
 await recusa(()=>agendar(uuid(207)),/Edicao de entregas/);
 await recusa(()=>excluir(outra.id),/edi[cç][aã]o|acesso/i);
 await recusa(()=>acompanhar(''),/Acesso.*gestor/);
 await recusa(()=>db.query('SELECT * FROM vibe_entregas_avulsas'),/permission denied/);
 await db.exec('RESET ROLE; SET ROLE anon');
 await recusa(()=>agendar(uuid(207)),/permission denied/);
 await recusa(()=>excluir(outra.id),/permission denied/);
 await recusa(()=>acompanhar(''),/permission denied/);
 await db.exec('ROLLBACK');
 console.log('PASS: avulsas/locais reutilizados, agendamento, coleta, informacoes, solicitante, idempotencia, exclusao auditada, validacao, mapa, rota mista, previsoes, foto, conclusao isolada do ERP e permissoes.');
};
