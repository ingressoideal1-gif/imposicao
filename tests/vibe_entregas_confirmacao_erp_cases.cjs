// PostgreSQL em memória. A baixa do ERP não cria comprovante nem ação de entregador.
const assert=require('node:assert/strict');
module.exports=async({db,query,uuid})=>{
  const rota=uuid(604),autor=uuid(91),itens=[uuid(1),uuid(2),uuid(4)];
  await db.exec("BEGIN; RESET ROLE; UPDATE propostas SET status_interno='EXPEDICAO' WHERE id_int=1004; SET ROLE authenticated");
  await db.query("SELECT ve_admin_salvar_rota($1,$2,$3,NULL,false)",[rota,autor,itens]);
  const baixas=()=>query("SELECT count(*)::int dados FROM vibe_entregas_baixas_erp");
  const ativa=()=>query("SELECT ativa dados FROM vibe_entregas_rotas WHERE id=$1",[rota]);
  for(const role of ['anon','authenticated','service_role']){
    await db.exec('SAVEPOINT sem_acesso; SET ROLE '+role);
    await assert.rejects(()=>query('SELECT ve_confirmar_baixa_erp(1001) dados'),/permission denied/);
    await db.exec('ROLLBACK TO SAVEPOINT sem_acesso');
  }
  await db.exec("RESET ROLE; SAVEPOINT conflito");
  await db.exec("INSERT INTO expedicoes(id,id_int) VALUES(8,1001); UPDATE propostas SET status_interno='ENTREGUE' WHERE id_int=1001; UPDATE expedicoes SET data_entrega=now() WHERE id_int=1001");
  assert.equal(await baixas(),0);
  await db.exec("ROLLBACK TO SAVEPOINT conflito; SAVEPOINT repasse; UPDATE vibe_entregas_registros SET tipo_conclusao='repasse',concluida_em=now()-interval '1 hour' WHERE expedicao=1; UPDATE propostas SET status_interno='ENTREGUE' WHERE id_int=1001; UPDATE expedicoes SET data_entrega=now() WHERE id_int=1001");
  assert.equal(await baixas(),0);
  await db.exec("ROLLBACK TO SAVEPOINT repasse; SAVEPOINT foto; UPDATE vibe_entregas_registros SET foto='teste.jpg' WHERE expedicao=1; UPDATE propostas SET status_interno='ENTREGUE' WHERE id_int=1001; UPDATE expedicoes SET data_entrega=now() WHERE id_int=1001");
  assert.equal(await baixas(),0);
  await db.exec("ROLLBACK TO SAVEPOINT foto; UPDATE propostas SET status_interno='ENTREGUE' WHERE id_int=1001");
  assert.equal(await baixas(),0);
  await db.exec("UPDATE expedicoes SET data_entrega=now()-interval '2 minutes' WHERE id_int=1001");
  assert.equal(await baixas(),1);
  assert.equal(await ativa(),true);
  await db.exec("UPDATE expedicoes SET data_entrega=now() WHERE id_int=1002");
  assert.equal(await baixas(),1);
  await db.exec("UPDATE propostas SET status_interno='ENTREGUE' WHERE id_int=1002");
  assert.equal(await baixas(),2);
  assert.equal(await ativa(),true);
  assert.equal(await query("SELECT ve_pwa_conferir($1) dados",[rota]),false);
  const parcial=(await query('SELECT ve_admin_rotas() dados'))[0];
  assert.equal(parcial.paradas.filter(p=>p.entregue && p.tipo_conclusao==='entrega').length,2);
  assert.equal(parcial.paradas.filter(p=>!p.entregue).length,1);
  await db.exec("UPDATE propostas SET status_interno='ENTREGUE' WHERE id_int=1004; INSERT INTO expedicoes(id,id_int,data_entrega) VALUES(4,1004,now())");
  assert.equal(await ativa(),false);
  assert.deepEqual(await query('SELECT ve_admin_rotas() dados'),[]);
  assert.deepEqual(await query('SELECT ve_pwa_rotas() dados'),[]);
  const historico=await query("SELECT ve_buscar_referencia('1001') dados");
  assert.ok(historico[0].concluida_em);
  assert.equal(historico[0].foto,null);
  assert.equal(await baixas(),3);
  assert.equal(await query('SELECT ve_confirmar_baixa_erp(1001) dados'),false);
  assert.equal(await query("SELECT count(*)::int dados FROM vibe_entregas_registros v JOIN expedicoes e ON v.expedicao=e.id WHERE v.entregador=$1 AND v.concluida_em=e.data_entrega AND v.tipo_conclusao='entrega' AND v.operacao IS NULL AND v.recebedor IS NULL AND v.foto IS NULL",[autor]),3);
  assert.equal(await query("SELECT count(*)::int dados FROM vibe_entregas_baixas_erp WHERE rota_encerrada=$1",[rota]),1);
  await db.exec('ROLLBACK');
  console.log('PASS: ERP em ambas as ordens, rota parcial e completa, inserção, conflito, comprovante e repetição.');
};
