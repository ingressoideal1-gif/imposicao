import assert from "node:assert/strict";
import { operarWhatsappArtes, telefoneWhatsApp } from "./whatsapp_artes.ts";
import { Recusa } from "./sessao.ts";
const quem = { id: "00000000-0000-4000-8000-000000000001", permissoes: { perm_lista_arte_view: true } };
function fixture() {
  const registros = new Map<string, any>();
  const env: Record<string, string> = { CHATGURU_ENDPOINT: "https://s1.chatguru.app/api/v1", CHATGURU_KEY: "sintetica", CHATGURU_ACCOUNT_ID: "conta", CHATGURU_PHONE_ID: "6071afff6e66fe3fadecd101", CHATGURU_DEFAULT_DDI: "55" };
  const c = { env, registros, recibos: 0, pronta: true, chamadas: [] as URLSearchParams[], recusado: false, timeout: false, falharPersistencia: false,
    status: "scheduled", ocupado: false, timeoutDialogo: false,
    guru: {pedido:11,contato_id:"guru#"+"a".repeat(24),nome:"Contato no Guru",whatsapp:"5511999990000",valido:true,
      opcoes: [] as { origem: string }[]},
    link: { os_id: "vibe_11", numero_pedido: 11, token: "abc123", arte_pronta_em: "2026-11-06T12:00:00Z" } };
  const deps = {
    ambiente: (k: string) => env[k],
    consultar: async (metodo: string, caminho: string, corpo?: any) => {
      if (caminho.startsWith("pedidos_links_cliente?")) return [c.link];
      if (caminho === "rpc/imposition_arte_link_envio") {
        assert.equal(corpo.p_pronta_em, c.link.arte_pronta_em);
        if (corpo.p_registrar) c.recibos++;
        return c.pronta;
      }
      if (caminho === "rpc/imposition_arte_guru_ler") return [c.guru];
      if (caminho === "rpc/imposition_whatsapp_dialogo_finalizar") {
        if (c.falharPersistencia) return [];
        const r = { ...registros.get(corpo.p_chave), estado: corpo.p_estado, atualizado_em: new Date().toISOString(), dialogo_executado: corpo.p_estado === "aguardando" };
        registros.set(corpo.p_chave, r); return [r];
      }
      if (caminho === "rpc/imposition_whatsapp_dialogo_reenviar") {
        const atual = registros.get(corpo.p_chave);
        if (atual?.atualizado_em !== corpo.p_atualizado_em || !["aguardando", "enviado"].includes(atual.estado) || Date.now() < Date.parse(atual.atualizado_em) + 120000) return "existente";
        registros.set(corpo.p_chave, { ...atual, estado: "preparando", dialogo_executado: false, message_id: null, concluido: false, atualizado_em: new Date().toISOString() });
        return "reservado";
      }
      if (caminho === "rpc/imposition_whatsapp_dialogo_reservar") {
        if (c.ocupado) return "ocupado";
        if (corpo.p_repetir) {
          const atual = registros.get(corpo.p_chave);
          if (atual?.estado !== "falhou" || atual?.message_id) return "existente";
          registros.set(corpo.p_chave, { ...atual, estado: "preparando" });
          return "reservado";
        }
        if (registros.has(corpo.p_chave)) return "existente";
        registros.set(corpo.p_chave, { chave: corpo.p_chave, estado: "preparando", message_id: null, concluido: false });
        return "reservado";
      }
      const chave = /chave=eq.([a-f0-9]+)/.exec(caminho)?.[1] || "";
      if (metodo === "PATCH") {
        if (c.falharPersistencia) return [];
        const r = { ...registros.get(chave), ...corpo }; registros.set(chave, r); return [r];
      }
      return registros.has(chave) ? [registros.get(chave)] : [];
    },
    fetch: (async (_url: any, op: any) => {
      assert.equal(op.redirect, "error");
      assert.equal(op.headers["Content-Type"], "application/x-www-form-urlencoded");
      const body = new URLSearchParams(op.body); c.chamadas.push(body);
      if (c.timeout || (c.timeoutDialogo && body.get("action") === "dialog_execute")) throw new Error("erro privado do provedor");
      const status = body.get("action") === "message_status";
      return Response.json(c.recusado ? { result: "error", code: 400, description: "dados privados" } :
        { result: "success", code: 200, message_id: "msg-sintetica", message_status: c.status }, { status: c.recusado ? 400 : 200 });
    }) as typeof fetch
  };
  const executar = (acao: string, extra = {}) => operarWhatsappArtes(acao, { os_id: "vibe_11", ...extra }, quem, deps);
  return { c, deps, executar, preparar: () => executar("preparar") };
}
Deno.test("whatsapp: destinatário selecionado, aceite e status sem novo envio", async () => {
  const f = fixture(), p = await f.preparar();
  assert.equal(p.contato.whatsapp, "5511999990000"); assert.equal(f.c.chamadas.length, 0);
  assert.ok(p.texto.includes("https://imposition.ai-ideal.com.br/cliente/11-abc123"));
  assert.ok(p.texto.includes("modelo de mensagem"));
  const r = await f.executar("enviar", { confirmacao: p.confirmacao });
  assert.equal(r.estado, "aguardando"); assert.equal(r.aceito, true); assert.equal(f.c.recibos, 1);
  assert.equal(f.c.chamadas[0].get("chat_number"), "5511999990000");
  assert.equal(f.c.chamadas[0].get("field__Link_do_Cliente"), "11-abc123");
  assert.equal(f.c.chamadas[0].get("field__Pedido_Atual"), "11");
  assert.equal(f.c.chamadas[1].get("dialog_id"), "6aef191d04236cee4e7075c1");
  assert.equal(r.dialogo_executado, true);
  await f.executar("enviar", { confirmacao: p.confirmacao });
  assert.equal(f.c.chamadas.length, 2);
  f.c.status = "sent";
  assert.equal((await f.executar("status", { confirmacao: p.confirmacao })).estado, "aguardando");
  assert.deepEqual(f.c.chamadas.map(x => x.get("action")), ["chat_update_custom_fields", "dialog_execute"]);
  assert.equal((await f.executar("concluir", { confirmacao: p.confirmacao })).concluido, true);
  assert.equal((await f.preparar()).concluido, true);
});
Deno.test("whatsapp: concorrência reserva apenas uma chamada", async () => {
  const f = fixture(), p = await f.preparar();
  await Promise.all(Array.from({ length: 5 }, () => f.executar("enviar", { confirmacao: p.confirmacao })));
  assert.equal(f.c.chamadas.length, 2);
});
Deno.test("whatsapp: preserva o DDI da conversa internacional na prévia e no diálogo", async () => {
  for (const numero of ["59890000000", "51900000000"]) {
    const f = fixture();
    f.c.guru.whatsapp = numero;
    const p = await f.preparar();

    assert.equal(p.contato.whatsapp, numero);
    assert.equal(f.c.chamadas.length, 0);
    assert.equal((await f.executar("enviar", { confirmacao: p.confirmacao })).aceito, true);
    assert.deepEqual(f.c.chamadas.map(chamada => chamada.get("action")), ["chat_update_custom_fields", "dialog_execute"]);
    assert.deepEqual(f.c.chamadas.map(chamada => chamada.get("chat_number")), [numero, numero]);
  }
});
Deno.test("whatsapp: timeout preserva reserva e nunca repete disparo", async () => {
  const f = fixture(), p = await f.preparar(); f.c.timeout = true;
  assert.equal((await f.executar("enviar", { confirmacao: p.confirmacao })).estado, "desconhecido");
  await f.executar("enviar", { confirmacao: p.confirmacao });
  assert.equal(f.c.chamadas.length, 1);
});
Deno.test("whatsapp: persistência vazia depois do aceite não libera repetição", async () => {
  const f = fixture(), p = await f.preparar(); f.c.falharPersistencia = true;
  await assert.rejects(() => f.executar("enviar", { confirmacao: p.confirmacao }), Recusa);
  f.c.falharPersistencia = false;
  assert.equal((await f.executar("enviar", { confirmacao: p.confirmacao })).estado, "preparando");
  assert.equal(f.c.chamadas.length, 2);
});
Deno.test("whatsapp: rejeição não vaza resposta nem é aceita", async () => {
  const f = fixture(), p = await f.preparar(); f.c.recusado = true;
  const r = await f.executar("enviar", { confirmacao: p.confirmacao });
  assert.equal(r.estado, "falhou"); assert.equal(r.aceito, false);
  assert.equal(f.c.chamadas.length, 1); // Recusa dos campos impede executar o diálogo.
  assert.ok(!JSON.stringify(r).includes("dados privados"));
  await assert.rejects(() => f.executar("concluir", { confirmacao: p.confirmacao }), Recusa);
});
Deno.test("whatsapp: mudança de telefone ou arte exige nova conferência", async () => {
  const f = fixture(), p = await f.preparar(); f.c.guru.whatsapp = "5511999990001";
  await assert.rejects(() => f.executar("enviar", { confirmacao: p.confirmacao }), Recusa);
  assert.equal(f.c.chamadas.length, 0);
});
Deno.test("whatsapp: sem contato ou vínculo inválido não usa cadastro geral", async () => {
  const f = fixture(); f.c.guru.valido = false;
  await assert.rejects(f.preparar, Recusa);
  f.c.guru.valido = true; f.c.guru.pedido = 99;
  await assert.rejects(f.preparar, Recusa);
  assert.equal(f.c.chamadas.length, 0);
});
Deno.test("whatsapp: contato gravado no pedido exige conversa confirmada", async () => {
  const f = fixture();
  f.c.guru.nome = "Contato do pedido";
  f.c.guru.opcoes = [{ origem: "pedido" }];
  f.c.guru.valido = false;
  await assert.rejects(f.preparar, /Envio indisponível para o contato do pedido/);
  assert.equal(f.c.chamadas.length, 0);
  f.c.guru.valido = true;
  const p = await f.preparar();
  assert.deepEqual(p.contato, { nome: "Contato do pedido", whatsapp: "5511999990000" });
  assert.equal(f.c.chamadas.length, 0);
  assert.equal((await f.executar("enviar", { confirmacao: p.confirmacao })).aceito, true);
  assert.equal(f.c.chamadas[1].get("chat_number"), p.contato.whatsapp);
});
Deno.test("whatsapp: sessão, permissão e campos livres recusados", async () => {
  const f = fixture();
  await assert.rejects(() => operarWhatsappArtes("preparar", { os_id: "vibe_11" }, { ...quem, id: "" }, f.deps), Recusa);
  await assert.rejects(() => operarWhatsappArtes("preparar", { os_id: "vibe_11" }, { ...quem, permissoes: {} }, f.deps), Recusa);
  await assert.rejects(() => f.executar("enviar", { to: "11999990000" }), Recusa);
});
Deno.test("whatsapp: endpoint fixo HTTPS e segredo ausente bloqueiam envio", async () => {
  const f = fixture(); f.c.env.CHATGURU_ENDPOINT = "https://example.com/api/v1";
  await assert.rejects(f.preparar, Recusa);
  f.c.env.CHATGURU_ENDPOINT = "https://s1.chatguru.app/api/v1"; f.c.env.CHATGURU_KEY = "";
  await assert.rejects(f.preparar, Recusa);
});
Deno.test("whatsapp: endpoint legado informado aceita envio e preserva idempotência", async () => {
  for (const endpoint of ["https://app.zap.guru/api/v1", "https://app.zap.guru/api/v1/"]) {
    const f = fixture(); f.c.env.CHATGURU_ENDPOINT = endpoint;
    const enviar = f.deps.fetch;
    f.deps.fetch = ((url: any, op: any) => { assert.equal(url, endpoint); return enviar(url, op); }) as typeof fetch;
    const p = await f.preparar();
    assert.equal((await f.executar("enviar", { confirmacao: p.confirmacao })).aceito, true);
    await f.executar("enviar", { confirmacao: p.confirmacao });
    assert.equal(f.c.chamadas.length, 2);
  }
});
Deno.test("whatsapp: endpoint legado não permite outros hosts, credenciais ou parâmetros", async () => {
  for (const endpoint of ["http://app.zap.guru/api/v1", "https://outro.zap.guru/api/v1",
    "https://app.zap.guru.example.com/api/v1", "https://app.zap.guru@evil.example/api/v1",
    "https://app.zap.guru/api/v1?destino=outro", "https://app.zap.guru/api/v1#outro"]) {
    const f = fixture(); f.c.env.CHATGURU_ENDPOINT = endpoint;
    await assert.rejects(f.preparar, /CHATGURU_ENDPOINT/);
    assert.equal(f.c.chamadas.length, 0);
    assert.equal(f.c.registros.size, 0);
  }
});
Deno.test("whatsapp: telefone nacional exige DDI explicitamente configurado", () => {
  assert.throws(() => telefoneWhatsApp("11999990000", ""), Recusa);
  assert.equal(telefoneWhatsApp("(11) 99999-0000", "55"), "5511999990000");
  assert.equal(telefoneWhatsApp("+5511999990000", ""), "5511999990000");
  assert.throws(() => telefoneWhatsApp("telefone 11999990000", "55"), Recusa);
});
Deno.test("whatsapp: repetição explícita só após rejeição confirmada e é atômica", async () => {
  const f = fixture(), p = await f.preparar(); f.c.recusado = true;
  await f.executar("enviar", { confirmacao: p.confirmacao });
  f.c.recusado = false;
  await Promise.all([f.executar("reenviar", { confirmacao: p.confirmacao }), f.executar("reenviar", { confirmacao: p.confirmacao })]);
  assert.equal(f.c.chamadas.length, 3);
  assert.equal((await f.preparar()).aceito, true);
});

