import assert from "node:assert/strict";
import {
  aplicarFreteVibe,
  VAR_CHAVE_COTACAO_VIBE,
  VAR_ORIGEM_COTACAO_VIBE,
} from "./cotacao_frete_vibe.ts";

const CHAVE = "chave-sintetica";
const ORIGEM = "https://vibe.example";
const OPCAO = { transportadora: "Motoboy", servico: "MOTOBOY" };
const ENTRADA = {
  numero: "42",
  token: "ABC123",
  cep: "01001-000",
  opcao: OPCAO,
};
const APLICADO = {
  transportadora: "Motoboy",
  servico: "MOTOBOY",
  prazo: "Sob consulta",
  valor: 17.5,
};

function ambiente(nome: string): string | undefined {
  if (nome === VAR_CHAVE_COTACAO_VIBE) return CHAVE;
  if (nome === VAR_ORIGEM_COTACAO_VIBE) return ORIGEM;
}

function sucesso(cep = "01001000", pedido = 42) {
  return { ok: true, pedido, cep, frete: APLICADO };
}

Deno.test("aplicar: envia apenas pedido, token e opção sem preço ou CEP", async () => {
  let chamadas = 0;
  const resultado = await aplicarFreteVibe({
    ...ENTRADA,
    valor: 400,
    peso: 15,
    opcao: { ...OPCAO, valor: 200, prazo: "3 dias" },
  }, {
    lerAmbiente: ambiente,
    buscar: async (req) => {
      chamadas++;
      assert.equal(req.url, ORIGEM + "/api/v1/parceiros/frete/aplicar");
      assert.equal(req.method, "POST");
      assert.equal(req.headers.get("x-api-key"), CHAVE);
      assert.equal(req.headers.get("Content-Type"), "application/json");
      assert.equal(req.redirect, "error");
      assert.equal(req.cache, "no-store");
      assert.deepEqual(await req.json(), {
        pedido: 42,
        token: ENTRADA.token,
        opcao: OPCAO,
      });
      return Response.json({
        ...sucesso(),
        extras: CHAVE,
        frete: { ...APLICADO, token: ENTRADA.token },
      });
    },
  });
  assert.equal(chamadas, 1);
  assert.deepEqual(resultado, { status: 200, corpo: sucesso() });
});

Deno.test("aplicar: CEP obrigatório e Retira no Balcão não chegam ao ambiente nem ao Vibe", async () => {
  let consultas = 0;
  const deps = {
    lerAmbiente() {
      consultas++;
      return CHAVE;
    },
    buscar() {
      consultas++;
      return Promise.resolve(Response.json(sucesso()));
    },
  };
  for (
    const entrada of [
      null,
      { ...ENTRADA, cep: undefined },
      { ...ENTRADA, cep: "01001" },
      { ...ENTRADA, numero: 42 },
      { ...ENTRADA, token: "abc" },
      { ...ENTRADA, opcao: { ...OPCAO, servico: " " } },
      {
        ...ENTRADA,
        opcao: {
          transportadora: " rETIRA NO BALCÃO ",
          servico: "Retirada no local",
        },
      },
    ]
  ) {
    const resultado = await aplicarFreteVibe(entrada, deps);
    assert.equal(resultado.status, 400);
    assert.equal(resultado.corpo.ok, false);
  }
  assert.equal(consultas, 0);
});

Deno.test("aplicar: compara pedido, opção exata e CEP do recibo e nunca retenta um POST", async () => {
  const corpos = [
    { dado: sucesso("95020000"), status: 409, codigo: "CEP_DIVERGENTE" },
    { dado: sucesso("01001000", 43), status: 503, codigo: "INDISPONIVEL" },
    {
      dado: { ...sucesso(), frete: { ...APLICADO, servico: "motoboy" } },
      status: 503,
      codigo: "INDISPONIVEL",
    },
    {
      dado: { ...sucesso(), frete: { ...APLICADO, valor: -1 } },
      status: 503,
      codigo: "INDISPONIVEL",
    },
    {
      dado: { ...sucesso(), frete: { ...APLICADO, prazo: "" } },
      status: 503,
      codigo: "INDISPONIVEL",
    },
  ];
  for (const caso of corpos) {
    let chamadas = 0;
    const resultado = await aplicarFreteVibe(ENTRADA, {
      lerAmbiente: ambiente,
      buscar: () => {
        chamadas++;
        return Promise.resolve(Response.json(caso.dado));
      },
    });
    assert.equal(chamadas, 1);
    assert.equal(resultado.status, caso.status);
    assert.equal(resultado.corpo.ok, false);
    if (resultado.corpo.ok) assert.fail("recibo divergente aceito");
    assert.equal(resultado.corpo.codigo, caso.codigo);
    if (caso.codigo === "CEP_DIVERGENTE") {
      assert.match(resultado.corpo.erro, /vendedor/);
    }
    assert.equal("frete" in resultado.corpo, false);
  }
});

