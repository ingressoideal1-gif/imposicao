// A FILA DE MODELOS DO PEDIDO, DESENHADA NUM CHROME DE VERDADE.
//
// Ate 28/08/2026 cada linha carregava os proprios rotulos: QTD, NI, NF, Bloco,
// COR, Num., Verso e Status escritos DENTRO de cada celula, em cada linha. Oito
// rotulos vezes N linhas empurravam a largura da linha para ~2.130 px -- e era
// isso que obrigava a tela do Pedido a abrir com `zoom: 0.8`, encolhendo 20%
// tudo o que foi feito grande de proposito para leitura em pe, na frente da
// impressora.
//
// Os rotulos viraram cabecalho de coluna. Este harness mede se a conta fecha:
// a fila tem de caber em 100%, sem o zoom -- senao a mudanca troca um problema
// por outro, e o operador perde a leitura de longe OU a linha inteira.
//
// Roda a `renderPedOSQueue` DE VERDADE, lida do pedido.js, com o mundo em volta
// trocado por dubles. Nada sai desta maquina.
const fs = require('fs');
const path = require('path');
const RAIZ = path.dirname(__dirname);
const puppeteer = require('puppeteer');

const PEDIDO = fs.readFileSync(path.join(RAIZ, 'frontend', 'pedido.js'), 'utf8');
const SCRIPT = fs.readFileSync(path.join(RAIZ, 'frontend', 'script.js'), 'utf8');
const CSS = fs.readFileSync(path.join(RAIZ, 'frontend', 'style.css'), 'utf8');

let total = 0, falhas = 0;
function ok(cond, oque, detalhe) {
    total++;
    if (cond) return;
    falhas++;
    console.error('FALHOU: ' + oque + (detalhe !== undefined ? '\n         ' + JSON.stringify(detalhe) : ''));
}

function extrair(nome) {
    const fonte = ['escapeHtml', 'formatoDoProduto', 'prepararFormatosDaFila', 'rotuloStatusComHora', 'formatarDataHoraStatus', 'horaStatusImpressao', 'rotuloDoModoDeImpressao'].includes(nome) ? SCRIPT : PEDIDO;
    const i = fonte.indexOf('\nfunction ' + nome + '(');
    if (i < 0) throw new Error('nao achei a funcao ' + nome + ' no pedido.js');
    const fim = fonte.indexOf('\n}', i);
    return fonte.slice(i, fim + 2);
}

// As funcoes de verdade que decidem o que a fila mostra. As outras (salvar
// campo, redesenhar barra, mover a janela) sao dubles: nao mudam o desenho.
const REAIS = ['escapeHtml', 'formatoDoProduto', 'prepararFormatosDaFila', 'rotuloStatusComHora', 'formatarDataHoraStatus', 'horaStatusImpressao', 'rotuloDoModoDeImpressao', 'renderPedOSQueue', 'contaDoProduto', 'resolverCorDoModelo',
               'modeloEhCamarote', 'textoLegivelSobre',
               'coresDoFormato', 'numeracoesDoFormato',
               'opcoesDeCorDaFila', 'opcoesDeNumeracaoDaFila', 'encherSeletorDaFila',
               'encherSeletoresDaLinha', 'modeloEstaLiberado', 'travaDaGerencia', 'portaDoSeletor'];

// ─── O pedido 21202: 52 modelos numa caixa so, o maior real ──────────────────
function cenario(quantos, comCamarote) {
    const itens = [];
    for (let i = 1; i <= quantos; i++) {
        itens.push({
            id: 'm' + i,
            modelo: 'MOD-' + (1000 + i),
            produto: 'Ingresso de teste ' + i,
            _vibe_id_produto: 'p1',
            formato_id: 'f1',
            saida_id: 's1',
            qtd: 1000,
            num_inicial: 1,
            bloco: 50,
            verso_tipo: i % 2 ? 'Frente' : 'FxVerso',
            status_impressao: i % 3 === 0 ? 'Impresso' : 'Aguardando',
            amostra_cor_id: 'c' + ((i % 18) + 1),
            numeracao_id: (comCamarote && i === 1) ? 'ncam' : ('n' + ((i % 106) + 1)),
        });
    }
    const cores = [];
    for (let i = 1; i <= 18; i++) {
        // Metade das tintas escuras de proposito: e' nelas que o texto preto fixo
        // sumia dentro da propria caixa.
        const hex = i % 2 ? '#0b1020' : '#e8e4d9';
        cores.push({ id: 'c' + i, name: 'Cor de teste ' + i, formato_id: 'f1', cor_referencia: hex });
    }
    const numeracoes = [];
    for (let i = 1; i <= 106; i++) {
        numeracoes.push({ id: 'n' + i, name: 'Numeracao de teste ' + i, formato_id: 'f1', tipo: 'TICKET', ticket_qtd: 1 });
    }
    numeracoes.push({ id: 'ncam', name: 'Camarote de teste', formato_id: 'f1', tipo: 'CAMAROTE' });

    return {
        osItens: { '1': itens },
        produtosGlobais: [{ id_produto: 'p1', nomeReal: 'Ingresso 100x50', setor_pcp: 'LASER' }],
        formatos: [{ id: 'f1', name: 'Ingresso 100x50', id_formato_num: 9, default_saida_id: 's1' }],
        saidas: [{ id: 's1', name: 'SRA3' }],
        cores, numeracoes,
        selectedOSItems: [],
        activeOSItem: null,
        pedidoAberto: { osId: '1' },
    };
}