Deno.test("whatsapp: mensagem legada aceita não é reenviada por diálogo", async () => {
  const f=fixture(),p=await f.preparar();
  f.c.registros.set(p.confirmacao,{chave:p.confirmacao,estado:"aguardando",message_id:"legado",concluido:false});
  assert.equal((await f.executar("enviar",{confirmacao:p.confirmacao})).aceito,true);
  assert.equal(f.c.chamadas.length,0);
  f.c.status="sent";
  assert.equal((await f.executar("status",{confirmacao:p.confirmacao})).estado,"enviado");
  assert.equal(f.c.chamadas[0].get("action"),"message_status");
});
Deno.test("whatsapp: conversa ocupada impede atualização de campo", async () => {
  const f=fixture(),p=await f.preparar();f.c.ocupado=true;
  await assert.rejects(()=>f.executar("enviar",{confirmacao:p.confirmacao}),/operação pendente/);
  assert.equal(f.c.chamadas.length,0);
});
Deno.test("whatsapp: diálogo incerto não aceita conclusão nem repete", async () => {
  const f=fixture(),p=await f.preparar();f.c.timeoutDialogo=true;
  assert.equal((await f.executar("enviar",{confirmacao:p.confirmacao})).estado,"desconhecido");
  await assert.rejects(()=>f.executar("concluir",{confirmacao:p.confirmacao}),Recusa);
  await f.executar("reenviar",{confirmacao:p.confirmacao});
  assert.equal(f.c.chamadas.length,2);
});

