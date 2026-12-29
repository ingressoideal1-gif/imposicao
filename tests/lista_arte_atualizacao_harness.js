// Relógio simulado e carregador real, com todas as integrações substituídas.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('node:assert/strict');
const fonte = fs.readFileSync(path.join(__dirname, '../frontend/script.js'), 'utf8');
function extrair(nome, codigo = fonte) {
    let inicio = codigo.indexOf(`function ${nome}(`);
    assert.ok(inicio >= 0, nome);
    if (codigo.slice(inicio - 6, inicio) === 'async ') inicio -= 6;
    return codigo.slice(inicio, codigo.indexOf('\n}', inicio) + 2);
}
function pendente() {
    let resolver;
    const promessa = new Promise(r => { resolver = r; });
    return { promessa, resolver };
}
function ambiente() {
    const intervalos = [];
    const lista = { classList: { contains: () => true }, offsetParent: {} };
    const chamadas = { fetch: 0, render: 0, erros: 0, produtos: 0, avisos: 0 };
    const ctx = {
        state: { ordens: [], osItens: {} }, supabaseClient: null, vibeClient: null,
        API_BASE_URL: 'http://teste.invalid',
        window: { location: { hostname: 'localhost' } },
        document: { hidden: false, getElementById: id => id === 'view-lista-arte' ? lista : null },
        console: { log() {}, warn() {}, error() {} },
        setTimeout, clearTimeout, AbortController, mostrarEstadoCargaLista() {},
        setInterval: (fn, ms) => { intervalos.push({ fn, ms }); },
        atualizarRelogiosDaLista() {}, ressincronizarStatusInterno() {},
        conferirNovosPedidosDoUsuario() { chamadas.avisos++; },
        carregarArtesGlobais: async () => {}, carregarLinksExistentes: async () => {},
        carregarTemposNoCard: async () => {}, loadUsuarios: async () => {},
        carregarModelosGlobais: async () => {}, carregarPagamentosGlobais: async () => {},
        garantirLinksDosPedidosNaListaArte: async () => ({ criados: 0, falhas: 0 }),
        sincronizarStatusOrdensDinamico: async () => {},
        nomePreferencialDaProposta: (proposta, fallback) => fallback,
        renderOrdens() { chamadas.render++; }, toast() { chamadas.erros++; },
        fetch: async () => {
            chamadas.fetch++;
            return { ok: true, json: async () => [{ id: 'local', numero: chamadas.fetch, cliente: 'Sintético' }] };
        },
    };
    vm.createContext(ctx);
    vm.runInContext([
        fonte.match(/let _cargaOrdensEmAndamento = null;/)[0],
        fonte.match(/let _relogioDaListaLigado = false;/)[0],
        ...['lerDadosLista', 'iniciarComplementoLista', 'completarDadosDaLista',
            'recorteDaCargaDeOrdens', 'loadOrdens', 'carregarOrdensDados', 'atualizarListaArteAutomaticamente',
            'ligarRelogioDaLista', 'atualizarCorrecoesDaProducao', 'statusExibidoNaProducao',
            'modeloEmCorrecaoDeArte', 'normalizarStatusImpressao', 'calcularStatusImpressaoPedido'].map(nome => extrair(nome)),
    ].join('\n'), ctx);
    ctx.ligarRelogioDaLista();
    ctx.ligarRelogioDaLista();
    assert.equal(intervalos.length, 3, 'não duplica os relógios ao redesenhar a lista');
    const timer = intervalos.find(i => i.fn.name === 'atualizarListaArteAutomaticamente');
    assert.equal(timer.ms, 60000);
    return { ctx, lista, chamadas, tick: timer.fn };
}

