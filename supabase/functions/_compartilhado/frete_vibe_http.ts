import { comCors, origemPermitida, respostaDePreflight } from "./cors.ts";
type ResultadoFreteHttp = {
  status: number;
  corpo: { ok: true } | { ok: false; retry_after?: number };
};

export async function atenderFreteVibe(
  req: Request,
  chamar: (entrada: unknown) => Promise<ResultadoFreteHttp>,
  mensagemIndisponivel: string,
): Promise<Response> {
  const origemRecebida = req.headers.get("origin");
  const origem = origemPermitida(origemRecebida);
  const responder = (
    corpo: unknown,
    status: number,
    extras: HeadersInit = {},
  ) => {
    const headers = new Headers(extras);
    headers.set("Content-Type", "application/json");
    headers.set("Cache-Control", "no-store");
    return comCors(
      new Response(JSON.stringify(corpo), { status, headers }),
      origem,
    );
  };
  if (origemRecebida !== null && !origem) {
    return responder({
      ok: false,
      codigo: "ORIGEM_NAO_PERMITIDA",
      erro: "Origem não permitida.",
    }, 403);
  }
  if (req.method === "OPTIONS") {
    const resposta = respostaDePreflight(
      origem,
      "POST, OPTIONS",
      "apikey,authorization,content-type,x-client-info",
    );
    resposta.headers.set("Cache-Control", "no-store");
    return resposta;
  }
  if (req.method !== "POST") {
    return responder(
      {
        ok: false,
        codigo: "METODO_NAO_PERMITIDO",
        erro: "Método não permitido.",
      },
      405,
      { Allow: "POST, OPTIONS" },
    );
  }

  let entrada: unknown;
  try {
    entrada = await req.json();
  } catch {
    return responder({
      ok: false,
      codigo: "DADOS_INVALIDOS",
      erro: "Envie um JSON válido.",
    }, 400);
  }

  try {
    const { status, corpo } = await chamar(entrada);
    const extras = new Headers();
    if (
      status === 429 && !corpo.ok && typeof corpo.retry_after === "number" &&
      Number.isSafeInteger(corpo.retry_after) && corpo.retry_after >= 0
    ) {
      extras.set("Retry-After", String(corpo.retry_after));
      extras.set("Access-Control-Expose-Headers", "Retry-After");
    }
    return responder(corpo, status, extras);
  } catch {
    return responder(
      {
        ok: false,
        codigo: "INDISPONIVEL",
        erro: mensagemIndisponivel,
      },
      503,
    );
  }
}
