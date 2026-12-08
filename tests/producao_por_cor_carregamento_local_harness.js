'use strict';
// Exercita a página local real com uma fila comercial e dois snapshots sintéticos.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, 'producao_por_cor_fluxo_harness.js'), 'utf8');
const context = { require, __dirname, console, setTimeout, structuredClone };
vm.runInNewContext(source.slice(0, source.indexOf('let checks = 0;'))
    + '\nthis.helpers = { fixture, deferred, read };', context);
const { fixture, deferred, read } = context.helpers;

async function until(condition, message) {
    for (let attempt = 0; attempt < 100; attempt++) {
        if (condition()) return;
        await new Promise(resolve => setTimeout(resolve, 5));
    }
    assert.fail(message);
}

function localFixture() {
    const f = fixture();
    f.ctx.state.ordens = [];
    f.ctx.state.modelosGlobais = {};

    const colors = [{ id: 5, name: 'Azul' }, { id: 7, name: 'Amarelo' }];
    f.ctx.state.cores = colors;
    Object.assign(f.ctx, { structuredClone, AbortController, AbortSignal, clearTimeout, navigator: { onLine: false } });

    const localCalls = [];
    const remoteReads = [];
    const forbiddenCalls = [];
    const preparedOrderCalls = [];
    const commercialModel = (id, orderNumber, productOrigin, quantity, status = 'Aguardando') => ({
        id, id_int: orderNumber, id_produto_proposta_origem: productOrigin, quantidade: quantity,
        status_impressao: status, status_producao: 'PENDENTE', nome_modelo: 'Modelo ' + id,
    });
    const order = (id, status = 'EM PRODUCAO') => ({ id, id_int: id, status_interno: status, cliente: 'Cliente ' + id });
    const origin = (id, number, product, name) => ({ id, id_int: number, id_produto: product, nome_produto: name });
    const models = [
        commercialModel(11, 1, 991, 100, null),
        commercialModel(12, 1, 991, 150),
        commercialModel(13, 1, 991, 900),
        commercialModel(21, 2, 992, 300),
        commercialModel(31, 3, 993, 75),
        commercialModel(41, 4, 994, 700, 'Impresso'),
        commercialModel(51, 5, 995, 600),
        commercialModel(61, 6, 996, 500),
    ];
    const list = {
        pedidos: [order(1), order(2), order(3), order(4), order(5), order(6, 'EXPEDICAO')],
        modelos: models,
        origens: [
            origin(991, 1, 9, 'Produto A'), origin(992, 2, 9, 'Produto A'),
            origin(993, 3, 10, 'Produto B'), origin(994, 4, 11, 'Só impresso'),
            origin(995, 5, 12, 'Ignorado'), origin(996, 6, 13, 'Já expedido'),
        ],
        produtos: [{ id_produto: 9, nomeReal: 'Produto A' }, { id_produto: 10, nomeReal: 'Produto B' }],
        prazos: [{ id_int: 1, data_termino: '2026-12-10' }, { id_int: 2, data_termino: '2026-12-12' }],
        artes: [{ id: 501, id_int: 5, status: ' ignorar ' }],
    };
    const snapshotFor = (number, color) => ({
        pedido: String(number), revisao: 'a'.repeat(64),
        snapshot: {
            modelos: models.filter(item => item.id_int === number).map(item => ({
                ...item, amostra_cor_id: color, padrao: color === 5 ? 'Azul' : 'Amarelo',
            })),
            origens: list.origens.filter(item => item.id_int === number),
            pedidos: [order(number)], produtos: [], prazos: [], artes: [],
            numeracoes: [{ id: 6, name: 'Duplex', print_mode: 'FxVerso', elements: [] }],
        },
    });
    const preparedOutsideQueue = snapshotFor(7, 5);
    preparedOutsideQueue.snapshot.modelos = [commercialModel(71, 7, 997, 900)];
    preparedOutsideQueue.snapshot.origens = [origin(997, 7, 14, 'Só no snapshot antigo')];

    const data = {
        lista: list, preparados: [snapshotFor(1, 5), snapshotFor(3, 7), preparedOutsideQueue],
        catalogos: { cores: colors }, parcial: false,
        confirmacoes: [{ id: 'pendente-13', estado: 'pendente',
            dados: { pedido: '1', modelos: ['13'], status: 'Impresso' } }],
    };

    const prevent = name => () => {
        forbiddenCalls.push(name);
        throw new Error('Chamada fora do escopo da lista local: ' + name);
    };
    f.ctx.loadOrdens = prevent('loadOrdens');
    f.ctx.consultarPropostas = prevent('consultarPropostas');
    f.ctx.fetch = prevent('fetch');
    f.ctx.api = prevent('api global');
    f.ctx.supabaseClient = { from: prevent('supabaseClient.from') };

    vm.runInContext(read('offline-estacao.js'), f.ctx);
    assert.equal(typeof f.ctx.PilotoOffline.aplicarConfirmacoesPorCor, 'function');
    const prepararOrdemPorCor = f.ctx.PilotoOffline.prepararOrdemPorCor;
    const dadosPorCor = f.ctx.PilotoOffline.dadosPorCor;
    let readQueue = async () => data;
    f.ctx.PilotoOffline.dadosPorCor = (atualizar = false) => {
        localCalls.push(atualizar);
        return readQueue(atualizar);
    };
    f.ctx.PilotoOffline.prepararOrdemPorCor = (...args) => {
        preparedOrderCalls.push(args);
        throw new Error('Nenhum pedido deve ser preparado ao montar o seletor.');
    };

    const input = f.elements.get('ppc-product-select');
    const events = new Map();
    input.addEventListener = (event, handler) => events.set(event, handler);
    const select = value => {
        input.value = value;
        assert(events.has('change'), 'o seletor deve ser ligado no fluxo de entrada');
        events.get('change')({ target: input });
    };

    function enableTargetedRead(respond) {
        f.ctx.navigator.onLine = true;
        f.ctx.supabaseClient = {
            from(table) {
                assert.equal(table, 'pedidos_modelos');
                let selected, ids;
                return {
                    select(columns) { selected = columns; return this; },
                    in(field, values) {
                        assert.equal(field, 'id');
                        ids = Array.from(values, Number);
                        return this;
                    },
                    abortSignal(signal) {
                        assert(signal);
                        remoteReads.push({ ids, selected });
                        return respond(ids);
                    },
                };
            },
        };
    }
    return { ...f, data, input, select, localCalls, remoteReads, forbiddenCalls, preparedOrderCalls,
        enableTargetedRead, dadosPorCor, prepararOrdemPorCor,
        setReadQueue: implementation => { readQueue = implementation; } };
}

