import { strict as assert } from "node:assert";
import {
  consultarCotacaoFreteVibe,
  VAR_CHAVE_COTACAO_VIBE,
  VAR_ORIGEM_COTACAO_VIBE,
} from "./cotacao_frete_vibe.ts";

const origem = "https://cotacao.example.test";
const chave = "chave-sintetica";
const entrada = { numero: "999001", token: "Teste1", cep: "01001-000" };
const pedido = 999001;
const cep = "01001000";
const azul = {
  transportadora: "Azul Cargo",
  servico: "AZUL EXPRESSO",
  prazo: "2 dias úteis",
  valor: 31.25,
  observacao: "retirada na unidade da Azul",
};
const retira = {
  transportadora: "Retira no Balcão",
  servico: "Retirada no local",
  prazo: "A combinar",
  valor: 0,
  observacao: null,
};
const naoCotaram = [{ fonte: "Correios", motivo: "não respondeu" }];
const sucesso = {
  ok: true,
  pedido,
  cep,
  opcoes: [azul, retira],
  nao_cotaram: naoCotaram,
};
const ambiente: Record<string, string> = {
  [VAR_ORIGEM_COTACAO_VIBE]: origem,
  [VAR_CHAVE_COTACAO_VIBE]: chave,
};
const lerAmbiente = (nome: string) => ambiente[nome];

Deno.test("o servidor envia o contrato exato e devolve apenas campos válidos da cotação", async () => {
  let chamadas = 0;
  const resultado = await consultarCotacaoFreteVibe({
    ...entrada,
    peso: 123,
    x_api_key: "ignorar",
  }, {
    lerAmbiente,
    buscar: async (requisicao) => {
      chamadas++;
      assert.equal(requisicao.url, `${origem}/api/v1/parceiros/frete/cotar`);
      assert.equal(requisicao.method, "POST");
      assert.equal(requisicao.headers.get("Content-Type"), "application/json");
      assert.equal(requisicao.headers.get("x-api-key"), chave);
      assert.equal(requisicao.redirect, "error");
      assert.equal(requisicao.credentials, "omit");
      assert.equal(requisicao.cache, "no-store");
      assert.deepEqual(await requisicao.json(), {
        pedido,
        token: entrada.token,
        cep,
      });
      return Response.json({
        ...sucesso,
        opcoes: [{ ...azul, dadoInterno: "fora do retorno" }, retira],
        nao_cotaram: [{ ...naoCotaram[0], dadoInterno: "fora do retorno" }],
        detalheInterno: "fora do retorno",
      });
    },
  });
  assert.equal(chamadas, 1);
  assert.deepEqual(resultado, { status: 200, corpo: sucesso });
});

Deno.test("entrada inválida é recusada antes de ler configuração ou abrir conexão", async () => {
  let acessos = 0;
  for (
    const dados of [
      null,
      [],
      { ...entrada, numero: "1e6" },
      { ...entrada, numero: 999001 },
      { ...entrada, token: "longo-123" },
      { ...entrada, cep: "010 01000" },
      { ...entrada, cep: "000" },
    ]
  ) {
    const resultado = await consultarCotacaoFreteVibe(dados, {
      lerAmbiente: () => {
        acessos++;
        return undefined;
      },
      buscar: () => {
        acessos++;
        return Promise.resolve(new Response());
      },
    });
    assert.equal(resultado.status, 400);
    assert.equal(
      resultado.corpo.ok === false && resultado.corpo.codigo,
      "DADOS_INVALIDOS",
    );
  }
  assert.equal(acessos, 0);
});

Deno.test("falha de configuração fecha a rota sem requisitar Vibe", async () => {
  let chamadas = 0;
  const configuracoes = [
    {},
    { [VAR_ORIGEM_COTACAO_VIBE]: origem, [VAR_CHAVE_COTACAO_VIBE]: " " },
    ...[
      "http://cotacao.example.test",
      "https://usu:senha@cotacao.example.test",
      `${origem}/outraRota`,
      `${origem}?ambiente=exemplo`,
      `${origem}#fragmento`,
    ].map((destino) => ({
      [VAR_ORIGEM_COTACAO_VIBE]: destino,
      [VAR_CHAVE_COTACAO_VIBE]: chave,
    })),
  ];
  for (const config of configuracoes) {
    const resultado = await consultarCotacaoFreteVibe(entrada, {
      lerAmbiente: (nome) => (config as Record<string, string>)[nome],
      buscar: () => {
        chamadas++;
        return Promise.resolve(new Response());
      },
    });
    assert.equal(resultado.status, 503);
  }
  assert.equal(chamadas, 0);
});

