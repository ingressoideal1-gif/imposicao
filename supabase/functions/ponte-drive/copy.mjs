// Origem pelo PDF persistido ou pelo unico modelo anterior do produto. Sem escrita.
import {Refusal, LIMIT, hash} from './core.mjs';

const query = (table, values) => table + '?' + new URLSearchParams(values);
const field = face => face === 'front' ? 'arte_url' : 'verso_arte_url';
// Caminhos gerados por onItemArteUpload, pelo fatiamento e pelo Criador de Arte.
// O prefixo temporal do Criador pertence à chave do objeto dentro do bucket.
function uploadOwner(path) {
  return /^arte_(frente|verso)_vibe_([1-9]\d{0,14})_([1-9]\d{0,14})_\d{10,}\.[pP][dD][fF]$/.exec(path)
    ?? /^artes\/\d{10,}_arte_criada_(frente|verso)_(?:vibe_)?([1-9]\d{0,14})_([1-9]\d{0,14})_\d{10,}\.pdf$/.exec(path)
    ?? /^arte_(frente|verso)_([1-9]\d*)_([1-9]\d*)_\d{10,}\./.exec(path.split('/').at(-1));
}
const unavailable = url => ({copied:true, available:false, url,
  message:'O CDR da arte colada nao esta disponivel. Escolha criar do PDF atual ou cancele.'});
const receipt = (sha256, size) => {
  if (!/^[a-f0-9]{64}$/.test(sha256 || '') || !Number.isSafeInteger(size) || size <= 0 || size > LIMIT)
    throw new Refusal('Recibo da origem nativa invalido.',409);
  return {sha256,size};
};

