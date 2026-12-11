// Sem credenciais ou efeitos no carregamento. Dependencias injetadas nos testes.
import {validateNativeMetadata} from './backup_contract.mjs';

export const LIMIT=30*1024*1024;
export const CDR_DRIVE_LIMIT=25_000_000;
export const CDR_UPLOAD_LIMIT=15_000_000;
export const DRIVE='0ADXttXPZElRUUk9PVA';
const API='https://www.googleapis.com/drive/v3/files';
const UPLOAD='https://www.googleapis.com/upload/drive/v3/files';
const FOLDER='application/vnd.google-apps.folder';
const FIELDS='id,name,parents,driveId,mimeType,trashed,size,sha256Checksum,appProperties,capabilities(canAddChildren,canDownload)';
export class Refusal extends Error {
  constructor(message,status=400){super(message);this.status=status;}
}
export function integer(value){
  if(!/^[1-9][0-9]{0,14}$/.test(String(value))||!Number.isSafeInteger(Number(value)))throw new Refusal('Identidade invalida.');
  return Number(value);
}
export function fileIdentity(order,document,kind){
  order=integer(order);
  if(typeof document!=='string'||!/^(modelo|produto)-[1-9][0-9]{0,14}(-coreldraw)?$/.test(document))throw new Refusal('Documento invalido.');
  if(!['native','front','back'].includes(kind)||(kind!=='native'&&!document.startsWith('modelo-')))throw new Refusal('Tipo de arquivo invalido.');
  return {order,document,kind};
}
export async function hash(bytes){
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(v=>v.toString(16).padStart(2,'0')).join('');
}
const key=async text=>hash(new TextEncoder().encode(text));
const validId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{10,128}$/.test(id);
const stable=value=>JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)
  ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);

function cdrIdentity(identity,{sha256,size}){
  const file=fileIdentity(identity.order,identity.document,identity.kind);
  if(file.kind!=='native'||!file.document.endsWith('-coreldraw')||
      typeof sha256!=='string'||!/^[a-f0-9]{64}$/.test(sha256)||
      !Number.isSafeInteger(size)||size<=0||size>=CDR_DRIVE_LIMIT)
    throw new Refusal('Identidade ou tamanho do CDR invalido.');
  return file;
}

function cdrUploadUrl(location){
  const invalid=()=>new Refusal('Sessao de envio do Drive invalida.',502);
  let url;
  try { url=new URL(location??''); } catch { throw invalid(); }
  if(!location.startsWith(UPLOAD+'?')||url.username||url.password||location.includes('#'))throw invalid();
  const query=url.searchParams;
  const allowed={uploadType:'resumable',supportsAllDrives:'true',fields:'id'};
  if(query.get('uploadType')!=='resumable'||!/^[A-Za-z0-9_-]{1,2048}$/.test(query.get('upload_id')??''))
    throw invalid();
  const session=new URL(UPLOAD);
  const credentialFields=['access_token','oauth_token','id_token','refresh_token','token','key','api_key','client_secret','authorization'];
  for(const [name,value] of query){
    if(query.getAll(name).length!==1||credentialFields.includes(name.toLowerCase()))throw invalid();
    if(name==='upload_id')session.searchParams.set(name,value);
    else if(Object.hasOwn(allowed,name)){
      if(allowed[name]!==value)throw invalid();
      session.searchParams.set(name,value);
    }
  }
  // A estação recebe somente os parâmetros do contrato de upload que já suporta.
  return session.href;
}

function fileMetadata(record){
  return {id:record.id,name:record.name,parents:record.parents,mimeType:record.mimeType,
    appProperties:{impositionKey:record.key,sha256:record.sha256}};
}

function fileReceipt(record){
  return {id:record.id,sha256:record.sha256,verified:true,drive_id:DRIVE,folder_id:record.parents[0],
    month:record.month,size:record.size};
}

