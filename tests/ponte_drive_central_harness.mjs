import assert from 'node:assert/strict';
import {DriveCoordinator,DRIVE,Refusal,hash,fileIdentity} from '../supabase/functions/ponte-drive/core.mjs';

function environment(){
  const root='root_synthetic_12345',tables={imposition_ponte_drive_objetos:new Map(),imposition_ponte_drive_documentos:new Map()};
  const files=new Map([[root,{id:root,name:'Arquivos do Imposition',mimeType:'application/vnd.google-apps.folder',parents:[DRIVE],driveId:DRIVE,trashed:false,capabilities:{canAddChildren:true}}]]);
  let sequence=0,uploads=0,rootReads=0;
  const db=async(method,path,data)=>{
    const [name,query]=path.split('?'),table=tables[name];assert.ok(table);
    if(method==='POST'){if(!table.has(data.chave))table.set(data.chave,structuredClone(data));return [];}
    const params=new URLSearchParams(query),field=params.has('chave')?'chave':'drive_id',value=params.get(field).slice(3);
    if(method==='PATCH'){
      const rows=[...table.values()].filter(row=>row[field]===value);
      for(const row of rows)Object.assign(row,data);
      return structuredClone(rows);
    }
    return [...table.values()].filter(row=>row[field]===value);
  };
  const http=async(url,options)=>{
    assert.equal(options.redirect,'error');assert.equal(options.headers.Authorization,'Bearer synthetic');
    const u=new URL(url);
    if(u.pathname.endsWith('/'+root))rootReads++;
    if(u.pathname.endsWith('/generateIds'))return Response.json({ids:['synthetic_'+String(++sequence).padStart(10,'0')]});
    if(options.method==='POST'){
      let meta,bytes;
      if(options.body instanceof Blob){
        const text=await options.body.text();meta=JSON.parse(text.match(/\r\n\r\n(\{[^\r\n]+\})\r\n--/)[1]);
        const last=text.split('\r\n\r\n')[2];bytes=new TextEncoder().encode(last.slice(0,last.lastIndexOf('\r\n--')));uploads++;
      }else meta=JSON.parse(options.body);
      if(files.has(meta.id))return new Response('',{status:409});
      files.set(meta.id,{...meta,driveId:DRIVE,trashed:false,capabilities:{canAddChildren:true,canDownload:true},
        ...(bytes?{size:bytes.length,sha256Checksum:await hash(bytes),bytes}: {})});
      return Response.json({id:meta.id});
    }
    const file=files.get(u.pathname.split('/').at(-1));
    if(!file)return new Response('',{status:404});
    if(u.searchParams.get('alt')==='media')return new Response(file.bytes);
    return Response.json(file);
  };
  const coordinator=(batch=null)=>new DriveCoordinator({http,db,token:async()=> 'synthetic',root,authorize:async()=>{},clock:()=>new Date('2026-10-28T00:00:00Z'),batch});
  return {coordinator,files,tables,uploads:()=>uploads,rootReads:()=>rootReads};
}
const e=environment(),identity={order:123,document:'modelo-7',kind:'front',model:7},bytes=new TextEncoder().encode('%PDF-synthetic');
const a=await e.coordinator().save(identity,bytes);
const b=await e.coordinator().save(identity,bytes);
assert.deepEqual(a,b);assert.equal(e.uploads(),1,'duas estacoes reutilizam a mesma reserva');
assert.equal(a.verified,true);
const download=await e.coordinator().download(identity,a.id);
assert.deepEqual(new Uint8Array(await download.arrayBuffer()),bytes);
await assert.rejects(()=>e.coordinator().download({...identity,order:124},a.id),e=>e instanceof Refusal&&e.status===403);
e.files.get(a.id).sha256Checksum='0'.repeat(64);
await assert.rejects(()=>e.coordinator().download(identity,a.id),/Integridade/);
const denied=new DriveCoordinator({root:'root_synthetic_12345',http:()=>assert.fail('Google antes da permissao'),db:()=>assert.fail('DB antes da permissao'),token:()=>assert.fail('token antes da permissao'),authorize:async()=>{throw new Refusal('negado',403);}});
await assert.rejects(()=>denied.save(identity,bytes),/negado/);
assert.throws(()=>fileIdentity('1&select=*','modelo-7','front'));
assert.throws(()=>fileIdentity(123,'produto-1','back'));
const native={order:123,document:'produto-9',kind:'native',model:7};
assert.equal(await e.coordinator().latest(native),null);
const one=new TextEncoder().encode('{"synthetic":1}'),two=new TextEncoder().encode('{"synthetic":2}');
const r1=await e.coordinator().save(native,one,{models:[{id:'7'}],reference:null});
const r2=await e.coordinator().save(native,two,{models:[{id:'7'}],reference:null});
assert.equal((await e.coordinator().latest(native)).receipt.id,r2.id);
await e.coordinator().save(native,one,{reference:null,models:[{id:'7'}]});
assert.equal((await e.coordinator().latest(native)).receipt.id,r1.id,'retorno a bytes existentes atualiza a revisao corrente');
console.log('Central Drive: idempotencia multiestacao, integridade, escopo e autorizacao OK');
const cdrIdentity={...native,document:'produto-9-coreldraw'};
await assert.rejects(()=>e.coordinator().save(cdrIdentity,two,{models:[{id:'7'}]}),/Editor/);
const cdr=await e.coordinator().save(cdrIdentity,two,{models:[{id:'7'}],editor:'coreldraw'});
assert.notEqual(cdr.id,r2.id);
assert.equal((await e.coordinator().latest(native)).receipt.id,r1.id);
assert.equal((await e.coordinator().latest(cdrIdentity)).receipt.id,cdr.id);
assert.ok(e.files.get(cdr.id).name.endsWith('.cdr'));
e.files.get(cdr.id).mimeType='image/x-coreldraw';
assert.equal((await e.coordinator().latest(cdrIdentity)).receipt.id,cdr.id);
await e.coordinator().save(cdrIdentity,two,{models:[{id:'7'}],editor:'coreldraw'});
assert.deepEqual(new Uint8Array(await (await e.coordinator().download(cdrIdentity,cdr.id)).arrayBuffer()),two);
e.files.get(cdr.id).sha256Checksum='0'.repeat(64);
await assert.rejects(()=>e.coordinator().latest(cdrIdentity),/Integridade/);
e.files.get(cdr.id).sha256Checksum=await hash(two);
e.files.get(r1.id).mimeType='image/x-coreldraw';
await assert.rejects(()=>e.coordinator().latest(native),/Objeto remoto/);
e.files.get(r1.id).mimeType='application/octet-stream';
await assert.rejects(()=>e.coordinator().download(native,cdr.id),/pertence/);
console.log('CorelDRAW: CDR separado de TraceDraw, ponteiros independentes e leitura cruzada recusada OK');
const cached=environment(),batch=new Map();
const results=await Promise.all([7,8].map(model=>cached.coordinator(batch).save({...identity,model,document:'modelo-'+model},bytes)));
assert.equal(cached.rootReads(),1,'uma validacao da raiz por lote compartilhado');
await cached.coordinator(batch).save(identity,bytes);
assert.equal(cached.uploads(),2,'hash repetido nao reenvia conteudo');
cached.files.get(results[0].id).sha256Checksum='0'.repeat(64);
await assert.rejects(()=>cached.coordinator(batch).save(identity,bytes),/Integridade/,'cache nao dispensa integridade de cada arquivo');
await cached.coordinator(new Map()).save({...identity,model:9,document:'modelo-9'},bytes);
assert.equal(cached.rootReads(),2,'outro lote revalida a raiz');

