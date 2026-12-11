import assert from "node:assert/strict";
import type { ResultadoCotacaoVibe } from "../_compartilhado/cotacao_frete_vibe.ts";
import { atenderCotacaoFreteVibe } from "./handler.ts";

const URL = "https://edge.example/cotacao-frete-vibe";
const ORIGEM = "https://imposition.ai-ideal.com.br";
const ENTRADA = { numero: "42", token: "ABC123", cep: "01001-000" };

function requisicao(entrada: unknown = ENTRADA, origem = ORIGEM) {
  return new Request(URL, {
    method: "POST",
    headers: { Origin: origem, "Content-Type": "application/json" },
    body: JSON.stringify(entrada),
  });
}

Deno.test("cotação: preflight permite os cabeçalhos do portal sem consultar", async () => {
  const resposta = await atenderCotacaoFreteVibe(
    new Request(URL, { method: "OPTIONS", headers: { Origin: ORIGEM } }),
    () => assert.fail("preflight não consulta"),
  );
  assert.equal(resposta.status, 204);
  assert.equal(resposta.headers.get("Access-Control-Allow-Origin"), ORIGEM);
  assert.equal(
    resposta.headers.get("Access-Control-Allow-Methods"),
    "POST, OPTIONS",
  );
  assert.equal(
    resposta.headers.get("Access-Control-Allow-Headers"),
    "apikey,authorization,content-type,x-client-info",
  );
  assert.equal(resposta.headers.get("Cache-Control"), "no-store");
});

Deno.test("cotação: método, origem e JSON inválidos são recusados antes do transporte", async () => {
  const origemIndevida = requisicao(ENTRADA, ORIGEM + ".example");
  const jsonInvalido = new Request(URL, {
    method: "POST",
    headers: { Origin: ORIGEM },
    body: "{",
  });
  for (
    const [req, status, origem] of [
      [new Request(URL, { headers: { Origin: ORIGEM } }), 405, ORIGEM],
      [origemIndevida, 403, null],
      [jsonInvalido, 400, ORIGEM],
    ] as const
  ) {
    const resposta = await atenderCotacaoFreteVibe(
      req,
      () => assert.fail("entrada recusada consultou"),
    );
    assert.equal(resposta.status, status);
    assert.equal(resposta.headers.get("Access-Control-Allow-Origin"), origem);
    assert.equal(resposta.headers.get("Content-Type"), "application/json");
    assert.equal(resposta.headers.get("Cache-Control"), "no-store");
    assert.equal((await resposta.json()).ok, false);
    if (status === 405) {
      assert.equal(resposta.headers.get("Allow"), "POST, OPTIONS");
    }
  }
});

Deno.test("cotação: repassa a entrada JSON e entrega somente a resposta do transporte", async () => {
  const resultado: ResultadoCotacaoVibe = {
    status: 200,
    corpo: {
      ok: true,
      pedido: 42,
      cep: "01001000",
      opcoes: [{
        transportadora: "Operadora sintética",
        servico: "Entrega",
        prazo: "2 dias",
        valor: 10,
        observacao: null,
      }],
      nao_cotaram: [{
        fonte: "Segunda operadora",
        motivo: "Cobertura indisponível",
      }],
    },
  };
  const resposta = await atenderCotacaoFreteVibe(requisicao(), (entrada) => {
    assert.deepEqual(entrada, ENTRADA);
    return Promise.resolve(resultado);
  });
  assert.equal(resposta.status, 200);
  assert.equal(resposta.headers.get("Access-Control-Allow-Origin"), ORIGEM);
  assert.equal(resposta.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await resposta.json(), resultado.corpo);
});

Deno.test("cotação: sem opções e recusas preservam os códigos, com Retry-After quando recebido", async () => {
  const resultados: ResultadoCotacaoVibe[] = [
    {
      status: 200,
      corpo: { ok: false, codigo: "SEM_OPCOES", erro: "Sem opções." },
    },
    {
      status: 400,
      corpo: { ok: false, codigo: "DADOS_INVALIDOS", erro: "Dados inválidos." },
    },
    {
      status: 401,
      corpo: { ok: false, codigo: "NAO_AUTORIZADO", erro: "Indisponível." },
    },
    {
      status: 404,
      corpo: {
        ok: false,
        codigo: "NAO_ENCONTRADO",
        erro: "Pedido indisponível.",
      },
    },
    {
      status: 422,
      corpo: { ok: false, codigo: "SEM_PESO", erro: "Pedido sem peso." },
    },
    {
      status: 429,
      corpo: {
        ok: false,
        codigo: "LIMITE",
        erro: "Muitas tentativas.",
        retry_after: 15,
      },
    },
    {
      status: 429,
      corpo: { ok: false, codigo: "LIMITE", erro: "Muitas tentativas." },
    },
    {
      status: 503,
      corpo: { ok: false, codigo: "INDISPONIVEL", erro: "Indisponível." },
    },
  ];
  for (const resultado of resultados) {
    const resposta = await atenderCotacaoFreteVibe(
      requisicao(null),
      (entrada) => {
        assert.equal(entrada, null);
        return Promise.resolve(resultado);
      },
    );
    const limite = resultado.status === 429 && !resultado.corpo.ok &&
      resultado.corpo.retry_after !== undefined;
    assert.equal(resposta.status, resultado.status);
    assert.equal(resposta.headers.get("Cache-Control"), "no-store");
    assert.equal(resposta.headers.get("Retry-After"), limite ? "15" : null);
    assert.equal(
      resposta.headers.get("Access-Control-Expose-Headers"),
      limite ? "Retry-After" : null,
    );
    assert.deepEqual(await resposta.json(), resultado.corpo);
  }
});

Deno.test("cotação: falha lançada pelo transporte recebe erro genérico sem detalhes", async () => {
  const resposta = await atenderCotacaoFreteVibe(
    requisicao(),
    () => Promise.reject(new Error("detalhe sintético")),
  );
  assert.equal(resposta.status, 503);
  assert.equal(resposta.headers.get("Cache-Control"), "no-store");
  assert.equal(resposta.headers.get("Access-Control-Allow-Origin"), ORIGEM);
  const corpo = await resposta.json();
  assert.equal(corpo.codigo, "INDISPONIVEL");
  assert.equal(JSON.stringify(corpo).includes("detalhe sintético"), false);
});