(async function () {
    const navegador = await puppeteer.launch({ headless: 'new' });
    const aba = await navegador.newPage();
    await aba.addScriptTag({path:path.join(RAIZ,'frontend/cor-numeracao-do-modelo.js')});
    await aba.setViewport({ width: 1920, height: 1080 });

    await aba.setContent(
        `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body>` +
        `<div id="view-pedido"><div id="ped-os-queue" style="display:none;">` +
        `<div id="ped-os-queue-body"></div><div id="ped-fila-vazia" style="display:none;"></div>` +
        `</div><div id="ped-preview-home"></div></div></body></html>`,
        { waitUntil: 'load' }
    );

    async function desenhar(estado) {
        await aba.evaluate(`
            window.state = ${JSON.stringify(estado)};
            var state = window.state;
            ${REAIS.map(extrair).join('\n')}
            // Dubles: nao mudam o desenho da fila.
            function getOSItens(id) { return state.osItens[id] || []; }
            function recolherJanelaParaCasa() {}
            function moverJanelaParaModelo() { return true; }
            function autoSaveOSItemField() {}
            function aplicarFiltrosDaFila() {}
            function updatePedImprimirButtonsVisibility() {}
            function atualizarBarraDeSoma() {}
            function filtroDeCorDaFila() { return {}; }
            function escHtmlSimples(s) { return String(s == null ? '' : s); }
            function normalizarStatusImpressao(s) {
                return String(s || '').toUpperCase().includes('IMPRESSO') ? 'Impresso' : 'Aguardando';
            }
            function globalNormStr(s) { return String(s || '').trim().toLowerCase(); }
            function globalFuzzyMatch() { return false; }
            // A rede de seguranca dos seletores nao entra sozinha aqui: cada
            // teste decide quando ela roda, para medir os dois estados.
            window.encherSeletorDaFila = encherSeletorDaFila;
            window.encherSeletoresDaLinha = encherSeletoresDaLinha;
            window.travaDaGerencia = travaDaGerencia;
            window.portaDoSeletor = portaDoSeletor;
            window.modeloEstaLiberado = modeloEstaLiberado;
            // A caixa da senha vive no index.html; aqui basta saber SE ela foi
            // pedida, e para qual modelo.
            window.__pedidos = [];
            function pedirSenhaDaGerencia(id) { window.__pedidos.push(String(id)); }
            window.pedirSenhaDaGerencia = pedirSenhaDaGerencia;
            renderPedOSQueue();
        `);
    }

    // ── 1. A fila cabe em 100%, sem o zoom ──────────────────────────────────
    const produtoNome = cenario(1, false);
    produtoNome.produtosGlobais[0].nomeReal = 'Credencial <Laser> & Cordão';
    await desenhar(produtoNome);
    const tituloProduto = await aba.$eval('#ped-os-queue-body h5', el => ({texto:el.textContent, visivel:el.checkVisibility(), markup:!!el.querySelector('laser')}));
    ok(tituloProduto.texto.includes('Credencial <Laser> & Cordão'), 'cabecalho mostra nome do produto, nao codigo');
    ok(!tituloProduto.texto.includes('Produto #'), 'nome disponivel nao cai no codigo');
    ok(tituloProduto.visivel && !tituloProduto.markup, 'nome visivel e tratado como texto');
    await desenhar(cenario(52, false));

    const medida = await aba.evaluate(() => {
        // A pergunta do operador nao e' "quanto a tabela mede", e' "cabe na
        // tela do chao de fabrica em 100%?". Entao a caixa e' apertada ate a
        // largura util de uma tela comum e se pergunta se sobrou rolagem
        // horizontal — que e' o que o zoom de 0,8 existia para evitar.
        const caixa = document.getElementById('ped-os-queue');
        caixa.style.width = '1500px';
        const rolagem = document.querySelector('#ped-os-queue-body .table-responsive');
        const tabela = document.querySelector('#ped-os-queue-body table');
        return {
            linhas: document.querySelectorAll('#ped-os-queue-body tbody tr').length,
            precisaRolar: tabela.scrollWidth > rolagem.clientWidth + 1,
            sobra: Math.round(rolagem.clientWidth - tabela.scrollWidth),
            zoomNoCss: getComputedStyle(document.getElementById('view-pedido')).zoom,
        };
    });
    ok(medida.linhas === 52, 'a fila desenha os 52 modelos do maior pedido real', medida);
    ok(!medida.precisaRolar,
       'a fila cabe numa tela de 1.500 px em 100% — era ~2.130 px com os rotulos repetidos, e por isso existia o zoom de 0,8',
       medida);
    ok(medida.zoomNoCss === '1' || medida.zoomNoCss === 'normal',
       'e o zoom de 0,8 saiu do style.css: a fonte grande da fila volta ao tamanho de verdade',
       medida);

    // ── 1b. UMA escala so na tela, a 100% ───────────────────────────────────
    //
    // Tirado o zoom de 0,8, a fila passou a desenhar 25% maior do que sempre
    // foi, e o usuario descreveu a distorcao: a fila ficava melhor a 80% e a
    // janela de visualizacao melhor a 100%. Duas escalas na mesma tela.
    //
    // A fila continua sendo a parte de fonte MAIOR da pagina — ela e' lida em
    // pe, na frente da impressora —, mas dentro de uma distancia que convive
    // com a janela no mesmo 100%.
    const escala = await aba.evaluate(() => {
        const px = el => parseFloat(getComputedStyle(el).fontSize);
        return {
            campo: px(document.querySelector('#ped-os-queue-body tbody input[type="number"]')),
            seletor: px(document.querySelector('#ped-os-queue-body tbody select')),
            nome: px(document.querySelector('#ped-os-queue-body tbody td[title="Nome do Modelo"]')),
            cabecalho: px(document.querySelector('#ped-os-queue-body thead th')),
        };
    });
    ok(escala.campo <= 16 && escala.seletor <= 16,
       'os campos da fila cabem na escala de 100% — a 1,2rem de antes so' + ' fechava com o zoom de 0,8',
       escala);
    ok(escala.campo >= 14 && escala.nome >= 13,
       'e continuam maiores que os controles da janela: a fila e lida em pe, na frente da impressora',
       escala);

    // ── 1c. O nome do modelo e' a coluna mais larga ────────────────────────
    //
    // Pedido do usuario: Qtd, N. inicial, N. final, Bloco e Cor a 65% da
    // largura que tinham, e o que sobrar vai para o nome — que e' por onde ele
    // reconhece a peca, e vinha cortado.
    const colunas = await aba.evaluate(() => {
        const larg = {};
        document.querySelectorAll('#ped-os-queue-body thead th').forEach(t => {
            larg[t.textContent.trim() || 'marcar'] = Math.round(t.getBoundingClientRect().width);
        });
        return larg;
    });
    ok(colunas['Modelo'] === Math.max(...Object.values(colunas)),
       'o nome do modelo e a coluna mais larga da fila', colunas);
    for (const campo of ['Qtd', 'N. inicial', 'N. final', 'Bloco']) {
        ok(colunas[campo] < colunas['Modelo'] / 4,
           `a coluna ${campo} guarda tres ou quatro digitos e nao ocupa mais que isso`, colunas);
    }
    ok(colunas['Cor'] < colunas['Numeração'],
       'e a Cor cabe em menos espaco que a Numeracao, cujo nome e longo', colunas);

    // ── 1d. O quadro de cada modelo: cantos redondos e respiro entre eles ───
    const quadro = await aba.evaluate(() => {
        const linhas = document.querySelectorAll('#ped-os-queue-body tbody tr.fila-linha');
        const a = linhas[0].getBoundingClientRect(), b = linhas[1].getBoundingClientRect();
        const raio = el => parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
        return {
            raioDaLinha: raio(linhas[0]),
            raioDaPrimeiraCelula: raio(linhas[0].querySelector('td:first-child')),
            raioDaUltimaCelula: parseFloat(
                getComputedStyle(linhas[0].querySelector('td:last-child')).borderTopRightRadius) || 0,
            distancia: Math.round(b.top - a.bottom),
        };
    });
    ok(quadro.raioDaLinha >= 8, 'o quadro de cada modelo tem os cantos arredondados', quadro);
    ok(quadro.raioDaPrimeiraCelula >= 8 && quadro.raioDaUltimaCelula >= 8,
       'nas duas pontas — com border-collapse separate, quem desenha os cantos sao as celulas',
       quadro);
    ok(quadro.distancia >= 10,
       'e ha respiro entre um modelo e o seguinte: as linhas sao quadros, nao uma grade colada',
       quadro);

    // ── 1e. Os dois seletores que sairam da tela ────────────────────────────
    //
    // Pedido do usuario em 29/08/2026, com a tela na frente: a "Regra de
    // Paginacao" e o "Formato" do produto nao aparecem mais aqui.
    //
    // O de Formato saiu de vez do desenho: com formato padrao — o caso normal —
    // ele nascia desabilitado e servia so' de rotulo. A regra continua: o
    // formato do ERP e' aplicado a cada modelo, no `formatoPadraoId`.
    const saidos = await aba.evaluate(() => ({
        formatoNoCabecalho: document.querySelectorAll(
            '#ped-os-queue-body .card-header select[onchange*="updateBoxFormato"]').length,
        filtroDeCor: document.querySelectorAll(
            '#ped-os-queue-body .card-header select[onchange*="filtrarFilaPorCor"]').length,
    }));
    ok(saidos.formatoNoCabecalho === 0,
       'o seletor de Formato saiu do cabecalho do produto', saidos);
    ok(saidos.filtroDeCor === 1,
       'e o filtro por cor, que o operador usa de verdade, continua la', saidos);

    // ── 2. O cabecalho de coluna existe, e os rotulos sairam das linhas ─────
    const cabecalho = await aba.evaluate(() => {
        const ths = Array.from(document.querySelectorAll('#ped-os-queue-body thead th')).map(t => t.textContent.trim());
        // Os rotulos que sobreviviam eram <span> soltos ao lado do campo. O
        // texto das <option> nao conta (uma delas se chama "FxVerso").
        const spans = Array.from(document.querySelectorAll('#ped-os-queue-body tbody tr td > div > span'))
            .map(s => s.textContent.trim());
        return { ths, rotulosNaLinha: spans.filter(t => /^(QTD|NI|NF|Bloco|COR|Núm\.|Verso|Status)$/.test(t)) };
    });
    ok(cabecalho.ths.join('|') === '|Código|Modelo|Qtd|N. inicial|N. final|Bloco|Cor|Numeração|Verso|Status',
       'o cabecalho nomeia as colunas uma vez so', cabecalho.ths);
    ok(cabecalho.rotulosNaLinha.length === 0,
       'e as linhas nao repetem mais os rotulos', cabecalho.rotulosNaLinha);

    // ── 3. O resumo do produto traz TRES numeros ────────────────────────────
    const resumo = await aba.evaluate(() => {
        const cab = document.querySelector('#ped-os-queue-body .card-header');
        const selo = Array.from(cab.querySelectorAll('span')).find(s => s.textContent.includes('Total:'));
        const caixa = cab.getBoundingClientRect(), s = selo.getBoundingClientRect();
        const centroCaixa = caixa.left + caixa.width / 2, centroSelo = s.left + s.width / 2;
        return {
            texto: selo.textContent.replace(/\s+/g, ' ').trim(),
            desvioDoCentro: Math.round(Math.abs(centroCaixa - centroSelo)),
        };
    });
    ok(/Total: 52\.000 - Impressas: 17\.000 - Faltam: 35\.000/.test(resumo.texto),
       'o resumo diz quanto tem, quanto ja saiu e quanto falta', resumo);
    ok(resumo.desvioDoCentro < 90, 'e fica no centro da linha do produto', resumo);

    // ── 4. O nome da tinta e legivel na propria caixa ───────────────────────
    const contraste = await aba.evaluate(() => {
        function luz(c) {
            const m = c.match(/\d+/g).map(Number);
            const f = v => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
            return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]);
        }
        let pior = 99;
        document.querySelectorAll('#ped-os-queue-body td[title="Cor"] select').forEach(s => {
            const e = getComputedStyle(s);
            const a = luz(e.color), b = luz(e.backgroundColor);
            const razao = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
            if (razao < pior) pior = razao;
        });
        return Math.round(pior * 10) / 10;
    });
    ok(contraste >= 4.5,
       'o nome da tinta se le sobre a propria tinta, clara ou escura (contraste minimo 4,5:1)',
       contraste);

    // ── 5. Caixa MISTURADA mantem os rotulos na linha ───────────────────────
    //
    // As quatro colunas do meio mudam de significado no CAMAROTE. Um cabecalho
    // so mentiria para metade das linhas.
    const misto = cenario(6, true);
    Object.assign(misto.osItens['1'][0], { Q_CAM: 1, L_CAM: 50, C_INI: 1, qtd: 50 });
    Object.assign(misto.osItens['1'][1], { qtd: 1000, num_inicial: 9001, num_final: 10000 });
    await desenhar(misto);
    const misturada = await aba.evaluate(() => ({
        temCabecalho: !!document.querySelector('#ped-os-queue-body thead'),
        temRotulo: /Q_CAM/.test(document.querySelector('#ped-os-queue-body tbody tr').textContent),
    }));
    ok(!misturada.temCabecalho && misturada.temRotulo,
       'caixa que mistura Camarote e comum volta aos rotulos na linha, sem cabecalho que mentiria',
       misturada);

    // Um valor no DOM pode ficar invisível se o rótulo ocupar toda a célula.
    for (const largura of [1280, 1500, 1920]) {
        const leitura = await aba.evaluate(largura => {
            document.getElementById('ped-os-queue').style.width = largura + 'px';
            const tabela = document.querySelector('#ped-os-queue-body .table-responsive');
            const ctx = document.createElement('canvas').getContext('2d');
            const campos = [...tabela.querySelectorAll('tbody tr.fila-linha')].slice(0, 2)
                .flatMap(tr => [...tr.querySelectorAll('input[type=number]')]).map(el => {
                    const css = getComputedStyle(el);
                    ctx.font = css.font;
                    const livre = el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
                    return { valor: el.value, livre, cabe: livre >= ctx.measureText(el.value).width,
                        travado: el.readOnly, visivel: el.checkVisibility() };
                });
            return { campos, rolagem: tabela.scrollWidth > tabela.clientWidth + 1 };
        }, largura);
        ok(leitura.campos.map(c => c.valor).join(',') === '1,50,1,50,1000,9001,10000,50',
            'Camarote e modelo comum mantêm os oito números em ' + largura, leitura);
        ok(leitura.campos.every(c => c.cabe && c.travado && c.visivel) && !leitura.rolagem,
            'os números cabem sem rolagem e preservam a trava em ' + largura, leitura);
    }

    // ── 6. Os seletores nascem com a opcao escolhida, e so ──────────────────
    //
    // 124 opcoes por linha eram quase tres quartos dos elementos da tela, para
    // o operador ver UMA linha de cada seletor. A fila se redesenha a cada
    // clique num modelo.
    await desenhar(cenario(52, false));
    const enxuto = await aba.evaluate(() => ({
        nos: document.querySelectorAll('#ped-os-queue-body *').length,
        opcoes: document.querySelectorAll('#ped-os-queue-body option').length,
        seletores: document.querySelectorAll('#ped-os-queue-body select[data-lista]').length,
        // O valor escolhido tem de estar la desde o primeiro desenho: e' o que
        // o operador LE sem abrir nada.
        corLida: document.querySelector('#ped-os-queue-body td[title="Cor"] select').selectedOptions[0].textContent,
        numLida: document.querySelector('#ped-os-queue-body td[title="Numeração"] select').selectedOptions[0].textContent,
    }));
    ok(enxuto.seletores === 104, 'os 52 modelos trazem os 104 seletores de Cor e Numeracao', enxuto);
    ok(enxuto.opcoes < 400,
       'que nascem com a opcao escolhida e nao com as 124 da lista inteira', enxuto);
    ok(enxuto.nos < 3200, 'a fila cabe em menos de 3.200 elementos — eram 8.892', enxuto);
    ok(/Cor de teste/.test(enxuto.corLida) && /Numeracao de teste/.test(enxuto.numLida),
       'e o operador continua LENDO a cor e a numeracao do modelo sem abrir nada', enxuto);

    // ── 7. Abrir o seletor traz a lista inteira, sem perder a escolha ───────
    const aberto = await aba.evaluate(() => {
        // A trava da gerencia vem antes de tudo nesta fila: sem liberar, o
        // seletor nem abre. Ela e' medida no bloco 10.
        state.modeloLiberado = 'm1';
        renderPedOSQueue();
        const s = document.querySelector('#ped-os-queue-body td[title="Cor"] select');
        const antes = s.value;
        s.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        return { antes, depois: s.value, opcoes: s.options.length,
                 pintadas: Array.from(s.options).filter(o => o.style.backgroundColor).length };
    });
    ok(aberto.opcoes === 19, 'abrir o seletor de Cor traz as 18 cores do formato mais a opcao vazia', aberto);
    ok(aberto.depois === aberto.antes, 'e a cor escolhida continua escolhida', aberto);
    ok(aberto.pintadas === 18, 'com cada opcao pintada com a propria tinta', aberto);

    // ── 8. Passar o mouse pela linha ja prepara os seletores dela ───────────
    //
    // O mouse sempre atravessa a linha para chegar ao seletor, entao na pratica
    // a lista ja esta pronta quando o operador clica — sem que nada tenha sido
    // montado em lote.
    const hover = await aba.evaluate(() => {
        // Linha travada nao enche: montar a lista de um seletor que nao vai
        // abrir seria pagar o preco por nada. Aqui o modelo esta liberado.
        state.modeloLiberado = 'm6';
        renderPedOSQueue();
        const filaAntes = document.querySelectorAll('#ped-os-queue-body option').length;
        const linha = document.getElementById('ped-queue-row-m6');
        const antes = linha.querySelectorAll('option').length;
        linha.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
        const depois = linha.querySelectorAll('option').length;
        const filaDepois = document.querySelectorAll('#ped-os-queue-body option').length;
        return { antes, depois, cresceuNaLinha: depois - antes, cresceuNaFila: filaDepois - filaAntes };
    });
    // O teto era 6 e virou 7 em 02/09/2026: o seletor de Status ganhou a
    // terceira opcao, "Corrigir Arte". O que o numero guarda nao e ele mesmo --
    // e que as listas PESADAS (Cor e Numeracao, dezenas de opcoes cada) so
    // sejam montadas quando o mouse chega na linha.
    ok(hover.antes <= 7 && hover.depois > 120,
       'passar o mouse pela linha enche os dois seletores dela', hover);
    ok(hover.cresceuNaFila === hover.cresceuNaLinha,
       'e SO os dela: nenhuma outra linha e montada de carona — a rede que enchia a fila inteira '
       + 'travava a interface por 121 ms e devolvia o redesenho seguinte a 158 ms',
       hover);

    // ── 9. Cada caminho de abrir o seletor enche a lista ────────────────────
    //
    // Cada estacao da grafica usa um navegador diferente, e o operador tambem
    // usa teclado e, no acabamento, toque. Um seletor que nao enchesse deixaria
    // ele sem conseguir trocar a cor do modelo.
    for (const [evento, Classe] of [['mousedown', 'MouseEvent'], ['focus', 'FocusEvent'],
                                    ['keydown', 'KeyboardEvent'], ['touchstart', 'UIEvent']]) {
        const cheio = await aba.evaluate((ev, cls) => {
            // uma linha virgem a cada volta
            const linhas = document.querySelectorAll('#ped-os-queue-body tbody tr.fila-linha');
            const linha = Array.from(linhas).find(l =>
                l.querySelectorAll('select[data-lista]:not([data-cheio="1"])').length === 2);
            if (!linha) return { erro: 'acabaram as linhas virgens' };
            // O caminho medido aqui e' o do PREENCHIMENTO. A trava, que vem
            // antes dele, tem bloco proprio (o 10).
            state.modeloLiberado = String(linha.id).replace('ped-queue-row-', '');
            const s = linha.querySelector('td[title="Numeração"] select');
            const antes = s.options.length;
            s.dispatchEvent(new window[cls](ev, { bubbles: true }));
            return { antes, depois: s.options.length };
        }, evento, Classe);
        ok(cheio.depois > 100, `abrir o seletor por ${evento} traz a lista inteira`, cheio);
    }

    // ── 10. A TRAVA DA GERENCIA ─────────────────────────────────────────────
    //
    // Qtd, N. inicial, Bloco, Cor e Numeracao decidem o que sai no papel
    // e o que o cliente contratou. Verso apenas exibe o modo da numeracao.
    // A tela do Pedido fica aberta no chao de
    // fabrica, e ate 29/08/2026 qualquer um que passasse podia mudar a
    // quantidade de uma tiragem com um clique.
    await desenhar(cenario(6, false));

    const travados = await aba.evaluate(() => {
        const linha = document.querySelector('#ped-os-queue-body tbody tr.fila-linha');
        const por = t => linha.querySelector(`td[title="${t}"]`);
        const trancado = el => !!(el && el.dataset.trancado === '1');
        return {
            qtd: trancado(por('Quantidade')?.querySelector('input')),
            numInicial: trancado(por('Num. Inicial')?.querySelector('input')),
            bloco: trancado(por('Ingressos por Bloco')?.querySelector('input')),
            cor: trancado(por('Cor')?.querySelector('select')),
            numeracao: trancado(por('Numeração')?.querySelector('select')),
            versoInformativo: !!por('Modo de impressão da numeração')?.querySelector('.ped-modo-impressao-da-numeracao')
                && !por('Modo de impressão da numeração')?.querySelector('select, input, [onchange]'),
            // fora da trava, de proposito
            status: trancado(por('Status de Produção')?.querySelector('select')),
            marcar: trancado(linha.querySelector('input[type="checkbox"]')),
            somenteLeitura: !!por('Quantidade')?.querySelector('input')?.readOnly,
            cadeado: !!linha.querySelector('.ped-cadeado'),
        };
    });
    for (const campo of ['qtd', 'numInicial', 'bloco', 'cor', 'numeracao']) {
        ok(travados[campo] === true, `o campo ${campo} nasce travado pela senha da gerencia`, travados);
    }
    ok(travados.status === false,
       'o Status da impressao NAO passa pela trava: marcar o que ja saiu e o trabalho normal do operador',
       travados);
    ok(travados.versoInformativo, 'Verso exibe o modo da numeracao sem uma escolha independente', travados);
    ok(travados.marcar === false,
       'nem a caixinha de marcar, que escolhe o que imprimir e nao altera o modelo', travados);
    ok(travados.somenteLeitura, 'o campo travado e readonly — nao da para digitar por cima', travados);
    ok(travados.cadeado, 'e a linha mostra o cadeado antes de o operador tentar', travados);

    // O gesto e' BARRADO e a caixa da senha aparece — o operador descobre a
    // regra tentando, que e' quando ela importa.
    const gesto = await aba.evaluate(() => {
        window.__pedidos = [];
        const sel = document.querySelector('#ped-os-queue-body td[title="Cor"] select');
        const antes = sel.options.length;
        const ev = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
        sel.dispatchEvent(ev);
        return { barrado: ev.defaultPrevented, pediuSenha: window.__pedidos.length === 1,
                 naoEncheu: sel.options.length === antes };
    });
    ok(gesto.barrado, 'clicar num seletor travado nao abre a lista', gesto);
    ok(gesto.pediuSenha, 'e pede a senha da gerencia', gesto);

    // Liberado, tudo volta a funcionar — e SO' naquele modelo.
    const liberado = await aba.evaluate(() => {
        state.modeloLiberado = 'm1';
        renderPedOSQueue();
        const linhaLiberada = document.getElementById('ped-queue-row-m1');
        const outra = document.getElementById('ped-queue-row-m2');
        const trancado = (l, t, tag) => {
            const el = l.querySelector(`td[title="${t}"] ${tag}`);
            return !!(el && el.dataset.trancado === '1');
        };
        const sel = linhaLiberada.querySelector('td[title="Cor"] select');
        const ev = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
        sel.dispatchEvent(ev);
        return {
            liberada: !trancado(linhaLiberada, 'Cor', 'select'),
            quantidadeDoERP: trancado(linhaLiberada, 'Quantidade', 'input') && linhaLiberada.querySelector('td[title="Quantidade"] input').readOnly,
            outraContinuaTravada: trancado(outra, 'Cor', 'select'),
            abriu: !ev.defaultPrevented,
            cadeadoAberto: !!linhaLiberada.querySelector('.ped-cadeado.liberado'),
        };
    });
    ok(liberado.liberada, 'com a senha aceita, os campos daquele modelo abrem', liberado);
    ok(liberado.quantidadeDoERP, 'quantidade continua somente leitura mesmo com senha da gerencia', liberado);
    ok(liberado.abriu, 'e o seletor volta a abrir a lista', liberado);
    ok(liberado.outraContinuaTravada,
       'mas SO daquele modelo: a linha vizinha continua travada', liberado);
    ok(liberado.cadeadoAberto, 'e o cadeado da linha liberada mostra que ela esta aberta', liberado);

    // A coluna traz o tipo exato, inclusive quando o nome ou o ERP dizem outra coisa.
    const modos = [
        ['front', 'Frente'],
        ['duplex', 'FxVerso'],
        ['duplex_unico', 'FxVersoUnico'],
        ['pdf_odd_even', 'PDF Ímpar Frente e Verso Par'],
        ['pdf_duplicate_back', 'Duplicar para Verso'],
    ];
    const estadoModos = cenario(7, false);
    modos.forEach(([modo], i) => {
        const item = estadoModos.osItens['1'][i];
        const num = estadoModos.numeracoes.find(n => n.id === item.numeracao_id);
        num.print_mode = modo;
        num.name = 'Numeracao verso ' + i;
        item.verso_tipo = modo === 'front' ? 'FxVerso' : 'Frente';
    });
    estadoModos.osItens['1'][5].numeracao_id = null;
    estadoModos.osItens['1'][6].numeracao_id = 'inexistente';
    estadoModos.modeloLiberado = 'm1';
    await desenhar(estadoModos);
    const colunaModos = await aba.evaluate(() => Array.from(
        document.querySelectorAll('.ped-modo-impressao-da-numeracao'), el => el.textContent.trim()));
    modos.forEach(([, rotulo], i) => ok(colunaModos[i] === rotulo, 'Verso exibe ' + rotulo + ' do cadastro', colunaModos));
    const conflitos = await aba.$$eval('.ped-modo-incompativel-vibe', els => els.map(e=>({visivel:e.checkVisibility(),texto:e.textContent})));
    ok(conflitos.length === 5 && conflitos.every(e=>e.visivel && e.texto.includes('Incompatível')), 'incompatibilidades aparecem na fila antes de abrir o modelo', conflitos);
    ok(colunaModos[5] === '—' && colunaModos[6] === '—',
       'sem numeracao encontrada, Verso nao inventa um modo a partir do ERP', colunaModos);
    const atualizacao = await aba.evaluate(() => {
        const itensAntes = JSON.stringify(state.osItens);
        const num = state.numeracoes.find(n => n.id === state.osItens['1'][0].numeracao_id);
        num.print_mode = 'pdf_odd_even';
        renderPedOSQueue();
        const celula = document.querySelector('#ped-queue-row-m1 td[title="Modo de impressão da numeração"]');
        return {
            texto: celula.textContent.trim(),
            editavel: !!celula.querySelector('select, input, [onchange]'),
            preservouModelo: itensAntes === JSON.stringify(state.osItens),
            largura: celula.getBoundingClientRect().width,
            conteudo: celula.scrollWidth,
        };
    });
    ok(atualizacao.texto === modos[3][1], 'o redesenho acompanha a configuracao atual da numeracao', atualizacao);
    ok(!atualizacao.editavel, 'a senha da gerencia nao torna Verso uma escolha independente', atualizacao);
    ok(atualizacao.preservouModelo, 'exibir o modo nao altera campos do modelo', atualizacao);
    ok(await aba.$('#ped-queue-row-m1 .ped-modo-incompativel-vibe') === null, 'correcao do modo remove o aviso da linha');
    ok(atualizacao.conteudo <= atualizacao.largura + 1, 'o nome longo do modo PDF cabe na coluna', atualizacao);

    const pedidoIncompativel = cenario(1, false);
    Object.assign(pedidoIncompativel.osItens['1'][0], {id:1002265,verso_tipo:'FRENTE E VERSO',amostra_num_id:null,numeracao_id:null,gabarito_operacional:'90x140 - Só Frente'});
    Object.assign(pedidoIncompativel.numeracoes[0], {name:'90x140 - Só Frente',print_mode:'front'});
    await desenhar(pedidoIncompativel);
    const porNome = await aba.$eval('#ped-queue-row-1002265 .ped-modo-incompativel-vibe',e=>({visivel:e.checkVisibility(),texto:e.textContent}));
    ok(porNome.visivel && porNome.texto.includes('FRENTE E VERSO'), 'modelo sem ID de numeracao tambem avisa pelo gabarito resolvido', porNome);

    // Dois produtos e três modelos: não agrupar os dois modelos do crachá
    // numa única linha, nem perder o status das duas unidades já impressas.
    const dividido = cenario(3, false);
    dividido.produtosGlobais.push({ ...dividido.produtosGlobais[0], id_produto: 'p2', nomeReal: 'Crachá sintético' });
    dividido.osItens['1'].forEach((item, i) => {
        item._vibe_id_produto = i === 0 ? 'p1' : 'p2';
        item.qtd = [12, 10, 2][i];
        item.produto = i === 1 ? 'NOMINAIS' : 'PADRÃO';
        item.status_impressao = i === 2 ? 'IMPRESSO' : 'Aguardando';
    });
    await desenhar(dividido);
    const divisao = await aba.evaluate(() => ({
        caixas: document.querySelectorAll('#ped-os-queue-body table').length,
        linhas: [...document.querySelectorAll('#ped-os-queue-body tbody tr')].map(tr => ({
            id: tr.id,
            qtd: tr.querySelector('td[title="Quantidade"] input').value,
            status: tr.querySelector('td[title="Status de Produção"] select').value
        })),
        texto: document.getElementById('ped-os-queue-body').textContent.replace(/\s+/g, ' ')
    }));
    ok(divisao.caixas === 2 && divisao.linhas.length === 3, 'dois produtos mantêm três modelos separados', divisao);
    ok(JSON.stringify(divisao.linhas.map(l => l.qtd)) === '["12","10","2"]', 'tiragens 12, 10 e 2 preservadas no DOM', divisao);
    ok(divisao.linhas[2].status.toUpperCase() === 'IMPRESSO', 'modelo de duas unidades continua impresso', divisao);

    await navegador.close();

    if (falhas) {
        console.error('\n' + falhas + ' de ' + total + ' verificacoes falharam.');
        process.exit(1);
    }
    console.log('OK: ' + total + ' verificacoes da fila do pedido passaram.');
})().catch(e => { console.error(e); process.exit(1); });