Deno.test("aplicar: conflito preserva opções seguras e o valor novo sem aceitar retirada", async () => {
  const frete = { ...APLICADO, observacao: null };
  const respostaOpcoes = {
    ok: false,
    codigo: "OPCAO_INDISPONIVEL",
    erro: "O serviço saiu da cotação.",
    opcoes: [
      { ...frete, token: ENTRADA.token },
      { ...frete, transportadora: "Retira no Balcão", valor: 0 },
      { ...frete, valor: "valor inválido" },
    ],
    chave: CHAVE,
  };
  const opcoes = await aplicarFreteVibe(ENTRADA, {
    lerAmbiente: ambiente,
    buscar: () =>
      Promise.resolve(Response.json(respostaOpcoes, { status: 409 })),
  });
  assert.deepEqual(opcoes, {
    status: 409,
    corpo: {
      ok: false,
      codigo: "OPCAO_INDISPONIVEL",
      erro: respostaOpcoes.erro,
      opcoes: [frete],
    },
  });

  const valor = await aplicarFreteVibe(ENTRADA, {
    lerAmbiente: ambiente,
    buscar: () =>
      Promise.resolve(Response.json({
        ok: false,
        codigo: "VALOR_MUDOU",
        erro: "O preço mudou.",
        valor: 31.25,
      }, { status: 409 })),
  });
  assert.deepEqual(valor, {
    status: 409,
    corpo: {
      ok: false,
      codigo: "VALOR_MUDOU",
      erro: "O preço mudou.",
      valor: 31.25,
    },
  });
});

Deno.test("aplicar: preserva recusas contratuais com mensagens filtradas e Retry-After", async () => {
  for (
    const [status, codigo, erro] of [
      [400, "DADOS_INVALIDOS", "Opção inválida."],
      [401, "NAO_AUTORIZADO", CHAVE],
      [404, "NAO_ENCONTRADO", ENTRADA.token],
      [409, "BLOQUEADO", "Pedido tem cobrança ativa."],
      [409, "FRETE_MUDOU", "O frete mudou nesta consulta."],
      [422, "SEM_ENDERECO", "Salve o endereço antes de aplicar."],
      [422, "SEM_PESO", "Pedido sem peso."],
      [422, "RECUSADO", "O CEP não está completo."],
      [422, "RECUSADO", "Token " + ENTRADA.token],
      [429, "LIMITE", CHAVE],
      [503, "INDISPONIVEL", CHAVE],
    ] as const
  ) {
    const resultado = await aplicarFreteVibe(ENTRADA, {
      lerAmbiente: ambiente,
      buscar: () =>
        Promise.resolve(Response.json(
          { ok: false, codigo, erro },
          { status, headers: { "Retry-After": "12" } },
        )),
    });
    assert.equal(resultado.status, status);
    assert.equal(resultado.corpo.ok, false);
    if (resultado.corpo.ok) assert.fail("erro virou sucesso");
    assert.equal(resultado.corpo.codigo, codigo);
    assert.equal(resultado.corpo.erro.includes(CHAVE), false);
    assert.equal(resultado.corpo.erro.includes(ENTRADA.token), false);
    if (
      [400, 409, 422].includes(status) &&
      !["BLOQUEADO", "SEM_PESO"].includes(codigo) &&
      !erro.includes(ENTRADA.token)
    ) assert.equal(resultado.corpo.erro, erro);
    if (codigo === "BLOQUEADO") {
      assert.equal(resultado.corpo.erro, "Fale com o seu vendedor.");
    }
    if (status === 429) {
      assert.equal(
        "retry_after" in resultado.corpo && resultado.corpo.retry_after,
        12,
      );
    }
  }
});

Deno.test("aplicar: falha de transporte não expõe detalhes nem executa POST novamente", async () => {
  let chamadas = 0;
  const resultado = await aplicarFreteVibe(ENTRADA, {
    lerAmbiente: ambiente,
    buscar: () => {
      chamadas++;
      return Promise.reject(new Error(CHAVE));
    },
  });
  assert.equal(chamadas, 1);
  assert.equal(resultado.status, 503);
  assert.equal(JSON.stringify(resultado).includes(CHAVE), false);
});