async function conferirRetornoDaProducao() {
    const prod = ambiente();
    const {ctx} = prod;
    ctx.STATUS_CORRIGIR_ARTE = 'Corrigir Arte';
    ctx.document.getElementById = id => id === 'view-lista-impressao' ? prod.lista : null;
    ctx.pedidoNaGrafica = () => true;
    ctx.state.ordens = [{numero:99}, {numero:100}];
    const corrigir = id => ({id, status_impressao:'Corrigir Arte'});
    const pronto = id => ({id, status_impressao:'Aguardando', status_arte:'APROVADA'});
    ctx.state.modelosGlobais = {99:[corrigir(1), corrigir(2)], 100:[pronto(3)]};
    const status = () => ctx.statusExibidoNaProducao(ctx.state.modelosGlobais[99]);
    const leitura = pendente();
    let consultas = 0;
    ctx.carregarModelosGlobais = async (exigir, numeros) => {
        assert.deepEqual([...numeros], [99]);
        consultas++;
        return leitura.promessa;
    };
    const primeiraLeitura = prod.tick();
    await prod.tick();
    assert.equal(consultas, 1);
    leitura.resolver({99:[pronto(1),corrigir(2)]});
    await primeiraLeitura;
    assert.equal(status(), 'Corrigir Arte');
    assert.equal(prod.chamadas.render, 1);
    ctx.carregarModelosGlobais = async () => ({99:[pronto(1)]});
    await prod.tick();
    assert.equal(status(), 'Corrigir Arte', 'resposta parcial preserva o aviso');
    ctx.carregarModelosGlobais = async () => { throw Error('offline'); };
    await prod.tick();
    assert.equal(status(), 'Corrigir Arte');
    ctx.carregarModelosGlobais = async () => ({99:[pronto(1),pronto(2)]});
    await prod.tick();
    assert.equal(status(), 'Aguardando');
    assert.equal(prod.chamadas.render, 2);
    assert.equal(ctx.statusExibidoNaProducao([{impressao:'Impresso'}]), 'Impresso');

    ctx.state.modelosGlobais[99] = [corrigir(1), pronto(2)];
    const atrasada = pendente();
    ctx.carregarModelosGlobais = () => atrasada.promessa;
    const emCurso = prod.tick();
    ctx.state.modelosGlobais[99][0].status_impressao_registrado_em = '2026-12-29T12:00:00Z';
    atrasada.resolver({99:[pronto(1),pronto(2)]});
    await emCurso;
    assert.equal(status(), 'Corrigir Arte', 'nova correção vence a resposta antiga');
}

