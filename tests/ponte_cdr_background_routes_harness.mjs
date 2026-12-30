import assert from 'node:assert/strict';
import { DRIVE, DriveCoordinator, Refusal } from '../supabase/functions/ponte-drive/core.mjs';

const base = 'https://supabase.invalid';
const anon = 'a'.repeat(40);
const operator = 'b'.repeat(40);
// A assinatura do bearer é verificada pelo gateway, fora deste teste da rota.
const gatewayBearer = 'c'.repeat(40);
const jobId = '10000000-0000-4000-8000-000000000001';
const digest = 'a'.repeat(64);
const input = {sha256:digest,size:30_000_000,metadata:{models:[{id:'7',pedido:'123'}],editor:'coreldraw'}};
const expectedProof = {sha256:digest,size:30_000_000};
const expectedIdentity = {order:123,model:7,document:'produto-4-coreldraw',kind:'native'};
const uploadUrl = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=synthetic';
const env = {
  SUPABASE_URL:base, SUPABASE_ANON_KEY:anon, SUPABASE_SERVICE_ROLE_KEY:'synthetic',
  IMPOSITION_BACKUP_WORKER_KEY:'synthetic-worker-secret',
  IMPOSITION_DRIVE_OAUTH: JSON.stringify({
    account:'gdrive@idealingresso.com.br', drive_id:DRIVE, folder_id:'synthetic_folder',
    client_id:'synthetic', client_secret:'synthetic', refresh_token:'synthetic',
  }),
};

let handler, row, uploaded = false, patchCalls = 0, historical = false;
const externalCalls = [];
const driveCalls = [];
DriveCoordinator.prototype.beginCdr = async (identity, proof) => {
  assert.deepEqual(identity, expectedIdentity);
  assert.deepEqual(proof, expectedProof);
  driveCalls.push('begin');
  return {upload_url:uploadUrl};
};
DriveCoordinator.prototype.verifyCdr = async (identity, proof, options) => {
  assert.deepEqual(identity, expectedIdentity);
  assert.deepEqual(proof, expectedProof);
  driveCalls.push('verify');
  if (!uploaded) throw new Refusal('Integridade do arquivo remoto nao confirmada.',409);
  if (historical) {
    assert.deepEqual(options,{promote:false});
    return {...proof,id:'reserva_teste',verified:true,drive_id:DRIVE};
  }
};
globalThis.Deno = {env:{get:name=>env[name]},serve:callback=>{handler=callback;}};
globalThis.fetch = async (input, options) => {
  const url = new URL(input);
  if (url.origin!==base || url.pathname.startsWith('/storage')) {
    externalCalls.push(url.origin);
    assert.fail('A etapa de publicação tentou acessar Google Drive ou Storage.');
  }
  if (url.pathname.endsWith('/rpc/imposition_tracedraw_estado')) {
    if (options.headers.authorization!==`Bearer ${operator}`) return Response.json({}, {status:403});
    return Response.json({});
  }
  if (url.pathname.endsWith('/rpc/imposition_tracedraw_documento_resolver')) {
    assert.equal(options.headers.authorization,'Bearer '+operator);
    return Response.json({documento:'produto-4',escopo:'produto',modelos:[7],exige_v2:true,habilitado:true});
  }
  if (url.pathname.endsWith('/pedidos_modelos')) return Response.json([{id:7,id_produto_proposta_origem:8,modo_pdf:false}]);
  if (url.pathname.endsWith('/produtos_proposta')) return Response.json([{id_produto:4}]);
  if (url.pathname.endsWith('/imposition_tracedraw_backups')) {
    if (options.method==='GET' && url.searchParams.has('select')) {
      const columns=url.searchParams.get('select');
      assert.ok(columns.includes('local:metadata->native_local'));
      const {metadata,...job}=row;
      return Response.json([{...job,editor:metadata.editor,local:metadata.native_local,members:metadata.models}]);
    }
    if (options.method==='GET') return Response.json(row?[row]:[]);
    if (options.method==='POST') {
      row={...JSON.parse(options.body),estado:'staged',publicado_em:null};
      return Response.json([row]);
    }
    if (options.method==='PATCH') {
      assert.equal(url.searchParams.get('id'),`eq.${jobId}`);
      if (historical) {
        assert.equal(url.searchParams.get('estado'),'eq.done');
        assert.equal(url.searchParams.get('recibo->>storage'),'eq.station-local');
        const update=JSON.parse(options.body);
        assert.deepEqual(Object.keys(update),['recibo']);
        assert.deepEqual(update.recibo.recovery.previous,row.recibo);
        row={...row,...update};
        patchCalls++;
        return Response.json([row]);
      }
      assert.equal(url.searchParams.get('estado'),'eq.pending');
      assert.equal(url.searchParams.get('native_ready'),'eq.false');
      assert.equal(url.searchParams.get('publicado_em'),'not.is.null');
      const update = JSON.parse(options.body);
      assert.deepEqual(update,{native_ready:true});
      assert.equal(uploaded,true);
      patchCalls++;
      row={...row,...update};
      return Response.json([row]);
    }
  }
  assert.fail(`Chamada fora do contrato: ${url.pathname}`);
};

await import('../supabase/functions/ponte-drive/index.ts');

const request = (route, jwt, extra = {}, body = input) => new Request(`${base}/functions/v1/ponte-drive/${route}`, {
  method:'POST',
  headers:{authorization:`Bearer ${jwt}`,apikey:anon,'content-type':'application/json',
    'x-order':'123','x-model':'7','x-document':'produto-4-coreldraw','x-kind':'native','x-job-id':jobId,...extra},
  body:JSON.stringify(body),
});

