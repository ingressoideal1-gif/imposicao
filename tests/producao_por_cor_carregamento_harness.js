'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer');

const root = path.join(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, 'frontend', name), 'utf8');

const makeOrder = (number, status = 'EM PRODUCAO') => ({
    id: `vibe_${number}`, numero: number, id_int: number, status_interno: status, cliente: 'Cliente sintético',
});
const makeProduct = (id, order, product, name) => ({ id, id_int: order, id_produto: product, nome_produto: name });
const makeModel = (id, order, origin, quantity, printStatus = null) => ({
    id, id_int: order, id_produto_proposta_origem: origin, quantidade: quantity,
    nome_modelo: `Modelo ${id}`, status_impressao: printStatus, status_producao: 'PENDENTE', amostra_cor_id: 5,
});

async function installFixture(tab) {
    await tab.evaluate(({ orders, products, models }) => {
        const tables = {
            pedidos_modelos: models,
            produtos_proposta: products,
            pedidos_artes: orders.map((order, index) => ({ id: index + 1, id_int: order.id_int, status: 'APROVADO' })),
            propostas_os: [],
        };
        const calls = [];
        const delays = new Map();
        window.fixture = {
            calls,
            setQuantity(id, quantity) { models.find(model => model.id === id).quantidade = quantity; },
            setDelay(origin) {
                let release;
                const pending = new Promise(resolve => { release = resolve; });
                delays.set(origin, { pending, release });
            },
            release(origin) {
                const { release } = delays.get(origin);
                delays.delete(origin);
                release();
            },
        };
        window.state = { ordens: [], cores: [{ id: 5, name: 'Azul' }], numeracoes: [{ id: 1 }], selectedOSItems: [] };
        window.SINAIS_NA_GRAFICA = ['EM PRODUCAO', 'EM ACABAMENTO'];
        window.pedidoNaGrafica = order => SINAIS_NA_GRAFICA.includes(order.status_interno);
        window.pedidoJaPassouDaGrafica = order => order.status_interno === 'EXPEDICAO';
        window.pedidoIgnoradoNosPaineis = () => false;
        window.loadOrdens = async () => {
            calls.push({ table: 'loadOrdens' });
            throw new Error('A carga global não pertence a Produção por Cor.');
        };
        window.consultarPropostas = async filter => {
            calls.push({ table: 'propostas', filter });
            const data = filter.tipo === 'status'
                ? orders.filter(order => filter.status.includes(order.status_interno))
                : orders.filter(order => filter.numeros.includes(order.id_int));
            return { data };
        };
        window.supabaseClient = window.vibeClient = { from(table) {
            const filters = [];
            let columns;
            return {
                select(value) { columns = value; return this; },
                in(column, values) { filters.push({ column, values }); return this; },
                eq(column, value) { filters.push({ column, values: [value] }); return this; },
                order() { return this; },
                async range(start, end) {
                    if (!Object.hasOwn(tables, table)) throw new Error(`Tabela inesperada ${table}`);
                    const projection = columns.split(',').map(column => column.trim());
                    const detail = table === 'pedidos_modelos' && (columns === '*' || projection.includes('quantidade'));
                    const rows = tables[table].filter(row => filters.every(({ column, values }) =>
                        values.some(value => String(value) === String(row[column])))).slice(start, end + 1);
                    const call = { table, columns, detail, filters, ids: rows.map(row => row.id), finished: false };
                    calls.push(call);
                    // Campos opcionais de identidade podem faltar no schema legado.
                    const optional = ['id_produto', 'produto_id'].find(column => projection.includes(column)
                        || filters.some(filter => filter.column === column));
                    if (table === 'pedidos_modelos' && optional) {
                        call.finished = true;
                        return { error: { code: '42703', message: `column pedidos_modelos.${optional} does not exist` } };
                    }
                    if (detail && rows.length) {
                        const delay = delays.get(rows[0].id_produto_proposta_origem);
                        if (delay) await delay.pending;
                    }
                    call.finished = true;
                    const data = columns === '*' ? rows : rows.map(row => Object.fromEntries(
                        projection.filter(column => Object.hasOwn(row, column)).map(column => [column, row[column]])));
                    return { data };
                },
            };
        } };
    }, {
        orders: [makeOrder(101), makeOrder(102, 'EM ACABAMENTO'), makeOrder(103, 'EXPEDICAO')],
        products: [makeProduct(501, 101, 10, 'Produto A'), makeProduct(502, 101, 20, 'Produto B'),
            makeProduct(503, 102, 10, 'Produto A'), makeProduct(504, 101, 30, 'Produto impresso'),
            makeProduct(505, 103, 40, 'Produto fora da fila')],
        models: [makeModel(1011, 101, 501, 100), makeModel(1012, 101, 501, 120, 'Aguardando'),
            makeModel(1013, 101, 502, 70), makeModel(1014, 101, 504, 5000, 'Impresso'),
            makeModel(1021, 102, 503, 80), makeModel(1031, 103, 505, 9000)],
    });
}

