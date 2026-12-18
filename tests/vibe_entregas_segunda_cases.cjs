const assert=require('node:assert/strict');
module.exports=async({db,query,uuid})=>{
  await db.exec('BEGIN');
  const os=uuid(4), motorista=uuid(91), rota=uuid(701), op=uuid(702);
  const recusar=async(fn,re)=>{
    await db.exec('SAVEPOINT invalidar');
    await assert.rejects(fn,re);
    await db.exec('ROLLBACK TO SAVEPOINT invalidar');
  };
  const iniciar=async(id,ids)=>db.query('SELECT ve_admin_iniciar_deslocamento($1,$2)',
    [id,Object.fromEntries(ids.map((x,i)=>[x,new Date(Date.now()+600000*(i+1)).toISOString()]))]);
  const devolver=(id=rota,operacao=op,obs='Portaria fechada',canal='pwa',pedido=os)=>
    query("SELECT ve_devolver_fila($1,$2,$3,$4,'ausente',$5,$6) dados",[pedido,id,motorista,operacao,obs,canal]);
  const pos=(acao,id=null,lat=0)=>query("SELECT ve_posicao($1,$2,$3,'ok',$4,1,10) dados",[rota,acao,id,lat]);
  try {
    await db.exec("RESET ROLE; UPDATE propostas SET status_interno='EXPEDICAO' WHERE id_int=1004; SET ROLE authenticated");
    const av=await query('SELECT ve_admin_criar_avulsa($1,NULL,$2) dados',[uuid(707),{
      nome:'Teste',cep:'90000-000',numero:'10',logradouro:'Rua Teste',bairro:'Centro',cidade:'Cidade Teste',uf:'RS'}]);
    const itens=[uuid(1),os,av.id];
    await db.query('SELECT ve_admin_salvar_rota($1,$2,$3,NULL,false)',[rota,motorista,itens]);
    await recusar(()=>devolver(),/Confira/);
    await iniciar(rota,itens);
    const gps=await pos('solicitar');
    assert.equal((await pos('pendente')).pedido,gps.pedido);
    await db.exec("SELECT set_config('request.jwt.claim.sub','"+uuid(92)+"',true)");
    await recusar(()=>pos('consultar',gps.pedido),/expedição/);
    await recusar(()=>pos('responder',gps.pedido),/restrito/);
    await recusar(()=>devolver(),/Acesso/);
    await db.exec("SELECT set_config('request.jwt.claim.sub','"+motorista+"',true)");
    await recusar(()=>pos('responder',gps.pedido,95),/inválida/);
    assert.equal((await pos('responder',gps.pedido)).confirmada,true);
    assert.equal((await pos('responder',gps.pedido)).confirmada,false);
    assert.equal((await pos('consultar',gps.pedido)).lat,0);
    await db.exec("RESET ROLE; UPDATE vibe_entregas_posicao SET expira=now()-interval '1 minute'; SET ROLE authenticated");
    assert.equal((await pos('consultar',gps.pedido)).estado,'expirada');
    await recusar(()=>devolver(rota,op,'  '),/observação/);
    await recusar(()=>db.query("SELECT ve_registrar($1,$2,'ausente',NULL,NULL,'',false)",[os,op]),/Atualize/);
    const resposta=await devolver();
    assert.equal(resposta.numero,2);
    assert.deepEqual(await devolver(),resposta);
    await recusar(()=>devolver(rota,uuid(703)),/Confira/);
    const fila=await query("SELECT ve_admin_mapa_modalidades(NULL,'todas') dados");
    const item=fila.find(p=>p.chave===os);
    assert.equal(item.status_erp,'EXPEDICAO');
    assert.equal(item.entregador_id,null);
    assert.equal(item.nova_tentativa.observacao,'Portaria fechada');
    const buscar=f=>query("SELECT ve_pwa_listar('',0,$1,'todas','todos') dados",[f]);
    assert.ok(!(await buscar('disponivel')).some(x=>x.chave===os));
    assert.deepEqual((await query("SELECT ve_pwa_rotas() dados"))[0].paradas.map(p=>p.chave),[uuid(1),av.id]);
    await recusar(()=>db.query("SELECT ve_assumir($1)",[os]),/expedição/);
    await recusar(()=>devolver(rota,uuid(708),'Teste','painel',uuid(1)),/Confira/);
    await devolver(rota,uuid(709),'Teste','painel',av.id);
    await db.exec("RESET ROLE; UPDATE vibe_entregas_registros SET concluida_em=now() WHERE proposta='"+uuid(1)+"'; UPDATE vibe_entregas_rotas SET ativa=false; SET ROLE authenticated");
    await recusar(()=>db.query('SELECT ve_admin_atribuir_rota($1,$2,NULL)',[os,motorista]),/volume/);
    const nova=await query("SELECT ve_admin_reatribuir($1,$2,$3) dados",[os,motorista,op]);
    assert.equal((await buscar('minha')).find(p=>p.chave===os).nova_tentativa.numero,2);
    await iniciar(nova.id,[os]);
    assert.deepEqual(await devolver(),resposta);
    await recusar(()=>devolver(rota,uuid(706)),/Confira/);
    assert.equal((await devolver(nova.id,uuid(704),'Teste','painel')).numero,3);
    assert.equal((await query("SELECT ve_pwa_rotas() dados")).length,0);
    const hist=await query("SELECT ve_acompanhar_modalidades_agendadas('1004','tentativa',current_date-1,current_date+1,0,'todas') dados");
    assert.equal(hist[0].tentativas.length,2);
    assert.equal(hist[0].concluida_em,null);
    console.log('PASS: devolução, avulsa, bloqueios, reatribuição, idempotência e posição pontual.');
  } finally {await db.exec('ROLLBACK');}
};
