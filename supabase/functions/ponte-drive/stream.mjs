import { Refusal } from './core.mjs';

// Confere todos os bytes sem manter uma segunda copia inteira do CDR em memoria.
export async function verifyBody(response, expected) {
  const reader = response.body?.getReader();
  if (!reader) throw new Refusal('Copia privada divergente.');
  let offset = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.length > expected.length) throw new Refusal('Copia privada divergente.');
      for (let i = 0; i < value.length; i++) {
        if (value[i] !== expected[offset + i]) throw new Refusal('Copia privada divergente.');
      }
      offset += value.length;
    }
    if (offset !== expected.length) throw new Refusal('Copia privada divergente.');
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