async function checkInitialAndOfflineDetails() {
    const f = localFixture(), pending = deferred();
    f.setReadQueue(() => pending.promise);
    const opening = f.api.openPage();
    await until(() => f.localCalls.length === 1, 'a abertura não consultou a lista local');
    assert.match(f.input.innerHTML, /Carregando produtos/);
    assert.equal(f.elements.get('ppc-color-list').innerHTML.includes('unidades'), false);
    assert.equal(f.api.local.records.length, 0);
    assert.deepEqual(f.forbiddenCalls, []);
    assert.deepEqual(f.preparedOrderCalls, []);

    pending.resolve(f.data);
    await opening;
    assert.match(f.input.innerHTML, /Produto A/);
    assert.match(f.input.innerHTML, /Produto B/);
    assert.doesNotMatch(f.input.innerHTML, /Só impresso|Ignorado|Já expedido|Só no snapshot antigo/);
    assert.equal(f.api.local.records.length, 0);
    assert.doesNotMatch(f.elements.get('ppc-color-list').innerHTML, /unidades|modelos|pedidos/);
    assert.equal(f.ctx.state.ordens.length, 0);

    f.select('id:9');
    await until(() => f.api.local.records.some(r => Number(r.modelId) === 21), 'produto sem snapshot não veio da lista comercial');
    const records = Array.from(f.api.local.records);
    assert.deepEqual(records.map(r => Number(r.modelId)).sort((a, b) => a - b), [11, 12, 21]);
    assert.equal(records.reduce((total, r) => total + Number(r.quantity), 0), 550);
    assert.equal(records.find(r => Number(r.modelId) === 21).colorKey, 'cor-a-conferir');
    assert(records.filter(r => [11, 12].includes(Number(r.modelId))).every(r => r.colorKey === 'id:5'));
    const html = f.elements.get('ppc-color-list').innerHTML;
    assert.match(html, /1 pedido[\s\S]*2 modelos[\s\S]*250 unidades/);
    assert.match(html, /cor a conferir/i);
    assert.match(html, /300 unidades/);
    assert.equal(f.data.lista.modelos.find(m => m.id === 13).status_impressao, 'Aguardando');
    assert.deepEqual(f.forbiddenCalls, []);
    assert.deepEqual(f.preparedOrderCalls, []);
    assert.deepEqual(f.remoteReads, []);
    console.log('OK: entrada leve, produtos elegíveis e totais offline só após seleção, com confirmação local preservada');
}

