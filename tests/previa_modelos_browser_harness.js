// Prévia do Pedido no Chromium. O cenário padrão usa apenas PDFs sintéticos.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer');
const read = nome => fs.readFileSync(path.join(__dirname, '..', 'frontend', nome), 'utf8').replace(/\r/g, '');
// O painel web usa o CDN. Para validar sem rede, ler os mesmos arquivos
// PDF.js 3.11.174 já versionados na fonte do agente.
const pdfJs = nome => require('node:child_process').execFileSync('git',
    ['show', 'b9dd221b4f5cd66487ec1f8f013f3e46af25498a:frontend/vendor/offline/' + nome],
    {cwd: __dirname, encoding:'utf8', maxBuffer:4 * 1024 * 1024});
const pedido = read('pedido.js'), script = read('script.js');
function extrair(texto, nome) {
    const i = texto.search(new RegExp('^(?:async )?function ' + nome + '\\(', 'm'));
    assert(i >= 0, nome);
    return texto.slice(i, texto.indexOf('\n}', i) + 2);
}

function exemplo(i) {
    const arte = i < 20 ? i : 20 + i % 10;
    const desenho = '0.' + (10 + arte) + ' 0.3 0.7 rg 0 0 694 81 re f\n';
    let pdf = '%PDF-1.4\n';
    const offsets = [];
    for (const obj of ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 694 81] /Resources << >> /Contents 4 0 R >>',
        '<< /Length ' + desenho.length + ' >>\nstream\n' + desenho + 'endstream']) {
        offsets.push(pdf.length);
        pdf += offsets.length + ' 0 obj\n' + obj + '\nendobj\n';
    }
    const xref = pdf.length;
    pdf += 'xref\n0 5\n0000000000 65535 f \n' + offsets.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')
        + 'trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
    return { pdf: Buffer.from(pdf), arte, qtd: i % 2 ? 1000 : 2000, impresso: i < 8, camarote: i >= 20 };
}