assert.equal((await handler(request('cdr-defer',anon))).status,403);
assert.equal(row,undefined);
assert.equal((await handler(request('cdr-defer',operator))).status,409);
assert.equal(row,undefined);
const scoped={'x-document-scope':'2'};
assert.equal((await handler(request('cdr-defer',operator,scoped,{
  ...input,metadata:{...input.metadata,models:[...input.metadata.models,{id:8,pedido:123}]}
}))).status,409);
assert.equal(row,undefined);
assert.equal((await handler(request('cdr-defer',operator,scoped,{...input,size:30_000_001}))).status,422);
assert.equal(row,undefined);
const staged = await handler(request('cdr-defer',operator,scoped));
assert.equal(staged.status,200);
const receipt = await staged.json();
assert.deepEqual({id:receipt.id,storage:receipt.storage,sha256:receipt.sha256,size:receipt.size,staged:receipt.staged},
  {id:jobId,storage:'station-pending',sha256:digest,size:30_000_000,staged:true});
assert.match(receipt.job_key,/^[a-f0-9]{64}$/);
assert.equal(row.native_ready,false);
assert.equal(row.estado,'staged');
assert.match(row.caminho,/\.deferred-cdr$/);
assert.equal(JSON.stringify(row).includes(receipt.job_key),false);

const credential = {apikey:gatewayBearer,'x-cdr-job-key':receipt.job_key};
assert.equal((await handler(request('cdr-begin',anon,{'x-cdr-job-key':receipt.job_key}))).status,409);
assert.equal((await handler(request('cdr-begin',gatewayBearer,credential))).status,409);
assert.equal((await handler(request('cdr-finish',gatewayBearer,credential))).status,409);
row={...row,estado:'pending',publicado_em:'2026-12-04T20:00:00Z'};
assert.equal((await handler(request('cdr-finish',gatewayBearer,{...credential,'x-cdr-job-key':'0'.repeat(64)}))).status,403);
assert.equal((await handler(request('cdr-begin',gatewayBearer,{...credential,'x-model':'9'}))).status,403);
assert.equal((await handler(request('cdr-begin',gatewayBearer,credential,{...input,size:43}))).status,409);
assert.equal((await handler(request('cdr-defer',gatewayBearer,credential))).status,403);
assert.equal((await handler(request('backup-worker',gatewayBearer,credential))).status,403);
assert.equal((await handler(request('cdr-begin',anon))).status,403);
assert.equal(row.native_ready,false);
assert.deepEqual(driveCalls,[]);
assert.equal(patchCalls,0);

const begin = await handler(request('cdr-begin',gatewayBearer,credential));
assert.equal(begin.status,200);
assert.deepEqual(await begin.json(),{upload_url:uploadUrl});
assert.equal(row.native_ready,false);
assert.equal((await handler(request('cdr-finish',gatewayBearer,credential))).status,409);
assert.equal(row.native_ready,false);
assert.equal(patchCalls,0);

uploaded = true; // Representa o envio direto da estação ao Drive.
const finish = await handler(request('cdr-finish',gatewayBearer,credential));
assert.equal(finish.status,200);
assert.deepEqual(await finish.json(),{
  id:jobId,sha256:digest,size:30_000_000,staged:true,storage:'google-drive',backup_status:'pending',
});
assert.equal(row.native_ready,true);
assert.equal(patchCalls,1);

const retry = await handler(request('cdr-begin',gatewayBearer,credential));
assert.equal(retry.status,200);
assert.deepEqual(await retry.json(),{upload_url:null});
assert.deepEqual(driveCalls,['begin','verify','verify']);
assert.deepEqual(externalCalls,[]);
console.log('Edge: autorização por job, etapas de publicação e confirmação, reenvio seguro e rotas restritas.');

// Uma sessão de operador recupera o histórico sem usar a chave do envio normal.
historical=true;
driveCalls.length=0;
row={...row,estado:'done',caminho:'123/'+jobId+'/'+digest+'.local-cdr',
  metadata:{...input.metadata,native_local:expectedProof},
  recibo:{storage:'station-local',native_backup:'skipped_size',pdfs_verified:true}};
const recoveryBody={...expectedProof,metadata:{}};
const plan=await handler(request('cdr-recover-list',operator,scoped,[input.size]));
assert.equal(plan.status,200);
assert.deepEqual((await plan.json()).items,[{job:jobId,...expectedProof,order:123,model:7,document:expectedIdentity.document}]);
for (const route of ['cdr-recover-list','cdr-recover-begin','cdr-recover-finish']) {
  assert.equal((await handler(request(route,anon,scoped,recoveryBody))).status,403);
  assert.equal((await handler(request(route,gatewayBearer,credential,recoveryBody))).status,403);
  assert.equal((await handler(request(route,operator,{},recoveryBody))).status,409);
}
assert.equal((await handler(request('cdr-recover-begin',operator,scoped,input))).status,400);
assert.deepEqual(driveCalls,[]);
assert.equal((await handler(request('cdr-recover-begin',operator,scoped,recoveryBody))).status,200);
const confirmed=await handler(request('cdr-recover-finish',operator,scoped,recoveryBody));
assert.equal(confirmed.status,200);
assert.deepEqual(await confirmed.json(),{job:jobId,...expectedProof,verified:true});
assert.equal(patchCalls,2);
assert.deepEqual(driveCalls,['begin','verify']);
assert.deepEqual(externalCalls,[]);
console.log('Recuperação de CDR com autorização, escopo e recibo histórico preservados.');