async function checkTargetedReadAndRace() {
    const f = localFixture(), delayed = deferred();
    await f.api.openPage();
    f.enableTargetedRead(() => delayed.promise);
    f.select('id:9');
    await until(() => f.remoteReads.length === 1, 'não houve consulta de detalhes ao selecionar Produto A');
    assert.deepEqual(f.remoteReads[0].ids, [21]);
    assert.match(f.elements.get('ppc-message').textContent, /Carregando/);
    assert.equal(f.api.local.records.length, 0);
    f.ctx.dispatchEvent(new f.ctx.CustomEvent('pedidos-modelo-status-impressao', {
        detail: { itemId: 11, osId: 'vibe_1', status: 'Impresso' },
    }));

    f.select('id:10');
    await until(() => f.api.local.records.some(r => Number(r.modelId) === 31), 'Produto B não ficou pronto enquanto Produto A aguardava');
    delayed.resolve({ data: [{ ...f.data.lista.modelos[3], amostra_cor_id: 7, padrao: 'Amarelo' }], error: null });
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(f.api.local.productKey, 'id:10');
    assert.deepEqual(Array.from(f.api.local.records, r => Number(r.modelId)), [31]);

    f.select('id:9');
    await until(() => f.api.local.records.some(r => Number(r.modelId) === 21), 'Produto A não voltou depois da troca');
    assert.deepEqual(Array.from(f.api.local.records, r => Number(r.modelId)).sort((a, b) => a - b), [12, 21]);
    assert.equal(f.api.local.records.find(r => Number(r.modelId) === 21).colorKey, 'id:7');
    assert.deepEqual(f.remoteReads.map(read => read.ids), [[21], [21]]);
    assert.deepEqual(f.forbiddenCalls, []);
    assert.deepEqual(f.preparedOrderCalls, []);
    console.log('OK: consulta pontual, resposta antiga descartada e Impresso confirmado preservado após a troca');
}

async function checkErrorsAndRetry() {
    const f = localFixture();
    f.setReadQueue(async () => { throw new Error('Lista da estação indisponível'); });
    await f.api.openPage();
    assert.match(f.elements.get('ppc-message').textContent, /Lista da estação indisponível/);
    assert.equal(f.input.disabled, true);
    assert.equal(f.api.local.records.length, 0);

    f.setReadQueue(async () => f.data);
    await f.api.refresh();
    assert.match(f.input.innerHTML, /Produto A/);
    assert.equal(f.input.disabled, false);
    assert.equal(f.api.local.records.length, 0);
    assert.deepEqual(f.forbiddenCalls, []);
    console.log('OK: erro local é visível, Atualizar recupera só o seletor sem disparar carga global');
}

