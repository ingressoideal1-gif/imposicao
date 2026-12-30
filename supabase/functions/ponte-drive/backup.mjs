import {hash,LIMIT,CDR_DRIVE_LIMIT,Refusal} from './core.mjs';
import {isCorelNative,isObject,isSha256,PermanentBackupRefusal,validateNativeMetadata} from './backup_contract.mjs';
import {issueCdrJobKey,verifyCdrJobKey} from './deferred_capability.mjs';
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
const stable=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const stagePath=(order,id,digest,extension)=>`${order}/${id}/${digest}.${extension}`;
const jobIdentity=job=>({order:job.pedido,model:Number(job.modelo),document:job.documento,kind:'native'});
const jobContent=job=>({sha256:job.sha256,size:job.tamanho});
const deferredCdr=job=>job.caminho===stagePath(job.pedido,job.id,job.sha256,'deferred-cdr');
const storedInDrive=job=>deferredCdr(job)||job.caminho===stagePath(job.pedido,job.id,job.sha256,'drive-cdr');
// A Ponte antiga ainda declara apenas metadados a partir de 15 MB.
const LEGACY_LOCAL_CDR_MIN=15_000_000;
const localCdr=job=>!!job?.metadata?.native_local||Number(job?.tamanho)>CDR_DRIVE_LIMIT;

function assertStage(identity,id,metadata) {
  if (!uuid(id) || identity.kind!=='native' || !isObject(metadata)) throw new PermanentBackupRefusal('Backup invalido.');
  if (!Array.isArray(metadata.models) || !metadata.models.length ||
      metadata.models.some(model => !isObject(model) || String(model.pedido)!==String(identity.order)) ||
      !metadata.models.some(model => String(model.id)===String(identity.model)) ||
      new Set(metadata.models.map(model=>String(model.id))).size!==metadata.models.length)
    throw new PermanentBackupRefusal('Mapa do backup invalido.');
}

function stagedReceipt(job,storage) {
  return {id:job.id,sha256:job.sha256,size:job.tamanho,staged:true,storage,
    ...(storage==='station-local'?{native_backup:'skipped_size'}:{}),
    backup_status:job.estado==='done'?'confirmed':job.estado==='failed'?'failed':'pending'};
}

export class BackupQueue {
 constructor({db,object,coordinator,pdf,verify}){Object.assign(this,{db,object,coordinator,pdf,verify});}

 async existingStage(expected, allowLegacyCdr=false){
  const rows=await this.db('GET',`imposition_tracedraw_backups?id=eq.${expected.id}`);
  if(!rows.length)return null;
  const [row]=rows;
  const legacyPath=allowLegacyCdr && row.caminho===stagePath(expected.pedido,expected.id,expected.sha256,'cdr');
  if(rows.length!==1||Object.keys(expected).some(key=>!(key==='caminho'&&legacyPath)&&stable(row[key])!==stable(expected[key])))
   throw new Refusal('Backup existente divergente.',409);
  return row;
 }

 async recordStage(expected,initial={}){
  await this.db('POST','imposition_tracedraw_backups?on_conflict=id',{...expected,...initial},'resolution=ignore-duplicates,return=representation');
  const job=await this.existingStage(expected);
  if(!job)throw new Refusal('Registro do backup nao confirmado.',502);
  return job;
 }

 async stage(identity,id,bytes,metadata){
  assertStage(identity,id,metadata);
  const local=metadata.native_local;
  const corel=isCorelNative(identity);
  const localOnly=corel&&isObject(local)&&isSha256(local.sha256)&&Number.isSafeInteger(local.size)&&local.size>=LEGACY_LOCAL_CDR_MIN;
  if(corel && bytes.length)throw new Refusal('Atualize a Ponte para enviar o CDR diretamente ao Google Drive.',409);
  if(local ? !localOnly||bytes.length!==0 : !bytes.length||bytes.length>LIMIT)throw new PermanentBackupRefusal('Backup invalido.');
  validateNativeMetadata(identity,metadata,{localOnly});
  const digest=localOnly?local.sha256:await hash(bytes),path=stagePath(identity.order,id,digest,localOnly?'local-cdr':'tdraw');
  const expected={id,pedido:identity.order,modelo:identity.model,documento:identity.document,sha256:digest,tamanho:localOnly?local.size:bytes.length,caminho:path,metadata};
  let job=await this.existingStage(expected);
  if(!job){
   if(!localOnly){
    await this.object('put',path,bytes);
    if(this.verify)await this.verify(path,bytes);
    else {
     const downloaded=await this.object('get',path);
     if(downloaded.length!==bytes.length||await hash(downloaded)!==digest)throw new Refusal('Copia privada divergente.');
    }
   }
   job=await this.recordStage(expected);
  }
  return stagedReceipt(job,localOnly?'station-local':'supabase-private');
 }

