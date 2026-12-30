// Lote de CDRs locais identificado em 30/12. Nunca promove uma versão ao documento atual.
import {CDR_DRIVE_LIMIT, DRIVE, Refusal} from './core.mjs';
import {isSha256} from './backup_contract.mjs';
import {checkNativeMembers} from './document_scope.mjs';

const cutoff = '2026-12-30T13:08:56.460Z';
const table = 'imposition_tracedraw_backups';
const cohort = 'estado=eq.done&native_ready=is.true&publicado_em=lte.' + cutoff +
  '&metadata->>editor=eq.coreldraw&recibo->>storage=eq.station-local&recibo->>native_backup=eq.skipped_size' +
  '&tamanho=gte.15000000&tamanho=lte.' + CDR_DRIVE_LIMIT;
const inRange = n => Number.isSafeInteger(n) && n >= 15_000_000 && n <= CDR_DRIVE_LIMIT;
const conflict = () => new Refusal('A cópia local não corresponde ao lote de recuperação.', 409);

function candidate(job) {
  const local = job.metadata?.native_local;
  const original = job.recibo?.recovery?.previous ?? job.recibo;
  return job.estado === 'done' && job.native_ready === true && Date.parse(job.publicado_em) <= Date.parse(cutoff) &&
    job.metadata?.editor === 'coreldraw' && /^(produto|modelo)-[1-9][0-9]*-coreldraw$/.test(job.documento) &&
    original?.verified !== true && original?.storage === 'station-local' && original.native_backup === 'skipped_size' && original.pdfs_verified === true &&
    inRange(job.tamanho) && isSha256(job.sha256) && local?.size === job.tamanho && local.sha256 === job.sha256 &&
    job.caminho === `${job.pedido}/${job.id}/${job.sha256}.local-cdr` &&
    Array.isArray(job.metadata.models) && job.metadata.models.some(m =>
      String(m?.pedido) === String(job.pedido) && String(m?.id) === String(job.modelo));
}

export async function recoveryPlan(db, sizes, permitted) {
  if (!Array.isArray(sizes) || !sizes.length || sizes.length > 512 || !sizes.every(inRange))
    throw new Refusal('Tamanhos da recuperação inválidos.');
  const columns = 'id,pedido,modelo,documento,estado,publicado_em,native_ready,recibo,sha256,tamanho,caminho,' +
    'editor:metadata->>editor,local:metadata->native_local,members:metadata->models';
  const jobs = await db('GET', table + '?' + cohort + '&order=publicado_em,id&limit=37&select=' + columns);
  if (jobs.length > 36) throw conflict();
  const items = [];
  for (const row of jobs) {
    const job = {...row, metadata:{editor:row.editor,native_local:row.local,models:row.members}};
    if (!sizes.includes(job.tamanho) || !candidate(job) || job.recibo.recovery) continue;
    if (!await permitted(job.pedido, job.modelo)) continue;
    items.push({job:job.id, size:job.tamanho, sha256:job.sha256, order:job.pedido,
      model:job.modelo, document:job.documento});
  }
  return {items};
}

function verified(receipt, proof) {
  return receipt?.verified === true && receipt.drive_id === DRIVE && receipt.size === proof.size &&
    receipt.sha256 === proof.sha256 && /^[A-Za-z0-9_-]{10,128}$/.test(receipt.id ?? '');
}

export async function recoverCdr(queue, identity, scope, id, proof, finish) {
  const job = await queue.job(identity, id);
  if (!candidate(job) || job.modelo !== identity.model || job.sha256 !== proof.sha256 || job.tamanho !== proof.size)
    throw conflict();
  if (scope.habilitado) checkNativeMembers(identity, job.metadata, scope);
  const coordinator = queue.coordinator();
  if (!finish) {
    if (job.recibo.recovery) return {upload_url:null};
    return coordinator.beginCdr(identity, proof);
  }

  // Mesmo após perda de resposta, verifica o objeto reservado pelo hash e toda a cadeia de pastas.
  const receipt = await coordinator.verifyCdr(identity, proof, {promote:false});
  if (!verified(receipt, proof)) throw conflict();
  let saved = job.recibo;
  if (!saved.recovery) {
    const target = new URLSearchParams({id:'eq.'+id, pedido:'eq.'+identity.order, modelo:'eq.'+identity.model,
      documento:'eq.'+identity.document, sha256:'eq.'+proof.sha256, tamanho:'eq.'+proof.size,
      caminho:'eq.'+job.caminho, recibo:'eq.'+JSON.stringify(saved), select:'recibo'});
    const updated = await queue.db('PATCH', table + '?' + cohort + '&' + target, {
      recibo:{...receipt, storage:'google-drive', pdfs_verified:true,
        recovery:{previous:saved, confirmed_at:new Date().toISOString()}}
    });
    // Outra estação pode ter confirmado a mesma reserva antes desta.
    if (updated.length > 1) throw conflict();
    saved = updated.length ? updated[0].recibo : (await queue.job(identity, id)).recibo;
  }
  if (!saved?.recovery || !verified(saved, proof) || saved.id !== receipt.id) throw conflict();
  return {job:id, verified:true, sha256:proof.sha256, size:proof.size};
}