export async function copySource({db, coordinator, queue, authorizeSource, resolveDocument, base}, identity, face, includeCurrent = false) {
  if (!['front','back'].includes(face) || identity.kind !== 'native' || !identity.document.endsWith('-coreldraw'))
    throw new Refusal('Face ou editor da copia invalido.');
  const rows = await db('GET',query('pedidos_modelos',{
    id:'eq.'+identity.model,id_int:'eq.'+identity.order,select:'id,id_int,arte_url,verso_arte_url,modo_pdf,id_produto_proposta_origem'}));
  if (rows.length !== 1) throw new Refusal('Modelo de destino indisponivel.',403);
  const url = rows[0][field(face)] || null;
  const bucket=base+'/storage/v1/object/public/artes/';
  if (url && (typeof url !== 'string' || !url.startsWith(bucket))) return null;
  const currentLocal=await queue.nativeIsLocal(identity);
  if(await queue.pending(identity))throw new Refusal('Backup do CDR de destino pendente. Aguarde antes de copiar.',409);
  const current=currentLocal?null:await coordinator.latest(identity);
  const result = async (metadata, source, sourceFace, proof, read) => {
    const models=metadata?.models;
    if (metadata?.editor!=='coreldraw' || !Array.isArray(models) ||
        models.filter(m=>String(m.id)===String(source.model)&&String(m.pedido)===String(source.order)).length!==1)
      throw new Refusal('CDR nao confirma o modelo de origem.',409);
    const binding=await hash(new TextEncoder().encode(JSON.stringify(
      {identity,face,url,source,sourceFace,proof,metadata},(_,value)=>
        value && typeof value==='object' && !Array.isArray(value)
          ?Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]])):value)));
    return {info:{copied:true,available:true,url,source,source_face:sourceFace,receipt:proof,metadata,binding},read};
  };
  if(current?.metadata?.editor==='coreldraw' && current.metadata.models?.some(m=>
      String(m.id)===String(identity.model) && String(m.pedido)===String(identity.order)) &&
      current.metadata.reference?.sources?.[identity.model]?.[face]===url) {
    if (!includeCurrent) return null;
    return result(current.metadata, {order:identity.order,model:identity.model}, face,
      receipt(current.receipt.sha256,current.receipt.size), async () =>
        new Uint8Array(await (await coordinator.download(identity,current.receipt.id)).arrayBuffer()));
  }
  if (!url) {
    // A regra de herdar o modelo antigo exige o modelo inteiro sem arte.
    // Uma face vazia de um modelo com arte deve continuar vazia.
    if(rows[0].arte_url || rows[0].verso_arte_url)return null;
    if(currentLocal)return {info:unavailable(null)};
    let originIdentity=identity, origin=current;
    // Um acréscimo avulso ainda pode reutilizar o único desenho de origem do produto.
    if (!origin && rows[0].modo_pdf===false && identity.document==='modelo-'+identity.model+'-coreldraw' && rows[0].id_produto_proposta_origem) {
      const products=await db('GET',query('produtos_proposta',{id:'eq.'+rows[0].id_produto_proposta_origem,
        id_int:'eq.'+identity.order,select:'id_produto',limit:'2'}));
      if(products.length===1 && /^[1-9]\d*$/.test(String(products[0].id_produto))) {
        originIdentity={...identity,document:'produto-'+products[0].id_produto+'-coreldraw'};
        if (await queue.pending(originIdentity) || await queue.nativeIsLocal(originIdentity)) return null;
        origin=await coordinator.latest(originIdentity,{singleModel:true});
        if (origin?.metadata?.models?.length!==1) return null;
      }
    }
    const models=origin?.metadata?.models;
    if(!origin || models?.some(m=>String(m.id)===String(identity.model)))return null;
    if(origin.metadata?.editor!=='coreldraw' || !Array.isArray(models) || models.length!==1)
      return {info:unavailable(null)};
    const old=models[0];
    if(String(old.pedido)!==String(identity.order) || originIdentity.document!==`produto-${old.produto}-coreldraw`)
      throw new Refusal('CDR anterior pertence a outro pedido ou produto.',409);
    // Decisao: modelo novo sem arte herda as paginas do unico modelo antigo.
    return result(origin.metadata,{order:identity.order,model:Number(old.id)},face,
      receipt(origin.receipt.sha256,origin.receipt.size),async()=>{
        const response=await coordinator.download(originIdentity,origin.receipt.id);
        return new Uint8Array(await response.arrayBuffer());
      });
  }
  // A revisao fixa o CDR que gerou o PDF; nunca usar a revisao mais recente por conveniencia.
  const revisions=[];
  for (const sourceFace of ['front','back']) {
    const found=await db('GET',query('imposition_tracedraw_revisoes',{
      ['publicado->>'+field(sourceFace)]:'eq.'+url,restauracao_de:'is.null',
      select:'pedido,modelo,manifesto,publicado',order:'criado_em.asc,operacao.asc',limit:'1'}));
    for (const row of found) revisions.push({row,sourceFace});
  }
  if (revisions.length) {
    const {row,sourceFace}=revisions[0], m=row.manifesto;
    if (!includeCurrent && Number(row.pedido)===identity.order && Number(row.modelo)===identity.model && sourceFace===face) return null;
    if (m?.editor!=='coreldraw') return {info:unavailable(url)};
    if (Number(row.pedido)!==identity.order) await authorizeSource(Number(row.pedido),Number(row.modelo));
    const source={order:Number(row.pedido),model:Number(row.modelo)};
    if (m.backup_job_id) {
      const jobs=await db('GET',query('imposition_tracedraw_backups',{id:'eq.'+m.backup_job_id,limit:'2'}));
      if (jobs.length!==1) return {info:unavailable(url)};
      const job=jobs[0];
      if (job.pedido!==source.order || job.sha256!==m.native_sha256)
        throw new Refusal('Revisao da copia nativa divergente.',409);
      if (job.metadata?.native_local || job.native_ready===false) return {info:unavailable(url)};
      return result(job.metadata,source,sourceFace,receipt(job.sha256,job.tamanho),()=>queue.bytes(job));
    }
    if (m.drive_id) {
      const objects=await db('GET',query('imposition_ponte_drive_objetos',{drive_id:'eq.'+m.drive_id,select:'registro',limit:'2'}));
      const docs=await db('GET',query('imposition_ponte_drive_documentos',{native_id:'eq.'+m.drive_id,select:'native_metadata',limit:'2'}));
      if(objects.length!==1 || docs.length!==1) return {info:unavailable(url)};
      const r=objects[0].registro;
      if(r.order!==source.order || r.kind!=='native' || r.sha256!==m.native_sha256)
        throw new Refusal('Arquivo da revisao nativa divergente.',409);
      return result(docs[0].native_metadata,source,sourceFace,receipt(r.sha256,r.size),async()=>{
        const response=await coordinator.download({...source,document:r.document,kind:'native'},m.drive_id);
        return new Uint8Array(await response.arrayBuffer());
      });
    }
    return {info:unavailable(url)};
  }
  // CDR legado do proprio produto: prova pelo mapa e pela URL de origem exata.
  // Abrange modelos excluidos e recriados, sem inferir pelo menor ID.
  const latest=current;
  const metadata=latest?.metadata;
  const candidates=[];
  if(metadata?.editor==='coreldraw') for(const model of metadata.models || []) {
    if(String(model.pedido)!==String(identity.order)) throw new Refusal('Pedido da origem divergente.',409);
    for(const sourceFace of ['front','back']) {
      if(metadata.reference?.sources?.[model.id]?.[sourceFace]===url)
        candidates.push({model:Number(model.id),order:identity.order,face:sourceFace});
    }
  }
  if(candidates.length===1) {
    const c=candidates[0];
    if(!includeCurrent && c.model===identity.model && c.face===face) return null;
    return result(metadata,{order:c.order,model:c.model},c.face,
      receipt(latest.receipt.sha256,latest.receipt.size),async()=>{
        const response=await coordinator.download(identity,latest.receipt.id);
        return new Uint8Array(await response.arrayBuffer());
      });
  }
  // Identidade no nome serve somente para detectar copia sem CDR; nao autoriza download.
  const owner=uploadOwner(url.slice(bucket.length));
  const sourceFace=owner && (owner[1]==='frente'?'front':'back');
  const native=/\/tracedraw\/([1-9]\d*)\/([1-9]\d*)\//.exec(url);
  const ownerOrder=owner?.[2]||native?.[1],ownerModel=owner?.[3]||native?.[2];
  const otherModel=ownerModel && (Number(ownerModel)!==identity.model || Number(ownerOrder)!==identity.order);
  if(owner && candidates.length===0 && otherModel) {
    // Upload legado: o nome localiza; permissao, vinculo comercial e mapa
    // persistido devem confirmar a origem antes de permitir ler o CDR.
    if(Number(ownerOrder)!==identity.order)await authorizeSource(Number(ownerOrder),Number(ownerModel));
    const models=await db('GET',query('pedidos_modelos',{id:'eq.'+ownerModel,id_int:'eq.'+ownerOrder,
      select:'id,id_int,id_produto_proposta_origem,modo_pdf',limit:'2'}));
    if(models.length===1) {
      const sourceModel=models[0];let document='modelo-'+ownerModel+'-coreldraw';
      if(resolveDocument) {
        const ownerScope=await resolveDocument(Number(ownerOrder),Number(ownerModel));
        document=ownerScope.documento+'-coreldraw';
      } else if(sourceModel.modo_pdf!==true) {
        const products=await db('GET',query('produtos_proposta',{id:'eq.'+sourceModel.id_produto_proposta_origem,
          id_int:'eq.'+ownerOrder,select:'id_produto',limit:'2'}));
        if(products.length!==1)return {info:unavailable(url)};
        document='produto-'+products[0].id_produto+'-coreldraw';
      }
      const sourceIdentity={order:Number(ownerOrder),model:Number(ownerModel),document,kind:'native'};
      if(await queue.nativeIsLocal(sourceIdentity) || await queue.pending(sourceIdentity))return {info:unavailable(url)};
      const origin=await coordinator.latest(sourceIdentity);
      if(origin?.metadata?.reference?.sources?.[ownerModel]?.[sourceFace]===url)
        return result(origin.metadata,{order:sourceIdentity.order,model:sourceIdentity.model},sourceFace,
          receipt(origin.receipt.sha256,origin.receipt.size),async()=>{
            const response=await coordinator.download(sourceIdentity,origin.receipt.id);
            return new Uint8Array(await response.arrayBuffer());
          });
    }
  }
  if(candidates.length>1 || otherModel || (owner && sourceFace!==face))
    return {info:unavailable(url)};
  // Arte propria identificada pode seguir a importacao existente. Origem
  // desconhecida exige escolha explicita, inclusive colagens antigas.
  return ownerModel ? null : {info:unavailable(url)};
}

export async function copyBytes(resolved, expectedHash, expectedBinding) {
  if (!resolved?.info.available || !resolved.read) throw new Refusal('Origem nativa indisponivel.',409);
  const proof=resolved.info.receipt;
  if (expectedHash!==proof.sha256 || expectedBinding!==resolved.info.binding)
    throw new Refusal('Origem mudou durante a copia. Reabra o modelo.',409);
  const bytes=await resolved.read();
  if(bytes.length!==proof.size || await hash(bytes)!==proof.sha256) throw new Refusal('Integridade da copia nativa divergente.',409);
  return new Response(bytes,{headers:{'Content-Type':'application/octet-stream','Cache-Control':'no-store',
    'X-Content-SHA256':proof.sha256,'X-Content-Size':String(proof.size)}});
}
