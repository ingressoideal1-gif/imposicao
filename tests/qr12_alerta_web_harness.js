const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const fonte = fs.readFileSync('frontend/script.js', 'utf8');
function extrair(nome) {
    const entrada = new RegExp(`\\n(?:async )?function ${nome}\\(`).exec(fonte);
    assert(entrada, nome);
    const inicio = entrada.index;
    return fonte.slice(inicio, fonte.indexOf('\n}', inicio) + 2);
}
function ambiente(nuvem = true) {
    const avisos = [], pedidos = [];
    const c = { state: {modelosGlobais: {23063: [
        {id:1001859, amostra_num_id:'qr'}, {id:1001959, amostra_num_id:'qr'}
    ]}, numeracoes:[{id:'qr', elements:[{type:'QR_IDEAL'}]}]},
        console:{warn(){}}, SERVIDA_PELA_NUVEM:nuvem, API_BASE_URL:'', API_PAINEL:'https://nuvem.invalid/painel',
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
    vm.runInContext(['api','apiSemConfirmacao','producaoPorCorAtiva','limparAvisosQrIdealPorCor',
        'apurarAvisosQrIdealDoPedido','emitirAvisosQrIdeal','conferirColunasQrIdealDosPedidos',
        'conferirQrIdealDoModeloPorCor'].map(extrair).join('\n'),c);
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
        for(const dados of [[],[{pedido:23063,modelo:1001859,versao:2}]]){
            a.avisos.length=0; a.c.contratos=dados;
            await a.c.conferirColunasQrIdealDosPedidos();
            ok(a.avisos.length===0,'reserva QR12 pendente não gera aviso de contratos');
        }
        for(const dados of [{},[{pedido:23063,modelo:1001859,versao:1}],
            [{pedido:23063,modelo:1001859,versao:2},{pedido:23063,modelo:1001959,versao:9}],
            [{pedido:23063,modelo:1001859,versao:2},{pedido:23063,modelo:1001859,versao:2}],
            [{pedido:1,modelo:1001859,versao:2},{pedido:1,modelo:1001959,versao:2}]]){
            a.avisos.length=0; a.c.contratos=dados;
            await a.c.conferirColunasQrIdealDosPedidos();
            ok(a.avisos.length===1 && a.avisos[0].tipo==='warning','resposta incompleta/invalida nao libera conferencia');
        }
        a.avisos.length=0; a.c.state.numeracoes[0].elements=[{type:'QR'}]; const consultas=a.pedidos.length;
        await a.c.conferirColunasQrIdealDosPedidos();
        ok(a.avisos.length===0 && a.pedidos.length===consultas,'QR comum nao consulta contrato Ideal');
    }
    for (const nuvem of [true, false]) {
        const local = ambiente(nuvem);
        let montagem = true;
        local.c.document = {getElementById: id => id === 'view-montagem'
            ? {classList:{contains: nome => nome === 'active' && montagem}} : null};
        local.c.state.numeracoes = [];
        await local.c.conferirColunasQrIdealDosPedidos();
        ok(local.avisos.length === 0, 'Montagem não avisa sobre catálogo global incompleto');
        montagem = false;
        await local.c.conferirColunasQrIdealDosPedidos();
        ok(local.avisos.length === 1 && /verificar a numeração/.test(local.avisos[0].mensagem),
            'aviso de catálogo permanece nas outras telas');
        local.avisos.length = 0; montagem = true;
        local.c.state.numeracoes = [{id:'qr',elements:[{type:'QR_IDEAL'}]}];
        local.c.contratos.forEach(c => c.versao = 1);
        await local.c.conferirColunasQrIdealDosPedidos();
        ok(local.avisos.length === 1 && local.avisos[0].tipo === 'error',
            'Montagem mantém colisão legada confirmada');
        local.avisos.length = 0; local.c.falhar = true;
        await local.c.conferirColunasQrIdealDosPedidos();
        ok(local.avisos.length === 1 && /confirmar os contratos/.test(local.avisos[0].mensagem),
            'Montagem mantém aviso de contrato não confirmado');
    }
    const a=ambiente(); let terminar;
    a.c.aguardar=new Promise(r=>{terminar=r;}); a.c.falhar=true;
    const antiga=a.c.conferirColunasQrIdealDosPedidos();
    a.c.state.modelosGlobais={};
    await a.c.conferirColunasQrIdealDosPedidos(); terminar(); await antiga;
    ok(a.avisos.length===0,'resultado atrasado nao reapresenta aviso de uma conferencia antiga');

    const porCor=ambiente(false);
    let visivel=false;
    const removidos=[];
    porCor.c.document={
        getElementById: id => id === 'view-producao-cor'
            ? {style:{display:visivel ? 'block' : 'none'},classList:{contains:()=>false}} : null,
        querySelectorAll: seletor => (seletor.includes('="por-cor"') ? ['por-cor'] : ['global','por-cor'])
            .map(origem=>({remove:()=>removidos.push(origem)})),
    };
    porCor.c.falhar=true;
    porCor.c.aguardar=new Promise(r=>{terminar=r;});
    const antesDeEntrar=porCor.c.conferirColunasQrIdealDosPedidos();
    visivel=true;
    porCor.c.limparAvisosQrIdealPorCor();
    terminar(); await antesDeEntrar;
    ok(removidos.join(',')==='global,por-cor' && porCor.avisos.length===0,'entrada limpa aviso anterior e invalida consulta em andamento');
    await porCor.c.conferirColunasQrIdealDosPedidos();
    ok(porCor.pedidos.length===1,'Produção por Cor ativa não consulta a lista global');
    visivel=false; removidos.length=0;
    porCor.c.aguardar=new Promise(r=>{terminar=r;});
    const deOutraTela=porCor.c.conferirColunasQrIdealDosPedidos();
    porCor.c.limparAvisosQrIdealPorCor();
    terminar(); await deOutraTela;
    ok(removidos.join(',')==='por-cor' && porCor.avisos.length===1 && porCor.avisos[0].origem==='global',
        'limpeza após sair preserva conferência global de outra tela');
    porCor.avisos.length=0;
    porCor.c.aguardar=new Promise(r=>{terminar=r;});
    const antesDeExibir=porCor.c.conferirColunasQrIdealDosPedidos();
    visivel=true;
    terminar(); await antesDeExibir;
    ok(porCor.avisos.length===0,'retorno da consulta global revalida a tela visível');

    const pedido=23063;
    const modelo=1001859;
    const modelos=[...porCor.c.state.modelosGlobais[pedido],
        {id:1001860,amostra_num_id:'qr'},{id:1001960,amostra_num_id:'qr'}];
    const numeracoes=porCor.c.state.numeracoes;
    let selecionado=true;
    const conferir=()=>porCor.c.conferirQrIdealDoModeloPorCor({pedido,modelo,modelos,numeracoes,aindaAtual:()=>selecionado});
    await conferir();
    ok(porCor.avisos.length===1 && porCor.avisos[0].origem==='por-cor'
        && /1001859 e 1001959/.test(porCor.avisos[0].mensagem)
        && !/1001860|1001960/.test(porCor.avisos[0].mensagem),'falha aponta só a conferência do modelo aberto');
    porCor.avisos.length=0; porCor.c.falhar=false;
    porCor.c.contratos=modelos.map(m=>({pedido,modelo:m.id,versao:1}));
    await conferir();
    ok(porCor.avisos.length===1 && porCor.avisos[0].tipo==='error' && /1001859 e 1001959/.test(porCor.avisos[0].mensagem)
        && !/1001860|1001960/.test(porCor.avisos[0].mensagem),'colisão legada do modelo aberto permanece; a coluna vizinha fica fora');
    porCor.avisos.length=0;
    porCor.c.contratos=[{pedido,modelo,versao:2},{pedido,modelo:1001860,versao:1}];
    await conferir();
    ok(porCor.avisos.length===0,'QR12 do modelo aberto não herda ausência de outro contrato');
    porCor.c.contratos=modelos.map(m=>({pedido,modelo:m.id,versao:1}));
    porCor.c.aguardar=new Promise(r=>{terminar=r;});
    const antesDeTrocar=conferir(); selecionado=false; terminar(); await antesDeTrocar;
    ok(porCor.avisos.length===0,'troca de modelo invalida resposta pendente');
    console.log(JSON.stringify({checks,servicosExternos:false}));
})().catch(e=>{console.error(e);process.exitCode=1;});