 directStage(identity,id,content,metadata,extension='drive-cdr'){
  assertStage(identity,id,metadata);
  validateNativeMetadata(identity,metadata);
  if(!isCorelNative(identity)||!isSha256(content.sha256)||!Number.isSafeInteger(content.size)||content.size<=0||content.size>CDR_DRIVE_LIMIT)
   throw new PermanentBackupRefusal('Declaracao de CDR invalida.');
  return {id,pedido:identity.order,modelo:identity.model,documento:identity.document,sha256:content.sha256,
    tamanho:content.size,caminho:stagePath(identity.order,id,content.sha256,extension),metadata};
 }

 async deferCdr(identity,id,content,metadata,secret){
  if(!secret)throw new Refusal('Envio em segundo plano indisponivel.',503);
  const expected=this.directStage(identity,id,content,metadata,'deferred-cdr');
  const job=await this.existingStage(expected)??await this.recordStage(expected,{native_ready:false});
  return {...stagedReceipt(job,'station-pending'),job_key:await issueCdrJobKey(secret,job)};
 }

 async authorizeDeferredCdr(identity,id,content,metadata,secret,supplied){
  if(!uuid(id))throw new Refusal('Backup nao autorizado.',403);
  const job=await this.job(identity,id);
  if(Number(job.modelo)!==identity.model||!deferredCdr(job)||!await verifyCdrJobKey(secret,job,supplied))
   throw new Refusal('Backup nao autorizado.',403);
  const expected=this.directStage(identity,id,content,metadata,'deferred-cdr');
  if(Object.keys(expected).some(key=>stable(job[key])!==stable(expected[key])))
   throw new Refusal('Backup existente divergente.',409);
  if(!job.publicado_em||job.estado==='staged')throw new Refusal('Confirme a publicacao da arte antes de enviar o CDR.',409);
  if(job.native_ready!==true&&(job.estado!=='pending'||job.native_ready!==false))
   throw new Refusal('Backup nao esta apto para envio.',409);
  return job;
 }

 async beginDeferredCdr(identity,id,content,metadata,secret,supplied){
  const job=await this.authorizeDeferredCdr(identity,id,content,metadata,secret,supplied);
  if(job.native_ready)return {upload_url:null};
  return this.coordinator().beginCdr(identity,content);
 }

 async finishDeferredCdr(identity,id,content,metadata,secret,supplied){
  let job=await this.authorizeDeferredCdr(identity,id,content,metadata,secret,supplied);
  if(!job.native_ready){
   await this.coordinator().verifyCdr(identity,content);
   const target=`imposition_tracedraw_backups?id=eq.${id}&estado=eq.pending&native_ready=eq.false&publicado_em=not.is.null`;
   const changed=await this.db('PATCH',target,{native_ready:true});
   job=changed[0]??await this.authorizeDeferredCdr(identity,id,content,metadata,secret,supplied);
   if(changed.length>1||job.native_ready!==true)throw new Refusal('Confirmacao do CDR nao persistida.',409);
  }
  return stagedReceipt(job,'google-drive');
 }

 async beginCdrStage(identity,id,content,metadata){
  const expected=this.directStage(identity,id,content,metadata);
  if(await this.existingStage(expected,true))return {upload_url:null};
  return this.coordinator().beginCdr(identity,content);
 }

 async finishCdrStage(identity,id,content,metadata){
  const expected=this.directStage(identity,id,content,metadata);
  let job=await this.existingStage(expected,true);
  if(!job||storedInDrive(job))await this.coordinator().verifyCdr(identity,content);
  if(!job)job=await this.recordStage(expected);
  return stagedReceipt(job,storedInDrive(job)?'google-drive':'supabase-private');
 }

