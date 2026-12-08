const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const fonte = fs.readFileSync('frontend/script.js', 'utf8');
function extrair(nome) {
    const inicio = ['async function ', 'function '].map(prefixo =>
        fonte.indexOf('\n' + prefixo + nome + '(')).find(posicao => posicao >= 0);
    assert(inicio >= 0, nome);
    return fonte.slice(inicio, fonte.indexOf('\n}', inicio) + 2);
}
function ambiente(nuvem = true) {
    const avisos = [], pedidos = [];
    const c = { state: {modelosGlobais: {23063: [
        {id:1001859, amostra_num_id:'qr'}, {id:1001959, amostra_num_id:'qr'}
    ]}, numeracoes:[{id:'qr', elements:[{type:'QR_IDEAL'}]}]},
        console:{warn(){}}, SERVIDA_PELA_NUVEM:nuvem, API_BASE_URL:'', API_PAINEL:'https://nuvem.invalid/painel',
        porCorAtiva:false,
        document:{
            getElementById: id => id === 'view-producao-cor'
                ? {style:{}, classList:{contains:classe => classe === 'active' && c.porCorAtiva}} : null,
            querySelectorAll: seletor => {
                const todos = seletor === '#toast-container [data-aviso-qr-ideal]';
                assert(todos || seletor === '#toast-container [data-aviso-qr-ideal="por-cor"]');
                return avisos.filter(aviso => todos ? aviso.origem : aviso.origem === 'por-cor')
                    .map(aviso => ({remove:() => avisos.splice(avisos.indexOf(aviso),1)}));
            }
        },
        toast:(mensagem,tipo,origem) => avisos.push({mensagem,tipo,origem}),
        contratos:[{pedido:23063,modelo:1001859,versao:2},{pedido:23063,modelo:1001959,versao:2}],
        falhar:false, aguardar:null,
        fetch:async (url,opts) => {
            assert.equal(opts.cache,'no-store');
            pedidos.push(url);
            if (c.aguardar) await c.aguardar;
            // Reproduz Cloudflare: /api local inexiste no site.
            if (c.falhar || (nuvem && url.startsWith('/api/'))) return {ok:false,status:404,json:async()=>({detail:'rota ausente'})};
            return {ok:true,json:async()=>c.contratos};
        }
    };
    c.window=c;
    vm.createContext(c);
    vm.runInContext(fs.readFileSync('frontend/qr-ideal-colunas.js','utf8'),c);
    const funcoes = ['api', 'apiSemConfirmacao', 'producaoPorCorAtiva', 'limparAvisosQrIdealPorCor',
        'apurarAvisosQrIdealDoPedido', 'emitirAvisosQrIdeal', 'conferirColunasQrIdealDosPedidos',
        'conferirQrIdealDoModeloPorCor'];
    vm.runInContext(funcoes.map(extrair).join('\n'),c);
    return {c,avisos,pedidos};
}
(async()=>{
    let checks=0; const ok=(v,m)=>{checks++;assert(v,m);};
    for(const nuvem of [true,false]){
        const a=ambiente(nuvem);
        await a.c.conferirColunasQrIdealDosPedidos();
        ok(a.avisos.length===0, 'QR12 reservado nao recebe colisao legada, nuvem='+nuvem);
        ok(a.pedidos.length===1 && a.pedidos[0]===(nuvem?'https://nuvem.invalid/painel':'')+'/api/qr-ideal/contratos?pedido=23063','consulta usa origem correta');
        a.c.contratos[0].versao=1;
        await a.c.conferirColunasQrIdealDosPedidos();
        ok(a.avisos.length===0,'um legado e um QR12 independente nao colidem');
        a.c.contratos[1].versao=1;
        await a.c.conferirColunasQrIdealDosPedidos();
        ok(a.avisos.length===1 && a.avisos[0].tipo==='error','colisao legada confirmada permanece erro');
        ok(/1001859 e 1001959/.test(a.avisos[0].mensagem),'erro identifica modelos');
        a.avisos.length=0; a.c.falhar=true;
        await a.c.conferirColunasQrIdealDosPedidos();
        ok(a.avisos.length===1 && a.avisos[0].tipo==='warning' && !/gerariam ingressos/.test(a.avisos[0].mensagem),'falha de consulta e inconclusiva, nao colisao confirmada');
        a.c.falhar=false;
        for(const dados of [[],[{pedido:23063,modelo:1001859,versao:2}]]) {
            a.avisos.length=0; a.c.contratos=dados;
            await a.c.conferirColunasQrIdealDosPedidos();
            ok(a.avisos.length===0,'nova reserva QR12 pendente nao e colisao nem falha de consulta');
        }
        for(const dados of [{},[{pedido:23063,modelo:1001859,versao:1}],
            [{pedido:23063,modelo:99999,versao:1}],
            [{pedido:23063,modelo:1001859,versao:2},{pedido:23063,modelo:1001959,versao:9}],
            [{pedido:23063,modelo:1001859,versao:2},{pedido:23063,modelo:1001859,versao:2}],
            [{pedido:1,modelo:1001859,versao:2},{pedido:1,modelo:1001959,versao:2}]]){
            a.avisos.length=0; a.c.contratos=dados;
            await a.c.conferirColunasQrIdealDosPedidos();
            ok(a.avisos.length===1 && a.avisos[0].tipo==='warning','falha de dados ou pedido legado incompleto preserva aviso');
        }
        a.avisos.length=0; a.c.state.numeracoes[0].elements=[{type:'QR'}]; const consultas=a.pedidos.length;
        await a.c.conferirColunasQrIdealDosPedidos();
        ok(a.avisos.length===0 && a.pedidos.length===consultas,'QR comum nao consulta contrato Ideal');
    }
    const pedido=ambiente();
    pedido.c.state.modelosGlobais={24787:[
        {id:1006392,amostra_num_id:'qr'}, {id:1007392,amostra_num_id:'qr'}
    ]};
    pedido.c.contratos=[];
    await pedido.c.conferirColunasQrIdealDosPedidos();
    ok(pedido.avisos.length===0,'regressao 24787: mesmos sufixos sem contratos nao alertam colisao');
    ok(pedido.pedidos.length===1 && pedido.pedidos[0].endsWith('pedido=24787'),'confere somente metadados do pedido');
    const a=ambiente(); let terminar;
    a.c.aguardar=new Promise(r=>{terminar=r;}); a.c.falhar=true;
    const antiga=a.c.conferirColunasQrIdealDosPedidos();
    a.c.state.modelosGlobais={};
    await a.c.conferirColunasQrIdealDosPedidos(); terminar(); await antiga;
    ok(a.avisos.length===0,'resultado atrasado nao reapresenta aviso de uma conferencia antiga');
    const porCor = ambiente();
    porCor.c.porCorAtiva = true;
    porCor.c.falhar = true;
    await porCor.c.conferirColunasQrIdealDosPedidos();
    ok(porCor.pedidos.length===0 && porCor.avisos.length===0, 'Produção por Cor não dispara conferência global');

    const modelosDaSelecao = [
        ...porCor.c.state.modelosGlobais[23063],
        {id:1001858, amostra_num_id:'qr'},
        {id:1001958, amostra_num_id:'qr'},
        {id:1001849, amostra_num_id:'qr'}
    ];
    let selecaoAtual = true;
    const conferirSelecionado = modelo => porCor.c.conferirQrIdealDoModeloPorCor({
        pedido:23063, modelo, modelos:modelosDaSelecao, numeracoes:porCor.c.state.numeracoes,
        aindaAtual:() => selecaoAtual
    });
    await conferirSelecionado(1001849);
    ok(porCor.pedidos.length===0 && porCor.avisos.length===0, 'pares de outros modelos não iniciam leitura do selecionado');

    await conferirSelecionado(1001859);
    ok(porCor.pedidos.length===1 && porCor.avisos.length===1
        && porCor.avisos[0].origem==='por-cor' && porCor.avisos[0].tipo==='warning'
        && porCor.avisos[0].mensagem.includes('1001859 e 1001959')
        && !porCor.avisos[0].mensagem.includes('1001858'), 'falha de consulta mantém só o aviso do par selecionado');

    porCor.avisos.length=0;
    porCor.c.falhar=false;
    porCor.c.contratos=[];
    await conferirSelecionado(1001859);
    ok(porCor.avisos.length===0, 'Produção por Cor não avisa quando a reserva QR12 está pendente');

    porCor.c.contratos=[
        {pedido:23063,modelo:1001859,versao:2},
        {pedido:23063,modelo:1001959,versao:1},
        {pedido:23063,modelo:1002059,versao:1}
    ];
    modelosDaSelecao.push({id:1002059,amostra_num_id:'qr'});
    await conferirSelecionado(1001859);
    ok(porCor.avisos.length===0, 'modelo QR12 não recebe erro de colisão entre outros dois legados');
    const outroLegado = porCor.c.contratos.pop();
    await conferirSelecionado(1001859);
    ok(porCor.avisos.length===0, 'modelo QR12 confirmado independe de contrato ausente de outro modelo');
    await conferirSelecionado(1002059);
    ok(porCor.avisos.length===1 && porCor.avisos[0].tipo==='warning'
        && porCor.avisos[0].mensagem.includes('confirmar os contratos'),
        'modelo ainda sem contrato permanece inconclusivo no pedido legado');
    porCor.avisos.length=0;
    porCor.c.contratos.push(outroLegado);
    await conferirSelecionado(1001959);
    ok(porCor.avisos.length===1 && porCor.avisos[0].tipo==='error'
        && porCor.avisos[0].mensagem.includes('1001959 e 1002059')
        && !porCor.avisos[0].mensagem.includes('1001859'), 'par legado do modelo aberto mantém o alerta real');

    porCor.avisos.length=0;
    modelosDaSelecao.push({id:1002049,amostra_num_id:'desconhecida'});
    const consultasAntesDoCatalogo = porCor.pedidos.length;
    await conferirSelecionado(1001849);
    ok(porCor.pedidos.length===consultasAntesDoCatalogo && porCor.avisos.length===1
        && porCor.avisos[0].mensagem.includes('verificar a numeração')
        && porCor.avisos[0].mensagem.includes('1001849 e 1002049'), 'falha no catálogo do par ativo continua visível');

    porCor.avisos.length=0;
    porCor.c.falhar=true;
    porCor.c.aguardar=new Promise(r=>{terminar=r;});
    const respostaDaSelecaoAntiga=conferirSelecionado(1001859);
    selecaoAtual=false;
    terminar();
    await respostaDaSelecaoAntiga;
    ok(porCor.avisos.length===0, 'resposta atrasada da seleção anterior não mostra aviso');

    porCor.c.porCorAtiva=false;
    selecaoAtual=true;
    const consultasForaDaTela=porCor.pedidos.length;
    await conferirSelecionado(1001859);
    ok(porCor.pedidos.length===consultasForaDaTela && porCor.avisos.length===0, 'auditoria de modelo só existe em Produção por Cor');

    const entrando = ambiente();
    entrando.c.falhar=true;
    await entrando.c.conferirColunasQrIdealDosPedidos();
    ok(entrando.avisos.length===1 && entrando.avisos[0].origem==='global', 'aviso global da conferência pode ser removido');
    entrando.c.toast('Outro aviso','warning');
    entrando.c.aguardar=new Promise(r=>{terminar=r;});
    const respostaDoGlobal=entrando.c.conferirColunasQrIdealDosPedidos();
    entrando.c.porCorAtiva=true;
    entrando.c.limparAvisosQrIdealPorCor();
    ok(entrando.avisos.length===1 && entrando.avisos[0].mensagem==='Outro aviso', 'entrada remove QR Ideal sem remover outros avisos');
    entrando.c.porCorAtiva=false;
    terminar();
    await respostaDoGlobal;
    ok(entrando.avisos.length===1, 'auditoria global antiga continua inválida ao sair antes da resposta');
    const foraDaTela = ambiente();
    foraDaTela.c.falhar=true;
    foraDaTela.c.aguardar=new Promise(r=>{terminar=r;});
    foraDaTela.c.toast('Aviso da seleção anterior','warning','por-cor');
    const respostaDaNovaTela=foraDaTela.c.conferirColunasQrIdealDosPedidos();
    foraDaTela.c.limparAvisosQrIdealPorCor();
    terminar();
    await respostaDaNovaTela;
    ok(foraDaTela.avisos.length===1 && foraDaTela.avisos[0].origem==='global',
        'saída limpa o aviso do modelo sem cancelar a conferência da próxima tela');
    console.log(JSON.stringify({checks,servicosExternos:false}));
})().catch(e=>{console.error(e);process.exitCode=1;});
