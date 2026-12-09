// Regressao: producao -> Corrigir Arte -> PRONTO, individual e em lote.
// Executa as funcoes reais com banco em memoria; nenhuma chamada de rede.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert/strict');

const fonte = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'script.js'), 'utf8')
    .replace(/\r\n/g, '\n');
function funcao(nome) {
    const inicio = fonte.indexOf('function ' + nome + '(');
    assert(inicio >= 0, nome);
    const fim = fonte.indexOf('\n}', inicio);
    return (fonte.slice(inicio - 6, inicio) === 'async ' ? 'async ' : '')
        + fonte.slice(inicio, fim + 2);
}
function constante(nome) {
    const inicio = fonte.indexOf('const ' + nome + ' =');
    assert(inicio >= 0, nome);
    return fonte.slice(inicio, fonte.indexOf(';', inicio) + 1);
}
const nomes = ['confirmarTransicaoDaArte', 'confirmarModeloPronto', 'assinaturaDoPdfParaPronto', 'validarPaginasDoPdfParaPronto', 'carregarArtesParaReconciliacao', 'calcularStatusConsolidadoPedidoArte', 'sincronizarStatusConsolidadoPedidoArte',
    'atualizarPedidoArteConfirmado', 'marcarEstagioDaArteNoErp', 'devolverArteParaAlteracao',
    'buscarModeloPersistidoDaDecisao', 'salvarSaidaCorrecaoArteConfirmada', 'decisionAmostraItem',
    'promoverPedidoSeTodosProntos', 'reconciliarStatusPersistidosDaListaArte',
    'pedidoCancelado', 'pedidoSaiuDaArte', 'normalizarStatusImpressao', 'modeloEmCorrecaoDeArte', 'updateItemImpressao',
    'modeloEstaAprovado', 'planoDaAcaoEmLote', 'nomeDoModeloParaLista', 'textoDoPlanoEmLote',
    'voltarParaAtendimento'];
const constantes = ['ARTE_APROVADOS', 'ARTE_REPROVADOS', 'STATUS_CORRIGIR_ARTE',
    'SINAIS_SAIU_DA_ARTE', 'SINAIS_CANCELADO', 'ROTULO_DA_ACAO_EM_LOTE',
    'ESTAGIOS_QUE_A_ARTE_PRONTA_SUBSTITUI'];
const inicioLote = fonte.indexOf('window.acaoEmLoteNoPedido = async function');
assert(inicioLote >= 0);
const codigo = constantes.map(constante).concat(nomes.map(funcao),
    fonte.slice(inicioLote, fonte.indexOf('\n};', inicioLote) + 3)).join('\n');