async function validar(modelos) {
    const browser = await puppeteer.launch({ headless: true });
    try {
        const page = await browser.newPage();
        const erros = [];
        let leitores = 0;
        page.on('workercreated', () => leitores++);
        page.on('pageerror', e => erros.push(e.message));
        await page.setOfflineMode(true);
        await page.setContent(`<div id="ped-os-queue"><div id="ped-os-queue-body"></div></div>
            <div id="ped-preview-home"><div id="ped-preview-card-container">
            <div class="ped-preview-canvas-container" style="width:1000px;height:700px"><canvas id="ped-preview-canvas"></canvas></div>
            ${read('index.html').split('\n').find(l=>l.includes('id="ped-alternar-montagem"'))}
            <input id="ped-refazer-checkbox" type="checkbox">
            <span id="ped-preview-sheet-num"></span><span id="ped-preview-modelo"></span>
            <input id="ped-schema" value="cut_stack"><input id="ped-cutstack-mode" value="strict_assembly"><input id="ped-sheets-per-block" value="50"><input id="ped-print-mode" value="single">
            <input id="ped-preview-page-input" value="1"><input id="ped-block-depth" value="1">
            <input id="ped-preview-toggle-arte" type="checkbox" checked></div></div>`);
        await page.addScriptTag({ content: pdfJs('pdf.min.js') });
        await page.addScriptTag({ content: read('cor-numeracao-do-modelo.js') });
        await page.evaluate((worker, itens) => {
            window.workerURL = URL.createObjectURL(new Blob([worker], {type:'text/javascript'}));
            window.state = { pedidoAberto:{osId:'os'}, osItens:{os:itens}, selectedOSItems:[],
                cores:[], produtosGlobais:[], printMode:'single', previewFace:'front',
                numeracoes:[{id:'n',tipo:'SEQUENCIAL',elements:[]},{id:'c',tipo:'CAMAROTE',elements:[]}],
                formatos:[{id:'f', width_mm:245,height_mm:28.57,cols:1,rows:7,default_schema:'cut_stack',default_cut_stack_mode:'strict_assembly',default_saida_id:'s'}],
                saidas:[{id:'s',width_mm:245,height_mm:200}] };
            window.STATUS_CORRIGIR_ARTE = 'Corrigir Arte';
            window.janelaDeVisualizacao = () => document.getElementById('ped-preview-card-container');
            window.getOSItens = () => itens;
            window.filtroDeCorDaFila = () => ({});
            window.globalFuzzyMatch = () => false;
            window.globalNormStr = x => String(x || '').toLowerCase();
            window.escHtmlSimples = x => String(x ?? '');
            window.modoDeVersoDoModelo = () => 'single';
            window.mostrarControleDaPrevia = () => {};
            window.toast = () => {};
            window.formatoDoModelo = () => state.formatos[0];
            window.pintarTituloDaTelaDePedido = () => {};
            window.revisao = 'a'.repeat(64);
            window.leituras = 0;
            window.blocagemDoModelo = item => ({folhas:item.bloco});
            const draw = CanvasRenderingContext2D.prototype.drawImage;
            window.poses = 0;
            CanvasRenderingContext2D.prototype.drawImage = function(imagem, ...args) {
                if (imagem && imagem === state.pedArtImage) poses++;
                return draw.call(this, imagem, ...args);
            };
            window.PilotoSelecao = {
                conferir: async id => ({modelo:id,hashes:{frente:itens[id-1].hash}}),
                motivoConsulta: () => null,
                revisaoPedido: () => ({pedido:'os',revisao}),
                lerArte: async pacote => {
                    leituras++;
                    return new Response(window.arquivos.get(pacote.hashes.frente),{headers:{'Content-Type':'application/pdf'}});
                }
            };
            window.arquivos = new Map();
            for (const nome of ['updatePedImprimirButtonsVisibility','aplicarFiltrosDaFila','atualizarBarraDeSoma',
                'atualizarIndicadorModeloComVerso','updatePedSummary','updateImpSummary','aplicarTravaModoPdf',
                'atualizarAvisoPaginacao','atualizarFacesDeImpressaoDoPedido','rolarParaBaseDaJanela']) window[nome] = () => {};
            window.renderImpOSQueue = () => { throw Error('Reconstrução da fila de Imposição'); };
        }, pdfJs('pdf.worker.min.js'), modelos.map(({pdf,arte,qtd,camarote,impresso,bloco=50,inicio=1},i) => ({
            id:i+1, modelo:'M'+i, formato_id:'f', saida_id:'s', qtd, num_inicial:inicio, num_final:inicio+qtd-1, bloco,
            verso_tipo:'Frente', status_impressao:impresso?'Impresso':'Aguardando', numeracao_id:camarote?'c':'n',
            hash:require('node:crypto').createHash('sha256').update(pdf).digest('hex'), arte_url:'https://teste.invalid/'+arte+'.pdf'
        })));
        const vistos = new Set();
        for (const [i,{pdf,arte}] of modelos.entries()) {
            if (vistos.has(arte)) continue;
            vistos.add(arte);
            await page.evaluate((i,b64) => {
                arquivos.set(state.osItens.os[i].hash, Uint8Array.from(atob(b64), c => c.charCodeAt(0)));
            }, i, pdf.toString('base64'));
        }
        const funcoes = ['renderPedOSQueue','contaDoProduto','resolverCorDoModelo','modeloEhCamarote','textoLegivelSobre',
            'coresDoFormato','numeracoesDoFormato','modeloEstaLiberado','travaDaGerencia','portaDoSeletor','recolherJanelaParaCasa',
            'moverJanelaParaModelo','pintarLinhaAberta','limparPreviaEnquantoCarrega','previaFicouPronta','fecharJanelaDoModelo',
            'alternarModeloAberto','enviarParaPedido','carregarModeloParaPedido','guardarPdfDoVersoDaPrevia',
            'buildStrictAssemblySets','sincronizarSetFinalRefazer','temVerso','versoUnico','limitarCachePaginas','pdfDaFaceNaPreviaPedido','alternarPreviaDoModelo','refazerLigado',
            'refazerFolhasAtivo','refazerCelulasAtivo','drawPedPreview'];
        const comuns = ['faixaEfetivaDoModelo','escapeHtml','formatoDoProduto','prepararFormatosDaFila','rotuloStatusComHora','formatarDataHoraStatus',
            'horaStatusImpressao','rotuloDoModoDeImpressao','normalizarStatusImpressao','preencherFaixaDoModelo',
            'enviarParaImposicao','carregarModeloParaImposicao','elementoMesclaComArte'];
        const inicio = script.indexOf("    if (viewId === 'view-pedido') {", script.indexOf('window.showView = function(viewId)'));
        assert(inicio > 0);
        const mostrarPedido = 'window.showView = function(viewId) {\n' + script.slice(inicio,script.indexOf('\n};', inicio)) + '\n};';
        const carga = pedido.slice(pedido.indexOf('function liberarPdfDaPrevia('),pedido.indexOf('window.loadPedArtFile ='));
        await page.addScriptTag({content: ['const MAX_PAGINAS_EM_CACHE=30;', ...funcoes.map(n=>extrair(pedido,n)),
            ...comuns.map(n=>extrair(script,n)), mostrarPedido, carga.replace("'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js'",'workerURL')].join('\n')});
        const resultado = await page.evaluate(async () => {
            renderPedOSQueue();
            const linha = document.getElementById('ped-queue-row-1');
            const canvas = document.getElementById('ped-preview-canvas');
            const botao = document.getElementById('ped-alternar-montagem');
            const selo = document.getElementById('ped-preview-sheet-num');
            const imagens = new Set(), tempos = [], amostras = [], montagens = [], aberturaPdf = [];
            const original = primeiraPaginaDaPrevia;
            let inicioSelecao;
            primeiraPaginaDaPrevia = async (...args) => {
                aberturaPdf.push(performance.now()-inicioSelecao);
                return original(...args);
            };
            const limites = () => JSON.stringify([pedRefazerTotalFolhas, pedRefazerTotalCelulas, pedRefazerFolhasPorSet,
                state.esquemaDaPrevia, currentAssemblySets]);
            const medir = (tempos, fn) => {
                poses = 0;
                const t = performance.now();
                fn();
                tempos.push(performance.now()-t);
            };
            for (const item of state.osItens.os) {
                poses = 0;
                const t = performance.now();
                inicioSelecao = t;
                await alternarModeloAberto(item.id,'os');
                tempos.push(performance.now()-t);
                const img = state.pedArtImage;
                if (state.activeOSItem.itemId !== item.id || !img || state.pedArtPdfDoc.pagesCache.page_1 !== img
                    || state.pedArtFile.size !== arquivos.get(item.hash).length || !linha.isConnected
                    || !document.getElementById('ped-queue-row-'+item.id).classList.contains('aberta')
                    || document.querySelectorAll('.fila-linha.aberta').length !== 1
                    || canvas.width <= 300 || canvas.height <= 160 || canvas.style.display === 'none') throw Error('Prévia '+item.id);
                if (poses !== 1 || !selo.textContent.startsWith('Amostra') || !currentAssemblySets?.length
                    || botao.style.display === 'none' || botao.textContent !== 'Visualizar montagem')
                    throw Error('Amostra incorreta '+item.id+' poses='+poses);
                const celulas = currentAssemblySets.flatMap(set => set.cell_allocations.flat()).filter(Boolean);
                if (celulas.length !== item.qtd) throw Error('Quantidade divergente '+item.id);
                imagens.add(img);
                const antes = limites(), arquivo = state.pedArtFile, altura = canvas.height;
                const esperadas = currentAssemblySets[0].cell_allocations.filter(c => c[0]).length;
                medir(montagens, () => botao.click());
                if (poses !== esperadas || canvas.height <= altura || botao.textContent !== 'Voltar à amostra'
                    || selo.textContent.startsWith('Amostra') || limites() !== antes || arquivo !== state.pedArtFile)
                    throw Error('Montagem divergente '+item.id+' poses='+poses+' esperadas='+esperadas);
                medir(amostras, () => botao.click());
                if (poses !== 1 || limites() !== antes || canvas.height !== altura) throw Error('Volta à amostra');
                if (item.id === 1) {
                    const refazer = document.getElementById('ped-refazer-checkbox');
                    refazer.checked = true;
                    poses = 0;
                    drawPedPreview();
                    if (poses !== esperadas || botao.style.display !== 'none') throw Error('Refazer sem montagem');
                    refazer.checked = false;
                }
                botao.click(); // O próximo modelo deve voltar à amostra mesmo saindo da montagem.
            }
            primeiraPaginaDaPrevia = original;
            // A mesma posição precisa receber o mesmo valor nos dois modos.
            // Usar um elemento sintético, sem consultar QR ou dados variáveis.
            const valores = [];
            window.buildCanvasFont = n => n + 'px sans-serif';
            window.desenharTextoAjustado = (ctx, el, valor) => valores.push(valor);
            const ativo = state.osItens.os.at(-1);
            const num = state.numeracoes.find(n => n.id === ativo.numeracao_id);
            num.elements = [{type:'TEXT',x_mm:12,y_mm:6,prefix:'N-',face:'front'}];
            drawPedPreview();
            const montagem = valores.splice(0);
            botao.click();
            if (valores.length !== 1 || montagem.length < 2 || montagem[0] !== valores[0]
                || !valores[0].startsWith('N-')) throw Error('Valor da amostra diferente da montagem');
            num.elements = [];
            const anterior = state.pedArtImage;
            revisao = 'b'.repeat(64);
            await alternarModeloAberto(state.activeOSItem.itemId,'os');
            await alternarModeloAberto(state.osItens.os.length,'os');
            if (state.pedArtImage === anterior) throw Error('Reutilização entre revisões');
            const mediana = lista => {
                const v = lista.slice().sort((a,b)=>a-b);
                return +((v[Math.floor((v.length-1)/2)] + v[Math.floor(v.length/2)])/2).toFixed(2);
            };
            return {modelos:tempos.length, imagens:imagens.size, leituras, medianaMs:mediana(tempos),
                ateAbrirPdfMs:mediana(aberturaPdf), redesenhoAmostraMs:mediana(amostras), redesenhoMontagemMs:mediana(montagens)};
        });
        for (let i=0;i<40 && page.workers().length>1;i++) await new Promise(r=>setTimeout(r,50));
        assert.equal(page.workers().length,1);
        assert.equal(leitores,2, 'Um leitor por janela, inclusive ao mudar a revisão');
        assert.equal(resultado.leituras, modelos.length+1);
        assert.equal(resultado.modelos, modelos.length);
        await page.evaluate(async () => {
            // Suspender a primeira leitura enquanto outra seleção ocupa o mesmo worker.
            const ler = primeiraPaginaDaPrevia;
            let retomar, pronta;
            const liberar = new Promise(r=>retomar=r);
            const iniciou = new Promise(r=>pronta=r);
            primeiraPaginaDaPrevia = async (...args) => {
                primeiraPaginaDaPrevia = ler;
                pronta();
                await liberar;
                return ler(...args);
            };
            const lenta = alternarModeloAberto(2,'os');
            await iniciou;
            await alternarModeloAberto(3,'os');
            const atual = state.pedArtPdfDoc;
            retomar();
            await lenta;
            if (state.activeOSItem.itemId !== 3 || atual !== state.pedArtPdfDoc || atual._previaEncerrada)
                throw Error('Carregamento antigo substituiu o PDF atual');

            // A janela se fecha depois de abrir o PDF, antes de instalar a primeira página.
            const primeira = primeiraPaginaDaPrevia;
            let fechou = false;
            primeiraPaginaDaPrevia = async (...args) => {
                const imagem = await primeira(...args);
                fecharJanelaDoModelo();
                fechou = true;
                return imagem;
            };
            await alternarModeloAberto(1,'os');
            if (!fechou || state.activeOSItem || state.pedArtImage || state.pedArtPdfDoc || state.pedArtFile)
                throw Error('O carregamento atrasado recuperou o modelo fechado');
        });
        for (let i=0;i<40 && page.workers().length;i++) await new Promise(r=>setTimeout(r,50));
        assert.equal(page.workers().length,0);
        assert.deepEqual(erros,[]);
        console.log(resultado);
        return resultado;
    } finally { await browser.close(); }
}

module.exports = validar;
if (require.main === module) validar(Array.from({length:70},(_,i)=>exemplo(i)))
    .then(r=>assert.equal(r.imagens,30)).catch(e=>{console.error(e);process.exitCode=1;});
