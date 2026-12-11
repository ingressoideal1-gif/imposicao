const encoder = new TextEncoder();

function jobMessage(job) {
  return encoder.encode(JSON.stringify([
    'ponte-drive/cdr-background/v1', job.id, String(job.pedido), String(job.modelo),
    job.documento, job.sha256, String(job.tamanho),
  ]));
}

function importKey(secret, usage) {
  return crypto.subtle.importKey('raw', encoder.encode(secret), {name: 'HMAC', hash: 'SHA-256'}, false, [usage]);
}

export async function issueCdrJobKey(secret, job) {
  if (typeof secret !== 'string' || !secret) throw new Error('Chave do backup em segundo plano indisponivel.');
  const signature = await crypto.subtle.sign('HMAC', await importKey(secret, 'sign'), jobMessage(job));
  return Array.from(new Uint8Array(signature), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function verifyCdrJobKey(secret, job, supplied) {
  if (typeof secret !== 'string' || !secret || typeof supplied !== 'string' || !/^[a-f0-9]{64}$/.test(supplied))
    return false;
  const signature = Uint8Array.from(supplied.match(/../g), pair => Number.parseInt(pair, 16));
  return await crypto.subtle.verify('HMAC', await importKey(secret, 'verify'), signature, jobMessage(job));
}
