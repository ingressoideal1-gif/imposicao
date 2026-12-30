import { verifyBody } from './stream.mjs';
import { copySource, copyBytes } from './copy.mjs';
import { checkScope, checkNativeMembers, conferenceRevision } from './document_scope.mjs';
import { recoverCdr, recoveryPlan } from './cdr_recovery.mjs';
import { BackupQueue, workerAuthorized } from './backup.mjs';
import { isCorelNative, isObject, isSha256, PermanentBackupRefusal, validateNativeMetadata } from './backup_contract.mjs';
import { banco } from '../_compartilhado/banco.ts';
import { DriveCoordinator, Refusal, fileIdentity, integer, LIMIT, DRIVE, hash } from './core.mjs';

let googleToken = '';
let googleExpires = 0;
// Cache efemero do lote, isolado por sessao e pedido. Worker frio revalida tudo.
// Nao autoriza arquivos: cada requisicao ainda passa pela RPC e identidade.
const batches = new Map<string,{expires:number,entries:Map<string,Promise<unknown>>}>();
async function batchFor(request: Request, authorization: string, order: number) {
  const id=request.headers.get('x-batch');
  if(!id)return null;
  if(!/^[a-f0-9-]{36}$/.test(id))throw new Refusal('Lote invalido.');
  const now=Date.now();
  for(const [k,v] of batches)if(v.expires<now)batches.delete(k);
  const k=await hash(new TextEncoder().encode(authorization))+':'+order+':'+id;
  if(!batches.has(k)) {
    if(batches.size>=32)batches.delete(batches.keys().next().value!);
    batches.set(k,{expires:now+90000,entries:new Map()});
  }
  return batches.get(k)!.entries;
}
// Somente etapa, duracao e status: nunca URLs, tokens ou dados dos pedidos.
async function measuredFetch(stage: string, input: string | URL | Request, init: RequestInit = {}) {
  const started = Date.now();
  console.info(JSON.stringify({ stage, phase: 'start' }));
  try {
    const response = await fetch(input, { ...init, signal: AbortSignal.timeout(25000) });
    console.info(JSON.stringify({ stage, phase: 'end', ms: Date.now()-started, status: response.status }));
    return response;
  } catch {
    console.info(JSON.stringify({ stage, phase: 'failed', ms: Date.now()-started }));
    throw new Refusal('Servico central: comunicacao indisponivel na etapa '+stage+'.', 504);
  }
}
async function measuredDb(...args: Parameters<typeof banco>) {
  const started=Date.now();
  console.info(JSON.stringify({ stage: 'database', phase: 'start' }));
  try { return await banco(...args); }
  finally { console.info(JSON.stringify({ stage: 'database', phase: 'end', ms: Date.now()-started })); }
}
function config() {
  const raw = Deno.env.get('IMPOSITION_DRIVE_OAUTH');
  if (!raw) throw new Refusal('Servico central aguardando ativacao administrativa.', 503);
  const c = JSON.parse(raw);
  if (c.account !== 'gdrive@idealingresso.com.br' || c.drive_id !== DRIVE ||
      !c.folder_id || !c.client_id || !c.client_secret || !c.refresh_token) {
    throw new Refusal('Configuracao central incompleta.', 503);
  }
  return c;
}
async function accessToken() {
  if (googleToken && Date.now() < googleExpires) return googleToken;
  const c = config();
  const response = await measuredFetch('google_auth', 'https://oauth2.googleapis.com/token', {
    method: 'POST', redirect: 'error',
    body: new URLSearchParams({ grant_type: 'refresh_token', client_id: c.client_id,
      client_secret: c.client_secret, refresh_token: c.refresh_token }),
  });
  if (!response.ok) throw new Refusal('Autorizacao central do Google precisa de atencao.', 503);
  const result = await response.json();
  if (result.token_type?.toLowerCase() !== 'bearer' || !result.access_token ||
      result.scope?.trim() !== 'https://www.googleapis.com/auth/drive.file') {
    throw new Refusal('Escopo central nao confirmado.', 503);
  }
  const about = await measuredFetch('google_account', 'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', {
    headers: { Authorization: 'Bearer ' + result.access_token }, redirect: 'error',
  });
  if (!about.ok || (await about.json()).user?.emailAddress !== c.account) {
    throw new Refusal('Conta central nao confirmada.', 503);
  }
  googleToken = result.access_token;
  googleExpires = Date.now() + Math.max(0, Math.min(Number(result.expires_in) || 0, 3600) - 60) * 1000;
  return googleToken;
}
function json(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: {
    'Content-Type': 'application/json', 'Cache-Control': 'no-store',
  } });
}
const METADATA_LIMIT = 1024 * 1024;