 async job(identity,id){
  if(!uuid(id))throw new Refusal('Backup invalido.');
  const rows=await this.db('GET',`imposition_tracedraw_backups?id=eq.${id}`);
  if(rows.length!==1||rows[0].pedido!==identity.order||rows[0].documento!==identity.document)throw new Refusal('Backup nao autorizado.',403);
  return rows[0];
 }
 async bytes(job){
  if(job.native_ready===false)throw new Refusal('Backup do CDR aguardando envio da estacao.',409);
  if(job.metadata.native_local)throw new Refusal('CDR disponivel somente na estacao de origem.');
  const bytes=storedInDrive(job)?await this.coordinator().downloadCdr(jobIdentity(job),jobContent(job)):await this.object('get',job.caminho);
  if(bytes.length!==job.tamanho||await hash(bytes)!==job.sha256)throw new PermanentBackupRefusal('Integridade da copia do nativo nao confere.');
  return bytes;
 }
 async pending(identity){
  const rows=await this.db('GET',`imposition_tracedraw_backups?pedido=eq.${identity.order}&documento=eq.${identity.document}&estado=in.(pending,running)&select=id&limit=1`);
  return rows.length>0;
 }
 async nativeIsLocal(identity){
  if(!identity.document.endsWith('-coreldraw'))return false;
  const rows=await this.db('GET',`imposition_tracedraw_backups?pedido=eq.${identity.order}&documento=eq.${identity.document}&estado=neq.staged&order=publicado_em.desc,id.desc&limit=1`);
  return localCdr(rows[0])||rows[0]?.estado==='failed';
 }
 async run(){
  const jobs=await this.db('POST','rpc/imposition_tracedraw_backup_claim',{});
  if(!jobs.length)return {processed:0};
  const job=jobs[0];
  const target=`imposition_tracedraw_backups?id=eq.${job.id}&lease=eq.${job.lease}&estado=eq.running`;
  try {
   const identity=jobIdentity(job);
   const skipNative=isCorelNative(identity)&&localCdr(job);
   validateNativeMetadata(identity,job.metadata,{localOnly:skipNative});
   const refs=await this.db('GET',`imposition_tracedraw_revisoes?restauracao_de=is.null&manifesto->>backup_job_id=eq.${job.id}&select=modelo,pedido,manifesto,publicado`);
   if(!refs.length)throw new PermanentBackupRefusal('Revisao publicada nao localizada.');
   const coordinator=this.coordinator();
   // PDFs congelados nos recibos de publicacao, nunca a URL corrente do modelo.
   for(const ref of refs){
    if(ref.pedido!==job.pedido||ref.manifesto?.native_sha256!==job.sha256)throw new PermanentBackupRefusal('Revisao de backup divergente.');
    for(const face of ['front','back']){
     const digest=ref.manifesto.hashes?.[face]?.pdf;if(!digest)continue;
     const url=ref.publicado?.[face==='front'?'arte_url':'verso_arte_url'];
     const bytes=await this.pdf(url);
     if(await hash(bytes)!==digest)throw new PermanentBackupRefusal('PDF publicado divergente.');
     await coordinator.save({order:job.pedido,model:Number(ref.modelo),document:'modelo-'+ref.modelo+(job.documento.endsWith('-coreldraw')?'-coreldraw':''),kind:face},bytes);
    }
   }
   // Nativo por ultimo: ponteiro so avanca depois de todos os PDFs confirmados.
   let receipt;
   if(skipNative)receipt={storage:'station-local',native_backup:'skipped_size',pdfs_verified:true};
   else if(storedInDrive(job))receipt=await coordinator.verifyCdr(identity,jobContent(job),{promote:true,metadata:job.metadata});
   else receipt=await coordinator.save(identity,await this.bytes(job),job.metadata);
   const done=await this.db('PATCH',target,{estado:'done',recibo:receipt,erro:null,lease_ate:null});
   if(done.length!==1||done[0].estado!=='done')throw new Refusal('Recibo do backup nao persistido.');
   return {processed:1,ok:true};
  }catch(error){
   if(error instanceof PermanentBackupRefusal){
    const failed=await this.db('PATCH',target,{estado:'failed',erro:error.message,lease_ate:null});
    if(failed.length!==1||failed[0].estado!=='failed')throw new Refusal('Falha do backup nao persistida.');
    return {processed:1,ok:false};
   }
   await this.db('PATCH',target,{estado:'pending',erro:'Envio pendente; nova tentativa automatica.',lease_ate:null,
    tentar_em:new Date(Date.now()+Math.min(300,15*2**Math.min(job.tentativa,4))*1000).toISOString()});
   return {processed:1,ok:false};
  }
 }
}

export async function workerAuthorized(secret,timestamp,signature,now=Date.now()){
 if(!secret||!/^\d{10}$/.test(timestamp||'')||Math.abs(now/1000-Number(timestamp))>120||! /^[a-f0-9]{64}$/.test(signature||''))return false;
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
 const bytes=Uint8Array.from(signature.match(/../g).map(h=>parseInt(h,16)));
 return crypto.subtle.verify('HMAC',key,bytes,new TextEncoder().encode(timestamp));
}