export class DriveCoordinator {
  constructor({http,db,token,root,authorize,clock=()=>new Date(),batch=/** @type {Map<string, Promise<any>> | null} */ (null)}){
    if(!validId(root))throw new Refusal('Destino central nao configurado.',503);
    Object.assign(this,{http,db,token,root,authorize,clock,batch});
  }
  async once(name,work){
    if(!this.batch)return work();
    const k=this.root+'/'+name;
    if(!this.batch.has(k)) {
      const pending=Promise.resolve().then(work).catch(error=>{this.batch.delete(k);throw error;});
      this.batch.set(k,pending);
    }
    return this.batch.get(k);
  }
  async google(url,options={}){
    return this.http(url,{...options,redirect:'error',headers:{...options.headers,Authorization:'Bearer '+await this.token()}});
  }
  async metadata(id){
    if(!validId(id))throw new Refusal('Arquivo invalido.');
    const r=await this.google(`${API}/${id}?supportsAllDrives=true&fields=${encodeURIComponent(FIELDS)}`);
    if(!r.ok)throw new Refusal('Arquivo indisponivel no Drive.',502);
    return r.json();
  }
  async destination(){
    return this.once('destination',()=>this.checkDestination());
  }
  async checkDestination(){
    const m=await this.metadata(this.root);
    if(m.id!==this.root||m.driveId!==DRIVE||m.trashed!==false||m.mimeType!==FOLDER||!m.capabilities?.canAddChildren||
      !(this.root===DRIVE||(m.parents?.length===1&&m.parents[0]===DRIVE&&m.name==='Arquivos do Imposition')))
      throw new Refusal('Destino central perdeu a configuracao aprovada.',409);
  }
  async check(record){
    const m=await this.metadata(record.id);
    // Google identifies uploaded CDR bytes even when sent as octet-stream.
    // Accept that exact native format only; all identity and hash checks remain.
    const corelMime=record.kind==='native'&&record.document?.endsWith('-coreldraw')&&
      record.name?.endsWith('.cdr')&&record.mimeType==='application/octet-stream'&&m.mimeType==='image/x-coreldraw';
    // Drive recognizes compressed TraceDraw documents as gzip.
    const tdrawMime=record.kind==='native'&&/^(?:modelo|produto)-[1-9][0-9]{0,14}$/.test(record.document)&&
      record.name?.endsWith('.tdraw')&&record.mimeType==='application/octet-stream'&&m.mimeType==='application/x-gzip';
    if(m.driveId!==DRIVE||m.trashed!==false||m.name!==record.name||(!corelMime&&!tdrawMime&&m.mimeType!==record.mimeType)||
       m.parents?.length!==1||m.parents[0]!==record.parents[0]||m.appProperties?.impositionKey!==record.key)
      throw new Refusal('Objeto remoto diverge do registro.',409);
    if(record.sha256&&(Number(m.size)!==record.size||m.sha256Checksum!==record.sha256||!m.capabilities?.canDownload))
      throw new Refusal('Integridade do arquivo remoto nao confirmada.',409);
    return m;
  }
  async reserve(k,record){
    let rows=await this.db('GET',`imposition_ponte_drive_objetos?chave=eq.${k}&select=registro`);
    if(!rows.length){
      const r=await this.google(API+'/generateIds?count=1&space=drive&type=files');
      if(!r.ok)throw new Refusal('Reserva de arquivo indisponivel.',502);
      const id=(await r.json()).ids?.[0];if(!validId(id))throw new Refusal('Reserva invalida.',502);
      await this.db('POST','imposition_ponte_drive_objetos?on_conflict=chave',{chave:k,drive_id:id,registro:{...record,id}},'resolution=ignore-duplicates,return=representation');
      rows=await this.db('GET',`imposition_ponte_drive_objetos?chave=eq.${k}&select=registro`);
    }
    if(rows.length!==1)throw new Refusal('Reserva nao confirmada.',409);
    const saved=rows[0].registro;
    for(const field of Object.keys(record))if(stable(saved[field])!==stable(record[field]))throw new Refusal('Identidade divergente.',409);
    return saved;
  }
  async exists(record){
    const r=await this.google(`${API}/${record.id}?supportsAllDrives=true&fields=id`);
    if(r.status===404)return false;
    if(!r.ok)throw new Refusal('Existencia remota nao confirmada.',502);
    return true;
  }
  async folder(parent,name){
    return this.once('folder/'+parent+'/'+name,()=>this.checkedFolder(parent,name));
  }
  async checkedFolder(parent,name){
    const k=await key(parent+'/'+name);
    const record=await this.reserve(k,{key:k,name,mimeType:FOLDER,parents:[parent]});
    if(!await this.exists(record)){
      const r=await this.google(API+'?supportsAllDrives=true',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({id:record.id,name,mimeType:FOLDER,parents:[parent],appProperties:{impositionKey:k}})});
      if(!r.ok&&r.status!==409)throw new Refusal('Pasta nao confirmada.',502);
    }
    await this.check(record);return record;
  }
  async reserveFile({order,document,kind},digest,size){
    await this.destination();
    const docKey=await key(`${this.root}/${order}/${document}`);
    await this.db('POST','imposition_ponte_drive_documentos?on_conflict=chave',
      {chave:docKey,mes:this.clock().toISOString().slice(0,7).replace('-','/')},'resolution=ignore-duplicates,return=representation');
    const months=await this.db('GET',`imposition_ponte_drive_documentos?chave=eq.${docKey}&select=mes`);
    if(months.length!==1||!/^\d{4}\/(0[1-9]|1[0-2])$/.test(months[0].mes))throw new Refusal('Mes nao confirmado.',409);
    const month=months[0].mes;let parent=this.root;const chain=[];
    for(const name of [...month.split('/'),`Pedido ${order}`,document]){
      const folder=await this.folder(parent,name);chain.push(folder);parent=folder.id;
    }
    const mime=kind==='native'?'application/octet-stream':'application/pdf';
    const k=await key(`${this.root}/${order}/${document}/${kind}/${digest}`);
    const record=await this.reserve(k,{key:k,name:`${kind}-${digest}.${kind==='native'?(document.endsWith('-coreldraw')?'cdr':'tdraw'):'pdf'}`,
      mimeType:mime,parents:[parent],size,sha256:digest,order,document,kind,month});
    return {record,docKey,chain};
  }
  async promoteNative(docKey,record,metadata){
    const persisted=await this.db('PATCH',`imposition_ponte_drive_documentos?chave=eq.${docKey}&select=chave,native_id,native_metadata`,
      {native_id:record.id,native_metadata:metadata});
    if(persisted?.length!==1||persisted[0].native_id!==record.id||persisted[0].chave!==docKey)
      throw new Refusal('Revisao nativa nao confirmada.',409);
  }
  async save(identity,bytes,metadata={}){
    if(identity.kind==='native'&&identity.document.endsWith('-coreldraw')&&bytes.length>=CDR_DRIVE_LIMIT)
      throw new Refusal('CDR de 25 MB ou mais deve permanecer na estacao.');
    const file=fileIdentity(identity.order,identity.document,identity.kind);
    const {document,kind}=file;
    // Autoridade do pedido/produto e verificada no servidor antes de Google/DB.
    await this.authorize(identity);
    if(kind!=='native'&&Object.keys(metadata).length)throw new Refusal('Metadados fora do contrato.');
    if(kind==='native')validateNativeMetadata(identity,metadata);
    if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>LIMIT)throw new Refusal('Arquivo excede 30 MiB.');
    if(kind!=='native'&&new TextDecoder().decode(bytes.subarray(0,5))!=='%PDF-')throw new Refusal('PDF invalido.');
    const {record,docKey,chain}=await this.reserveFile(file,await hash(bytes),bytes.length);
    if(!await this.exists(record)){
      const boundary='imposition_'+crypto.randomUUID().replaceAll('-','');
      const body=new Blob([`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(fileMetadata(record))}\r\n--${boundary}\r\nContent-Type: ${record.mimeType}\r\n\r\n`,bytes,`\r\n--${boundary}--\r\n`]);
      const r=await this.google(UPLOAD+'?supportsAllDrives=true&uploadType=multipart&fields=id',
        {method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body});
      if(!r.ok&&r.status!==409)throw new Refusal('Upload nao confirmado; repetir preserva o ID.',502);
    }
    await this.check(record);
    if(!this.batch)for(const folder of chain)await this.check(folder);
    await this.destination();
    if(kind==='native')await this.promoteNative(docKey,record,metadata);
    return fileReceipt(record);
  }
  async beginCdr(identity,proof){
    const file=cdrIdentity(identity,proof);
    if(proof.size>=CDR_UPLOAD_LIMIT)throw new Refusal('CDR de 15 MB ou mais deve permanecer na estacao.',409);
    await this.authorize(identity);
    const {record}=await this.reserveFile(file,proof.sha256,proof.size);
    if(await this.exists(record)){
      await this.check(record);
      return {upload_url:null};
    }
    const response=await this.google(UPLOAD+'?supportsAllDrives=true&uploadType=resumable&fields=id',{
      method:'POST',headers:{'Content-Type':'application/json; charset=UTF-8','X-Upload-Content-Type':record.mimeType,
        'X-Upload-Content-Length':String(record.size)},body:JSON.stringify(fileMetadata(record))});
    if(response.status===409&&await this.exists(record)){
      await this.check(record);
      return {upload_url:null};
    }
    if(!response.ok)throw new Refusal('Sessao de envio do CDR nao confirmada.',502);
    return {upload_url:cdrUploadUrl(response.headers.get('Location'))};
  }
  async findCdr(identity,proof){
    const {order,document,kind}=cdrIdentity(identity,proof);
    await this.authorize(identity);
    const k=await key(`${this.root}/${order}/${document}/${kind}/${proof.sha256}`);
    const rows=await this.db('GET',`imposition_ponte_drive_objetos?chave=eq.${k}&select=registro`);
    const record=rows[0]?.registro;
    if(rows.length!==1||!validId(record?.id)||record.key!==k||record.order!==order||record.document!==document||
        record.kind!==kind||record.sha256!==proof.sha256||record.size!==proof.size||
        record.name!==`native-${proof.sha256}.cdr`||record.mimeType!=='application/octet-stream'||
        !Array.isArray(record.parents)||record.parents.length!==1||!validId(record.parents[0]))
      throw new Refusal('Reserva do CDR nao confirmada.',409);
    return record;
  }
  async verifyCdr(identity,proof,{promote=false,metadata={}}={}){
    const record=await this.findCdr(identity,proof);
    await this.destination();
    await this.check(record);
    await this.checkParents(record);
    if(promote){
      validateNativeMetadata(identity,metadata);
      const docKey=await key(`${this.root}/${record.order}/${record.document}`);
      await this.promoteNative(docKey,record,metadata);
    }
    return fileReceipt(record);
  }
  async downloadCdr(identity,proof){
    const record=await this.findCdr(identity,proof);
    const response=await this.downloadRecord(record);
    const reader=response.body?.getReader();
    if(!reader)throw new Refusal('Conteudo do CDR indisponivel.',502);
    const bytes=new Uint8Array(record.size);
    let offset=0;
    try {
      while(true){
        const {done,value}=await reader.read();
        if(done)break;
        if(offset+value.length>bytes.length)throw new Refusal('Integridade do CDR nao confirmada.',409);
        bytes.set(value,offset);
        offset+=value.length;
      }
    } finally {
      await reader.cancel().catch(()=>{});
      reader.releaseLock();
    }
    if(offset!==bytes.length||await hash(bytes)!==record.sha256)throw new Refusal('Integridade do CDR nao confirmada.',409);
    return bytes;
  }
  async latest(identity,{singleModel=false}={}){
    const {order,document,kind}=fileIdentity(identity.order,identity.document,identity.kind);
    await this.authorize(identity);
    if(kind!=='native')throw new Refusal('Consulta exclusiva do documento nativo.');
    const docKey=await key(`${this.root}/${order}/${document}`);
    const docs=await this.db('GET',`imposition_ponte_drive_documentos?chave=eq.${docKey}&select=native_id,native_metadata`);
    if(!docs.length)return null;
    // Uma origem opcional só precisa de acesso ao Drive se o mapa confirmar um único modelo.
    if(singleModel && docs.length===1 && (!docs[0].native_id || docs[0].native_metadata?.models?.length!==1))return null;
    if(docs.length!==1||!validId(docs[0].native_id))throw new Refusal('Documento reservado ainda sem nativo confirmado. Conclua a atualizacao na estacao de origem.',409);
    const rows=await this.db('GET',`imposition_ponte_drive_objetos?drive_id=eq.${docs[0].native_id}&select=registro`);
    if(rows.length!==1)throw new Refusal('Registro nativo ambiguo.',409);
    const r=rows[0].registro;
    if(r.order!==order||r.document!==document||r.kind!==kind)throw new Refusal('Registro nativo divergente.',409);
    await this.destination();await this.check(r);
    return {receipt:{id:r.id,sha256:r.sha256,size:r.size,verified:true,drive_id:DRIVE,folder_id:r.parents[0],month:r.month},metadata:docs[0].native_metadata||{}};
  }
  async download(identity,id){
    await this.authorize(identity);
    if(!validId(id))throw new Refusal('Arquivo invalido.');
    const rows=await this.db('GET',`imposition_ponte_drive_objetos?drive_id=eq.${id}&select=registro`);
    if(rows.length!==1)throw new Refusal('Arquivo nao registrado.',404);
    const record=rows[0].registro;
    if(record.order!==identity.order||record.document!==identity.document||record.kind!==identity.kind||!record.sha256)
      throw new Refusal('Arquivo nao pertence ao documento.',403);
    return this.downloadRecord(record);
  }
  async checkParents(record){
    let parent=record.parents[0],depth=0;
    while(parent!==this.root){
      if(++depth>4)throw new Refusal('Cadeia invalida.',409);
      const folders=await this.db('GET',`imposition_ponte_drive_objetos?drive_id=eq.${parent}&select=registro`);
      if(folders.length!==1||folders[0].registro.mimeType!==FOLDER)throw new Refusal('Pasta nao registrada.',409);
      await this.check(folders[0].registro);parent=folders[0].registro.parents[0];
    }
  }
  async downloadRecord(record){
    await this.destination();await this.check(record);
    await this.checkParents(record);
    const r=await this.google(`${API}/${record.id}?supportsAllDrives=true&alt=media`);
    if(!r.ok)throw new Refusal('Download indisponivel.',502);
    // A estacao confere tamanho/hash antes de abrir, sem chave Google na resposta.
    return new Response(r.body,{headers:{'Content-Type':'application/octet-stream','Cache-Control':'no-store',
      'X-Content-SHA256':record.sha256,'X-Content-Size':String(record.size)}});
  }
}
