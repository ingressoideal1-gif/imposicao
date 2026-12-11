import assert from "node:assert/strict";
import { atenderAplicacaoFreteVibe } from "./handler.ts";

const URL = "https://edge.example/aplicar-frete-vibe";
const ORIGEM = "https://imposition.ai-ideal.com.br";

Deno.test("aplicar HTTP: preflight no-store e origem indevida sem aplicação", async () => {
  const preflight = await atenderAplicacaoFreteVibe(
    new Request(URL, { method: "OPTIONS", headers: { Origin: ORIGEM } }),
    () => assert.fail("preflight não executa aplicação"),
  );
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("Cache-Control"), "no-store");
  assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), ORIGEM);

  const negada = await atenderAplicacaoFreteVibe(
    new Request(URL, {
      method: "POST",
      body: "{}",
      headers: { Origin: ORIGEM + ".example" },
    }),
    () => assert.fail("origem recusada não executa aplicação"),
  );
  assert.equal(negada.status, 403);
  assert.equal(negada.headers.get("Cache-Control"), "no-store");
  assert.equal(negada.headers.get("Access-Control-Allow-Origin"), null);
});

Deno.test("aplicar HTTP: devolve CEP divergente e expõe Retry-After apenas no limite", async () => {
  const cepDivergente = {
    ok: false,
    codigo: "CEP_DIVERGENTE",
    erro: "Fale com o seu vendedor.",
  } as const;
  const limite = {
    ok: false,
    codigo: "LIMITE",
    erro: "Consultas demais.",
    retry_after: 30,
  } as const;
  for (
    const resultado of [{ status: 409, corpo: cepDivergente }, {
      status: 429,
      corpo: limite,
    }] as const
  ) {
    const { status, corpo } = resultado;
    const resposta = await atenderAplicacaoFreteVibe(
      new Request(URL, {
        method: "POST",
        body: "{}",
        headers: { Origin: ORIGEM },
      }),
      () => Promise.resolve(resultado),
    );
    assert.equal(resposta.status, status);
    assert.equal(resposta.headers.get("Content-Type"), "application/json");
    assert.equal(resposta.headers.get("Cache-Control"), "no-store");
    assert.equal(
      resposta.headers.get("Retry-After"),
      status === 429 ? "30" : null,
    );
    assert.equal(
      resposta.headers.get("Access-Control-Expose-Headers"),
      status === 429 ? "Retry-After" : null,
    );
    assert.deepEqual(await resposta.json(), corpo);
  }
});
