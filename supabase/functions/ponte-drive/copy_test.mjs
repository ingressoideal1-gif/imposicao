import assert from 'node:assert/strict';
import {copySource} from './copy.mjs';

const base = 'https://example.invalid';
const dest = {order:123, model:45, document:'produto-7-coreldraw', kind:'native'};
const upload = 'arte_frente_vibe_123_45_1700000000000.pdf';
const created = 'artes/1700000000001_arte_criada_verso_vibe_123_45_1700000000000.pdf';
const unexpected = () => assert.fail('Acesso não previsto à origem');

function scenario(path, face='front', target=dest) {
  const url = base + '/storage/v1/object/public/artes/' + path;
  const row = {[face==='front'?'arte_url':'verso_arte_url']:url};
  const deps = {
    base, authorizeSource:unexpected, resolveDocument:unexpected,
    queue:{nativeIsLocal:async()=>false, pending:async()=>false},
    coordinator:{latest:async()=>null, download:unexpected},
    async db(method, request) {
      assert.equal(method, 'GET');
      const [table, params] = request.split('?');
      const q = new URLSearchParams(params);
      if (table==='imposition_tracedraw_revisoes') {
        return q.has('publicado->>arte_url') ? (deps.revisions || []) : [];
      }
      assert.equal(table, 'pedidos_modelos');
      if (q.get('select').includes('arte_url')) {
        assert.equal(q.get('id'),'eq.'+target.model);
        assert.equal(q.get('id_int'),'eq.'+target.order);
        return [row];
      }
      if (deps.source) {
        assert.equal(q.get('id'),'eq.'+deps.source.id);
        assert.equal(q.get('id_int'),'eq.'+deps.source.id_int);
      }
      return deps.source ? [deps.source] : [];
    }
  };
  return {url, deps, lookup:()=>copySource(deps,target,face)};
}

Deno.test('duas frentes do mesmo produto só passam sem aviso em seus próprios modelos',async()=>{
  const other = {...dest,model:46};
  const first = created.replace('verso','frente');
  const second = upload.replace('_45_','_46_');
  for (const [model,path,borrowed] of [[dest,first,second],[other,second,first]]) {
    assert.equal(await scenario(path,'front',model).lookup(),null);
    assert.equal((await scenario(borrowed,'front',model).lookup()).info.available,false);
  }
});

for (const [label,path,face] of [
  ['upload da Lista de Arte',upload,'front'],
  ['PDF do Criador de Arte',created,'back'],
  ['upload numérico anterior',upload.replace('vibe_',''),'front']
]) {
  Deno.test(label + ' do próprio modelo dispensa o aviso de colagem', async()=>{
    assert.equal(await scenario(path,face).lookup(), null);
  });
}

Deno.test('face trocada, outro modelo sem origem e nomes desconhecidos mantêm o aviso', async()=>{
  for (const path of [created,upload.replace('_45_','_46_'),upload.replace('frente','verso'),
    'outra/'+upload,created.replace('artes/',''),upload+'.bak','arquivo.pdf']) {
    const {lookup,url} = scenario(path);
    const result = await lookup();
    assert.equal(result?.info.available,false,path);
    assert.equal(result.info.url,url);
    assert.equal(result.read,undefined);
  }
});

Deno.test('revisão de outra arte e mapa ambíguo prevalecem sobre o nome próprio', async()=>{
  const {deps,lookup,url} = scenario(upload);
  deps.revisions = [{pedido:123,modelo:46,manifesto:{editor:'tracedraw'}}];
  assert.equal((await lookup()).info.available,false);
  deps.revisions = [];
  deps.coordinator.latest = async()=>({metadata:{editor:'coreldraw',models:[{id:46,pedido:123}],
    reference:{sources:{46:{front:url,back:url}}}}});
  assert.equal((await lookup()).info.available,false);
});

Deno.test('colagem entre pedidos exige permissão, documento correto e URL exata no CDR', async()=>{
  const {deps,lookup,url} = scenario(created.replace('_123_45_','_124_46_'));
  deps.authorizeSource = async()=>{ throw Error('sem permissão'); };
  await assert.rejects(lookup(),/sem permissão/);
  deps.authorizeSource = async(order,model)=>assert.deepEqual([order,model],[124,46]);
  deps.source = {id:46,id_int:124};
  deps.resolveDocument = async()=>({documento:'modelo-46'});
  const sources = {46:{back:url+'.antigo'}};
  deps.coordinator.latest = async identity=>{
    if (identity===dest) return null;
    assert.equal(identity.document,'modelo-46-coreldraw');
    return {metadata:{editor:'coreldraw',models:[{id:46,pedido:124}],reference:{sources}},
      receipt:{id:'origem',sha256:'a'.repeat(64),size:10}};
  };
  assert.equal((await lookup()).info.available,false);
  sources[46].back = url;
  deps.queue.pending = async identity=>identity.order===124;
  assert.equal((await lookup()).info.available,false);
  deps.queue.pending = async()=>false;
  const {info} = await lookup();
  assert.equal(info.available,true);
  assert.deepEqual(info.source,{order:124,model:46});
  assert.equal(info.source_face,'back');
});
