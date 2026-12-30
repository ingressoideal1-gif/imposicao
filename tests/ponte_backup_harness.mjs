import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
globalThis.crypto ??= webcrypto;
import {BackupQueue} from '../supabase/functions/ponte-drive/backup.mjs';
import {hash,CDR_DRIVE_LIMIT,DriveCoordinator} from '../supabase/functions/ponte-drive/core.mjs';
const id='10000000-0000-4000-8000-000000000001',identity={order:123,model:7,document:'produto-4',kind:'native'};
const native=new TextEncoder().encode('frozen-native'),pdf=new TextEncoder().encode('%PDF-frozen');
const metadata={models:[{id:'7',pedido:'123'}],reference:null};
const traceMetadata={...metadata,editor:'tracedraw',sources:{7:{front:'synthetic.pdf',back:null}},export_hashes:{7:{front:await hash(pdf)}},blank_models:['7']};
const objects=new Map();let row=null,fail=false,events=[];
const db=async(method,path,value)=>{
 if(path==='rpc/imposition_tracedraw_backup_claim'){
  if(!row||row.native_ready===false||!['pending','running'].includes(row.estado))return [];
  row={...row,estado:'running',lease:id,tentativa:1};return [{...row}];
 }
 if(path.startsWith('imposition_tracedraw_revisoes?'))return [{modelo:7,pedido:123,manifesto:{native_sha256:await hash(native),hashes:{front:{pdf:await hash(pdf)}}},publicado:{arte_url:'synthetic.pdf'}}];
 if(method==='GET'){
  const wanted=new URLSearchParams(path.split('?')[1]).get('id');
  return row&&(!wanted||wanted===`eq.${row.id}`)?[{...row}]:[];
 }
 if(method==='POST'){row={...value,estado:'staged'};return [row];}
 if(method==='PATCH'){
  if(path.includes('native_ready=eq.false')&&(row.native_ready!==false||row.estado!=='pending'||!row.publicado_em))return [];
  row={...row,...value};return [row];
 }
 throw Error(path);
};
const q=new BackupQueue({db,object:async(action,path,bytes)=>{if(action==='put'){objects.set(path,bytes.slice());return;}return objects.get(path).slice();},
 coordinator:()=>({save:async(i,bytes)=>{events.push(i.kind);if(fail)throw Error('offline');return {id:'drive-synthetic',verified:true,sha256:await hash(bytes)};}}),pdf:async()=>pdf});
const receipt=await q.stage(identity,id,native,traceMetadata);
assert.equal(receipt.staged,true);assert.equal(row.estado,'staged');assert.equal(events.length,0);
assert.deepEqual(await q.run(),{processed:0}); // preparacao nao autoriza backup/publicacao
await assert.rejects(q.stage(identity,id,new TextEncoder().encode('different'),traceMetadata));
row.estado='pending';fail=true;assert.equal((await q.run()).ok,false);assert.equal(row.estado,'pending');assert(row.tentar_em);
fail=false;events=[];assert.equal((await q.run()).ok,true);assert.deepEqual(events,['front','native']);assert.equal(row.estado,'done');
assert.equal((await q.run()).processed,0);
assert.deepEqual(await q.bytes(row),native);
objects.set(row.caminho,new Uint8Array([0]));await assert.rejects(q.bytes(row));
console.log('Fila: copia imutavel, preparacao sem Drive, retry persistente, PDF antes do nativo, integridade e idempotencia OK');