async function checkSelectedOrderHydration() {
    const f = localFixture(), stages = [];
    f.ctx.state.ordens = [{ id: 'vibe_99', numero: 99 }];
    f.ctx.findOSInState = id => f.ctx.state.ordens.find(item => item.id === id);
    f.ctx.loadOrdensFromVibecode = async (orders, origins, options) => {
        stages.push('ordem');
        assert.deepEqual(Array.from(orders, row => row.id_int), [1]);
        assert.deepEqual(Array.from(origins, row => row.id), [991]);
        assert.equal(options.numeroPedido, 1);
        assert.equal(options.localPreparado, true);
        assert.deepEqual(Array.from(options.prazosPreloaded, row => row.id_int), [1]);
        return { ordens: [{ id: 'vibe_1', numero: 1 }] };
    };
    f.ctx.PilotoOffline.prepararOrdemPorCor = f.prepararOrdemPorCor;
    f.ctx.PilotoOffline.aplicarConfirmacoes = async osId => {
        assert.equal(osId, 'vibe_1');
        stages.push('confirmações');
    };
    const snapshot = f.data.preparados[0].snapshot;
    f.ctx.PilotoSelecao = {
        iniciarPedido: osId => ({ osId }),
        carregarPedidoLocal: async (osId, current, contexto) => {
            assert.equal(osId, 'vibe_1');
            assert.equal(contexto.osId, osId);
            assert(current());
            assert(f.ctx.findOSInState(osId));
            stages.push('snapshot');
            return snapshot;
        },
        conferirPedido: async (osId, current) => {
            assert.equal(osId, 'vibe_1');
            assert(current());
            stages.push('conferência');
        },
        snapshotPedido: osId => osId === 'vibe_1' ? snapshot : null,
    };
    f.ctx.normalizarNumeracaoLida = row => row;
    f.ctx.mesclarNumeracoesNoCatalogo = () => {};
    f.ctx.loadOSItens = async (osId, options) => {
        assert.equal(osId, 'vibe_1');
        assert.equal(options.snapshotLocal, snapshot);
        assert(options.atualizar && options.exigirModelos);
        stages.push('modelos');
        f.ctx.state.osItens[osId] = snapshot.modelos.map(row => ({
            ...row, _dbLoaded: true, _pedidoModeloId: row.id,
        }));
        return true;
    };
    f.ctx.enviarParaPedido = async (itemId, osId) => {
        f.ctx.state.activeOSItem = { itemId, osId };
        stages.push('janela');
    };
    f.ctx.conferirQrIdealDoModeloPorCor = async aviso => {
        assert.equal(aviso.pedido, 1);
        assert.equal(aviso.modelo, 11);
        assert.equal(aviso.modelos, snapshot.modelos);
        assert.equal(aviso.numeracoes, snapshot.numeracoes);
        assert(aviso.aindaAtual());
        stages.push('aviso de QR');
    };

    await f.api.openPage();
    f.select('id:9');
    await until(() => f.api.local.records.some(r => Number(r.modelId) === 11), 'modelo preparado não apareceu');
    assert.deepEqual(stages, []);
    assert.deepEqual(Array.from(f.ctx.state.ordens, row => row.numero), [99]);

    f.api.local.colorKey = 'id:5';
    await f.api.openModel(11, 'vibe_1');
    assert.deepEqual(stages, ['ordem', 'snapshot', 'modelos', 'confirmações', 'conferência', 'janela', 'aviso de QR']);
    assert.deepEqual(Array.from(f.ctx.state.ordens, row => row.numero), [99, 1]);
    assert.deepEqual(f.forbiddenCalls, []);
    assert.equal(f.ctx.PedidoJanelaExterna.validarGeracao()(), true);
    console.log('OK: a opção selecionada só prepara a ordem ao abrir o modelo e preserva a conferência do snapshot');
}

