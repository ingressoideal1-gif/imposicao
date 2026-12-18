const assert=require('node:assert/strict');
module.exports=async({db,query,uuid})=>{
  await db.exec('BEGIN');
  const usuario=uuid(91), rota=uuid(851), os=uuid(4);
  const recusar=async(fn,re)=>{
    await db.exec('SAVEPOINT caso');
    await assert.rejects(fn,re);
    await db.exec('ROLLBACK TO SAVEPOINT caso');
  };
  const ler=async()=> (await query('SELECT ve_admin_rotas() dados')).find(r=>r.id===rota);
  const gravar=(id,endereco,rev=null,lat=-30,lng=-51)=>query(
    'SELECT ve_admin_corrigir_ponto($1,$2,$3,$4,$5,$6) dados',[rota,id,endereco,rev,lat,lng]);
  try {
    await db.exec("RESET ROLE; UPDATE propostas SET status_interno='EXPEDICAO' WHERE id_int=1004; SET ROLE authenticated");
    await db.query('SELECT ve_admin_salvar_rota($1,$2,$3,NULL,false)',[rota,usuario,[uuid(1),uuid(2),os]]);
    const antes=await ler(), fixo=antes.paradas[0].endereco;
    await recusar(()=>db.query('SELECT * FROM vibe_entregas_pontos_mapa'),/permission denied/);
    await recusar(()=>gravar(uuid(5),null),/Rota alterada/);
    await recusar(()=>gravar(os,null,null,91),/inválido/);
    await recusar(()=>gravar(os,'Endereço antigo'),/Endereço alterado/);
    const ajuste=await gravar(os,null);
    assert.equal(ajuste.confirmado,true);
    assert.deepEqual((await ler()).pontos_mapa[os],{lat:-30,lng:-51,revisao:ajuste.revisao});
    await recusar(()=>gravar(os,null),/Outro operador/);
    await recusar(()=>gravar(os,null,uuid(888),null,null),/Outro operador/);
    await gravar(uuid(1),fixo);
    const corrigida=await ler();
    assert.deepEqual(corrigida.pontos_mapa[uuid(2)],corrigida.pontos_mapa[uuid(1)]);
    assert.deepEqual(corrigida.paradas,antes.paradas);
    await db.exec("RESET ROLE; UPDATE imposition_user_permissions SET perm_admin_edit=false; SET ROLE authenticated");
    assert.deepEqual((await ler()).pontos_mapa,corrigida.pontos_mapa);
    await recusar(()=>gravar(os,null,ajuste.revisao),/Edição/);
    await db.exec("RESET ROLE; UPDATE imposition_user_permissions SET perm_admin_edit=true; SET ROLE authenticated");
    await gravar(os,null,ajuste.revisao,null,null);
    assert.equal((await ler()).pontos_mapa[os],undefined);
    await gravar(os,null);
    await db.exec("RESET ROLE; INSERT INTO enderecos(id,endereco,numero,cidade,uf) VALUES('"+uuid(852)+"','Rua Teste','42','Cidade','RS'); UPDATE propostas SET id_endereco_ent='"+uuid(852)+"' WHERE id_int=1004; SET ROLE authenticated");
    const mudanca=await ler();
    assert.match(mudanca.paradas.find(p=>p.chave===os).endereco,/Rua Teste/);
    assert.equal(mudanca.pontos_mapa[os],undefined);
    await recusar(()=>gravar(os,null),/Endereço alterado/);
    await db.exec("RESET ROLE; UPDATE vibe_entregas_rotas SET ativa=false; SET ROLE authenticated");
    await recusar(()=>gravar(os,null),/Rota alterada/);
    console.log('PASS: ponto por rota, acesso de consulta, conflito, repasse agrupado, restauração e mudança do endereço.');
  } finally {await db.exec('ROLLBACK');}
};
