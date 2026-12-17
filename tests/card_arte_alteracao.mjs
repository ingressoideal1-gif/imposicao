// Banco em memoria: node tests/card_arte_alteracao.mjs <PGlite dist/index.js>
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { pathToFileURL } from 'node:url';
const frontendOnly = process.argv[2] === '--frontend';
const { PGlite } = frontendOnly ? {} : await import(pathToFileURL(process.argv[2]).href);
const db = frontendOnly ? null : new PGlite();
const src = fs.readFileSync(new URL('../frontend/script.js', import.meta.url), 'utf8');
const ctx = { state: {} };
vm.createContext(ctx);
for (const name of ['SINAIS_SAIU_DA_ARTE','SINAIS_CANCELADO','ARTE_REPROVADOS','ARTE_APROVADOS','ARTE_EM_APROVACAO','ARTE_COM_O_DESIGNER']) {
  vm.runInContext(src.match(new RegExp('const '+name+' = \\[[^;]+;'))[0], ctx);
}
vm.runInContext(src.match(/const STATUS_CORRIGIR_ARTE = [^;]+;/)[0], ctx);
for (const name of ['normalizarStatusImpressao','pedidoSaiuDaArte','pedidoCancelado','modeloEmCorrecaoDeArte','classificarPedidoNaArte']) {
  const start = src.indexOf('function '+name+'(');
  assert.ok(start >= 0, name);
  vm.runInContext(src.slice(start, src.indexOf('\n}', start)+2), ctx);
}
const cases = [
  ['sem modelos','Enviar Arte','Enviar Arte',false,'NOVO',null,[],'fila'],
  ['cinco de seis','Enviar Arte','Enviar Arte',false,'NOVO',null,['PRONTO','PRONTO','PRONTO','PENDENTE','PRONTO','PRONTO'],'fila'],
  ['pendência após abertura','Em Aprovação','Enviar Arte',true,'NOVO',null,['AGUARDANDO_CLIENTE','PENDENTE'],'fila'],
  ['parcial com pendência','Enviar Arte','Enviar Arte',false,'NOVO',null,['APROVADA','PENDENTE'],'fila'],
  ['parcial sem pendência','Enviar Arte','Enviar Arte',true,'NOVO',null,['APROVADA','AGUARDANDO_CLIENTE'],'aprovacao'],
  ['pedido 24537','Em Alteração','Enviar Arte',false,'NOVO',null,Array(24).fill('REPROVADA_CLIENTE'),'fila'],
  ['link aberto','Em Alteração','Enviar Arte',true,'NOVO',null,['REPROVADA_CLIENTE'],'fila'],
  ['aprovacao antiga','APROVADO','APROVADO',true,'NOVO','APROVADO',['REPROVADA_CLIENTE'],'fila'],
  ['parcial com correcao','Em Alteração','Enviar Arte',false,'NOVO',null,['APROVADA_CLIENTE','REPROVADA_CLIENTE'],'fila'],
  ['pronta','Enviar Arte','Enviar Arte',false,'NOVO',null,['PRONTO'],'aprovacao'],
  ['aguarda cliente','Em Aprovação','Enviar Arte',true,'NOVO',null,['PRONTO'],'aprovacao'],
  ['aprovadas superam global antigo','Em Alteração','Enviar Arte',false,'NOVO','APROVADO',['APROVADA_CLIENTE'],'aprovados'],
  ['cancelado','Em Alteração','Enviar Arte',false,'CANCELADO',null,['REPROVADA_CLIENTE'],'concluidos'],
  ['producao','Em Alteração','Enviar Arte',false,'EM PRODUCAO',null,['REPROVADA_CLIENTE'],'concluidos'],
];
try {
  if (db) {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE TABLE pedidos_modelos (id_int bigint, status_arte text);
      CREATE TABLE pedidos_links_cliente (id uuid DEFAULT gen_random_uuid(), os_id text,
        numero_pedido text, token text, ativo boolean, arte_pronta_em timestamptz, cliente_abriu_em timestamptz);
      INSERT INTO pedidos_links_cliente(os_id,numero_pedido,token,ativo,arte_pronta_em)
        VALUES ('vibe_11','11','abc123',true,'2026-01-01Z');
      INSERT INTO pedidos_modelos SELECT 11, CASE WHEN n=4 THEN 'PENDENTE' ELSE 'AGUARDANDO_CLIENTE' END
        FROM generate_series(1,6) n;
      GRANT SELECT,UPDATE ON pedidos_links_cliente TO authenticated,service_role;
      GRANT SELECT ON pedidos_modelos TO service_role;
    `);
    await db.exec(fs.readFileSync(new URL('../sql/arte_link_envio.sql', import.meta.url),'utf8'));
    const value = async sql => Object.values((await db.query(sql)).rows[0])[0];
    const envio = (registrar=true) => value("SELECT imposition_arte_link_envio('vibe_11',11,'abc123','2026-01-01Z',"+registrar+")");
    const marca = () => value('SELECT arte_enviada_em::text FROM pedidos_links_cliente');
    await db.exec('SET ROLE authenticated');
    await assert.rejects(envio(), /permission denied/);
    await assert.rejects(db.exec('UPDATE pedidos_links_cliente SET arte_enviada_em=now()'),/Somente o serviço/);
    await db.exec('SET ROLE service_role');
    assert.equal(await envio(false),false);
    assert.equal(await envio(),false);
    await db.exec("RESET ROLE; UPDATE pedidos_modelos SET status_arte='PRONTO' WHERE status_arte='PENDENTE'; SET ROLE service_role");
    assert.equal(await envio(false),true);
    assert.equal(await marca(),null);
    assert.equal(await envio(),true);
    const primeiro = await marca();
    assert.ok(primeiro);
    await db.exec('UPDATE pedidos_links_cliente SET cliente_abriu_em=now()');
    assert.equal(await envio(),true);
    assert.equal(await marca(),primeiro);
    assert.equal(await value('SELECT cliente_abriu_em IS NOT NULL FROM pedidos_links_cliente'),true);
    await db.exec("SET ROLE authenticated; UPDATE pedidos_links_cliente SET arte_pronta_em='2026-01-02Z',cliente_abriu_em=null; SET ROLE service_role");
    assert.equal(await marca(),null);
    assert.equal(await envio(),false,'aceite atrasado não vale para a nova versão');
    assert.equal(await marca(),null);
    await db.exec('RESET ROLE');
  }
  const os = {id:'test', numero:11, status:'Enviar Arte'};
  const link = {arte_pronta_em:'2026-01-01', cliente_abriu_em:null};
  ctx.state = { todasArtes:[{id_int:11,status:'Enviar Arte'}], modelosGlobais:{11:[{status_arte:'AGUARDANDO_CLIENTE'}]}, linksClienteData:{test:link} };
  const etapa = () => ctx.classificarPedidoNaArte(os).statusCalculado;
  assert.equal(etapa(),'Enviar Arte');
  link.arte_enviada_em='2026-01-02';
  assert.equal(etapa(),'Arte Enviada');
  link.cliente_abriu_em='2026-01-03';
  assert.equal(etapa(),'Em Aprovação');
  link.arte_enviada_em=null;
  assert.equal(etapa(),'Em Aprovação','abertura após envio manual');
  const badge = vm.runInNewContext('('+src.slice(src.indexOf('function getStatusBadge('),src.indexOf('\n}',src.indexOf('function getStatusBadge('))+2)+')');
  assert.match(badge('Arte Enviada'),/color:#3b82f6.*Arte Enviada/);
  const portal=fs.readFileSync(new URL('../frontend/cliente.js',import.meta.url),'utf8');
  const inicio=portal.indexOf('function armarMarcaDeQueOClienteOlhou(');
  for (const interno of [true,false]) {
    let chamadas=0;
    const eventos=[];
    vm.runInNewContext('let _marcaDeVistoJaEnviada=false;'+portal.slice(inicio,portal.indexOf('\n}',inicio)+2)+';armarMarcaDeQueOClienteOlhou()',{
      window:{name:interno?'cliente-ideal':'',addEventListener:(nome,f)=>eventos.push(f)},
      supabaseClient:{rpc:async()=>{chamadas++;}}, clienteState:{numero:11,token:'abc123'}
    });
    assert.equal(chamadas,0);
    for (const gesto of eventos) await gesto();
    assert.equal(chamadas,interno?0:1);
  }
  for (const [name,global,status,opened,internal,delivery,arts,expected] of cases) {
    const models = arts.map(status_arte=>({status_arte}));
    ctx.state = {todasArtes:[{id_int:24537,status:global,entrega_dados:delivery}],modelosGlobais:{24537:models},osItens:{},linksClienteData:{test:{cliente_abriu_em:opened?'2026-11-05':null}}};
    assert.equal(ctx.classificarPedidoNaArte({id:'test',numero:24537,status,status_interno:internal}).fila,expected,'frontend: '+name);
    if (db) {
      const result = await db.query('SELECT public.imposition_card_arte_calcular($1,$2,$3,$4,$5,$6::jsonb) card',[global,delivery,status,internal,opened,JSON.stringify(models)]);
      assert.equal(result.rows[0].card,expected,'SQL: '+name);
    }
  }
  console.log(`${cases.length*(db ? 2 : 1)} verificacoes passaram (${db ? 'frontend e SQL' : 'frontend'}).`);
} finally { if (db) await db.close(); }