function ambiente(statusInterno = 'EM PRODUCAO', statusArte = 'APROVADO') {
    const numero = 22001, osId = 'vibe_' + numero;
    const banco = {
        pedidos_modelos: [{ id: 1002001, id_int: numero, status_arte: 'APROVADA', status_impressao: 'Aguardando' }],
        pedidos_artes: [{ id: 'arte-1', id_int: numero, status: statusArte, entrega_dados: 'APROVADO', observacoes: {} }],
        pedidos_links_cliente: [{ os_id: osId, status_arte: 'APROVADO' }]
    };
    const log = { updates: [], overrides: [], avisos: [], erros: [], eventos: [], preparosLink: 0 };
    let falharConsolidado = false;
    const cliente = { from(tabela) {
        assert(banco[tabela], 'tabela simulada: ' + tabela);
        const filtros = []; let payload, regexCorrecao;
        const executar = unico => {
            const linhas = banco[tabela].filter(linha => filtros.every(([k, v]) => (Array.isArray(v) ? v.map(String).includes(String(linha[k])) : String(linha[k]) === String(v))));
            const elegiveis = regexCorrecao
                ? linhas.filter(linha => linha.status_impressao == null || !regexCorrecao.test(linha.status_impressao))
                : linhas;
            if (payload && tabela === 'pedidos_artes' && falharConsolidado) {
                return { data: null, error: { message: 'falha simulada no consolidado' } };
            }
            if (payload) {
                elegiveis.forEach(linha => Object.assign(linha, structuredClone(payload)));
                log.updates.push({ tabela, payload: structuredClone(payload) });
            }
            return { data: structuredClone(unico ? elegiveis[0] || null : elegiveis), error: null };
        };
        return {
            select() { return this; }, update(p) { payload = p; return this; },
            in(k, v) { filtros.push([k, v]); return this; }, range() { return this; },
            eq(k, v) { filtros.push([k, v]); return this; }, order() { return this; },
            or(filtro) {
                const partes = filtro.match(/^status_impressao\.is\.null,status_impressao\.not\.imatch\."?([^"]+)"?$/);
                assert(partes, 'filtro de impressão simulado: ' + filtro);
                regexCorrecao = new RegExp(partes[1].replaceAll('[[:space:]]', '\\s'), 'i');
                return this;
            },
            single() { return Promise.resolve(executar(true)); },
            maybeSingle() { return Promise.resolve(executar(true)); },
            then(resolver, rejeitar) { return Promise.resolve(executar(false)).then(resolver, rejeitar); }
        };
    } };
    const os = { id: osId, numero, status: statusArte, status_interno: statusInterno };
    const state = { ordens: [os], osItens: {}, modelosGlobais: {}, todasArtes: [], amostrasOSAtivo: osId,
        amostrasContainerId: 'amostras-os-itens-container' };
    const recarregar = async () => {
        const modelos = banco.pedidos_modelos.map(m => ({ ...m,
            amostra_status: m.status_arte === 'APROVADA' ? 'APROVADA'
                : m.status_arte === 'AGUARDANDO_CLIENTE' ? 'PRONTO' : 'REPROVADA' }));
        state.osItens[osId] = modelos;
        state.modelosGlobais[numero] = structuredClone(modelos);
        state.todasArtes = structuredClone(banco.pedidos_artes);
    };
    const contexto = {
        crypto: require("node:crypto").webcrypto,
        numeracaoIdDoItem: () => null, modoDeVersoDoModelo: () => 'simplex', pdfImparFrenteVersoParDoModelo: () => false,
        window: { dispatchEvent: evento => log.eventos.push(evento) }, state, supabaseClient: cliente, vibeClient: cliente,
        CustomEvent: function (tipo, { detail }) { this.type = tipo; this.detail = detail; },
        document: { getElementById: () => null }, ESCALA_DA_AMOSTRA: 1,
        console: { warn: (...a) => log.erros.push(a), error: (...a) => log.erros.push(a), log() {} },
        toast: (texto, tipo) => log.avisos.push({ texto, tipo }), confirm: () => true, prompt: () => 'Ajustar o nome',
        temSessaoDoSupabase: async () => true, pedidoIgnoradoNosPaineis: o => !!o.ignorado,
        gravarStatusOverride: (...a) => log.overrides.push(a),
        podeAgirEmLoteNoPedido: () => true, podeDestravarModeloAprovado: () => false,
        distribuicaoOrfaDoModelo: () => null, divergenciaDeCelulasDoModelo: () => null,
        bancoDeDadosIncompletoDoModelo: () => null, fonteSemGlifoDoModelo: () => null,
        garantirTabelasDaAmostra: async () => {}, regenerarAmostraDoModelo: async () => {},
        renderAmostrasOSItens() {}, renderOrdens() {}, loadOSItens: recarregar, findOSInState: () => os,
        substituirPendenteInformacao: async () => {}, garantirLinhaDePedidoArte: async () => true,
        getOrCreateLinkCliente: async () => 'link-sintetico',
        prepararLinkDaArtePronta: async () => { log.preparosLink++; await contexto.confirmarTransicaoDaArte(numero, 'enviar'); return { ok: true }; },
        clearAmostrasOS() {}, showView() {},
        saveAmostraToDB: async (id, _, dados) => {
            const modelo = banco.pedidos_modelos.find(m => m.id === id);
            modelo.status_arte = dados.amostra_status === 'PRONTO' ? 'AGUARDANDO_CLIENTE' : dados.amostra_status;
            Object.assign(state.osItens[osId].find(m => m.id === id), dados);
        }
    };
    // Transporte simulado; atomicidade e locks sao testados no PostgreSQL real.
    cliente.rpc = async (nome, args) => {
        if (nome === 'arte_transicao_ler') return {data:{revisao:'teste'}};
        if (falharConsolidado) return {error:{message:'falha simulada no consolidado'}};
        let correcao=false;
        if (args.p_acao === 'pronto') {
            const m=banco.pedidos_modelos.find(m=>m.id===args.p_modelo);
            correcao=contexto.modeloEmCorrecaoDeArte(m);
            m.status_arte=correcao?'APROVADA':'AGUARDANDO_CLIENTE';
            if(correcao)m.status_impressao='Aguardando';
            log.updates.push({tabela:'pedidos_modelos',payload:{status_arte:m.status_arte,status_impressao:m.status_impressao}});
        }
        const enviar=args.p_acao!=='reconciliar' && !correcao && banco.pedidos_modelos.some(m=>m.status_arte==='AGUARDANDO_CLIENTE')
            && banco.pedidos_modelos.every(m=>['APROVADA','AGUARDANDO_CLIENTE'].includes(m.status_arte));
        const arte=banco.pedidos_artes[0];
        arte.status=enviar?'Enviar Arte':contexto.calcularStatusConsolidadoPedidoArte(banco.pedidos_modelos,arte.entrega_dados,arte.status);
        if(enviar)banco.pedidos_links_cliente[0].status_arte='Enviar Arte';
        return {data:{confirmado:true,status:arte.status,enviar,correcao}};
    };
    vm.createContext(contexto);
    vm.runInContext(codigo, contexto);
    return { contexto, banco, log, os, state, osId, numero, recarregar,
        falharConsolidado: valor => { falharConsolidado = valor; } };
}

