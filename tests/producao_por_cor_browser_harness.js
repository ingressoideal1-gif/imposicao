'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const puppeteer = require('puppeteer');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'frontend/index.html'), 'utf8');
const code = fs.readFileSync(path.join(root, 'frontend/producao-por-cor.js'), 'utf8');
const pedido = fs.readFileSync(path.join(root, 'frontend/pedido.js'), 'utf8').replace(/\r\n/g, '\n');
const main = fs.readFileSync(path.join(root, 'frontend/script.js'), 'utf8').replace(/\r\n/g, '\n');
const extract = name => {
    const start = pedido.indexOf(`function ${name}(`);
    assert(start >= 0, name);
    return pedido.slice(start, pedido.indexOf('\n}', start) + 2);
};
(async () => {
    const browser = await puppeteer.launch({ headless: true });
    try {
        const tab = await browser.newPage();
        const errors = [];
        tab.on('pageerror', error => errors.push(error.message));
        await tab.setRequestInterception(true);
        tab.on('request', request => request.abort());
        const section = html.slice(html.indexOf('<section id="view-producao-cor"'), html.indexOf('<!-- VIEW: PEDIDO'));
        await tab.setContent(`<html><body><button class="nav-btn" data-view="view-producao-cor" id="nav-producao-cor">Produção por Cor</button>
          <section id="view-lista-impressao" class="view-section"></section>
          ${section.replace('class="view-section"', 'class="view-section active"')}<div id="ped-preview-home">
          <div id="ped-preview-card-container"><canvas id="ped-preview-canvas" width="20" height="20"></canvas>
          <input id="ped-print-copies" value="7"></div></div></body></html>`);
        await tab.addStyleTag({ content: fs.readFileSync(path.join(root, 'frontend/producao-por-cor.css'), 'utf8') });
        await tab.evaluate(() => {
            const ordens = [{ id: 'vibe_1', numero: 1, status_interno: 'EM PRODUCAO' },
                { id: 'vibe_2', numero: 2, status_interno: 'EM ARTE' }];
            window.state = { ordens, osItens: {}, cores: [{ id: 5, name: 'Azul' }],
                numeracoes: [{ id: 6 }], selectedOSItems: [{ itemId: 999, osId: 'vibe_1' }] };
            window.queueLoads = 0;
            window.orderLoads = 0;
            Object.defineProperty(window, 'localStorage', { value: { setItem() {}, removeItem() {} } });
            window.podeAbrirView = () => true;
            window.ativarBotaoDoMenu = () => {};
            window.loadOrdens = async () => { window.orderLoads++; return true; };
            window.SINAIS_NA_GRAFICA = ['EM PRODUCAO'];
            window.consultarPropostas = async ({ status }) => {
                window.queueLoads++;
                const data = ordens.filter(order => status.includes(order.status_interno))
                    .map(order => ({ id_int: order.numero, status_interno: order.status_interno }));
                return { data };
            };
            window.pedidoNaGrafica = order => order.status_interno === 'EM PRODUCAO';
            window.pedidoJaPassouDaGrafica = () => false;
            window.findOSInState = id => ordens.find(order => order.id === id);
            const tables = {
                pedidos_modelos: [11, 12, 21, 31].map(id => ({
                    id, id_int: id === 21 ? 2 : 1,
                    id_produto_proposta_origem: id === 31 ? 101 : (id === 21 ? 100 : 99),
                    nome_modelo: `Modelo ${id}`,
                    status_impressao: id === 31 ? 'Impresso' : id === 21 ? null : 'Aguardando',
                    status_producao: 'PENDENTE', amostra_cor_id: 5, quantidade: id === 11 ? 100 : 200,
                })),
                produtos_proposta: [
                    { id: 99, id_int: 1, id_produto: 9, nome_produto: 'Produto A' },
                    { id: 100, id_int: 2, id_produto: 10, nome_produto: 'Produto fora da gráfica' },
                    { id: 101, id_int: 1, id_produto: 11, nome_produto: 'Produto só impresso' },
                ],
                pedidos_artes: [],
                propostas_os: [],
            };
            window.supabaseClient = { from(table) {
                let fields;
                const filters = [];
                return {
                    select(columns) { fields = columns.split(',').map(field => field.trim()); return this; },
                    in(column, values) { filters.push(row => values.some(value => String(value) === String(row[column]))); return this; },
                    eq(column, value) { filters.push(row => String(row[column]) === String(value)); return this; },
                    order() { return this; },
                    async range(start, end) {
                        const rows = tables[table].filter(row => filters.every(filter => filter(row))).slice(start, end + 1);
                        return { data: fields.includes('*') ? rows : rows.map(row =>
                            Object.fromEntries(fields.map(field => [field, row[field]]))) };
                    },
                };
            } };
            window.loadOSItens = async () => { state.osItens.vibe_1 = [11, 12].map(id => ({ id, _dbLoaded: true, status_impressao: 'Aguardando' })); };
            window.getOSItens = id => state.osItens[id] || [];
            window.enviarParaPedido = async (itemId, osId) => {
                state.activeOSItem = { itemId, osId }; window.moverJanelaParaModelo(itemId);
            };
            window.updateItemImpressao = async (itemId, osId, status) => {
                state.osItens[osId].find(item => String(item.id) === String(itemId)).status_impressao = status;
                window.dispatchEvent(new CustomEvent('pedidos-modelo-status-impressao', { detail: { itemId, osId, status } }));
                return true;
            };
            const preview = document.getElementById('ped-preview-card-container');
            window.originalPreview = preview;
            const canvas = document.getElementById('ped-preview-canvas');
            canvas.getContext('2d').fillRect(0, 0, 20, 20);
        });
        await tab.addScriptTag({ content: ['janelaDeVisualizacao', 'recolherJanelaParaCasa', 'moverJanelaParaModelo',
            'pintarLinhaAberta', 'previaFicouPronta', 'fecharJanelaDoModelo'].map(extract).join('\n') });
        const routerStart = main.indexOf('window.showView = function(viewId)');
        const navStart = main.indexOf("document.querySelectorAll('.nav-btn').forEach(btn => {");
        await tab.addScriptTag({ content: main.slice(routerStart, main.indexOf('\n};', routerStart) + 3)
            + '\n' + main.slice(navStart, main.indexOf('\n});', navStart) + 4) });
        await tab.addScriptTag({ content: code });
        // Reabertura/restauração da seção sem chamar o hook do roteador:
        // a própria página deve iniciar a carga e vincular Atualizar lista.
        await tab.waitForFunction(() => document.querySelectorAll('#ppc-product-select option').length === 2);
        assert.equal(await tab.evaluate(() => queueLoads), 1);
        assert.equal(await tab.$eval('#ppc-product-select', el => el.value), '');
        assert.deepEqual(await tab.$$eval('#ppc-product-select option', rows => rows.map(row => row.value)), ['', 'id:9']);
        await tab.select('#ppc-product-select', 'id:9');
        await tab.waitForSelector('.ppc-count');
        assert.deepEqual(await tab.$$eval('.ppc-count span', nodes => nodes.map(node => node.textContent.trim())), ['1 pedido', '2 modelos', '300 unidades']);
        await tab.click('[data-color-key="id:5"]');
        assert.equal(await tab.$$eval('.ppc-model-row', rows => rows.length), 2);
        await tab.click('.ppc-model-row[data-item-id="11"] .ppc-model-name');
        await tab.waitForSelector('.ppc-window-host #ped-preview-card-container');
        assert.equal(await tab.evaluate(() => document.getElementById('ped-preview-card-container') === originalPreview), true);
        assert.equal(await tab.$eval('#ped-print-copies', el => el.value), '7');
        await tab.click('.ppc-model-row[data-item-id="12"] .ppc-model-name');
        await tab.waitForSelector('.ppc-window-host[data-item-id="12"] #ped-preview-card-container');
        // O fechamento anterior agenda um render; aguarda a transição antes
        // de interagir com o select para não disparar change num nó removido.
        await tab.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await tab.select('[data-status-item="12"]', 'Impresso');
        await tab.waitForFunction(() => !document.querySelector('.ppc-model-row[data-item-id="12"]'));
        assert.deepEqual(await tab.$$eval('.ppc-count span', nodes => nodes.map(node => node.textContent.trim())), ['1 pedido', '1 modelo', '100 unidades']);
        assert.equal(await tab.evaluate(() => state.activeOSItem), null);
        assert.equal(await tab.evaluate(() => originalPreview.parentElement.id), 'ped-preview-home');
        assert.equal(await tab.$eval('#ped-print-copies', el => el.value), '7');
        await tab.evaluate(() => document.getElementById('view-producao-cor').classList.remove('active'));
        await tab.waitForFunction(() => state.selectedOSItems[0]?.itemId === 999);
        assert.equal(await tab.evaluate(() => state.selectedOSItems[0].itemId), 999);
        await tab.click('#nav-producao-cor');
        await tab.waitForFunction(() => !document.getElementById('ppc-product-select').disabled);
        assert.equal(await tab.$eval('#ppc-product-select', el => el.value), '');
        assert.equal(await tab.evaluate(() => document.getElementById('ped-preview-card-container') === originalPreview), true);
        assert.deepEqual(errors, []);
        const loads = await tab.evaluate(() => queueLoads);
        await tab.click('#ppc-refresh');
        await tab.waitForFunction(expected => queueLoads === expected && !document.getElementById('ppc-product-select').disabled, {}, loads + 1);
        // O roteador legado usa display em vez da classe active.
        await tab.evaluate(() => {
            const view = document.getElementById('view-producao-cor');
            view.classList.remove('active'); view.style.display = 'none';
        });
        await tab.waitForFunction(() => state.selectedOSItems[0]?.itemId === 999);
        await tab.evaluate(() => { document.getElementById('view-producao-cor').style.display = 'block'; });
        await tab.waitForFunction(expected => queueLoads === expected && !document.getElementById('ppc-product-select').disabled, {}, loads + 2);
        assert.equal(await tab.evaluate(() => orderLoads), 0);
        assert.deepEqual(errors, []);
        console.log('OK: navegador offline — filtros, janela real, troca de modelo, status, saída e reentrada.');
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
