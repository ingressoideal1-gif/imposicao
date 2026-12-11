import {Refusal} from './core.mjs';

export function checkScope(scope, order, model) {
  if (typeof scope?.habilitado !== 'boolean' || !Array.isArray(scope.modelos) || !scope.modelos.length ||
      !scope.modelos.every(id => /^[1-9]\d{0,14}$/.test(String(id))) ||
      !scope.modelos.some(id => String(id) === String(model)) ||
      new Set(scope.modelos.map(String)).size !== scope.modelos.length ||
      !(scope.escopo === 'produto' && /^produto-[1-9]\d{0,14}$/.test(scope.documento) ||
        scope.escopo === 'modelo' && scope.documento === 'modelo-' + model && scope.modelos.length === 1)) {
    throw new Refusal('Vinculo do documento nao confirmado para o pedido ' + order + '.',409);
  }
  return scope;
}

export function checkNativeMembers(identity, metadata, scope) {
  const ids = new Set(scope.modelos.map(String));
  const rows = metadata?.models;
  if (!Array.isArray(rows) || rows.length !== ids.size ||
      rows.some(row => String(row?.pedido) !== String(identity.order) || !ids.delete(String(row?.id)))) {
    throw new Refusal('A composicao do documento mudou. Reabra o modelo antes de salvar.',409);
  }
}

export async function conferenceRevision(db, coordinator, identity, state, model) {
  const manifest = state?.manifesto;
  const hasModel = metadata => {
    const rows=metadata?.models;
    if (metadata?.editor !== 'coreldraw' || !Array.isArray(rows) ||
        rows.some(row=>String(row?.pedido)!==String(identity.order) || !/^[1-9]\d*$/.test(String(row?.id)))) return false;
    const ids=new Set(rows.map(row=>String(row.id)));
    return ids.size===rows.length && ids.has(String(identity.model));
  };
  if (state?.art_origin === 'tracedraw' && manifest?.editor && manifest.editor !== 'coreldraw') return null;
  // A RPC escolhe a revisão que gerou as duas URLs oficiais. Reconfira essas URLs
  // com a linha lida pela autorização antes de usar um objeto histórico.
  if (state?.art_origin === 'tracedraw') {
    if (!state.operacao) throw new Refusal('Revisao sem operacao de origem.',409);
    const revisionFilter = new URLSearchParams({operacao:'eq.'+state.operacao, pedido:'eq.'+identity.order,
      modelo:'eq.'+identity.model, restauracao_de:'is.null', select:'publicado'});
    const [revision] = await db('GET','imposition_tracedraw_revisoes?'+revisionFilter);
    const published = revision?.publicado;
    if (!published || ['arte_url','verso_arte_url'].some(key=>(published[key] || null)!==(model[key] || null)))
      throw new Refusal('A arte do modelo mudou durante a conferencia. Reabra o cartao.',409);
  }
  if (manifest?.backup_job_id && state.art_origin === 'tracedraw') {
    const filter = new URLSearchParams({id:'eq.'+manifest.backup_job_id, pedido:'eq.'+identity.order,
      documento:'eq.'+identity.document, select:'sha256,tamanho,metadata,estado,recibo'});
    const [job] = await db('GET','imposition_tracedraw_backups?'+filter);
    if (!job || job.estado!=='done' || !hasModel(job.metadata) || job.recibo?.verified!==true ||
        !manifest.native_sha256 || job.sha256!==manifest.native_sha256 || job.recibo.sha256!==job.sha256 ||
        job.recibo.size!==job.tamanho) throw new Refusal('A revisao do modelo ainda nao tem CDR confirmado no Drive.',409);
    return {metadata:job.metadata,receipt:job.recibo};
  }
  if (manifest?.editor==='coreldraw' && state.art_origin==='tracedraw' && manifest.drive_id) {
    const filter=new URLSearchParams({drive_id:'eq.'+manifest.drive_id,select:'registro'});
    const [object]=await db('GET','imposition_ponte_drive_objetos?'+filter);
    const file=object?.registro;
    if (!file || file.id!==manifest.drive_id || file.kind!=='native' || file.document!==identity.document ||
        String(file.order)!==String(identity.order) || !manifest.native_sha256 || file.sha256!==manifest.native_sha256 ||
        !Number.isSafeInteger(file.size) || file.size<=0) throw new Refusal('CDR historico divergente da revisao publicada.',409);
    return {metadata:{editor:'coreldraw',models:[{id:identity.model,pedido:identity.order}]},
      receipt:{id:file.id,size:file.size,sha256:file.sha256,verified:true}};
  }
  const current = await coordinator.latest(identity);
  if (!current) return null;
  if (!hasModel(current.metadata)) throw new Refusal('O CDR nao confirma este modelo.',409);
  const urls = current.metadata.reference?.sources?.[identity.model];
  const byHash = manifest?.editor==='coreldraw' && state.art_origin==='tracedraw' &&
    manifest.native_sha256===current.receipt.sha256;
  if (!byHash && (!(model.arte_url || model.verso_arte_url) || !urls ||
      (urls.front || null)!==(model.arte_url || null) || (urls.back || null)!==(model.verso_arte_url || null))) {
    throw new Refusal('A revisao de conferencia deste modelo nao foi identificada.',409);
  }
  return current;
}