const casos = [];
function caso(nome, executar) { casos.push([nome, executar]); }
for (const status of ['EM PRODUCAO', 'EM IMPRESSAO', 'REVISAO PRODUCAO', 'EM ACABAMENTO', 'EXPEDICAO', 'ENTREGUE', 'CANCELADO']) {
    caso(status + ': promocao nao reabre aprovacao', async () => {
        const a = ambiente(status, 'Em Alteração'); await a.recarregar();
        a.state.osItens[a.osId][0].amostra_status = 'PRONTO';
        assert.equal(await a.contexto.promoverPedidoSeTodosProntos(a.osId), false);
        assert.equal(a.log.updates.length, 0);
        assert.equal(a.log.overrides.length, 0);
        assert.equal(a.os.status, 'Em Alteração');
    });
}
caso('todos aprovados sem status ERP nao viram Enviar Arte', async () => {
    const a = ambiente('', 'APROVADO'); await a.recarregar();
    assert.equal(await a.contexto.promoverPedidoSeTodosProntos(a.osId), false);
    assert.equal(a.banco.pedidos_links_cliente[0].status_arte, 'APROVADO');
});
for (const lote of [false, true]) {
    caso('ciclo completo de correcao ' + (lote ? 'em lote' : 'individual'), async () => {
        const a = ambiente(); await a.recarregar();
        assert.equal(await a.contexto.devolverArteParaAlteracao(1002001, a.osId), true);
        assert.equal(a.banco.pedidos_artes[0].status, 'Em Alteração');
        assert.equal(a.banco.pedidos_modelos[0].status_impressao, 'Corrigir Arte');
        if (lote) await a.contexto.window.acaoEmLoteNoPedido(a.osId, 'PRONTO');
        else assert.equal(await a.contexto.decisionAmostraItem(1002001, a.osId, 'PRONTO'), true);
        assert.equal(a.banco.pedidos_modelos[0].status_arte, 'APROVADA');
        assert.equal(a.banco.pedidos_modelos[0].status_impressao, 'Aguardando');
        assert.equal(a.banco.pedidos_artes[0].status, 'APROVADO');
        assert.equal(a.os.status_interno, 'EM PRODUCAO');
        assert.equal(a.banco.pedidos_links_cliente[0].status_arte, 'APROVADO');
        assert.equal(a.log.overrides.length, 0);
        const evento = a.log.eventos.find(e => e.type === 'pedidos-modelo-status-impressao');
        assert(evento);
        assert.equal(evento.detail.itemId, 1002001);
        assert.equal(evento.detail.osId, a.osId);
        assert.equal(evento.detail.status, 'Aguardando');
    });
}
caso('Pronto em lote conclui correção de arte já aprovada', async () => {
    const a = ambiente();
    const modelo = a.banco.pedidos_modelos[0];
    Object.assign(modelo, { status_arte: 'APROVADA', status_impressao: 'Corrigir Arte' });
    await a.recarregar();
    await a.contexto.window.acaoEmLoteNoPedido(a.osId, 'PRONTO');
    assert.equal(modelo.status_impressao, 'Aguardando');
    assert.equal(modelo.status_arte, 'APROVADA');
    assert.equal(a.banco.pedidos_links_cliente[0].status_arte, 'APROVADO');
});
caso('aprovação pelo painel orienta a concluir a correção em Pronto', async () => {
    const a = ambiente(); await a.recarregar();
    assert.equal(await a.contexto.devolverArteParaAlteracao(1002001, a.osId), true);
    assert.equal(await a.contexto.decisionAmostraItem(1002001, a.osId, 'APROVADA'), false);
    assert.equal(a.banco.pedidos_modelos[0].status_arte, 'REPROVADA_CLIENTE');
    assert.equal(a.banco.pedidos_modelos[0].status_impressao, 'Corrigir Arte');
    assert(a.log.avisos.some(aviso => aviso.texto.includes('Marcar Pronto')));
});
for (const [tentativa, statusCorrecao] of [['Aguardando', 'Corrigir Arte'], ['Impresso', ' corrigir_arte ']]) {
    caso('aba de produção desatualizada não troca a correção por ' + tentativa, async () => {
        const a = ambiente(); await a.recarregar();
        const id = 1002001;
        const abaAntiga = structuredClone(a.state.osItens[a.osId]);
        assert.equal(await a.contexto.devolverArteParaAlteracao(id, a.osId), true);
        const modelo = a.banco.pedidos_modelos[0];
        modelo.status_impressao = statusCorrecao;
        a.state.osItens[a.osId] = abaAntiga;
        assert.equal(await a.contexto.updateItemImpressao(id, a.osId, tentativa), false);
        assert.equal(modelo.status_impressao, statusCorrecao);
        assert.equal(modelo.status_arte, 'REPROVADA_CLIENTE');
        assert.equal(a.state.osItens[a.osId][0].status_impressao, statusCorrecao);
        assert.equal(a.log.eventos.length, 0);
        assert(!a.log.avisos.some(aviso => aviso.tipo === 'success'));
        assert(a.log.avisos.some(aviso => aviso.texto.includes('marcar Pronto para liberar a impressão')));

        assert.equal(await a.contexto.decisionAmostraItem(id, a.osId, 'PRONTO'), true);
        assert.equal(modelo.status_arte, 'APROVADA');
        assert.equal(modelo.status_impressao, 'Aguardando');
        assert.equal(a.banco.pedidos_links_cliente[0].status_arte, 'APROVADO');
    });
}
caso('impressão de modelo aprovado com status anterior nulo continua funcionando', async () => {
    const a = ambiente();
    const modelo = a.banco.pedidos_modelos[0];
    modelo.status_impressao = null;
    await a.recarregar();
    assert.equal(await a.contexto.updateItemImpressao(modelo.id, a.osId, 'Impresso'), true);
    assert.equal(modelo.status_impressao, 'Impresso');
});
caso('Voltar para Atendimento apos correcao preserva arte e link aprovados', async () => {
    const a = ambiente(); await a.recarregar();
    await a.contexto.devolverArteParaAlteracao(1002001, a.osId);
    await a.contexto.decisionAmostraItem(1002001, a.osId, 'PRONTO');
    await a.contexto.voltarParaAtendimento();
    assert.equal(a.banco.pedidos_artes[0].status, 'APROVADO');
    assert.equal(a.banco.pedidos_links_cliente[0].status_arte, 'APROVADO');
    assert.equal(a.log.preparosLink, 0);
    assert.equal(a.log.overrides.length, 0);
});
caso('Voltar para Atendimento nao reenvia pedido aprovado com ERP ausente', async () => {
    const a = ambiente('', 'APROVADO'); await a.recarregar();
    await a.contexto.voltarParaAtendimento();
    assert.equal(a.banco.pedidos_artes[0].status, 'APROVADO');
    assert.equal(a.log.preparosLink, 0);
});
caso('Voltar para Atendimento prepara o link da arte inicial pronta', async () => {
    const a = ambiente('', 'Em Arte');
    a.banco.pedidos_modelos[0].status_arte = 'AGUARDANDO_CLIENTE'; await a.recarregar();
    await a.contexto.voltarParaAtendimento();
    assert.equal(a.banco.pedidos_artes[0].status, 'Enviar Arte');
    assert.equal(a.log.preparosLink, 1);
});
caso('Pronto e Voltar para Atendimento independem do andamento do backup no Drive', async () => {
    const a = ambiente('', 'Em Alteração');
    a.banco.pedidos_modelos[0].status_arte = 'REPROVADA_CLIENTE';
    await a.recarregar();
    let consultas = 0;
    // Simula uma aba que ainda carrega o runtime antigo da Ponte.
    a.contexto.window.aguardarBackupTraceDraw = async () => {
        consultas++;
        throw new Error('Backup no Drive pendente');
    };
    assert.equal(await a.contexto.decisionAmostraItem(1002001, a.osId, 'PRONTO'), true);
    assert.equal(a.banco.pedidos_modelos[0].status_arte, 'AGUARDANDO_CLIENTE');
    await a.contexto.voltarParaAtendimento();
    assert.equal(a.banco.pedidos_artes[0].status, 'Enviar Arte');
    assert.equal(a.log.preparosLink, 1);
    assert.equal(consultas, 0);
});
caso('Voltar para Atendimento bloqueia cancelado e informa falha do consolidado', async () => {
    const cancelado = ambiente('CANCELADO'); await cancelado.recarregar();
    await cancelado.contexto.voltarParaAtendimento();
    assert.equal(cancelado.log.updates.length, 0);
    assert.equal(cancelado.log.preparosLink, 0);
    const falha = ambiente('EM PRODUCAO', 'Enviar Arte'); await falha.recarregar();
    falha.falharConsolidado(true);
    await falha.contexto.voltarParaAtendimento();
    assert(falha.log.avisos.some(a => a.tipo === 'error'));
    assert.equal(falha.log.preparosLink, 0);
    assert.equal(falha.log.overrides.length, 0);
});
caso('correcao em lote preserva outro modelo ja impresso', async () => {
    const a = ambiente();
    a.banco.pedidos_modelos.push({ id: 1002002, id_int: a.numero,
        status_arte: 'APROVADA', status_impressao: 'Impresso' });
    await a.recarregar();
    await a.contexto.devolverArteParaAlteracao(1002001, a.osId);
    await a.contexto.window.acaoEmLoteNoPedido(a.osId, 'PRONTO');
    assert.equal(a.banco.pedidos_artes[0].status, 'APROVADO');
    assert.equal(a.banco.pedidos_modelos[1].status_impressao, 'Impresso');
    assert.equal(a.log.updates.filter(u => u.tabela === 'pedidos_modelos').length, 2);
});
caso('marca Corrigir Arte pendente bloqueia promocao mesmo sem status ERP', async () => {
    const a = ambiente('', 'Em Alteração'); await a.recarregar();
    Object.assign(a.state.osItens[a.osId][0], { amostra_status: 'PRONTO', status_impressao: 'Corrigir Arte' });
    assert.equal(await a.contexto.promoverPedidoSeTodosProntos(a.osId), false);
    assert.equal(a.log.updates.length, 0);
});
caso('marca antiga de correcao na memoria nao substitui o recibo do banco', async () => {
    const a = ambiente('', 'Em Alteração');
    a.banco.pedidos_modelos[0].status_arte = 'REPROVADA_CLIENTE';
    await a.recarregar();
    a.state.osItens[a.osId][0].status_impressao = 'Corrigir Arte';
    assert.equal(await a.contexto.decisionAmostraItem(1002001, a.osId, 'PRONTO'), true);
    assert.equal(a.banco.pedidos_modelos[0].status_arte, 'AGUARDANDO_CLIENTE');
    assert.equal(a.state.osItens[a.osId][0].status_arte, 'AGUARDANDO_CLIENTE');
    assert(!a.log.avisos.some(a => a.texto.includes('impressão liberada')));
});
caso('arte inicial com modelo pronto e outro aprovado avanca normalmente', async () => {
    const a = ambiente('', 'Em Arte');
    a.banco.pedidos_modelos.push({ id: 1002002, id_int: a.numero, status_arte: 'AGUARDANDO_CLIENTE', status_impressao: 'Aguardando' });
    await a.recarregar();
    assert.equal(await a.contexto.decisionAmostraItem(1002002, a.osId, 'PRONTO'), true);
    assert.equal(a.banco.pedidos_artes[0].status, 'Enviar Arte');
    assert.equal(a.banco.pedidos_links_cliente[0].status_arte, 'Enviar Arte');
});
caso('reconciliacao recupera Enviar Arte na producao com modelos aprovados', async () => {
    const a = ambiente('EM PRODUCAO', 'Enviar Arte'); await a.recarregar();
    const r = await a.contexto.reconciliarStatusPersistidosDaListaArte();
    assert.equal(r.verificados, 0);
    assert.equal(a.banco.pedidos_artes[0].status, 'Enviar Arte');
    await a.contexto.sincronizarStatusConsolidadoPedidoArte(a.numero);
    assert.equal(a.banco.pedidos_artes[0].status, 'APROVADO');
});
caso('falha atomica preserva modelo e exige nova acao explicita', async () => {
    const a = ambiente('EM PRODUCAO', 'Enviar Arte'); await a.recarregar();
    await a.contexto.devolverArteParaAlteracao(1002001, a.osId);
    a.banco.pedidos_artes[0].status = 'Enviar Arte';
    a.falharConsolidado(true);
    assert.equal(await a.contexto.decisionAmostraItem(1002001, a.osId, 'PRONTO'), false);
    assert.equal(a.banco.pedidos_modelos[0].status_arte, 'REPROVADA_CLIENTE');
    assert.equal(a.banco.pedidos_modelos[0].status_impressao, 'Corrigir Arte');
    assert.equal(a.log.eventos.length, 0);
    const escritasModelo = a.log.updates.filter(u => u.tabela === 'pedidos_modelos').length;
    a.falharConsolidado(false);
    a.state.modelosGlobais = {}; // a recuperacao precisa reler os modelos persistidos
    await a.contexto.reconciliarStatusPersistidosDaListaArte();
    assert.equal(a.banco.pedidos_artes[0].status, 'Enviar Arte');
    assert.equal(await a.contexto.decisionAmostraItem(1002001, a.osId, 'PRONTO'), true);
    assert.equal(a.banco.pedidos_artes[0].status, 'APROVADO');
    assert.equal(a.log.updates.filter(u => u.tabela === 'pedidos_modelos').length, escritasModelo + 1);
});
caso('reconciliacao preserva correcao de dados', async () => {
    const a = ambiente('EM PRODUCAO', 'Enviar Arte');
    a.banco.pedidos_artes[0].entrega_dados = 'CORRIGIR'; await a.recarregar();
    await a.contexto.sincronizarStatusConsolidadoPedidoArte(a.numero);
    assert.equal(a.banco.pedidos_artes[0].status, 'Corrigir Dados');
});
caso('retorno explicito Em Arte e historico aprovado nao sao reconciliados', async () => {
    for (const status of ['Em Arte', 'APROVADO']) {
        const a = ambiente('EM PRODUCAO', status); await a.recarregar();
        assert.equal((await a.contexto.reconciliarStatusPersistidosDaListaArte()).verificados, 0);
        assert.equal(a.log.updates.length, 0);
    }
});

(async () => {
    let falhas = 0;
    for (const [nome, executar] of casos) {
        try { await executar(); }
        catch (e) { falhas++; console.error('FALHOU: ' + nome + '\n' + e.message); }
    }
    if (falhas) { console.error(falhas + '/' + casos.length + ' casos falharam'); process.exitCode = 1; }
    else console.log('OK: retorno producao/status -- ' + casos.length + ' casos');
})();
