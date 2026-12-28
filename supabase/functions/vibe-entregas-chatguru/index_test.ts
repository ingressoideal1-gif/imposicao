import { atender } from "./index.ts";

function igual(real: unknown, esperado: unknown) {
  if (JSON.stringify(real) !== JSON.stringify(esperado)) {
    throw Error("Resultado inesperado: " + JSON.stringify(real));
  }
}
const usuario = "10000000-0000-0000-0000-000000000001";
const body = {
  proposta: "20000000-0000-0000-0000-000000000002",
  operacao: "30000000-0000-0000-0000-000000000003",
};
const endpoint = "https://teste.chatguru.app/api/v1";
const dialogo = "6b22821c42721fb8a250a4a9";
async function executar(caso = "", corpo = JSON.stringify(body)) {
  const env: Record<string, string> = {
    SUPABASE_URL: "https://teste.invalid",
    SUPABASE_ANON_KEY: "publica",
    SUPABASE_SERVICE_ROLE_KEY: "simulada",
    CHATGURU_ENDPOINT: endpoint,
    CHATGURU_KEY: "simulada",
    CHATGURU_ACCOUNT_ID: "conta",
    CHATGURU_PHONE_ID: caso === "remetente" ? "outro" : "6071afff6e66fe3fadecd101",
  };
  const req = new Request("https://teste.invalid", {
    method: "POST",
    headers: { authorization: "Bearer teste", origin: "https://imposition.ai-ideal.com.br" },
    body: corpo,
  });
  const chamadas: string[] = [];
  let reserva: Record<string, string> = {}, final: Record<string, string> = {}, form = new URLSearchParams();
  let arquivo = new URLSearchParams(), fimFoto: Record<string, string> = {}, assinatura = {};
  const chamar: typeof fetch = (url, init) => {
    const resposta = (obj: unknown, status = 200) => Promise.resolve(Response.json(obj, { status }));
    if (String(url).endsWith("/auth/v1/user")) {
      chamadas.push("auth");
      return resposta({ id: usuario }, caso === "sessao" ? 401 : 200);
    }
    if (url === endpoint) {
      const dados = init?.body as URLSearchParams;
      if (dados.get("action") === "message_file_send") {
        arquivo = dados;
        chamadas.push("foto");
        if (caso === "tempoFoto") return Promise.reject(Error("tempo"));
        if (caso === "recusaFoto") return resposta({ result: "error", code: 400 }, 400);
        if (caso === "incertoFoto") return resposta({ result: "success", code: 201 }, 503);
        return resposta({ result: "success", code: caso === "foto200" ? 200 : 201 });
      }
      form = dados;
      chamadas.push(form.get("action") || "sem_acao");
      if (caso === "timeout") return Promise.reject(Error("tempo excedido"));
      if (caso === "recusa") return resposta({ result: "error", code: 400 }, 400);
      if (caso === "invalido") return resposta({ result: "success" });
      return resposta({ result: "success", code: 200 });
    }
    const args = JSON.parse(String(init?.body));
    if (String(url).endsWith("/ve_pwa_chatguru_foto_reservar")) {
      chamadas.push("reservaFoto");
      igual(args, { ...reserva, p_destino: undefined });
      if (caso === "erroReserva") return resposta({}, 500);
      return resposta({ estado: ["existente", "alteradoFoto"].includes(caso) ? caso : "reservado", os: "1234" });
    }
    if (String(url).endsWith("/ve_pwa_chatguru_foto_finalizar")) {
      chamadas.push("fimFoto");
      fimFoto = args;
      return resposta(caso !== "erroFimFoto");
    }
    const objeto = "/object/sign/vibe-entregas-comprovantes/" + usuario + "/" + body.proposta + "/" + body.operacao +
      ".jpg";
    if (url === env.SUPABASE_URL + "/storage/v1" + objeto) {
      chamadas.push("assinar");
      assinatura = args;
      const path = caso === "outraFoto" ? "/object/sign/outro.jpg" : objeto;
      return resposta({ signedURL: path + "?token=simulado" }, caso === "falhaFoto" ? 404 : 200);
    }
    if (String(url).endsWith("/ve_pwa_chatguru")) {
      if (args.p_destino) {
        chamadas.push("reserva");
        reserva = args;
        return resposta({ estado: ["ocupado", "alterado"].includes(caso) ? caso : "reservado" });
      }
      chamadas.push("baixa");
      return resposta({
        estado: ["sem_contato", "aguardando", "preparando", "falhou", "desconhecido", "indisponivel"].includes(caso)
          ? caso
          : "novo",
        whatsapp: "5511000000000",
        revisao: "a".repeat(64),
      });
    }
    if (String(url).endsWith("/imposition_whatsapp_dialogo_finalizar")) {
      chamadas.push("finalizar");
      final = args;
      return resposta(
        caso === "nao_salvou"
          ? []
          : [{ chave: args.p_chave, estado: args.p_estado, dialogo_executado: args.p_estado === "aguardando" }],
      );
    }
    throw Error("Chamada inesperada");
  };
  const res = await atender(req, chamar, (k) => env[k]);
  return { status: res.status, dados: await res.json(), chamadas, reserva, final, form, arquivo, fimFoto, assinatura };
}

