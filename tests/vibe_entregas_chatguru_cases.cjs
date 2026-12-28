// Banco em memória. A transação engloba também os contratos de teste.
const assert = require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
module.exports = async ({db,query,uuid}) => {
  await db.exec(`BEGIN; RESET ROLE;
    ALTER TABLE propostas ADD COLUMN id_cliente text, ADD COLUMN id_contato text, ADD COLUMN chatguru_chat_id text;
    CREATE TABLE clientes (id_cliente text PRIMARY KEY,ativo boolean,recebe_whatsapp boolean);
    INSERT INTO clientes VALUES('C',true,true);
    CREATE TABLE contatos (id text,id_cliente text,nome_contato text,whats text);
    CREATE TABLE chatguru_contatos_3478(fonte text, chat_id text, codigo_cliente text, nome_chatguru text,
      whatsapp_remetente text, telefone_normalizado text);
    CREATE TABLE chatguru_contatos_importados(fonte text, chat_id text, telefone_valido boolean,
      ultima_mensagem timestamp,cadastro timestamp,origem_em timestamp);
    INSERT INTO chatguru_contatos_3478 VALUES('teste','a','C','Teste','555195343478','5511000000000');
    INSERT INTO chatguru_contatos_importados VALUES('teste','a',true,now(),now(),now());
    UPDATE propostas SET id_cliente='C',chatguru_chat_id='a',status_interno='EXPEDICAO' WHERE id_int=1004;
  `);
  for(const nome of ['chatguru_aprovacao','chatguru_dialogos','lista_arte_contatos_guru_contato_pedido','vibe_entregas_chatguru','vibe_entregas_chatguru_foto']) {
    const sql=fs.readFileSync(path.join(__dirname,'../sql/'+nome+'.sql'),'utf8');
    await db.exec(sql.replace(/^BEGIN;/m,'').replace(/^COMMIT;/m,''));
  }
  const autor=uuid(91), os=uuid(4), rota=uuid(301), op=uuid(302), chave='a'.repeat(64), destino='c'.repeat(64);
  const dialogo='6b22821c42721fb8a250a4a9';
  const reservarFoto=(rev,proposta=os,operacao=op,usuario=autor)=>query(
    'SELECT ve_pwa_chatguru_foto_reservar($1,$2,$3,$4,$5,$6) dados',[usuario,operacao,proposta,chave,dialogo,rev]);
  const concluirFoto=estado=>query('SELECT ve_pwa_chatguru_foto_finalizar($1,$2) dados',[chave,estado]);
  const chamar=(revisao=null,usuario=autor,proposta=os)=>query(
    'SELECT ve_pwa_chatguru($1,$2,$3,$4,$5,$6,$7) dados',
    [usuario,op,proposta,chave,dialogo,revisao?destino:null,revisao]);
  for(const role of ['authenticated','anon']){
    await db.exec('SAVEPOINT acesso; SET ROLE '+role);
    for (const acao of [()=>reservarFoto(''),()=>concluirFoto('aceita'),()=>db.query('SELECT * FROM vibe_entregas_whatsapp_fotos'),()=>chamar()]) {
      await db.exec('SAVEPOINT negado');
      await assert.rejects(acao,/permission denied/);
      await db.exec('ROLLBACK TO SAVEPOINT negado');
    }
    await db.exec('ROLLBACK TO SAVEPOINT acesso');
  }
  await db.query('SELECT ve_admin_salvar_rota($1,$2,$3,NULL,false)',[rota,autor,[os,uuid(1)]]);
  await db.exec('SET ROLE service_role');
  assert.equal((await chamar()).estado,'indisponivel');
  await db.exec('RESET ROLE');
  await db.query('SELECT ve_admin_iniciar_deslocamento($1,$2)',[rota,{
    [os]:new Date(Date.now()+600000).toISOString(),[uuid(1)]:new Date(Date.now()+900000).toISOString()}]);
  await db.exec('SET ROLE service_role');
  assert.equal((await chamar(null,uuid(92))).estado,'indisponivel');
  assert.equal((await chamar(null,autor,uuid(1))).estado,'indisponivel');
  assert.equal((await chamar()).estado,'indisponivel');
  const foto=autor+'/'+os+'/'+op+'.jpg';
  await db.exec('RESET ROLE');
  await db.query("INSERT INTO storage.objects VALUES('vibe-entregas-comprovantes',$1,$2)",[foto,{size:30,mimetype:'image/jpeg'}]);
  await db.exec('SET ROLE authenticated');
  const lista=await query("SELECT ve_pwa_listar('',0,'minha','todas','todos') dados");
  const item=lista.find(p=>p.chave===os);
  assert.equal(item.modalidade,'motoboy');
  assert.equal(String(item.id),'1004');
  assert.equal(item.avulsa,false);
  await db.query("SELECT ve_registrar($1,$2,'ausente',NULL,NULL,'',false)",[os,uuid(303)]);
  await db.exec('SET ROLE service_role');
  assert.equal((await chamar()).estado,'indisponivel');
  await db.exec('SET ROLE authenticated');
  assert.equal((await query("SELECT ve_registrar($1,$2,'entregue','Teste',$3,'',true) dados",[os,op,foto])).confirmada,true);
  await db.exec('RESET ROLE; UPDATE vibe_entregas_rotas SET ativa=false; SET ROLE service_role');
  assert.equal((await chamar(null,uuid(92))).estado,'indisponivel');
  const operacaoIncorreta=await query('SELECT ve_pwa_chatguru($1,$2,$3,$4,$5) dados',
    [autor,uuid(303),os,chave,dialogo]);
  assert.equal(operacaoIncorreta.estado,'indisponivel');
  const previa=await chamar();
  assert.equal(previa.estado,'novo');
  assert.equal(previa.whatsapp,'5511000000000');
  for(const [mudanca,estado] of [
    ["UPDATE clientes SET recebe_whatsapp=false",'indisponivel'],
    ["UPDATE clientes SET recebe_whatsapp=NULL",'indisponivel'],
    ["UPDATE clientes SET ativo=false",'indisponivel'],
    ["UPDATE vibe_entregas_registros SET tipo_conclusao='repasse' WHERE operacao IS NOT NULL",'indisponivel'],
    ["UPDATE propostas SET chatguru_chat_id=NULL WHERE id_int=1004",'sem_contato'],
    ["UPDATE chatguru_contatos_importados SET telefone_valido=false",'sem_contato'],
    ["UPDATE propostas SET chatguru_chat_id='outro' WHERE id_int=1004",'sem_contato'],
    ["UPDATE chatguru_contatos_3478 SET codigo_cliente='outro'",'sem_contato'],
    ["UPDATE chatguru_contatos_3478 SET telefone_normalizado='5511000000001'",'alterado'],
    ["UPDATE propostas SET status_interno='EM TRANSITO' WHERE id_int=1004",'indisponivel'],
    ["UPDATE vibe_entregas_entregadores SET ativo=false",'indisponivel'],
    ["UPDATE vibe_entregas_acessos SET ativo=false",'indisponivel'],
    ["UPDATE vibe_entregas_registros SET concluida_em=now()-interval '11 minutes' WHERE operacao IS NOT NULL",'indisponivel'],
    ["UPDATE propostas SET frete_escolhido='VEPPO' WHERE id_int=1004",'indisponivel']
  ]) {
    await db.exec('SAVEPOINT caso; RESET ROLE; '+mudanca+'; SET ROLE service_role');
    assert.equal((await chamar(previa.revisao)).estado,estado);
    await db.exec('ROLLBACK TO SAVEPOINT caso');
  }
  await db.exec('RESET ROLE; SAVEPOINT outra');
  await db.query("SELECT imposition_whatsapp_dialogo_reservar($1,$2,'vibe_1',$3,'arte',false)",['b'.repeat(64),destino,autor]);
  await db.exec('SET ROLE service_role');
  assert.equal((await chamar(previa.revisao)).estado,'ocupado');
  await db.exec('ROLLBACK TO SAVEPOINT outra; SET ROLE service_role');
  assert.equal((await chamar(previa.revisao)).estado,'reservado');
  assert.equal((await chamar(previa.revisao)).estado,'preparando');
  assert.equal((await reservarFoto(previa.revisao)).estado,'indisponivel');
  await db.exec('RESET ROLE');
  for(const estado of ['falhou','aguardando','desconhecido']){
    await db.exec('SAVEPOINT finalizar');
    await db.query("SELECT imposition_whatsapp_dialogo_finalizar($1,$2,$3)",[chave,destino,estado]);
    assert.equal((await chamar(previa.revisao)).estado,estado);
    await db.exec('SET ROLE service_role');
    if(estado==='aguardando'){
      for(const args of [[null],[previa.revisao,uuid(5)],[previa.revisao,os,uuid(999)],[previa.revisao,os,op,uuid(92)]]){
        assert.equal((await reservarFoto(...args)).estado,'indisponivel');
      }
      for(const [sql,motivo] of [
        ["UPDATE clientes SET recebe_whatsapp=false",'indisponivel'],
        ["UPDATE chatguru_contatos_3478 SET telefone_normalizado='5511000000001'",'alterado'],
        ["UPDATE vibe_entregas_registros SET foto='outra.jpg' WHERE operacao IS NOT NULL",'indisponivel']
      ]){
        await db.exec('SAVEPOINT alterar; RESET ROLE; '+sql+'; SET ROLE service_role');
        assert.equal((await reservarFoto(previa.revisao)).estado,motivo);
        await db.exec('ROLLBACK TO SAVEPOINT alterar');
      }
      assert.deepEqual(await reservarFoto(previa.revisao),{estado:'reservado',os:'1004'});
      assert.equal((await reservarFoto(previa.revisao)).estado,'existente');
      assert.equal(await concluirFoto('aguardando'),false);
      for(const resultado of ['aceita','recusada','desconhecida','indisponivel']){
        await db.exec('SAVEPOINT resultado');
        assert.equal(await concluirFoto(resultado),true);
        assert.equal(await concluirFoto('aceita'),false);
        assert.equal((await reservarFoto(previa.revisao)).estado,'existente');
        assert.equal((await chamar()).estado,'aguardando');
        await db.exec('ROLLBACK TO SAVEPOINT resultado');
      }
    }else assert.equal((await reservarFoto(previa.revisao)).estado,'indisponivel');
    await db.exec('ROLLBACK TO SAVEPOINT finalizar');
  }
  assert.equal(await query('SELECT count(*)::int dados FROM imposition_whatsapp_artes'),1);
  assert.equal(await query('SELECT status_interno dados FROM propostas WHERE id_int=1004'),'ENTREGUE');
  await db.exec('ROLLBACK');
  console.log('PASS: ChatGuru, baixa confirmada, comprador, concorrência, recusa, foto vinculada e repetição.');
};