Deno.test("whatsapp: reenvio explícito depois de 120s, sem duplicar cliques", async () => {
  const f = fixture(), p = await f.preparar();
  await f.executar("enviar", { confirmacao: p.confirmacao });
  let r = await f.preparar();
  await assert.rejects(() => f.executar("reenviar", { confirmacao: p.confirmacao, reenvio_confirmacao: r.reenvio_confirmacao }), /120 segundos/);
  assert.equal(f.c.chamadas.length, 2);
  f.c.registros.get(p.confirmacao).atualizado_em = new Date(Date.now() - 120001).toISOString();
  r = await f.preparar();
  // Um clique antigo em enviar nunca se transforma em novo disparo.
  await f.executar("enviar", { confirmacao: p.confirmacao });
  assert.equal(f.c.chamadas.length, 2);
  const entrada = { confirmacao: p.confirmacao, reenvio_confirmacao: r.reenvio_confirmacao };
  await Promise.all([f.executar("reenviar", entrada), f.executar("reenviar", entrada)]);
  assert.equal(f.c.chamadas.length, 4);
  assert.equal(f.c.chamadas[2].get("field__Link_do_Cliente"), "11-abc123");
  assert.equal(f.c.chamadas[2].get("field__Pedido_Atual"), "11");
  await assert.rejects(() => f.executar("reenviar", entrada), /120 segundos/);
});
Deno.test("whatsapp: prazo não libera resultado desconhecido", async () => {
  const f = fixture(), p = await f.preparar(); f.c.timeoutDialogo = true;
  await f.executar("enviar", { confirmacao: p.confirmacao });
  f.c.registros.get(p.confirmacao).atualizado_em = new Date(Date.now() - 86400000).toISOString();
  assert.equal((await f.preparar()).reenvio_em, null);
  await f.executar("reenviar", { confirmacao: p.confirmacao });
  assert.equal(f.c.chamadas.length, 2);
});

Deno.test("whatsapp: remetente diferente não envia",async()=>{const f=fixture();f.c.env.CHATGURU_PHONE_ID="outro";await assert.rejects(f.preparar,/3478/);assert.equal(f.c.chamadas.length,0);});

Deno.test("whatsapp: troca de opção com mesmo telefone exige reconferência",async()=>{
 const f=fixture(),p=await f.preparar();f.c.guru.contato_id="guru#"+"b".repeat(24);
 await assert.rejects(()=>f.executar("enviar",{confirmacao:p.confirmacao}),/mudou/);
 assert.equal(f.c.chamadas.length,0);
});

Deno.test("whatsapp: sem marca de envio para pendência, recusa ou resposta incerta", async () => {
  for (const modo of ["pendente", "recusado", "timeout"] as const) {
    const f = fixture(), p = await f.preparar();
    assert.equal(f.c.recibos, 0);
    const enviar = () => f.executar("enviar", {confirmacao:p.confirmacao});
    if (modo === "pendente") {
      f.c.pronta = false;
      await assert.rejects(enviar, /modelos/);
      assert.equal(f.c.chamadas.length,0);
    } else {
      f.c[modo] = true;
      await enviar();
    }
    assert.equal(f.c.recibos,0);
  }
});