export async function boundedBody(request: Request, limit = LIMIT + METADATA_LIMIT + 4) {
  const length = Number(request.headers.get('content-length'));
  if (length > limit) throw new Refusal('Arquivo excede o limite.', 413);
  const reader = request.body?.getReader();
  if (!reader) throw new Refusal('Arquivo ausente.');
  // Um unico buffer limitado evita manter chunks + copia concatenada do CDR.
  const capacity=length>0?length:limit;
  const bytes=new Uint8Array(capacity);
  let size=0;
  try {
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      if(size+value.length>capacity)throw new Refusal('Arquivo excede o limite.',413);
      bytes.set(value,size);size+=value.length;
    }
    if(length>0&&size!==length)throw new Refusal('Arquivo incompleto.');
    return bytes.subarray(0,size);
  } finally {
    await reader.cancel().catch(()=>{});reader.releaseLock();
  }
}

async function cdrMetadata(request: Request) {
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
    throw new Refusal('Envie somente os metadados do CDR.', 415);
  const bytes = await boundedBody(request, METADATA_LIMIT);
  let payload;
  try { payload = JSON.parse(new TextDecoder().decode(bytes)); }
  catch { throw new Refusal('Declaracao de CDR invalida.'); }
  if (!isObject(payload) || Object.keys(payload).some(key => !['sha256','size','metadata'].includes(key)) ||
      !isSha256(payload.sha256) || !Number.isSafeInteger(payload.size) || !isObject(payload.metadata))
    throw new Refusal('Declaracao de CDR invalida.');
  return { content: { sha256: payload.sha256, size: payload.size }, metadata: payload.metadata };
}

async function archiveBody(request: Request, corelNative = false) {
  const envelope = request.headers.get('x-envelope') === '1';
  if (corelNative && !envelope) throw new Refusal('Envie somente os metadados do CDR.',415);
  console.info(JSON.stringify({ stage: 'body', phase: 'start' }));
  const bytes = await boundedBody(request,corelNative ? METADATA_LIMIT+4 : undefined);
  console.info(JSON.stringify({ stage: 'body', phase: 'end', bytes: bytes.length }));
  if (!envelope) return {bytes,metadata:{}};
  if (bytes.length<4) throw new Refusal('Envelope incompleto.');
  const length = new DataView(bytes.buffer,bytes.byteOffset,4).getUint32(0);
  if (length>METADATA_LIMIT || length+4>bytes.length) throw new Refusal('Envelope invalido.');
  if (corelNative && length+4!==bytes.length) throw new Refusal('Envie somente os metadados do CDR.',415);
  let metadata;
  try { metadata=JSON.parse(new TextDecoder().decode(bytes.subarray(4,4+length))); }
  catch { throw new Refusal('Metadados invalidos.'); }
  if (!isObject(metadata)) throw new Refusal('Metadados invalidos.');
  return {bytes:bytes.subarray(4+length),metadata};
}

