// O solicitante fornece somente a operação. A função monta o caminho comprovado pelo banco.
type Transporte = {
  chamar: typeof fetch;
  base: string;
  service: string;
  endpoint: string;
  key: string;
  account: string;
  phone: string;
  numero: string;
};

export async function enviarFoto(t: Transporte, caminho: string, legenda: string) {
  const origem = new URL(t.base).origin;
  const objeto = "/object/sign/vibe-entregas-comprovantes/" + caminho;
  let link: URL;
  try {
    const resposta = await t.chamar(origem + "/storage/v1" + objeto, {
      method: "POST",
      headers: { Authorization: "Bearer " + t.service, apikey: t.service, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(10000),
      redirect: "error",
      body: JSON.stringify({ expiresIn: 300 }),
    });
    if (!resposta.ok) return "indisponivel";
    const { signedURL } = await resposta.json();
    if (typeof signedURL !== "string" || !signedURL.startsWith(objeto + "?")) return "indisponivel";
    link = new URL(origem + "/storage/v1" + signedURL);
    if (!link.searchParams.get("token") || link.hash) return "indisponivel";
    // A API do ChatGuru exige a extensão no fim da URL, inclusive depois dos parâmetros.
    link.searchParams.set("download", "comprovante.jpg");
  } catch {
    return "indisponivel";
  }
  try {
    const resposta = await t.chamar(t.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(20000),
      redirect: "error",
      body: new URLSearchParams({
        key: t.key,
        account_id: t.account,
        phone_id: t.phone,
        action: "message_file_send",
        chat_number: t.numero,
        caption: legenda,
        file_url: link.href,
      }),
    });
    const json = await resposta.json();
    // O envio interno retornou HTTP 200 e código 201. A documentação também prevê 200.
    if (resposta.ok && json?.result === "success" && [200, 201].includes(json.code)) return "aceita";
    if (resposta.status < 500 && json?.result === "error" && json.code === 400) return "recusada";
  } catch { /* O provedor pode ter recebido mesmo sem responder. */ }
  return "desconhecida";
}