const tdraw = e.files.get(r1.id);
tdraw.mimeType = 'application/x-gzip';
const uploadCount = e.uploads();
assert.deepEqual(await e.coordinator().save(native,one,{reference:null,models:[{id:'7'}]}),r1);
assert.equal(e.uploads(),uploadCount,'o retry confirma a reserva .tdraw existente');
assert.equal((await e.coordinator().latest(native)).receipt.id,r1.id);
assert.deepEqual(new Uint8Array(await (await e.coordinator().download(native,r1.id)).arrayBuffer()),one);
tdraw.sha256Checksum = '0'.repeat(64);
await assert.rejects(()=>e.coordinator().latest(native),/Integridade/);
tdraw.sha256Checksum = await hash(one);
tdraw.capabilities.canDownload = false;
await assert.rejects(()=>e.coordinator().latest(native),/Integridade/);
tdraw.capabilities.canDownload = true;
const key = tdraw.appProperties.impositionKey;
tdraw.appProperties.impositionKey = 'synthetic-wrong-key';
await assert.rejects(()=>e.coordinator().latest(native),/Objeto remoto/);
tdraw.appProperties.impositionKey = key;
tdraw.mimeType = 'application/json';
await assert.rejects(()=>e.coordinator().latest(native),/Objeto remoto/);
e.files.get(cdr.id).mimeType = 'application/x-gzip';
await assert.rejects(()=>e.coordinator().latest(cdrIdentity),/Objeto remoto/);
e.files.get(a.id).sha256Checksum = await hash(bytes);
e.files.get(a.id).mimeType = 'application/x-gzip';
await assert.rejects(()=>e.coordinator().download(identity,a.id),/Objeto remoto/);
console.log('TraceDraw: MIME gzip do Drive aceita a reserva existente e preserva as verificacoes de integridade');