const getCalls = tab => tab.evaluate(() => fixture.calls);
const resetCalls = tab => tab.evaluate(() => { fixture.calls.length = 0; });
const productOptions = tab => tab.$$eval('#ppc-product-select option', options => options.map(option => option.value));
const countText = tab => tab.$$eval('.ppc-count span', spans => spans.map(span => span.textContent.trim()));

async function waitForTotal(tab, total) {
    await tab.waitForFunction(expected => [...document.querySelectorAll('.ppc-count span')]
        .some(span => span.textContent.trim() === expected), {}, total);
}

(async () => {
    const browser = await puppeteer.launch({ headless: true });
    try {
        const tab = await browser.newPage();
        const errors = [];
        tab.on('pageerror', error => errors.push(error.message));
        await tab.setRequestInterception(true);
        tab.on('request', request => request.abort());
        const html = read('index.html');
        const section = html.slice(html.indexOf('<section id="view-producao-cor"'), html.indexOf('<!-- VIEW: PEDIDO'));
        await tab.setContent(section.replace('class="view-section"', 'class="view-section active"'));
        await installFixture(tab);
        await tab.addScriptTag({ content: read('producao-por-cor.js') });
        const selector = '#ppc-product-select';

        await tab.waitForFunction(() => document.querySelector('#ppc-product-select option[value="id:10"]')
            || fixture.calls.some(call => call.table === 'loadOrdens'));
        assert(!(await getCalls(tab)).some(call => call.table === 'loadOrdens'), 'A abertura consultou a fila global.');
        assert.deepEqual(await productOptions(tab), ['', 'id:10', 'id:20']);
        assert.equal(await tab.$eval(selector, select => select.value), '');
        assert.deepEqual(await countText(tab), []);
        const initialCalls = await getCalls(tab);
        assert(initialCalls.some(call => call.table === 'pedidos_modelos'));
        assert(initialCalls.every(call => !call.detail && call.table !== 'propostas_os'));
        assert(initialCalls.filter(call => call.table === 'pedidos_modelos').every(call =>
            !/nome_modelo|amostra_cor_id|amostra_num_id|numeracao_|arte_url/.test(call.columns)));

        await resetCalls(tab);
        await tab.click('#ppc-refresh');
        await tab.waitForFunction(() => fixture.calls.length && !document.querySelector('#ppc-refresh').disabled);
        assert((await getCalls(tab)).every(call => !call.detail && !['loadOrdens', 'propostas_os'].includes(call.table)));

        await resetCalls(tab);
        await tab.select(selector, 'id:10');
        await waitForTotal(tab, '300 unidades');
        assert.deepEqual(await countText(tab), ['2 pedidos', '3 modelos', '300 unidades']);
        const selectedCalls = await getCalls(tab);
        assert(selectedCalls.every(call => call.table !== 'loadOrdens'));
        const aCalls = selectedCalls.filter(call => call.detail);
        assert.deepEqual(aCalls.flatMap(call => call.ids).sort((a, b) => a - b), [1011, 1012, 1021]);
        await tab.click('[data-color-key="id:5"]');
        assert.deepEqual(await tab.$$eval('.ppc-model-row', rows => rows.map(row => row.dataset.itemId)), ['1011', '1012', '1021']);

        await tab.evaluate(() => { fixture.setQuantity(1011, 150); });
        await resetCalls(tab);
        await tab.click('#ppc-refresh');
        await waitForTotal(tab, '350 unidades');
        assert.equal(await tab.$eval(selector, select => select.value), 'id:10');
        assert.deepEqual((await getCalls(tab)).filter(call => call.detail)
            .flatMap(call => call.ids).sort((a, b) => a - b), [1011, 1012, 1021]);

        await tab.select(selector, '');
        await resetCalls(tab);
        await tab.evaluate(() => { fixture.setDelay(501); });
        await tab.select(selector, 'id:10');
        await tab.waitForFunction(() => fixture.calls.some(call => call.detail && !call.finished && call.ids.includes(1011)));
        assert.equal(await tab.$eval(selector, select => select.disabled), false);
        assert.deepEqual(await countText(tab), []);
        assert.match(await tab.$eval('#ppc-color-list', el => el.textContent), /Consultando pedidos e quantidades/);

        await tab.select(selector, 'id:20');
        await waitForTotal(tab, '70 unidades');
        assert.deepEqual(await countText(tab), ['1 pedido', '1 modelo', '70 unidades']);
        assert.deepEqual((await getCalls(tab)).filter(call => call.detail && call.finished).flatMap(call => call.ids), [1013]);
        await tab.evaluate(() => { fixture.release(501); });
        await tab.waitForFunction(() => fixture.calls.some(call => call.detail && call.finished && call.ids.includes(1011)));
        await tab.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        assert.equal(await tab.$eval(selector, select => select.value), 'id:20');
        assert.deepEqual(await countText(tab), ['1 pedido', '1 modelo', '70 unidades']);
        assert.deepEqual(errors, []);
        console.log('OK: consulta de pedidos e quantidades sob demanda, atualização e troca rápida de produto.');
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
