/** Aprovação via ChatGuru. Destinatário e mensagem resolvidos no servidor. */
import { exigirArtePronta, registrarEnvioArte } from "./arte_link_envio.ts";
import { banco } from "./banco.ts";
import { exigirOperadorPropostas } from "./propostas.ts";
import { Recusa } from "./sessao.ts";

type Deps = { consultar?: typeof banco; ambiente?: (k: string) => string | undefined; fetch?: typeof fetch };
type Quem = { id: string; permissoes: Record<string, unknown> | null };
const PORTAL = "https://imposition.ai-ideal.com.br";
const TABELA = "imposition_whatsapp_artes";
const DIALOGO = "6aef191d04236cee4e7075c1";

export function telefoneWhatsApp(valor: unknown, ddiCadastro?: string): string {
  if (typeof valor !== "string" || !/^[+\d\s().-]+$/.test(valor)) throw new Recusa(422, "Corrija o WhatsApp do contato selecionado no pedido.");
  let n = valor.replace(/\D/g, "");
  // O DDI padrão se aplica a telefone de cadastro, que pode vir em formato nacional.
  if (ddiCadastro !== undefined && !valor.trim().startsWith("+") && /^[1-9]\d{9,10}$/.test(n)) {
    if (ddiCadastro !== "55") throw new Recusa(422, "O contato está sem DDI. Corrija o cadastro ou configure o DDI brasileiro na integração.");
    n = ddiCadastro + n;
  }
  if (!/^[1-9]\d{10,14}$/.test(n)) throw new Recusa(422, "Informe o WhatsApp com DDI e DDD no contato do pedido.");
  return n;
}

async function hash(texto: string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto))), b => b.toString(16).padStart(2, "0")).join("");
}
function uma(linhas: any, aviso: string) {
  if (!Array.isArray(linhas) || linhas.length !== 1) throw new Recusa(409, aviso);
  return linhas[0];
}