async function conferirPedidoAberto() {
    const {ctx, lista, tick, chamadas} = ambiente();
    const pedido = fs.readFileSync(path.join(__dirname, '../frontend/pedido.js'), 'utf8');
    vm.runInContext(extrair('atualizarCorrecoesDoPedido', pedido) + '\n'
        + extrair('updatePedImprimirButtonsVisibility', pedido) + '\n' + extrair('rotuloStatusComHora'), ctx);
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../frontend/offline-estacao.js'), 'utf8'), ctx);
    const offline = ctx.window.PilotoOffline;
    ctx.state.modelosGlobais = {};
    const impresso = {id:1, _pedidoModeloId:1, status_impressao:'Impresso'};
    const item = {id:2, _pedidoModeloId:2, status_impressao:'Corrigir Arte', impressao:'Corrigir Arte',
        status_arte:'REPROVADA_CLIENTE', status_impressao_registrado_em:'2026-12-29T11:35:00Z',
        qtd:700, num_inicial:7, bloco:50, arte_url:'frente.pdf', verso_arte_url:'verso.pdf'};
    const novo = {...item, id_int:99, status_impressao:'Aguardando', status_arte:'APROVADA',
        status_impressao_registrado_em:'2026-12-29T11:36:00Z', qtd:800, bloco:100};
    const antigo = {...item, id_int:99};
    offline.registrarStatusConfirmado(antigo);
    const selecao = [{osId:'vibe_99', itemId:2}];
    const campo = {value:'123'};
    const botao = {style:{display:'none'}};
    const seletor = {value:'Corrigir Arte', options:['Aguardando','Impresso','Corrigir Arte'].map(value => ({value}))};
    seletor.selectedOptions = [seletor.options[2]];
    const elementos = {'view-pedido':lista, 'ped-btn-impose-print':botao,
        'ped-queue-row-2':{querySelector:() => seletor}};
    ctx.document = {getElementById:id => elementos[id], activeElement:campo};
    Object.assign(ctx.state, {pedidoAberto:{osId:'vibe_99'}, osItens:{vibe_99:[impresso,item]},
        activeOSItem:selecao[0], selectedOSItems:selecao});
    ctx.window._pedRefazerUltimoItem = 'vibe_99|2';
    ctx.resetRefazerControls = () => { campo.value = ''; };
    ctx.STATUS_CORRIGIR_ARTE = 'Corrigir Arte';
    ctx.findOSInState = () => ({numero:99});
    ctx.horaStatusImpressao = i => i.status_impressao_registrado_em;
    ctx.formatarDataHoraStatus = hora => hora.slice(11,16);
    let leituras = 0;
    let resultado = {error:new Error('offline')};
    ctx.supabaseClient = {from:() => ({select(){ return this; }, eq(k,n){ assert.equal(n,99); return this; },
        order(){ leituras++; return resultado; }})};
    await tick();
    resultado = {data:[novo]};
    await tick();
    resultado = {data:[impresso,{...novo,verso_arte_url:'outro.pdf'}]};
    await tick();
    assert.match(seletor.options[2].textContent, /reabra/);
    assert.equal(item.impressao,'Corrigir Arte');
    const atrasada = pendente();
    resultado = atrasada.promessa;
    const anterior = tick();
    await tick();
    assert.equal(leituras,4);
    ctx.state.pedidoAberto = {osId:'vibe_99'};
    resultado = {data:[novo,impresso]};
    atrasada.resolver(resultado);
    await anterior;
    assert.equal(item.status_impressao,'Corrigir Arte');
    await ctx.atualizarCorrecoesDoPedido();
    assert.equal(seletor.value,'Aguardando');
    assert.equal(seletor.options[0].textContent,'Aguardando (11:36)');
    assert.equal(botao.style.display,'flex');
    assert.equal(item.status_arte,'APROVADA');
    assert.equal(impresso.status_impressao,'Impresso');
    assert.deepEqual([item.qtd,item.num_inicial,item.bloco,campo.value],[700,7,50,'123']);
    assert.equal(ctx.state.selectedOSItems,selecao);
    await tick();
    assert.equal(leituras,5);
    assert.equal(chamadas.render,0);
    item.status_impressao = item.impressao = seletor.value = 'Corrigir Arte';
    item.status_impressao_registrado_em = '2026-12-29T11:37:00Z';
    await tick();
    assert.equal(seletor.value,'Corrigir Arte','resposta mais antiga não libera a fila');
    novo.status_impressao_registrado_em = '2026-12-29T11:38:00Z';
    ctx.window.isImposing = true;
    await tick();
    assert.equal(leituras,6);
    ctx.window.isImposing = false;
    await tick();
    assert.equal(seletor.value,'Aguardando');
    assert.equal(seletor.options[0].textContent,'Aguardando (11:38)');
    // Outra leitura da fila traz o recibo de correção antigo da estação.
    ctx.fetch = async () => ({ok:true,json:async () => ({confirmacoes:[
        {estado:'manual',dados:{pedido:'99',modelos:[2],confirmado:antigo}}
    ]})});
    ctx.supabaseClient = null;
    await offline.aplicarConfirmacoes('vibe_99');
    assert.equal(item.status_impressao,'Aguardando');
    item.status_impressao = 'Impresso';
    await offline.aplicarConfirmacoes('vibe_99');
    assert.equal(item.status_impressao,'Impresso');
    offline.registrarStatusConfirmado({...antigo,status_impressao_registrado_em:'2026-12-29T11:40:00Z'});
    assert.equal(offline.registrarRetornoDeArte(novo),false);
    offline.registrarStatusConfirmado({...antigo,status_impressao:'Impresso'});
    assert.equal(offline.registrarRetornoDeArte(novo),false);
    console.log('OK: retorno na fila aberta, reabertura, falhas, troca de PDF e preservação da edição.');
}