row=null;events=[];
await assert.rejects(q.stage(identity,id,native,{...traceMetadata,unexpected:true}),/Metadados desconhecidos/);
await assert.rejects(q.stage(identity,id,native,{...traceMetadata,blank_models:['8']}),/Modelos em branco/);
assert.equal(row,null);
const refused=await q.stage(identity,id,native,traceMetadata);
row.metadata={...row.metadata,export_hashes:{7:{front:'invalid'}}};
row.estado='pending';
assert.equal((await q.run()).ok,false);
assert.equal(row.estado,'failed');
assert.equal(row.recibo,undefined);
assert.match(row.erro,/Hashes de exportacao/);
assert.equal(row.id,refused.id);
assert.deepEqual(events,[]);
assert.deepEqual(await q.run(),{processed:0});
import {workerAuthorized} from '../supabase/functions/ponte-drive/backup.mjs';
const stamp=String(Math.floor(Date.now()/1000));
const k=await crypto.subtle.importKey('raw',new TextEncoder().encode('synthetic'),{name:'HMAC',hash:'SHA-256'},false,['sign']);
const sig=Buffer.from(await crypto.subtle.sign('HMAC',k,new TextEncoder().encode(stamp))).toString('hex');
assert.equal(await workerAuthorized('synthetic',stamp,sig),true);
assert.equal(await workerAuthorized('synthetic',stamp,sig,Date.now()+180000),false);
assert.equal(await workerAuthorized('different',stamp,sig),false);
console.log('Worker: assinatura temporaria, expiracao e chave incorreta OK');
row=null;events=[];
const corelIdentity={...identity,document:'produto-4-coreldraw'};
const corelMetadata={...metadata,editor:'coreldraw'};
const content={sha256:await hash(native),size:native.length};
let uploaded=false;
const destinations=[];
let objectCount=objects.size;
q.coordinator=()=>({
 beginCdr:async()=>({upload_url:'google-session-synthetic'}),
 verifyCdr:async(i,proof,{promote=false}={})=>{
  assert.deepEqual(i,corelIdentity);assert.deepEqual(proof,content);assert(uploaded,'CDR ainda nao confirmado');
  if(promote)destinations.push(i.document);
  return {id:'corel',verified:true,...content};
 },
 downloadCdr:async()=>native,
 save:async(i,bytes)=>{destinations.push(i.document);return {id:'corel',verified:true,sha256:await hash(bytes)};},
});
const corelCoordinator=q.coordinator;
await assert.rejects(q.stage(corelIdentity,id,native,corelMetadata),/diretamente ao Google Drive/);
assert.deepEqual(await q.beginCdrStage(corelIdentity,id,content,corelMetadata),{upload_url:'google-session-synthetic'});
await assert.rejects(q.finishCdrStage(corelIdentity,id,content,corelMetadata),/ainda nao confirmado/);
assert.equal(row,null);
uploaded=true;
assert.equal((await q.finishCdrStage(corelIdentity,id,content,corelMetadata)).storage,'google-drive');
assert(row.caminho.endsWith('.drive-cdr'));
assert.equal(objects.size,objectCount);
assert.deepEqual(await q.beginCdrStage(corelIdentity,id,content,corelMetadata),{upload_url:null});
assert.equal((await q.finishCdrStage(corelIdentity,id,content,corelMetadata)).storage,'google-drive');
assert.deepEqual(destinations,[]);
assert.deepEqual(await q.bytes(row),native);
await assert.rejects(q.stage(corelIdentity,id,native,metadata));
row.estado='pending';
assert.equal((await q.run()).ok,true);
assert.deepEqual(destinations,['modelo-7-coreldraw','produto-4-coreldraw']);
assert.equal(objects.size,objectCount);

// Um recibo antigo continua imutavel ao retomar a operacao numa Ponte atualizada.
row={...row,estado:'staged',caminho:`123/${id}/${content.sha256}.cdr`};
objects.set(row.caminho,native);
destinations.length=0;
assert.deepEqual(await q.beginCdrStage(corelIdentity,id,content,corelMetadata),{upload_url:null});
assert.equal((await q.finishCdrStage(corelIdentity,id,content,corelMetadata)).storage,'supabase-private');
assert.deepEqual(await q.bytes(row),native);
row.estado='pending';
assert.equal((await q.run()).ok,true);
assert.deepEqual(destinations,['modelo-7-coreldraw','produto-4-coreldraw']);
console.log('Corel: acesso aos CDRs antigos, novo CDR no Drive, PDF antes de apontar para o nativo e nenhum upload CDR ao Storage OK');

row=null;destinations.length=0;
const keySecret='segredo-sintetico-do-backup';
uploaded=false;
let backup=await q.deferCdr(corelIdentity,id,content,corelMetadata,keySecret);
assert.equal(backup.storage,'station-pending');
assert.match(backup.job_key,/^[a-f0-9]{64}$/);
const {job_key:capability}=backup;
assert.equal(row.native_ready,false);
assert.match(row.caminho,/\.deferred-cdr$/);
assert.equal(objects.size,objectCount+1);
await assert.rejects(q.beginDeferredCdr(corelIdentity,id,content,corelMetadata,keySecret,capability),/Confirme a publicacao/);
row.estado='pending';row.publicado_em='2026-12-04T18:00:00Z';row.tentar_em='infinity';
assert.deepEqual(await q.run(),{processed:0});
assert.deepEqual(destinations,[]);
await assert.rejects(q.bytes(row),/aguardando envio/);
await assert.rejects(q.beginDeferredCdr(corelIdentity,id,content,corelMetadata,keySecret,'0'.repeat(64)),/nao autorizado/);
await assert.rejects(q.beginDeferredCdr({...corelIdentity,model:8},id,content,corelMetadata,keySecret,capability),/nao autorizado/);
await assert.rejects(q.beginDeferredCdr(corelIdentity,id,{...content,size:11},corelMetadata,keySecret,capability),/divergente/);
await assert.rejects(q.beginDeferredCdr(corelIdentity,id,content,{...corelMetadata,reference:{modified:true}},keySecret,capability),/divergente/);
assert.deepEqual(await q.beginDeferredCdr(corelIdentity,id,content,corelMetadata,keySecret,capability),{upload_url:'google-session-synthetic'});
await assert.rejects(q.finishDeferredCdr(corelIdentity,id,content,corelMetadata,keySecret,capability),/ainda nao confirmado/);
assert.equal(row.native_ready,false);
uploaded=true;
assert.equal((await q.finishDeferredCdr(corelIdentity,id,content,corelMetadata,keySecret,capability)).storage,'google-drive');
assert.equal(row.native_ready,true);
assert.equal(row.tentar_em,'infinity','confirmação não reativa job suspenso');
assert.equal(objects.size,objectCount+1);
assert.equal((await q.deferCdr(corelIdentity,id,content,corelMetadata,keySecret)).job_key,capability);
assert.deepEqual(await q.beginDeferredCdr(corelIdentity,id,content,corelMetadata,keySecret,capability),{upload_url:null});
row.tentar_em='2026-12-04T18:00:00Z';
assert.equal((await q.run()).ok,true);
assert.deepEqual(destinations,['modelo-7-coreldraw','produto-4-coreldraw']);
assert.equal((await q.finishDeferredCdr(corelIdentity,id,content,corelMetadata,keySecret,capability)).backup_status,'confirmed');
assert.deepEqual(await q.bytes(row),native);
await assert.rejects(q.deferCdr(corelIdentity,id,{...content,size:30_000_001},corelMetadata,keySecret),/Declaracao de CDR/);
console.log('Corel: publicação anterior ao Drive, autorização por job, confirmação idempotente e recibo em segundo plano OK');

