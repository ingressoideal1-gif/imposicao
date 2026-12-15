// Chromium sem rede. Com um commit local opcional, compara também o HTML das duas versões.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const puppeteer = require('puppeteer');

async function medir(browser, ref) {
    const ler = nome => ref ? execFileSync('git', ['show', ref + ':frontend/' + nome],
        { encoding: 'utf8', maxBuffer: 8e6 }) : fs.readFileSync('frontend/' + nome, 'utf8');
    const fonte = ler('script.js');
    function extrair(nome) {
        const i = fonte.indexOf('\nfunction ' + nome + '(');
        assert(i >= 0, nome);
        return fonte.slice(i, fonte.indexOf('\n}', i) + 2);
    }
    const funcoes = ['pedidoIgnoradoNosPaineis', 'getOSDesigner', 'getOSVendedor', 'classificarPedidoNaArte',
        'pedidoCancelado', 'pedidoSaiuDaArte', 'pedidoNaGrafica', 'pedidoJaPassouDaGrafica',
        'modeloEmCorrecaoDeArte', 'normalizarStatusImpressao', 'renderOrdens'];
    if (fonte.includes('function criarIndicesDaListaArte(')) funcoes.push('criarIndicesDaListaArte');
    const constantes = ['SINAIS_CANCELADO', 'SINAIS_SAIU_DA_ARTE', 'SINAIS_NA_GRAFICA',
        'SINAIS_DEPOIS_DA_GRAFICA', 'ARTE_REPROVADOS', 'ARTE_APROVADOS', 'ARTE_EM_APROVACAO',
        'ARTE_COM_O_DESIGNER', 'STATUS_CORRIGIR_ARTE'].map(nome => {
        const i = fonte.indexOf('const ' + nome + ' =');
        assert(i >= 0, nome);
        return fonte.slice(i, fonte.indexOf(';', i) + 1);
    });
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on('request', req => req.abort());
    const erros = [];
    page.on('pageerror', err => erros.push(err.message));
    await page.setContent('<section class="active" id="view-lista-arte"><div id="dashboard-arte-conteudo"></div>' +
        '<input id="os-filter-designer"><table><tbody id="tbody-arte"></tbody></table></section><section id="view-lista-impressao"></section>');
    await page.addScriptTag({ content: [
        'const state = { ordens: [], todasArtes: [], osItens: {}, modelosGlobais: {}, linksClienteData: {} };',
        'let leituras = 0; const localStorage = { getItem: () => { leituras++; return null; } };',
        'const _linkDiretoJaAberto = true;',
        'const rotuloDoCliente = os => os.cliente, escapeHtml = String, inicioDoTempoNoCard = () => null;',
        ...['repararSetoresDosItens', 'populateDesignerFilter', 'populateAtendenteFilter', 'aplicarFiltroPadraoDoUsuario',
            'ligarRelogioDaLista', 'desenharPaginacaoArte', 'updateFiltroPrazoBotoes', 'previewDaArteDoPedidoHtml',
            'celulaDeTempoHtml', 'celulaDePagamentoHtml', 'getStatusBadge'].map(n => "function " + n + "(){ return ''; }"),
        ...constantes, ...funcoes.map(extrair)
    ].join('\n') });
    await page.addScriptTag({ content: ler('dashboard-arte.js') });
    const resultado = await page.evaluate(() => {
        const lista = document.getElementById('tbody-arte');
        const dashboard = document.getElementById('dashboard-arte-conteudo');
        const saida = {};
        for (const tipo of ['fila', 'dashboard']) {
            state.filtroFilaTipo = tipo;
            const n = tipo === 'fila' ? 120 : 4744;
            state.ordens = Array.from({ length: n }, (_, i) => ({
                numero: i + 1, id: 'vibe_' + (i + 1), cliente: 'Teste', vendedor: 'V' + i % 7,
                status: 'Em Arte', status_interno: i < 120 ? 'NOVO' : 'FINALIZADO'
            }));
            state.todasArtes = Array.from({ length: 4744 }, (_, i) => ({
                id_int: 4744 - i, status: 'Em Arte', designer_nome: 'D' + i % 5
            }));
            state.todasArtes.unshift({ id_int: '3', status: ' ignorar ' });
            const tempos = [];
            for (let i = 0; i < 4; i++) {
                leituras = 0;
                const inicio = performance.now();
                renderOrdens();
                if (i) tempos.push(performance.now() - inicio);
            }
            saida[tipo] = { ms: tempos.sort((a,b) => a-b)[1], leituras, linhas: lista.rows.length,
                html: tipo === 'fila' ? lista.innerHTML : dashboard.innerHTML };
            if (tipo === 'fila') {
                state.todasArtes[0].status = 'Em Arte';
                renderOrdens();
                saida.aposEdicao = lista.rows.length;
                document.getElementById('os-filter-designer').value = 'D2';
                renderOrdens();
                saida.filtrados = lista.rows.length;
                document.getElementById('os-filter-designer').value = '';
            }
        }
        // A ordem das artes e das chaves ambíguas deve continuar a do find original.
        if (typeof criarIndicesDaListaArte === 'function') {
            state.ordens = [
                { id: 'outra', numero: 90, id_int: 'vibe_20', designer: 'Primeiro' },
                { id: 'vibe_20', numero: 20, designer: 'Segundo' }
            ];
            state.todasArtes = [{ id_int: '20', designer_nome: 'Texto' }];
            const indices = criarIndicesDaListaArte();
            saida.designer = getOSDesigner('vibe_20', 20, indices);
            saida.designerSemIndice = getOSDesigner('vibe_20', 20);
            state.todasArtes.push({ id_int: 20, designer_nome: 'Atual' });
            saida.revisao = getOSDesigner('vibe_20', 20, criarIndicesDaListaArte());
        }
        return saida;
    });
    assert.deepEqual(erros, []);
    await page.close();
    return resultado;
}

(async () => {
    const ref = process.argv[2];
    if (ref) assert.match(ref, /^[a-f0-9]{7,40}$/);
    const browser = await puppeteer.launch({ headless: true });
    try {
        const atual = await medir(browser);
        const anterior = ref && await medir(browser, ref);
        assert.equal(atual.fila.linhas, 119);
        assert.equal(atual.aposEdicao, 120);
        assert.equal(atual.filtrados, 24);
        assert.equal(atual.designer, atual.designerSemIndice);
        assert.equal(atual.designer, 'Primeiro');
        assert.equal(atual.revisao, 'Atual');
        for (const tipo of ['fila', 'dashboard']) {
            const { html, ms, leituras } = atual[tipo];
            assert(html.length > 1000);
            assert(leituras <= 2, 'preferências lidas uma vez por tipo e desenho');
            if (anterior) assert(html === anterior[tipo].html, 'conteúdo divergente em ' + tipo);
            console.log(tipo, { antesMs: anterior?.[tipo].ms, agoraMs: ms, leituras });
        }
    } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
