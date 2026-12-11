import assert from 'node:assert/strict';
import {checkScope, checkNativeMembers, conferenceRevision} from './document_scope.mjs';
import {copySource} from './copy.mjs';

const identity = {order:25363, model:1012918, document:'modelo-1012918-coreldraw', kind:'native'};
const scope = {documento:'modelo-1012918', escopo:'modelo', modelos:[identity.model],habilitado:true};
const metadata = {editor:'coreldraw', models:[{id:identity.model,pedido:identity.order,produto:7}]};
const none = async () => assert.fail('consulta inesperada');

Deno.test('o mapa que chega ao Drive abrange exatamente os modelos ativos do documento',()=>{
  checkScope(scope,identity.order,identity.model);
  checkNativeMembers(identity,metadata,scope);
  for(const models of [[],[...metadata.models,...metadata.models],[{id:7,pedido:identity.order}],[{id:identity.model,pedido:2}]]){
    assert.throws(()=>checkNativeMembers(identity,{models},scope),/composicao/);
  }
  assert.throws(()=>checkScope({...scope,modelos:[identity.model,7]},identity.order,identity.model));
  assert.throws(()=>checkScope({...scope,documento:'modelo-4'},identity.order,identity.model));
});

Deno.test('conferência de modelo preservado usa o arquivo da sua revisão mesmo após nova publicação no conjunto', async()=>{
  const sha='1'.repeat(64), id='historical_cdr', bytes=312;
  const state={art_origin:'tracedraw',operacao:'op-antiga',manifesto:{editor:'coreldraw',backup_job_id:'job-antigo',native_sha256:sha}};
  const job={metadata,estado:'done',sha256:sha,tamanho:bytes,recibo:{verified:true,id,sha256:sha,size:bytes}};
  async function db(method,path){
    assert.equal(method,'GET');
    const q=new URLSearchParams(path.split('?')[1]);
    if(path.startsWith('imposition_tracedraw_revisoes?')){
      assert.equal(q.get('operacao'),'eq.op-antiga'); assert.equal(q.get('modelo'),'eq.'+identity.model);
      return [{publicado:{arte_url:'frente'}}];
    }
    assert.equal(q.get('id'),'eq.job-antigo');
    assert.equal(q.get('documento'),'eq.'+identity.document);
    assert.equal(q.get('pedido'),'eq.'+identity.order);
    return [job];
  }
  const model={arte_url:'frente'};
  assert.equal((await conferenceRevision(db,{latest:none},identity,state,model)).receipt.id,id);
  await assert.rejects(conferenceRevision(db,{latest:none},identity,state,{arte_url:'frente-nova'}),/mudou/);
  for(const overrides of [{estado:'pending'},{sha256:'2'.repeat(64)},{metadata:{...metadata,models:[]}},
    {metadata:{...metadata,models:[...metadata.models,...metadata.models]}}, {recibo:{...job.recibo,verified:false}}]){
    const dbOverride=(method,path)=>path.startsWith('imposition_tracedraw_backups?')?[{...job,...overrides}]:db(method,path);
    await assert.rejects(conferenceRevision(dbOverride,{latest:none},identity,state,model),/confirmado/);
  }
  assert.equal(await conferenceRevision(none,{latest:none},identity,{...state,manifesto:{editor:'tracedraw'}},{}),null);
});

Deno.test('revisão anterior à fila usa o ID histórico registrado, inclusive depois de trocar o ponteiro',async()=>{
  const id='drive_antigo', sha='7'.repeat(64), model={arte_url:'original'};
  const state={art_origin:'tracedraw',operacao:'op',manifesto:{editor:'coreldraw',native_sha256:sha,drive_id:id}};
  const file={id,kind:'native',order:identity.order,document:identity.document,sha256:sha,size:42};
  const db=async(_,path)=>path.startsWith('imposition_tracedraw_revisoes?')?[{publicado:model}]:[{registro:file}];
  assert.equal((await conferenceRevision(db,{latest:none},identity,state,model)).receipt.id,id);
  file.document='produto-1-coreldraw';
  await assert.rejects(conferenceRevision(db,{latest:none},identity,state,model),/divergente/);
});

Deno.test('conferência legada exige correspondência de todas as origens disponíveis',async()=>{
  const model={arte_url:'frente',verso_arte_url:'verso'};
  const current={metadata:{...metadata,reference:{sources:{[identity.model]:{front:'frente',back:'verso'}}}},receipt:{id:'atual'}};
  const c={latest:async()=>current};
  assert.equal(await conferenceRevision(none,c,identity,{},model),current);
  await assert.rejects(conferenceRevision(none,c,identity,{}, {...model,verso_arte_url:'trocou'}));
});

Deno.test('herança para um acréscimo em branco exige CDR anterior de um único modelo inteiro do mesmo pedido e produto', async()=>{
  const dest={arte_url:null,verso_arte_url:null,modo_pdf:false,id_produto_proposta_origem:8};
  const previous={id:1012597,pedido:identity.order,produto:7};
  const origin={metadata:{editor:'coreldraw',models:[previous]},receipt:{id:'arquivo',sha256:'b'.repeat(64),size:3}};
  let pending=false,reads=0;
  const db=async(_,path)=>path.startsWith('pedidos_modelos?')?[dest]:[{id_produto:7}];
  const deps={db,base:'https://example.invalid',queue:{nativeIsLocal:async()=>false,
    pending:async i=>pending && i.document==='produto-7-coreldraw'},coordinator:{
      latest:async(i,options)=>{
        if(i.document===identity.document)return null;
        assert.equal(i.document,'produto-7-coreldraw');assert.equal(options.singleModel,true);reads++;return origin;
      }
    }};
  const lookup=()=>copySource(deps,identity,'front');
  const info=(await lookup()).info;assert.equal(info.source.model,previous.id);
  origin.metadata.models.push({...previous,id:1});assert.equal(await lookup(),null);
  reads=0; pending=true;assert.equal(await lookup(),null);assert.equal(reads,0);
  pending=false;dest.verso_arte_url='verso';assert.equal(await lookup(),null);assert.equal(reads,0);
});