// O worker deve verificar também os CDRs que antes ficavam só na estação.
for(const size of [15_000_000, 15_000_001, 25_000_000, 30_000_000]) {
 row=null;
 const stagedCdr=await q.deferCdr(corelIdentity,id,{...content,size},corelMetadata,keySecret);
 assert.equal(stagedCdr.storage,'station-pending');
 assert.equal(row.native_ready,false);
 if(size===15_000_001)row.caminho=row.caminho.replace('.deferred-cdr','.drive-cdr'); // envio direto anterior
 row={...row,native_ready:true,estado:'pending'};
 destinations.length=0;
 q.coordinator=()=>({save:async i=>{destinations.push(i.kind);},verifyCdr:async(i,proof,{promote})=>{
  assert.equal(proof.size,size);assert.equal(promote,true);destinations.push(i.kind);return {verified:true};
 }});
 assert.equal((await q.run()).ok,true);
 assert.deepEqual(destinations,['front','native']);
 q.coordinator=corelCoordinator;
}

// As estações antigas ainda podem declarar esses mesmos tamanhos como locais.
for(const size of [15_000_000,25_000_000,30_000_000,30_000_001,40_000_000]){
 row=null;destinations.length=0;
 const before=objects.size;
 const localMeta={...metadata,editor:'coreldraw',native_local:{sha256:await hash(native),size}};
 const localReceipt=await q.stage(corelIdentity,id,new Uint8Array(),localMeta);
 assert.equal(localReceipt.storage,'station-local');assert.equal(localReceipt.size,size);
 assert.equal(localReceipt.native_backup,'skipped_size');assert.equal(objects.size,before);
 assert.equal((await q.stage(corelIdentity,id,new Uint8Array(),localMeta)).id,id);
 row.estado='pending';
 assert.equal(await q.nativeIsLocal(corelIdentity),true);
 await assert.rejects(q.bytes(row),/somente na estacao/);
 assert.equal((await q.run()).ok,true);
 assert.deepEqual(destinations,['modelo-7-coreldraw']);
 assert.equal(row.recibo.pdfs_verified,true);assert.equal(row.estado,'done');
 await assert.rejects(q.stage(corelIdentity,id,native,localMeta));
 await assert.rejects(q.stage(identity,id,new Uint8Array(),localMeta));
 await assert.rejects(q.stage(corelIdentity,id,new Uint8Array(),{...localMeta,native_local:{...localMeta.native_local,size:14_999_999}}));
}
row=null;
const large=new Uint8Array(CDR_DRIVE_LIMIT+1);
await assert.rejects(q.stage(corelIdentity,id,large,{...metadata,editor:'coreldraw'}),/diretamente ao Google Drive/);
const guarded=new DriveCoordinator({root:'synthetic_root',http:()=>assert.fail('sem rede'),db:()=>assert.fail('sem banco')});
await assert.rejects(guarded.save(corelIdentity,large),/30 MB/);
// Falha nos PDFs continua pendente e retomavel, mesmo sem nativo remoto.
await q.stage(corelIdentity,id,new Uint8Array(),{...metadata,editor:'coreldraw',native_local:{sha256:await hash(native),size:CDR_DRIVE_LIMIT+1}});
row.estado='pending';q.coordinator=()=>({save:async()=>{throw Error('offline');}});
assert.equal((await q.run()).ok,false);assert.equal(row.estado,'pending');
// Jobs antigos ja armazenados tambem concluem PDFs sem tentar subir CDR grande.
delete row.metadata.native_local;row.estado='pending';events=[];
q.coordinator=()=>({save:async(i)=>{events.push(i.kind);return {verified:true};}});
assert.equal((await q.run()).ok,true);assert.deepEqual(events,['front']);
console.log('CDR ate 30 MB no Drive, metadados locais legados, PDFs preservados, retry, limite e sem recuperar CDR antigo OK');