async function checkBootstrapTimeoutAndPartialFallback() {
    const f = localFixture(), oldResponse = deferred();
    const requestPaths = [];
    const bootstrapData = { pedidos: f.data.preparados, catalogos: f.data.catalogos, confirmacoes: f.data.confirmacoes };
    let nextBody = { ...bootstrapData, lista: { lista: f.data.lista } };
    f.ctx.setTimeout = (callback, ms, ...args) => setTimeout(callback, ms === 15000 ? 20 : Math.min(ms, 100), ...args);
    f.ctx.fetch = async (url, options) => {
        assert.equal(url, '/api/pacotes-locais/offline-painel');
        assert.equal(options.cache, 'no-store');
        requestPaths.push(url);
        if (requestPaths.length === 1) return oldResponse.promise;
        const body = nextBody;
        return { ok: true, json: async () => body };
    };

    await assert.rejects(f.dadosPorCor(), /demorou a responder/);
    const full = await f.dadosPorCor(true);
    assert.equal(full.parcial, false);
    assert.equal(full.lista.pedidos.length, 6);
    oldResponse.resolve({ ok: true, json: async () => ({ lista: null, pedidos: [] }) });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal((await f.dadosPorCor()).lista.pedidos.length, 6);
    assert.equal(requestPaths.length, 2);

    nextBody = { ...bootstrapData, lista: null };
    const partial = await f.dadosPorCor(true);
    assert.equal(partial.parcial, true);
    assert.deepEqual(Array.from(partial.lista.pedidos, row => row.id_int), [1, 3, 7]);
    assert.deepEqual(f.forbiddenCalls, []);
    console.log('OK: consulta local travada expira, nova tentativa prevalece e falta de lista usa só snapshots preparados');
}

async function checkSnapshotFromOlderNumbering() {
    const f = localFixture();
    f.data.lista.modelos.find(row => row.id === 11).amostra_num_id = 72;
    const snapshot = f.data.preparados[0].snapshot;
    Object.assign(snapshot.modelos.find(row => row.id === 11), {
        amostra_num_id: 6, verso_tipo: 'FxVerso', numeracao_inicio: '200', numeracao_fim: '350',
    });
    Object.assign(snapshot.modelos.find(row => row.id === 12), {
        amostra_num_id: 6, verso_tipo: 'FxVerso',
    });

    await f.api.openPage();
    f.select('id:9');
    await until(() => f.api.local.records.length === 3, 'modelos do produto não carregados');
    const obsolete = f.api.local.records.find(row => Number(row.modelId) === 11);
    const unaffected = f.api.local.records.find(row => Number(row.modelId) === 12);
    assert.equal(obsolete.colorKey, 'cor-a-conferir');
    assert.equal(obsolete.back, '—');
    assert.equal(obsolete.numbering, '—');
    assert.equal(unaffected.back, 'FxVerso');

    f.api.local.colorKey = 'cor-a-conferir';
    f.api.render();
    const rows = f.elements.get('ppc-model-list').innerHTML;
    assert.match(rows, /data-item-id="11"/);
    assert.doesNotMatch(rows, /FxVerso|200 – 350/);
    assert.deepEqual(f.forbiddenCalls, []);
    console.log('OK: numeração comercial divergente mantém cor a conferir e remove o verso antigo da grade');
}

(async () => {
    await checkInitialAndOfflineDetails();
    await checkTargetedReadAndRace();
    await checkSelectedOrderHydration();
    await checkErrorsAndRetry();
    await checkBootstrapTimeoutAndPartialFallback();
    await checkSnapshotFromOlderNumbering();
})().catch(error => { console.error(error); process.exitCode = 1; });