function backupQueue() {
  const base=Deno.env.get('SUPABASE_URL')!;
  const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  return new BackupQueue({db:measuredDb,
    verify:async(path:string,expected:Uint8Array)=>{
      if(!/^[0-9]+\/[a-f0-9-]{36}\/[a-f0-9]{64}\.(tdraw|cdr)$/.test(path))throw new Refusal('Destino privado invalido.');
      const response=await measuredFetch('backup_verify',base+'/storage/v1/object/tracedraw-backups/'+path,{
        headers:{Authorization:'Bearer '+key,apikey:key},redirect:'error'});
      if(!response.ok)throw new Refusal('Copia privada indisponivel.');
      await verifyBody(response,expected);
    },
    coordinator:()=>new DriveCoordinator({http:(url:string,options:RequestInit)=>measuredFetch('backup_drive',url,options),
      db:measuredDb,token:accessToken,root:config().folder_id,batch:new Map(),authorize:async()=>{}}),
    object:async(action:string,path:string,bytes?:Uint8Array<ArrayBuffer>)=>{
      if(!/^[0-9]+\/[a-f0-9-]{36}\/[a-f0-9]{64}\.(tdraw|cdr)$/.test(path))throw new Refusal('Destino privado invalido.');
      const response=await measuredFetch('backup_storage',base+'/storage/v1/object/tracedraw-backups/'+path,{
        method:action==='put'?'POST':'GET',redirect:'error',headers:{Authorization:'Bearer '+key,apikey:key,
        'Content-Type':'application/octet-stream','x-upsert':'false'},...(action==='put'?{body:bytes!}:{}),
      });
      if(action==='put') {
        if(!response.ok) {
          const error=await response.json();
          if(response.status!==409&&!(response.status===400&&error.error==='Duplicate'))throw new Refusal('Copia privada nao recebida.');
        }
        return;
      }
      if(!response.ok)throw new Refusal('Copia privada indisponivel.');
      return await boundedBody(response as unknown as Request);
    },
    pdf:async(url:string)=>{
      const prefix=base+'/storage/v1/object/public/artes/tracedraw/';
      if(typeof url!=='string'||!url.startsWith(prefix)||!/^[-a-zA-Z0-9/]+\.pdf$/.test(url.slice(prefix.length)))throw new PermanentBackupRefusal('URL do PDF invalida.');
      const response=await measuredFetch('backup_pdf',url,{redirect:'error'});
      if(!response.ok)throw new Refusal('PDF indisponivel.');
      return await boundedBody(response as unknown as Request);
    }});
}
function startBackup() {
  const work=backupQueue().run().catch(()=>{});
  (globalThis as any).EdgeRuntime.waitUntil(work);
}