Deno.test("traduz falhas do Vibe, repassa orientação de CEP e preserva Retry-After", async () => {
  const casos = [
    {
      status: 400,
      codigo: "DADOS_INVALIDOS",
      erro: "Informe oito dígitos.",
      mensagem: "Informe oito dígitos.",
    },
    { status: 401, codigo: "NAO_AUTORIZADO", erro: chave },
    { status: 404, codigo: "NAO_ENCONTRADO", erro: entrada.token },
    { status: 422, codigo: "SEM_PESO", erro: "Detalhe interno" },
    {
      status: 422,
      codigo: "RECUSADO",
      erro: "CEP não encontrado.",
      mensagem: "CEP não encontrado.",
    },
    { status: 429, codigo: "LIMITE", erro: "Detalhe interno", retryAfter: 17 },
    { status: 503, codigo: "INDISPONIVEL", erro: "Detalhe interno" },
  ];
  let chamadas = 0;
  for (const caso of casos) {
    const resultado = await consultarCotacaoFreteVibe(entrada, {
      lerAmbiente,
      buscar: () => {
        chamadas++;
        return Promise.resolve(
          Response.json({ ok: false, codigo: caso.codigo, erro: caso.erro }, {
            status: caso.status,
            headers: caso.retryAfter
              ? { "Retry-After": String(caso.retryAfter) }
              : {},
          }),
        );
      },
    });
    assert.equal(resultado.status, caso.status);
    assert.equal(resultado.corpo.ok, false);
    if (resultado.corpo.ok) throw new Error("Esperava uma falha");
    assert.equal(resultado.corpo.codigo, caso.codigo);
    assert.equal(resultado.corpo.retry_after, caso.retryAfter);
    if (caso.mensagem) assert.equal(resultado.corpo.erro, caso.mensagem);
    else assert.notEqual(resultado.corpo.erro, caso.erro);
  }
  assert.equal(chamadas, casos.length);
});

Deno.test("mensagem de erro que reflete credencial ou token recebe texto genérico", async () => {
  for (const valor of [entrada.token, chave]) {
    const resultado = await consultarCotacaoFreteVibe(entrada, {
      lerAmbiente,
      buscar: () =>
        Promise.resolve(
          Response.json({
            ok: false,
            codigo: "RECUSADO",
            erro: `CEP inválido, ${valor}`,
          }, {
            status: 422,
          }),
        ),
    });
    assert.equal(resultado.status, 422);
    assert.equal(JSON.stringify(resultado).includes(valor), false);
  }
});

Deno.test("lista vazia ou só retirada no balcão sinaliza falta de opções de frete", async () => {
  for (const opcoes of [[], [retira]]) {
    const resultado = await consultarCotacaoFreteVibe(entrada, {
      lerAmbiente,
      buscar: () => Promise.resolve(Response.json({ ...sucesso, opcoes })),
    });
    assert.equal(resultado.status, 200);
    assert.equal(
      resultado.corpo.ok === false && resultado.corpo.codigo,
      "SEM_OPCOES",
    );
  }
});

Deno.test("cotação de outro pedido ou CEP, falha de rede e resposta inválida não exibem frete", async () => {
  for (
    const buscar of [
      () => Promise.resolve(Response.json({ ...sucesso, pedido: pedido + 1 })),
      () => Promise.resolve(Response.json({ ...sucesso, cep: "95020000" })),
      () =>
        Promise.resolve(
          Response.json({ ...sucesso, opcoes: [{ ...azul, valor: -1 }] }),
        ),
      () => Promise.resolve(new Response("resposta externa inválida")),
      () => Promise.reject(new Error("detalhe privado da conexão")),
    ]
  ) {
    const resultado = await consultarCotacaoFreteVibe(entrada, {
      lerAmbiente,
      buscar,
    });
    assert.equal(resultado.status, 503);
    assert.equal(
      resultado.corpo.ok === false && resultado.corpo.codigo,
      "INDISPONIVEL",
    );
  }
});