(async () => {
    await conferirPedidoAberto();
    await conferirRetornoDaProducao();
    const segundoPlano = ambiente();
    segundoPlano.ctx.document.hidden = true;
    await segundoPlano.tick();
    assert.equal(segundoPlano.chamadas.fetch, 1, 'consulta mesmo com a aba do navegador oculta');
    await segundoPlano.tick();
    assert.equal(segundoPlano.ctx.state.ordens[0].numero, 2, 'continua trazendo dados novos em segundo plano');

    const { ctx, lista, chamadas, tick } = ambiente();
    await tick();
    assert.equal(chamadas.fetch, 1);
    assert.equal(ctx.state.ordens[0].numero, 1);
    await tick();
    assert.equal(ctx.state.ordens[0].numero, 2, 'o segundo ciclo traz dados novos');
    assert.equal(chamadas.avisos, 2, 'cada carga concluída verifica os novos pedidos');
    lista.classList.contains = () => false;
    await tick();
    lista.classList.contains = () => true;
    lista.offsetParent = null;
    await tick();
    assert.equal(chamadas.fetch, 2, 'pausa ao sair da tela Lista de Arte');
    lista.offsetParent = {};
    ctx.document.hidden = true;

    const fim = pendente();
    const entrou = pendente();
    ctx.carregarModelosGlobais = () => { entrou.resolver(); return fim.promessa; };
    const manual = ctx.loadOrdens();
    assert.equal(ctx.loadOrdens(), manual, 'cliques simultâneos compartilham a consulta');
    await entrou.promessa;
    await tick();
    assert.equal(chamadas.fetch, 3, 'o relógio aguarda também os modelos complementares');
    fim.resolver();
    await manual;
    await tick();
    assert.equal(chamadas.fetch, 4, 'retoma após terminar a consulta');

    const fetchOk = ctx.fetch;
    ctx.fetch = async () => { throw new Error('falha simulada'); };
    const anteriores = ctx.state.ordens;
    await tick();
    assert.equal(chamadas.erros, 1);
    assert.equal(ctx.state.ordens, anteriores, 'falha de rede conserva a lista anterior');
    assert.equal(chamadas.avisos, 4, 'falha não gera aviso de pedido novo');
    ctx.fetch = fetchOk;
    await tick();
    assert.equal(chamadas.fetch, 5, 'falha não deixa a trava presa');
    assert.equal(chamadas.avisos, 5);

    // Caminho principal: pagamentos pendentes não prendem as próximas leituras.
    const vibe = ambiente();
    vibe.ctx.vibeClient = { from: () => ({ select: () => ({ order: async () => {
        vibe.chamadas.produtos++;
        return { data: [{ id: 1, id_int: 123 }] };
    } }) }) };
    vibe.ctx.loadOrdensFromVibecode = async () => {
        vibe.ctx.state.ordens = [{ id: 'vibe_123', numero: 123 }];
        return true;
    };
    const pagamento = pendente();
    const iniciouPagamento = pendente();
    let cargasPagamento = 0;
    vibe.ctx.carregarPagamentosGlobais = () => { cargasPagamento++; iniciouPagamento.resolver(); return pagamento.promessa; };
    const primeira = vibe.tick();
    await iniciouPagamento.promessa;
    await primeira;
    await vibe.tick();
    assert.equal(vibe.chamadas.produtos, 2, 'uma nova leitura não espera manutenção');
    assert.equal(cargasPagamento, 1, 'a manutenção pendente não é duplicada');
    pagamento.resolver();
    await vibe.tick();
    assert.equal(vibe.chamadas.produtos, 3);
    assert.equal(vibe.chamadas.fetch, 0, 'não cai no fallback quando o Vibecode responde');
    console.log('OK: atualização em 60 s inclusive com aba oculta, pausa fora da tela, dados novos, concorrência e recuperação de falha em segundo plano.');
})().catch(e => { console.error(e); process.exit(1); });
