import { comCors, origemPermitida, respostaDePreflight } from "../_compartilhado/cors.ts";

import { enviarFoto } from "./foto.ts";

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const digest = /^[0-9a-f]{64}$/;
const remetente3478 = "6071afff6e66fe3fadecd101";
const dialogo = "6b22821c42721fb8a250a4a9"; // Motoboy

async function hash(valores: string[]) {
  const bytes = new TextEncoder().encode(JSON.stringify(valores));
  const dados = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(dados, (x) => x.toString(16).padStart(2, "0")).join("");
}

export async function atender(req: Request, chamar: typeof fetch = fetch, env = (k: string) => Deno.env.get(k)) {
  const origem = origemPermitida(req.headers.get("origin"));
  const responder = (estado: string, status = 200, dados = {}) =>
    comCors(
      Response.json({ estado, ...dados }, { status, headers: { "Cache-Control": "no-store" } }),
      origem,
    );
  if (req.method === "OPTIONS") {
    return respostaDePreflight(origem, "POST, OPTIONS", "authorization,content-type,apikey,x-client-info");
  }
  if (req.headers.has("origin") && !origem) return responder("negado", 403);
  if (req.method !== "POST") return responder("invalido", 405);
  const token = req.headers.get("Authorization") || "";
  if (!/^Bearer \S+$/.test(token)) return responder("sessao", 401);
  const url = env("SUPABASE_URL"), anon = env("SUPABASE_ANON_KEY"), service = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return responder("indisponivel", 503);
  let reservada = false;
  try {
    const raw = await req.text();
    let e;
    try {
      e = raw.length <= 1024 ? JSON.parse(raw) : null;
    } catch {
      return responder("invalido", 400);
    }
    if (
      !e || Object.keys(e).some((k) => !["proposta", "operacao"].includes(k)) ||
      typeof e.operacao !== "string" || !uuid.test(e.operacao) ||
      typeof e.proposta !== "string" || !uuid.test(e.proposta)
    ) {
      return responder("invalido", 400);
    }
    const sessao = await chamar(url + "/auth/v1/user", {
      headers: { Authorization: token, apikey: anon },
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    const usuario = sessao.ok && (await sessao.json())?.id;
    if (typeof usuario !== "string" || !uuid.test(usuario)) return responder("sessao", 401);

    const endpoint = env("CHATGURU_ENDPOINT") || "", key = env("CHATGURU_KEY");
    const account = env("CHATGURU_ACCOUNT_ID"), phone = env("CHATGURU_PHONE_ID");
    if (
      !/^https:\/\/(?:[a-z0-9-]+\.chatguru\.app|app\.zap\.guru)\/api\/v1\/?$/.test(endpoint) ||
      !key || !account || phone !== remetente3478
    ) {
      return responder("configuracao", 503);
    }

    const rpc = async (nome: string, args: Record<string, string>) => {
      const resultado = await chamar(url + "/rest/v1/rpc/" + nome, {
        method: "POST",
        signal: AbortSignal.timeout(10000),
        redirect: "error",
        headers: { Authorization: "Bearer " + service, apikey: service, "Content-Type": "application/json" },
        body: JSON.stringify(args),
      });
      if (!resultado.ok) throw Error("Registro indisponível");
      return await resultado.json();
    };
    // Uma execução por baixa, mesmo que o celular repita a confirmação.
    const chave = await hash(["entrega", e.proposta, e.operacao]);
    const args = {
      p_usuario: usuario,
      p_proposta: e.proposta,
      p_operacao: e.operacao,
      p_dialogo: dialogo,
      p_chave: chave,
    };
    const contexto = await rpc("ve_pwa_chatguru", args);
    const estadoSeguro = (valor: string) =>
      ["preparando", "aguardando", "enviado", "desconhecido", "falhou", "ocupado", "sem_contato", "indisponivel"]
          .includes(valor)
        ? valor
        : "indisponivel";
    if (contexto?.estado !== "novo") return responder(estadoSeguro(contexto?.estado));
    if (
      typeof contexto.revisao !== "string" || !digest.test(contexto.revisao) ||
      typeof contexto.whatsapp !== "string" || !/^[1-9]\d{10,14}$/.test(contexto.whatsapp)
    ) return responder("indisponivel", 409);
    const numero = contexto.whatsapp;
    // Mesmo cálculo de conversa de whatsapp_artes.ts para serializar ambos os envios.
    const destino = await hash([endpoint, account, phone, numero]);
    const reserva = await rpc("ve_pwa_chatguru", { ...args, p_destino: destino, p_revisao: contexto.revisao });
    if (reserva?.estado !== "reservado") return responder(estadoSeguro(reserva?.estado));
    reservada = true;
    let estado = "desconhecido";
    try {
      const retorno = await chamar(endpoint, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(20000),
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          key,
          account_id: account,
          phone_id: phone,
          action: "dialog_execute",
          chat_number: numero,
          dialog_id: dialogo,
        }),
      });
      const json = await retorno.json();
      if (retorno.ok && json?.result === "success" && json.code === 200) estado = "aguardando";
      else if (retorno.status < 500 && json?.result === "error" && json.code === 400) estado = "falhou";
    } catch { /* Não repetir um disparo de resultado incerto. */ }
    const salvo = await rpc("imposition_whatsapp_dialogo_finalizar", {
      p_chave: chave,
      p_destino: destino,
      p_estado: estado,
    });
    if (
      !Array.isArray(salvo) || salvo.length !== 1 || salvo[0]?.chave !== chave ||
      salvo[0].estado !== estado || salvo[0].dialogo_executado !== (estado === "aguardando")
    ) {
      return responder("desconhecido", 503);
    }
    if (estado !== "aguardando") return responder(estado);
    // Nada é anexado em consultas de repetição. Esta execução precisa ter confirmado o diálogo acima.
    let foto = "indisponivel";
    try {
      const associada = await rpc("ve_pwa_chatguru_foto_reservar", { ...args, p_revisao: contexto.revisao });
      if (associada?.estado === "reservado" && typeof associada.os === "string" && /^[1-9]\d*$/.test(associada.os)) {
        const resultado = await enviarFoto(
          { chamar, base: url, service, endpoint, key, account, phone, numero },
          usuario + "/" + e.proposta + "/" + e.operacao + ".jpg",
          "Comprovante de entrega - OS " + associada.os,
        );
        foto = "desconhecida";
        const confirmado = await rpc("ve_pwa_chatguru_foto_finalizar", { p_chave: chave, p_estado: resultado });
        if (confirmado === true) foto = resultado;
      }
    } catch { /* Falha na foto não desfaz a baixa ou o aceite do diálogo. */ }
    return responder(estado, 200, { foto });
  } catch {
    return responder(reservada ? "desconhecido" : "indisponivel", 503);
  }
}

if (import.meta.main) Deno.serve((req) => atender(req));
