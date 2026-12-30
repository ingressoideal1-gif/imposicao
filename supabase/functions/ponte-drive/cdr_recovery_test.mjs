import assert from 'node:assert/strict';
import {DRIVE} from './core.mjs';
import {BackupQueue} from './backup.mjs';
import {recoverCdr, recoveryPlan} from './cdr_recovery.mjs';
import {conferenceRevision} from './document_scope.mjs';

const proof = {sha256:'a'.repeat(64),size:30_000_000};
const identity = {order:123,model:7,document:'produto-4-coreldraw',kind:'native'};
const scope = {habilitado:true,modelos:[7]};
const original = {storage:'station-local',native_backup:'skipped_size',pdfs_verified:true};
const receipt = {...proof,verified:true,id:'drive_synthetic',drive_id:DRIVE};
function local(n=1) {
  const id = '10000000-0000-4000-8000-'+String(n).padStart(12,'0');
  return {id,pedido:123,modelo:7,documento:identity.document,estado:'done',native_ready:true,
    caminho:`123/${id}/${proof.sha256}.local-cdr`,tamanho:proof.size,sha256:proof.sha256,
    publicado_em:'2026-12-22T14:00:00Z',recibo:{...original},
    metadata:{editor:'coreldraw',native_local:proof,models:[{id:'7',pedido:'123'}]}};
}

function listRow({metadata,...row}) {
  return {...row,editor:metadata.editor,local:metadata.native_local,members:metadata.models};
}

Deno.test('36 versões publicadas, sem expor mapas nem registros sem permissão',async()=>{
  const jobs=Array.from({length:36},(_,i)=>local(i+1));
  const db=async(method,path)=>{
    assert.equal(method,'GET');
    assert.match(path,/publicado_em=lte\.2026-12-30/);
    return jobs.map(listRow);
  };
  const plan=await recoveryPlan(db,[proof.size],async()=>true);
  assert.equal(plan.items.length,36);
  assert.deepEqual(Object.keys(plan.items[0]).sort(),['document','job','model','order','sha256','size']);
  assert.deepEqual(await recoveryPlan(db,[proof.size],async()=>false),{items:[]});
  assert.deepEqual(await recoveryPlan(db,[15_000_000],async()=>true),{items:[]});
  for(const sizes of [[30_000_001],[14_999_999],Array(513).fill(proof.size),[1.5],null])
    await assert.rejects(recoveryPlan(db,sizes,async()=>true),/inválidos/);
  jobs.push(local(37));
  await assert.rejects(recoveryPlan(db,[proof.size],async()=>true),/lote/);
});

Deno.test('fora do lote, vínculo trocado, arquivo divergente ou mapa alterado não iniciam upload',async()=>{
  const job=local();
  const q=new BackupQueue({db:async()=>[job],coordinator:()=>assert.fail('Drive indevido')});
  for(const changes of [{estado:'staged'},{native_ready:false},{publicado_em:null},{publicado_em:'2026-12-31'},
    {recibo:{...original,pdfs_verified:false}},{caminho:'outro'},{tamanho:30_000_001},{modelo:8},
    {metadata:{...job.metadata,editor:'tracedraw'}},{metadata:{...job.metadata,native_local:{...proof,size:1}}}]){
    const altered={...job,...changes};
    assert.deepEqual(await recoveryPlan(async()=>[listRow(altered)],[proof.size],async()=>true),{items:[]});
    await assert.rejects(recoverCdr({...q,job:async()=>altered},identity,scope,job.id,proof,false),/lote/);
  }
  await assert.rejects(recoverCdr(q,{...identity,order:124},scope,job.id,proof,false),/autorizado/);
  await assert.rejects(recoverCdr(q,identity,scope,job.id,{...proof,sha256:'b'.repeat(64)},false),/lote/);
  await assert.rejects(recoverCdr(q,identity,{...scope,modelos:[7,8]},job.id,proof,false),/composicao/);
});

Deno.test('duas estações, resposta perdida e conferência da versão histórica sem promover o CDR',async()=>{
  const job=local();
  let writes=0,starts=0,checks=0;
  const db=async(method,path,body)=>{
    assert.match(path,/^imposition_tracedraw_backups\?/);
    if(method==='GET')return [path.includes('members:metadata->models') ? listRow(job) : structuredClone(job)];
    assert.equal(method,'PATCH');
    const params=new URLSearchParams(path.split('?')[1]);
    assert.equal(params.get('id'),'eq.'+job.id);
    assert.equal(params.get('sha256'),'eq.'+proof.sha256);
    assert.equal(params.get('recibo->>storage'),'eq.station-local');
    assert.deepEqual(Object.keys(body),['recibo']);
    if(params.get('recibo')!=='eq.'+JSON.stringify(job.recibo))return [];
    writes++;
    job.recibo=body.recibo;
    return [structuredClone(job)];
  };
  const q=new BackupQueue({db,coordinator:()=>({
    beginCdr:async()=>{starts++;return {upload_url:'simulado'};},
    verifyCdr:async(i,p,options)=>{
      assert.deepEqual(i,identity);assert.deepEqual(p,proof);assert.equal(options.promote,false);
      checks++;
      return checks===1?{...receipt,sha256:'b'.repeat(64)}:receipt;
    }
  })});
  const recover=finish=>recoverCdr(q,identity,scope,job.id,proof,finish);
  assert.deepEqual(await recover(false),{upload_url:'simulado'});
  await assert.rejects(recover(true),/lote/);
  assert.equal(writes,0);
  const [one,two]=await Promise.all([recover(true),recover(true)]);
  assert.deepEqual(one,two);assert.equal(one.verified,true);
  assert.equal(writes,1);assert.deepEqual(job.recibo.recovery.previous,original);
  assert.deepEqual(await recover(false),{upload_url:null});
  assert.deepEqual(await recover(true),one);
  assert.equal(writes,1);assert.equal(starts,1);
  assert.deepEqual(await recoveryPlan(db,[proof.size],async()=>true),{items:[]});
  const state={art_origin:'tracedraw',operacao:'historico',manifesto:{editor:'coreldraw',backup_job_id:job.id,native_sha256:job.sha256}};
  const lookup=(method,path)=>path.startsWith('imposition_tracedraw_revisoes?')?[{publicado:{arte_url:'abc'}}]:db(method,path);
  assert.equal((await conferenceRevision(lookup,{},identity,state,{arte_url:'abc'})).receipt.id,receipt.id);
  await assert.rejects(conferenceRevision(lookup,{},identity,state,{arte_url:'nova'}),/mudou/);
});