Deno.test("Somente a baixa da sessão autenticada, sem destino ou diálogo do celular", async () => {
  for (
    const texto of [
      "{",
      JSON.stringify({ ...body, chat_number: "5511000000000" }),
      JSON.stringify({ ...body, dialog_id: dialogo }),
      JSON.stringify({ ...body, file_url: "https://teste.invalid/outro.jpg" }),
      JSON.stringify({ ...body, campos: { Campo_Teste: "valor externo" } }),
      JSON.stringify({ ...body, operacao: "outra" }),
    ]
  ) {
    const r = await executar("", texto);
    igual(r.status, 400);
    igual(r.chamadas, []);
  }
  igual((await executar("sessao")).status, 401);
  igual((await executar("remetente")).chamadas, ["auth"]);
  for (
    const caso of [
      "sem_contato",
      "aguardando",
      "preparando",
      "falhou",
      "desconhecido",
      "indisponivel",
      "ocupado",
      "alterado",
    ]
  ) {
    const r = await executar(caso);
    igual(r.chamadas.includes("dialog_execute"), false);
    igual(r.dados, { estado: caso === "alterado" ? "indisponivel" : caso });
  }
});

Deno.test("Executa Motoboy uma vez sem campos personalizados e sem expor o comprador", async () => {
  const r = await executar();
  igual(r.chamadas, [
    "auth",
    "baixa",
    "reserva",
    "dialog_execute",
    "finalizar",
    "reservaFoto",
    "assinar",
    "foto",
    "fimFoto",
  ]);
  igual(r.reserva.p_usuario, usuario);
  igual(r.reserva.p_operacao, body.operacao);
  igual(r.reserva.p_proposta, body.proposta);
  igual(r.reserva.p_dialogo, dialogo);
  igual(r.reserva.p_revisao, "a".repeat(64));
  igual([...r.form.keys()].sort(), ["account_id", "action", "chat_number", "dialog_id", "key", "phone_id"]);
  igual(r.form.get("dialog_id"), dialogo);
  igual(r.form.get("action"), "dialog_execute");
  igual(r.form.get("chat_number"), "5511000000000");
  igual(r.final.p_chave, r.reserva.p_chave);
  igual(r.final.p_destino, r.reserva.p_destino);
  igual(r.dados, { estado: "aguardando", foto: "aceita" });
  igual(r.assinatura, { expiresIn: 300 });
  igual(r.arquivo.get("chat_number"), r.form.get("chat_number"));
  igual(r.arquivo.get("caption"), "Comprovante de entrega - OS 1234");
  igual(
    r.arquivo.get("file_url"),
    "https://teste.invalid/storage/v1/object/sign/vibe-entregas-comprovantes/" +
      usuario + "/" + body.proposta + "/" + body.operacao + ".jpg?token=simulado&download=comprovante.jpg",
  );
  igual(r.fimFoto, { p_chave: r.reserva.p_chave, p_estado: "aceita" });
});

Deno.test("Recusa, timeout ou persistência incerta não repetem o disparo", async () => {
  for (const caso of ["recusa", "timeout", "invalido", "nao_salvou"]) {
    const r = await executar(caso);
    igual(r.chamadas, ["auth", "baixa", "reserva", "dialog_execute", "finalizar"]);
    igual(r.dados, { estado: caso === "recusa" ? "falhou" : "desconhecido" });
    igual(r.final.p_estado, caso === "nao_salvou" ? "aguardando" : r.dados.estado);
  }
});

Deno.test("Falhas e repetição da foto preservam o aceite do diálogo e não enviam outro arquivo", async () => {
  for (
    const [caso, foto, envios] of [
      ["foto200", "aceita", 1],
      ["tempoFoto", "desconhecida", 1],
      ["recusaFoto", "recusada", 1],
      ["incertoFoto", "desconhecida", 1],
      ["erroFimFoto", "desconhecida", 1],
      ["erroReserva", "indisponivel", 0],
      ["outraFoto", "indisponivel", 0],
      ["falhaFoto", "indisponivel", 0],
      ["existente", "indisponivel", 0],
      ["alteradoFoto", "indisponivel", 0],
    ] as const
  ) {
    const r = await executar(caso);
    igual(r.dados, { estado: "aguardando", foto });
    igual(r.chamadas.filter((c) => c === "foto").length, envios);
    igual(r.chamadas.filter((c) => c === "dialog_execute").length, 1);
    if (r.chamadas.includes("assinar")) igual(r.fimFoto.p_estado, caso === "erroFimFoto" ? "aceita" : foto);
  }
});
