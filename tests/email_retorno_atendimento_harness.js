// Sem rede: exercita a persistência e a retomada após o aceite do e-mail.
const fs = require('fs');
const vm = require('vm');
const assert = require('node:assert/strict');
const source = fs.readFileSync('frontend/script.js', 'utf8');
function extrair(nome) {
    const inicio = source.indexOf('async function ' + nome + '(');
    assert.ok(inicio >= 0, nome);
    return source.slice(inicio, source.indexOf('\n}', inicio) + 2);
}
function ambiente(id = 'vibe_11') {
    const writes = [], envios = [], popups = [], avisos = [];
    const state = {ordens:[{id,numero:11,status:'Em Arte'}],osItens:{[id]:[]},
        todasArtes:[{id:'arte-11',id_int:11,status:'Em Arte',entrega_dados:'APROVADO'}],
        linksClienteData:{[id]:{status_arte:'Em Arte',cliente_abriu_em:'anterior'}},amostrasOSAtivo:id};
    const ctx = vm.createContext({state,window:{},writes,envios,popups,avisos,
        semConfirmacao:false,recusarEmail:false,semLink:false,fechamentos:0,
        pedidoCancelado:()=>false,pedidoSaiuDaArte:os=>os.status==='APROVADO',
        modeloEmCorrecaoDeArte:()=>false,modeloEstaAprovado:()=>false,
        garantirLinhaDePedidoArte:async()=>true,gravarStatusOverride:()=>{},
        clearAmostrasOS:()=>{ctx.fechamentos++;state.amostrasOSAtivo=null;},showView:()=>{},
        toast:msg=>avisos.push(msg),mostrarSucessoEnvioEmail:(to,origem,callback)=>popups.push({callback}),
        requisitarEmail:async(acao,dados)=>{envios.push(dados);if(ctx.recusarEmail)throw Error('SMTP recusou');},
        buscarLinkClienteAtivo:async os_id=>{
            if(ctx.semConfirmacao)throw Error('Leitura indisponível');
            return ctx.semLink ? null : {os_id,arte_enviada_em:'recibo',cliente_abriu_em:state.linksClienteData[id].cliente_abriu_em};
        },
        memorizarLinkCliente:(osId,n,link)=>{state.linksClienteData[osId]=link;},
        classificarPedidoNaArte:()=>({statusCalculado:'Em Aprovação'}),
        supabaseClient:{from:tabela=>{writes.push(tabela);throw Error('Escrita indevida');}}
    });
    vm.runInContext('let emailUltimoEnvioAceito = null;\n'+[
        'atualizarPedidoArteConfirmado','concluirEnvioLinkParaAtendimento','enviarMensagemEmailCliente'
    ].map(extrair).join('\n'),ctx);
    return ctx;
}
(async()=>{
    for(const modo of ['link','artes_corpo']) {
        const c=ambiente();
        await c.enviarMensagemEmailCliente({os_id:'vibe_11',modo,to:'cliente@example.com'});
        assert.equal(c.state.ordens[0].status,'Em Arte');
        assert.equal(c.state.todasArtes[0].status,'Em Arte');
        assert.equal(c.state.todasArtes[0].entrega_dados,'APROVADO');
        assert.equal(c.state.linksClienteData.vibe_11.cliente_abriu_em,'anterior');
        assert.equal(c.state.linksClienteData.vibe_11.arte_enviada_em,modo==='link'?'recibo':undefined);
        assert.equal(c.fechamentos,1);
        assert.equal(c.writes.length,0);
    }
    const falha=ambiente();falha.recusarEmail=true;
    await assert.rejects(()=>falha.enviarMensagemEmailCliente({os_id:'vibe_11'}),/SMTP/);
    assert.equal(falha.writes.length,0);
    const retry=ambiente();retry.semConfirmacao=true;
    await retry.enviarMensagemEmailCliente({os_id:'vibe_11'});
    assert.equal(retry.state.ordens[0].status,'Em Arte');
    assert.equal(retry.fechamentos,0);
    assert.match(retry.avisos[0],/já foi enviado/);
    retry.semConfirmacao=false;
    await retry.popups[0].callback();
    assert.equal(retry.envios.length,1);
    assert.equal(retry.state.ordens[0].status_calculado,'Em Aprovação');
    const outro=ambiente();outro.state.amostrasOSAtivo='vibe_99';
    await outro.enviarMensagemEmailCliente({os_id:'vibe_11'});
    assert.equal(outro.state.amostrasOSAtivo,'vibe_99');
    const local=ambiente('os-local');local.semLink=true;
    await local.enviarMensagemEmailCliente({os_id:'os-local',modo:'artes_corpo'});
    assert.equal(local.writes.length,0);
    assert.equal(local.fechamentos,1);
    const aprovado=ambiente();aprovado.state.ordens[0].status='APROVADO';
    await aprovado.enviarMensagemEmailCliente({os_id:'vibe_11'});
    assert.equal(aprovado.writes.length,0);
    const whatsapp=ambiente();
    whatsapp.state.linksClienteData.vibe_11.cliente_abriu_em='2026-11-06T12:00:00Z';
    await whatsapp.concluirEnvioLinkParaAtendimento('vibe_11',true);
    assert.equal(whatsapp.state.linksClienteData.vibe_11.cliente_abriu_em,'2026-11-06T12:00:00Z');
    assert.equal(whatsapp.writes.length,0);
    console.log('OK: preserva abertura e modelos, distingue link e corpo, retoma sem reenvio, OS local e troca de pedido');
})().catch(e=>{console.error(e);process.exitCode=1;});
