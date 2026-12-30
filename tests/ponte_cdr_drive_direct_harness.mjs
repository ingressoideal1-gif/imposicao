import assert from 'node:assert/strict';
import { CDR_DRIVE_LIMIT, DRIVE, DriveCoordinator, hash } from '../supabase/functions/ponte-drive/core.mjs';

const root='synthetic_root_drive';
const folderMime='application/vnd.google-apps.folder';
const session='https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=synthetic';
const tables={imposition_ponte_drive_objetos:new Map(),imposition_ponte_drive_documentos:new Map()};
const files=new Map([[root,{id:root,name:'Arquivos do Imposition',mimeType:folderMime,parents:[DRIVE],driveId:DRIVE,
  trashed:false,capabilities:{canAddChildren:true}}]]);
let sequence=0,location=session,pendingFile;

const db=async(method,path,data)=>{
  const [name,query]=path.split('?');
  const table=tables[name];
  if(method==='POST'){
    if(!table.has(data.chave))table.set(data.chave,structuredClone(data));
    return [];
  }
  const params=new URLSearchParams(query);
  const column=params.has('chave')?'chave':'drive_id';
  const rows=[...table.values()].filter(row=>row[column]===params.get(column).slice(3));
  if(method==='PATCH')for(const row of rows)Object.assign(row,data);
  return structuredClone(rows);
};

function fileOnDrive(metadata,extra={}){
  files.set(metadata.id,{...metadata,driveId:DRIVE,trashed:false,capabilities:{canAddChildren:true,canDownload:true},...extra});
}

const http=async(url,options)=>{
  assert.equal(options.headers.Authorization,'Bearer synthetic');
  assert.equal(options.redirect,'error');
  const remote=new URL(url);
  if(remote.pathname.endsWith('/generateIds'))return Response.json({ids:[`synthetic_${++sequence}`]});
  if(options.method==='POST'){
    assert.equal(typeof options.body,'string','servidor envia somente metadados ao iniciar sessao');
    const metadata=JSON.parse(options.body);
    if(remote.searchParams.get('uploadType')==='resumable'){
      assert.equal(options.headers['X-Upload-Content-Type'],'application/octet-stream');
      assert.match(options.headers['X-Upload-Content-Length'],/^[1-9]\d*$/);
      pendingFile=metadata;
      return new Response(null,{headers:{Location:location}});
    }
    fileOnDrive(metadata);
    return Response.json({id:metadata.id});
  }
  const file=files.get(remote.pathname.split('/').at(-1));
  if(!file)return new Response('',{status:404});
  if(remote.searchParams.get('alt')==='media')return new Response(file.bytes);
  const {bytes,...metadata}=file;
  return Response.json(metadata);
};

const drive=new DriveCoordinator({http,db,token:async()=> 'synthetic',root,authorize:async()=>{}});
const identity={order:123,model:7,document:'produto-9-coreldraw',kind:'native'};
const native=new TextEncoder().encode('CDR de teste');
const proof={sha256:await hash(native),size:native.length};
const metadata={editor:'coreldraw',models:[{id:'7',pedido:'123',produto:'9'}],reference:{corel_pages:[]}};
assert.deepEqual(await drive.beginCdr(identity,proof),{upload_url:session});
await assert.rejects(()=>drive.verifyCdr(identity,proof),/indisponivel/);
assert.equal([...tables.imposition_ponte_drive_documentos.values()][0].native_id,undefined);

// Simula o PUT da estacao diretamente na sessao do Drive, fora do coordenador.
fileOnDrive(pendingFile,{mimeType:'image/x-coreldraw',bytes:native,size:native.length,sha256Checksum:proof.sha256});
const confirmed=await drive.verifyCdr(identity,proof);
assert.equal(confirmed.id,pendingFile.id);
assert.equal(confirmed.sha256,proof.sha256);
assert.equal([...tables.imposition_ponte_drive_documentos.values()][0].native_id,undefined);
assert.deepEqual(await drive.beginCdr(identity,proof),{upload_url:null});
assert.deepEqual(await drive.downloadCdr(identity,proof),native);
await drive.verifyCdr(identity,proof,{promote:true,metadata});
assert.deepEqual(await drive.latest(identity),{receipt:confirmed,metadata});

await assert.rejects(()=>drive.verifyCdr({...identity,order:124},proof),/Reserva/);
await assert.rejects(()=>drive.verifyCdr(identity,{...proof,size:proof.size+1}),/Reserva/);
assert.equal(CDR_DRIVE_LIMIT,30_000_000);
await assert.rejects(()=>drive.beginCdr(identity,{...proof,size:30_000_001}),/tamanho/);
await assert.rejects(()=>drive.verifyCdr(identity,{...proof,size:30_000_001}),/tamanho/);
await assert.rejects(()=>drive.beginCdr({...identity,document:'produto-9'},proof),/Identidade/);
files.get(confirmed.id).bytes=new Uint8Array(native.length);
await assert.rejects(()=>drive.downloadCdr(identity,proof),/Integridade/);
files.get(confirmed.id).sha256Checksum='0'.repeat(64);
await assert.rejects(()=>drive.beginCdr(identity,proof),/Integridade/);

const nextProof={...proof,sha256:'a'.repeat(64)};
for(const url of [session.replace('www.googleapis.com','www.googleapis.com.evil.example'),
  session+'&access_token=synthetic',session+'&upload_id=another',session+'#invalid',session.replace('/files?','/other?'),
  session+'#',session+'&%41CCESS_TOKEN=synthetic',session+'&provider_option=1&provider_option=2',session+'&fields=modifiedTime']){
  location=url;
  await assert.rejects(()=>drive.beginCdr(identity,nextProof),/Sessao de envio do Drive invalida/);
}
location=`${session}&supportsAllDrives=true&fields=id`;
assert.deepEqual(await drive.beginCdr(identity,nextProof),{upload_url:location});
const stationSession=location;
location+='&provider_option=synthetic-option';
assert.deepEqual(await drive.beginCdr(identity,nextProof),{upload_url:stationSession});
assert.equal([...tables.imposition_ponte_drive_documentos.values()][0].native_id,confirmed.id);
// Sessão, verificação e leitura com o tamanho máximo real em memória.
location=session;
const full=new Uint8Array(30_000_000);
const maxProof={size:full.length,sha256:await hash(full)};
assert.deepEqual(await drive.beginCdr(identity,maxProof),{upload_url:session});
fileOnDrive(pendingFile,{bytes:full,size:full.length,sha256Checksum:maxProof.sha256});
assert.equal((await drive.verifyCdr(identity,maxProof)).size,full.length);
assert.deepEqual(await drive.downloadCdr(identity,maxProof),full);
console.log('OK: envio direto de CDR, recibo, ponteiro, integridade, idempotencia e URL restrita');
