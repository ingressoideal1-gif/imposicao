import assert from 'node:assert/strict';
import {issueCdrJobKey, verifyCdrJobKey} from '../supabase/functions/ponte-drive/deferred_capability.mjs';

const secret = 'chave-sintetica-para-teste';
const job = {
  id: '10000000-0000-4000-8000-000000000001', pedido: 123, modelo: 7,
  documento: 'produto-4-coreldraw', sha256: 'a'.repeat(64), tamanho: 4321,
};

const key = await issueCdrJobKey(secret, job);
assert.match(key, /^[a-f0-9]{64}$/);
assert.equal(await verifyCdrJobKey(secret, job, key), true);
assert.equal(await verifyCdrJobKey(secret, {...job, native_ready: true}, key), true);
assert.equal(await verifyCdrJobKey('outra-chave', job, key), false);
assert.equal(await verifyCdrJobKey(secret, job, 'x'.repeat(64)), false);
assert.equal(await verifyCdrJobKey(secret, job, null), false);
for (const [field, value] of Object.entries(job)) {
  const differentValue = typeof value === 'number' ? value + 1 : `${value}-outro`;
  assert.equal(await verifyCdrJobKey(secret, {...job, [field]: differentValue}, key), false, field);
}
console.log('Credencial do CDR: vinculada ao job, pedido, modelo, documento, hash e tamanho');
