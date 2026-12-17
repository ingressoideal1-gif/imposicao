import type { banco } from "./banco.ts";
import { Recusa } from "./sessao.ts";

export type LinkArte = { os_id: string; numero_pedido: string | number; token: string; arte_pronta_em: string };

// Usar a versão lida pelo servidor antes do envio. Uma troca de arte durante
// a chamada ao provedor nunca autoriza marcar o link novo como enviado.
async function conferir(db: typeof banco, link: LinkArte, registrar: boolean) {
  return await db("POST", "rpc/imposition_arte_link_envio", {
    p_os_id: link.os_id, p_numero: link.numero_pedido, p_token: link.token,
    p_pronta_em: link.arte_pronta_em, p_registrar: registrar,
  }) === true;
}

export async function exigirArtePronta(db: typeof banco, link: LinkArte) {
  let pronta = false;
  try { pronta = !!link.arte_pronta_em && await conferir(db, link, false); }
  catch { throw new Recusa(503, "Não foi possível conferir a versão da arte. Atualize a lista."); }
  if (!pronta) throw new Recusa(409, "Confira os modelos e marque a arte como pronta antes de enviar o link.");
}

export async function registrarEnvioArte(db: typeof banco, link: LinkArte) {
  // Falha de registro após o aceite nunca deve sugerir que o envio falhou.
  try { return await conferir(db, link, true); }
  catch { return false; }
}
