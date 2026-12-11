const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

class Element {
  children = [];
  style = {};
  dataset = {};
  isConnected = true;
  append(...nodes) { for (const n of nodes) { n.parentElement = this; this.children.push(n); } }
  remove() { this.isConnected=false; this.parentElement.children=this.parentElement.children.filter(node=>node!==this); }
  setAttribute() {}
}

async function run() {
  const order = 25363, old = 1012597, added = 1012918;
  const models = [old,added].map(id => ({id,arte_url:'frente/'+id,verso_arte_url:'verso/'+id}));
  const storage = new Map();
  const window = {}, document = {createElement:()=>new Element(),createTextNode:text=>({textContent:text})};
  vm.runInNewContext(fs.readFileSync('frontend/tracedraw-integracao.js','utf8'), {
    window, document, crypto:webcrypto, localStorage:{
      getItem:k=>storage.get(k), setItem:(k,v)=>storage.set(k,v), removeItem:k=>storage.delete(k)
    }
  });
  const api=window.ImpositionTraceDraw, group=[old,1012500], calls=[];
  let mode='ok', reloads=0, confirm=false;
  api.configure({
    confirmRecovery:async()=>confirm,
    canEdit:()=>true, compose:async b=>{calls.push(['amostra',b.model]);return {front:'amostra'};},
    reload:async()=>{reloads++;}, resolveDocument:async b=>mode==='fora do piloto' ?
      {documento:'produto-1',escopo:'produto',modelos:[old,added],habilitado:false} : Number(b.model)===added ?
      {documento:'modelo-'+added,escopo:'modelo',modelos:[added],habilitado:true,nova_reserva_pausada:mode==='pausado'} :
      {documento:'produto-1',escopo:'produto',modelos:group,habilitado:true},
    request:async(action,b)=>{
      calls.push([action,b.model]);
      if(mode==='fora do piloto'){
        assert.equal(b.document_scope_v2,undefined);
        return {message:'abertura anterior'};
      }
      assert.equal(b.document_scope_v2,true);
      const reply={documento:b.documento,document_models:b.model===added?[added]:group};
      if (action==='prepare' && mode.startsWith('replay')) return {...reply,recovered:true,unchanged:true,confirmed:true,
        atomic_document:true,models:[added],drafts:[],receipts:[{pedido:order,modelo:mode==='replay inválido'?old:added,operacao:'anterior'}]};
      if(action==='prepare' && mode==='somente conferir') {
        assert.equal(b.confirm_pending_only,true); assert.equal(b.use_open_editor,undefined); assert.equal(b.editor,'coreldraw');
        return {...reply,recovered:true,unchanged:true,confirmed:true,atomic_document:true,models:[added],drafts:[],
          receipts:[{pedido:order,modelo:added,operacao:'operacao-1'}]};
      }
      if (mode==='recuperar') {
        if(action==='prepare')throw Object.assign(Error('Página protegida divergente'),{code:'protected_art_mismatch',editor:'tracedraw'});
        assert.equal(action,'open_cdr'); assert.equal(b.origin,'recovery');
        return {...reply,message:'Cópia aberta.',recovery_draft:'Rascunho anterior.tdraw'};
      }
      if(action==='prepare')return {...reply,atomic_document:mode!=='sequencial',drafts:[
        {model:mode==='intruso'?old:b.model,operation:'operacao-1',files:{front:'pdf'}}
      ]};
      if(action==='publish_document'){
        assert.deepEqual(Array.from(b.parts,p=>p.model),[added]);
        if(mode==='resposta perdida')throw Error('resposta perdida');
        return {...reply,pedido:order,confirmed:true,receipts:[{pedido:order,modelo:added,operacao:'operacao-1'}]};
      }
      if(mode==='sem mapa')return {message:'aberto'};
      if(mode==='nova colagem')api.artPasted('os',old,'frente');
      return {...reply,document_sources:{
        [old]:{front:'frente/'+old,back:mode==='verso antigo'?'antigo':'verso/'+old}
      }};
    }
  });
  const hosts=models.map(()=>new Element()), anchors=hosts.map(host=>{const a=new Element();host.append(a);return a;});
  api.mount({id:'amostras-itens-container',querySelector:s=>anchors[Number(s.split('-').at(-1))]},order,models,'os');
  const [,corel,trace,update,,oldFeedback]=hosts[0].children[1].children;
  const addedUpdate=hosts[1].children[1].children[3], addedFeedback=hosts[1].children[1].children[5];
  api.artPasted('os',old,'frente'); api.artPasted('os',old,'verso');
  await update.onclick();
  assert.match(oldFeedback.textContent,/1012597 \(frente e verso\)/);
  await addedUpdate.onclick();
  assert.deepEqual(calls,[['prepare',added],['amostra',String(added)],['publish_document',added]]);
  calls.length=0;
  mode='pausado'; await addedUpdate.onclick(); assert.match(addedFeedback.textContent,/1012918 aguarda/);
  assert.equal(calls.length,0);
  for(const [scenario,message] of [['intruso',/Mapa de publicação/],['sequencial',/atômica/]]){
    mode=scenario; await addedUpdate.onclick();
    assert.match(addedFeedback.textContent,message);
    assert.deepEqual(calls.splice(0),[['prepare',added]]);
  }
  mode='replay inválido'; await addedUpdate.onclick(); assert.match(addedFeedback.textContent,/recibos/);
  assert.equal(reloads,1);
  mode='replay'; await addedUpdate.onclick(); assert.match(addedFeedback.textContent,/anterior confirmada/);
  assert.equal(reloads,2); assert.deepEqual(calls.splice(0),[['prepare',added],['prepare',added]]);
  mode='recuperar'; await addedUpdate.onclick();
  const recovery=hosts[1].children[1].children.find(b=>b.textContent==='Criar cópia pelos PDFs vigentes');
  assert.ok(recovery); await recovery.onclick(); assert.match(addedFeedback.textContent,/protegida/);
  assert.deepEqual(calls.splice(0),[['prepare',added]]);
  confirm=true; await recovery.onclick(); assert.match(addedFeedback.textContent,/Rascunho anterior\.tdraw/);
  assert.equal(recovery.isConnected,false); assert.deepEqual(calls.splice(0),[['open_cdr',added]]);
  mode='resposta perdida'; await addedUpdate.onclick(); assert.match(addedFeedback.textContent,/resposta perdida/);
  models[1].impressao='Impresso'; api.refresh();
  const check=hosts[1].children[1].children.find(b=>b.textContent==='Conferir envio anterior');
  assert.ok(addedUpdate.disabled && !check.disabled);
  mode='somente conferir'; calls.length=0; await check.onclick();
  assert.match(addedFeedback.textContent,/anterior confirmada/); assert.equal(check.isConnected,false);
  assert.deepEqual(calls.splice(0),[['prepare',added]]);
  const key='imposition_corel_colagem_'+order+'_'+old;
  mode='sem mapa'; await trace.onclick();
  assert.match(oldFeedback.textContent,/não confirmou/);
  assert.equal(storage.get(key),'1'); assert.ok(storage.has(key+'_back') && storage.has(key+'_front'));
  mode='verso antigo'; await trace.onclick();
  assert.ok(storage.has(key+'_back') && !storage.has(key+'_front'));
  api.artPasted('os',old,'frente');
  mode='nova colagem'; await corel.onclick();
  assert.ok(storage.has(key+'_front') && !storage.has(key+'_back'));
  mode='ok'; await trace.onclick(); assert.equal(storage.has(key),false);
  storage.set('imposition_corel_colagem_'+order+'_1012500','1');
  await update.onclick(); assert.match(oldFeedback.textContent,/1012500/);
  mode='fora do piloto'; await trace.onclick();
  assert.equal(oldFeedback.textContent,'abertura anterior');
  console.log('Cartões por documento, colagem por face e publicação isolada OK');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