export async function operarWhatsappArtes(acao: string, entrada: unknown, quem: Quem, deps: Deps = {}) {
  if (!quem.id) throw new Recusa(401, "Entre na sua conta do painel.");
  exigirOperadorPropostas(quem.permissoes, "consultar");
  if (!["preparar", "enviar", "reenviar", "status", "concluir"].includes(acao)) throw new Recusa(404, "Operação inexistente.");
  const c = entrada as Record<string, unknown>;
  if (!c || typeof c !== "object" || Array.isArray(c) || Object.keys(c).some(k => !["os_id", "confirmacao", "reenvio_confirmacao"].includes(k)) ||
      typeof c.os_id !== "string" || !/^(vibe_[1-9]\d{0,14}|[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12})$/.test(c.os_id)) {
    throw new Recusa(422, "Pedido inválido para envio.");
  }
  const ler = deps.ambiente || ((k: string) => Deno.env.get(k));
  const endpoint = ler("CHATGURU_ENDPOINT") || "";
  const key = ler("CHATGURU_KEY") || "", account = ler("CHATGURU_ACCOUNT_ID") || "", phone = ler("CHATGURU_PHONE_ID") || "";
  if (!/^https:\/\/(?:[a-z0-9-]+\.chatguru\.app|app\.zap\.guru)\/api\/v1\/?$/.test(endpoint)) {
    throw new Recusa(503, "O endereço CHATGURU_ENDPOINT está ausente ou fora dos endereços permitidos da integração.");
  }
  if (!key || !account || !phone) {
    throw new Recusa(503, "Complete os secrets CHATGURU_KEY, CHATGURU_ACCOUNT_ID e CHATGURU_PHONE_ID na nuvem.");
  }
  const db: typeof banco = async (...args) => {
    try { return await (deps.consultar || banco)(...args); }
    catch { throw new Recusa(503, "Não foi possível confirmar o registro do envio. Consulte o status antes de tentar novamente."); }
  };
  const link = uma(await db("GET", `pedidos_links_cliente?os_id=eq.${encodeURIComponent(c.os_id)}&ativo=eq.true&select=os_id,numero_pedido,token,arte_pronta_em&limit=2`), "O pedido precisa de um único link ativo.");
  if (!/^[1-9]\d*$/.test(String(link.numero_pedido)) || !/^[a-zA-Z0-9]{6,12}$/.test(link.token) || !link.arte_pronta_em) {
    throw new Recusa(409, "Prepare a arte e o link antes do envio.");
  }
  if (phone !== "6071afff6e66fe3fadecd101") throw new Recusa(503, "Configure o remetente 3478 para os contatos da Lista de Arte.");
  const contato = uma(await db("POST", "rpc/imposition_arte_guru_ler", { p_pedidos: [Number(link.numero_pedido)] }), "Contato da Lista de Arte indisponível.");
  if (Number(contato.pedido) !== Number(link.numero_pedido) || contato.valido !== true || !contato.contato_id) {
    if (contato.opcoes?.[0]?.origem === "pedido") {
      throw new Recusa(422, "Envio indisponível para o contato do pedido. Confira o comprador no Vibe e a conversa no Guru 3478.");
    }
    throw new Recusa(422, "Confira o comprador do pedido no Vibe. O destinatário precisa estar disponível no Guru 3478.");
  }
  const contatoId = contato.contato_id;
  // A conversa confirmada no Guru 3478 já fornece o número de destino.
  const numero = telefoneWhatsApp(contato.whatsapp);
  // O template do Guru já contém o prefixo do portal; o campo recebe só o sufixo.
  const sufixo = `${link.numero_pedido}-${link.token}`;
  const url = `${PORTAL}/cliente/${sufixo}`;
  const nome = String(contato.nome || "Cliente").replace(/[\r\n\x00-\x1f]/g, " ").slice(0, 150);
  const texto = `O modelo de mensagem configurado no ChatGuru será enviado com este link de aprovação:\n${url}`;
  // Um envio por versão da arte, contato, destino e remetente. Sem dados pessoais na chave.
  const chave = await hash(JSON.stringify([c.os_id, link.token, link.arte_pronta_em, contatoId, numero, endpoint, account, phone]));
  const consultar = async () => {
    const linhas = await db("GET", `${TABELA}?chave=eq.${chave}&select=chave,estado,message_id,concluido,dialogo_id,dialogo_executado,atualizado_em&limit=2`);
    if (!Array.isArray(linhas) || linhas.length > 1) throw new Recusa(503, "Registro de envio inválido.");
    return linhas[0] || null;
  };
  const aceito = (r: any) => !!r?.message_id || r?.dialogo_executado === true;
  const reenviavel = (r: any) => aceito(r) && ["aguardando", "enviado"].includes(r.estado) && Number.isFinite(Date.parse(r.atualizado_em));
  const publico = (r: any) => ({ reenvio_confirmacao: reenviavel(r) ? r.atualizado_em : null,
    reenvio_em: reenviavel(r) ? new Date(Date.parse(r.atualizado_em) + 120000).toISOString() : null, ok: true, confirmacao: chave, estado: r?.estado || "novo", aceito: aceito(r), concluido: r?.concluido === true,
    dialogo_executado: r?.dialogo_executado === true, contato: { nome, whatsapp: numero }, texto });
  if (acao === "preparar") return publico(await consultar());
  if (c.confirmacao !== chave) throw new Recusa(409, "O contato ou a arte mudou. Reabra o envio e confira os dados.");
  async function salvar(estado: string, message_id: string | null) {
    const r = uma(await db("PATCH", `${TABELA}?chave=eq.${chave}&atualizado_em=eq.${encodeURIComponent(registro.atualizado_em)}&message_id=eq.${encodeURIComponent(message_id || "")}`, { estado, message_id, atualizado_em: new Date().toISOString() }), "Não foi possível confirmar o resultado. Consulte o status.");
    if (r.chave !== chave || r.estado !== estado || r.message_id !== message_id) throw new Recusa(503, "O banco não confirmou o resultado do envio.");
    return r;
  }
  async function chamar(action: string, extra: Record<string, string>) {
    const response = await (deps.fetch || fetch)(endpoint, { method: "POST", redirect: "error", signal: AbortSignal.timeout(20000),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ key, account_id: account, phone_id: phone, action, ...extra }) });
    const data = await response.json();
    return { http: response.status, data };
  }
  let registro = await consultar();
  if (acao === "concluir") {
    if (!aceito(registro)) throw new Recusa(409, "O envio ainda não foi aceito pelo ChatGuru.");
    if (registro.dialogo_executado || registro.estado === "enviado") await registrarEnvioArte(db, link);
    const salvo = uma(await db("PATCH", `${TABELA}?chave=eq.${chave}&atualizado_em=eq.${encodeURIComponent(registro.atualizado_em)}`, { concluido: true }), "Não foi possível registrar a conclusão.");
    if (salvo.chave !== chave || salvo.concluido !== true) throw new Recusa(503, "O banco não confirmou a conclusão.");
    return publico(salvo);
  }
  if (acao === "status") {
    if (!registro?.message_id || registro.estado === "enviado") {
      if (registro?.dialogo_executado || registro?.estado === "enviado") await registrarEnvioArte(db, link);
      return publico(registro);
    }
    try {
      const { http, data } = await chamar("message_status", { message_id: registro.message_id });
      if (http >= 200 && http < 300 && data.result === "success" && data.code === 200) {
        // Só os valores documentados são interpretados; desconhecido não vira falha.
        if (data.message_status === "sent") registro = await salvar("enviado", registro.message_id);
      }
    } catch { throw new Recusa(502, "Não foi possível consultar o ChatGuru. A mensagem não foi reenviada."); }
    if (registro.estado === "enviado") await registrarEnvioArte(db, link);
    return publico(registro);
  }
  const novoEnvio = acao === "reenviar" && reenviavel(registro);
  if (novoEnvio && (c.reenvio_confirmacao !== registro.atualizado_em || Date.now() < Date.parse(registro.atualizado_em) + 120000)) {
    throw new Recusa(409, "Aguarde 120 segundos após o envio confirmado e consulte o status antes de reenviar.");
  }
  if (registro && !(acao === "reenviar" && registro.estado === "falhou") && !novoEnvio) return publico(registro);
  await exigirArtePronta(db, link);
  const destino = await hash(JSON.stringify([endpoint,account,phone,numero]));
  const reserva = novoEnvio
    ? await db("POST", "rpc/imposition_whatsapp_dialogo_reenviar", { p_chave: chave, p_destino: destino, p_os_id: c.os_id, p_autor: quem.id, p_dialogo: DIALOGO, p_atualizado_em: c.reenvio_confirmacao })
    : await db("POST", "rpc/imposition_whatsapp_dialogo_reservar", { p_chave: chave, p_destino: destino, p_os_id: c.os_id, p_autor: quem.id, p_dialogo: DIALOGO, p_repetir: acao === "reenviar" });
  if (reserva === "ocupado") throw new Recusa(409, "Há uma operação pendente para esta conversa. Confira no ChatGuru antes de tentar novamente.");
  if (reserva === "existente") return publico(await consultar());
  if (reserva !== "reservado") throw new Recusa(503, "Reserva do diálogo não confirmada.");
  // Depois desta reserva, nunca repetir automaticamente o POST ao provedor.
  let estado = "desconhecido";
  const sucesso = (r: any) => r.http >= 200 && r.http < 300 && r.data.result === "success" && r.data.code === 200;
  const rejeitado = (r: any) => r.http < 500 && r.data.result === "error" && r.data.code === 400;
  try {
    const campo = await chamar("chat_update_custom_fields", { chat_number: numero, field__Link_do_Cliente: sufixo, field__Pedido_Atual: String(link.numero_pedido) });
    if (sucesso(campo)) {
      const dialogo = await chamar("dialog_execute", { chat_number: numero, dialog_id: DIALOGO });
      estado = sucesso(dialogo) ? "aguardando" : rejeitado(dialogo) ? "falhou" : "desconhecido";
    } else if (rejeitado(campo)) estado = "falhou";
  } catch { /* Resultado incerto conserva a reserva da conversa. */ }
  const salvo = uma(await db("POST", "rpc/imposition_whatsapp_dialogo_finalizar", { p_chave: chave, p_destino: destino, p_estado: estado }), "Não foi possível confirmar a execução do diálogo.");
  if (salvo.chave !== chave || salvo.estado !== estado || salvo.dialogo_executado !== (estado === "aguardando")) throw new Recusa(503, "O banco não confirmou o resultado do diálogo.");
  if (estado === "aguardando") await registrarEnvioArte(db, link);
  return publico(salvo);
}