Deno.serve(async (request: Request) => {
  try {
    const action = new URL(request.url).pathname.split('/').at(-1);
    if (request.method === 'GET' && action === 'health') {
      return json({ service: 'ponte-drive', protocol: 1, features:['documentos-arte-v2'], configured: !!Deno.env.get('IMPOSITION_DRIVE_OAUTH') });
    }
    if(request.method==='POST'&&action==='backup-worker') {
      const expected=Deno.env.get('IMPOSITION_BACKUP_WORKER_KEY');
      if(!await workerAuthorized(expected,request.headers.get('x-backup-time'),request.headers.get('x-backup-signature')))return json({message:'Acesso recusado.'},403);
      startBackup();return json({accepted:true});
    }
    const recovery = ['cdr-recover-list','cdr-recover-begin','cdr-recover-finish'].includes(action || '');
    if (request.method !== 'POST' || (!recovery && !['upload', 'download','latest','conference','stage','stage-download','backup-kick','copy-info','copy-download','cdr-defer','cdr-begin','cdr-finish'].includes(action || ''))) return json({ message: 'Rota inexistente.' }, 404);
    // Cliente nativo envia JWT do operador somente para este servico fixo.
    const authorization = request.headers.get('authorization') || '';
    if (!/^Bearer [A-Za-z0-9._-]{32,16384}$/.test(authorization)) return json({ message: 'Entre no Imposition.' }, 401);
    const identity = { ...fileIdentity(request.headers.get('x-order'), request.headers.get('x-document'), request.headers.get('x-kind')),
      model: integer(request.headers.get('x-model')) };
    const base = Deno.env.get('SUPABASE_URL')!;
    const apikey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const corelNative = isCorelNative(identity);
    const jobKey = request.headers.get('x-cdr-job-key');
    if (jobKey !== null) {
      // O gateway valida a entrada na função. A assinatura do job autoriza o envio deste CDR.
      if (!corelNative || !['cdr-begin','cdr-finish'].includes(action || ''))
        return json({message:'Backup nao autorizado.'},403);
      const secret = Deno.env.get('IMPOSITION_BACKUP_WORKER_KEY');
      if (!secret) return json({message:'Backup nao autorizado.'},403);
      const {content,metadata} = await cdrMetadata(request);
      const jobId = request.headers.get('x-job-id');
      const queue = backupQueue();
      if (action==='cdr-begin') return json(await queue.beginDeferredCdr(identity,jobId,content,metadata,secret,jobKey));
      // O agendador processa a fila global. A chave da estacao so confirma este job.
      return json(await queue.finishDeferredCdr(identity,jobId,content,metadata,secret,jobKey));
    }
    if (authorization===`Bearer ${apikey}`) return json({message:'Pedido ou permissao nao autorizado.'},403);
    const operatorHeaders = { authorization, apikey, 'Content-Type': 'application/json' };
    // A RPC existente valida auth.uid, permissao de arte e vinculo pedido/modelo.
    const permission = await measuredFetch('permission', base + '/rest/v1/rpc/imposition_tracedraw_estado', {
      method: 'POST', headers: operatorHeaders, redirect: 'error',
      body: JSON.stringify({ p_pedido: identity.order, p_modelo: identity.model }),
    });
    if (!permission.ok) return json({ message: 'Pedido ou permissao nao autorizado.' }, 403);
    async function resolveDocument(order:number, model:number) {
      const response = await measuredFetch('document_scope', base+'/rest/v1/rpc/imposition_tracedraw_documento_resolver', {
        method:'POST',headers:operatorHeaders,redirect:'error',
        body:JSON.stringify({p_pedido:order,p_modelo:model,p_reservar:false})
      });
      if (!response.ok) throw new Refusal('Documento nao confirmado para este modelo.',response.status===403?403:409);
      return checkScope(await response.json(),order,model);
    }
    const rows = await measuredDb('GET', `pedidos_modelos?id=eq.${identity.model}&id_int=eq.${identity.order}&select=id,id_produto_proposta_origem,modo_pdf,arte_url,verso_arte_url`);
    if (rows.length !== 1) throw new Refusal('Modelo indisponivel.', 403);
    const model = rows[0];
    const scope = identity.kind === 'native' ? await resolveDocument(identity.order,identity.model) : null;
    const expected = scope?.documento ?? 'modelo-' + identity.model;
    if (identity.document !== expected && identity.document !== expected+'-coreldraw') throw new Refusal('Documento nao pertence ao modelo.', 403);
    if (scope?.habilitado && (recovery || ['upload','stage','cdr-begin','cdr-finish','cdr-defer'].includes(action || ''))) {
      if (scope.nova_reserva_pausada) throw new Refusal('A abertura de novos arquivos esta pausada neste pedido.',409);
      if (scope.exige_v2 && request.headers.get('x-document-scope') !== '2')
        throw new Refusal('O documento mudou de composicao. Atualize a Ponte antes de salvar.',409);
    }
    if (recovery) {
      if (!corelNative) throw new Refusal('Recuperação exclusiva de CDR.');
      if (action==='cdr-recover-list') {
        const bytes = await boundedBody(request, 8192);
        let sizes;
        try { sizes = JSON.parse(new TextDecoder().decode(bytes)); }
        catch { throw new Refusal('Lista de tamanhos inválida.'); }
        return json(await recoveryPlan(measuredDb, sizes, async (order:number, model:number) => {
          const response = await measuredFetch('recovery_permission',base+'/rest/v1/rpc/imposition_tracedraw_estado',{
            method:'POST',headers:operatorHeaders,redirect:'error',
            body:JSON.stringify({p_pedido:order,p_modelo:model})
          });
          await response.body?.cancel();
          if (response.status === 429 || response.status >= 500)
            throw new Refusal('Permissão da recuperação temporariamente indisponível.',503);
          return response.ok;
        }));
      }
      const {content,metadata} = await cdrMetadata(request);
      if (Object.keys(metadata).length) throw new Refusal('A recuperação usa o mapa já publicado.');
      return json(await recoverCdr(backupQueue(), identity, scope, request.headers.get('x-job-id'),
        content, action==='cdr-recover-finish'));
    }
    if (action==='upload' && corelNative) throw new Refusal('Atualize a Ponte para enviar o CDR diretamente ao Google Drive.',409);
    if (action==='cdr-defer') {
      if (!corelNative) throw new Refusal('Envio em segundo plano exclusivo de CDR.');
      const {content,metadata} = await cdrMetadata(request);
      if (scope.habilitado) checkNativeMembers(identity,metadata,scope);
      const secret = Deno.env.get('IMPOSITION_BACKUP_WORKER_KEY');
      return json(await backupQueue().deferCdr(identity,request.headers.get('x-job-id'),content,metadata,secret));
    }
    if (action==='stage') {
      if (!scope) throw new Refusal('Backup exclusivo de documento nativo.');
      const {bytes,metadata} = await archiveBody(request,corelNative);
      if (scope.habilitado) checkNativeMembers(identity,metadata,scope);
      return json(await backupQueue().stage(identity,request.headers.get('x-job-id'),bytes,metadata));
    }
    const c = config();
    if(action==='backup-kick'){startBackup();return json({accepted:true});}
    if(action==='stage-download'){
      const queue=backupQueue(),job=await queue.job(identity,request.headers.get('x-job-id'));
      return new Response(await queue.bytes(job),{headers:{'Content-Type':'application/octet-stream','X-Content-SHA256':job.sha256,'Cache-Control':'no-store'}});
    }
    // Um CDR antigo do Drive nao representa a revisao agora mantida na estacao.
    if(action==='latest'&&await backupQueue().nativeIsLocal(identity))return json(null);
    if(action==='latest'&&await backupQueue().pending(identity))throw new Refusal('Backup no Drive pendente. Use o arquivo do disco ou aguarde a confirmacao.',409);
    if(action==='upload'&&identity.kind==='native'&&await backupQueue().pending(identity))throw new Refusal('Backup publicado pendente. Aguarde antes de trocar o nativo no Drive.',409);
    const coordinator = new DriveCoordinator({ http: (url: string, options: RequestInit) => measuredFetch('google_drive', url, options), db: measuredDb, token: accessToken,
      root: c.folder_id, batch: action==='upload'?await batchFor(request,authorization,identity.order):null,
      authorize: async () => {} }); // identidade ja validada acima
    if (action==='cdr-begin' || action==='cdr-finish') {
      if (!corelNative) throw new Refusal('Envio direto exclusivo de CDR.');
      const { content, metadata } = await cdrMetadata(request);
      if (scope.habilitado) checkNativeMembers(identity,metadata,scope);
      const jobId = request.headers.get('x-job-id');
      const queue = backupQueue();
      if (jobId !== null) return json(await (action==='cdr-begin'
        ? queue.beginCdrStage(identity,jobId,content,metadata)
        : queue.finishCdrStage(identity,jobId,content,metadata)));
      validateNativeMetadata(identity,metadata);
      if (await queue.pending(identity)) throw new Refusal('Backup publicado pendente. Aguarde antes de trocar o nativo no Drive.',409);
      return json(await (action==='cdr-begin'
        ? coordinator.beginCdr(identity,content)
        : coordinator.verifyCdr(identity,content,{promote:true,metadata})));
    }
    if (action === 'latest') return json(await coordinator.latest(identity));
    if (action === 'conference') {
      if (!corelNative) throw new Refusal('Conferencia exclusiva do CDR.',409);
      return json(await conferenceRevision(measuredDb,coordinator,identity,await permission.json(),model));
    }
    if (action === 'copy-info' || action === 'copy-download') {
      const resolved = await copySource({db:measuredDb,coordinator,queue:backupQueue(),base,resolveDocument,
        authorizeSource:async (order: number, model: number) => {
          const response=await measuredFetch('copy_permission',base+'/rest/v1/rpc/imposition_tracedraw_estado',{
            method:'POST',headers:operatorHeaders,redirect:'error',body:JSON.stringify({p_pedido:order,p_modelo:model})});
          if(!response.ok)throw new Refusal('Pedido de origem nao autorizado.',403);
        }},identity,request.headers.get('x-copy-face'),request.headers.get('x-copy-editor')==='tracedraw');
      if(action==='copy-info')return json(resolved?.info ?? null);
      return await copyBytes(resolved,request.headers.get('x-copy-sha256'),request.headers.get('x-copy-binding'));
    }
    if (action === 'upload') {
      const {bytes,metadata} = await archiveBody(request);
      if (scope?.habilitado) checkNativeMembers(identity,metadata,scope);
      return json(await coordinator.save(identity,bytes,metadata));
    }
    return await coordinator.download(identity, request.headers.get('x-file-id'));
  } catch (error) {
    if (error instanceof Refusal || error instanceof PermanentBackupRefusal) return json({ message: error.message }, error.status);
    // Nao registrar respostas Google, JWT, URLs de arquivos ou segredos.
    return json({ message: 'Servico central nao confirmou a operacao.' }, 502);
  }
});
