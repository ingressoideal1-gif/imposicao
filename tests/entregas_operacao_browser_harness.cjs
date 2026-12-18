// Fixture local. Nenhum carregamento externo ou acesso ao ERP.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
// Mesmas funções de leitura em lote e composição usadas em Produção.
function funcoesERP(js) {
    return ['lerDadosLista','lerLotesDaLista','comporPrazoDoERP'].map(nome=>{
        const i=js.search(new RegExp('\\n(?:async )?function '+nome+'\\('));
        assert.ok(i>=0,nome);
        return js.slice(i,js.indexOf('\n}',i)+2);
    }).join('\n');
}
const fonte = nome => fs.readFileSync(path.join(__dirname,'../frontend',nome),'utf8');
(async () => {
    const browser = await puppeteer.launch({headless:true});
    try {
        const p = await browser.newPage(), erros = [];
        p.on('pageerror',e => erros.push(e.message));
        p.setDefaultTimeout(5000);
        await p.setRequestInterception(true);
        p.on('request',r => r.abort());
        await p.setViewport({width:1366,height:768});
        const html = fonte('index.html').match(/<section id="view-entregas"[\s\S]*?<\/section>/)[0];
        await p.setContent('<button hidden id="nav-entregas"></button><main class="main-content">'+html+'</main>');
        await p.addStyleTag({content:fonte('style.css').replace(/^@import.*$/gm,'')});
        await p.evaluate(() => {
            window.showView = id => document.getElementById(id).classList.add('active');
            Object.defineProperty(window,'crypto',{value:{randomUUID:()=> 'nova-rota'}});
            window.setInterval=(fn,ms)=>{if(ms===60000)window.tick=fn;};
            window.perm = {consultar:true,editar:true};
            window.calls = []; window.pins = []; window.lines = [];
            const motorista = ['Lucas','Bia'];
            const item = (n,numero,cliente,driver,modalidade='motoboy') => ({
                chave:'p'+n,pedido:numero,cliente,empresa:'A',modalidade,status_erp:'EXPEDICAO',
                entregador_id:driver,entregador:motorista[driver-1],rota_id:driver?'r'+driver:null,
                endereco:'Rua Teste, '+n,endereco_completo:true
            });
            const av = {avulsa:true,tipo:'coleta',solicitante_login:'arte.demo',agendada_em:'2030-01-18T17:45:00Z'};
            window.itens=[
                {...item(1,'AV-12','Loja Teste'),...av},item(2,8107,'Espaço Aurora'),item(3,8108,'Festival Sul',null,'aereo'),
                {...item(4,8110,'Galeria do Lago'),endereco_completo:false,endereco:''},
                {...item(5,8111,'Teatro da Praça'),status_erp:'EM PRODUCAO'},
                item(90,8101,'Casa de Cultura',1),item(15,8102,'Grupo',1,'veppo'),
                {...item(16,8103,'Teatro',1,'veppo'),endereco:'Rua Teste, 15'},
                {...item(42,'AV-13','Fornecedor',1),...av},
                {...item(50,8106,'Teatro das Flores',2),status_erp:'EM TRANSITO',prevista_em:'2030-01-18T18:00:00Z'}
            ];
            window.rotas = [1,2].map(usuario=>({usuario,id:'r'+usuario,iniciada_em:usuario===2?'2030-01-18T16:00:00Z':null,
                paradas:itens.filter(p=>p.entregador_id===usuario).map(({chave,pedido,entregador,modalidade,endereco,prevista_em,avulsa})=>({
                    chave,pedido,entregador,modalidade,endereco,prevista_em,avulsa,entregue:false
                }))}));
            window.consultasERP=[];
            window.vibeClient = {
                from:tabela=>({select:colunas=>({in:async(campo,ids)=>{
                    consultasERP.push({tabela,colunas,campo,ids});
                    return window.lerERP ? window.lerERP(tabela,ids) : {data:[]};
                }})}),
                auth:{getSession:async()=>({data:{session:{}}})},
                rpc:async(n,a)=>{
                    calls.push([n,a]);
                    if (n==='ve_posicao')return {data:a.p_acao==='solicitar'?{pedido:'g1'}:
                        {estado:'ok',lat:1,lng:2,precisao:10,hora:new Date().toISOString(),expira:new Date(Date.now()+60000).toISOString()}};
                    if (n==='ve_devolver_fila')return {data:{confirmada:true,devolvida:true,numero:2}};
                    if (n==='ve_resumo_dia')return {data:{tentativas:4,concluidas:8}};
                    if (n==='ve_buscar_referencia')return {data:[{pedido:a.p_busca,status_erp:'CANCELADO',cliente:'Anterior'}]};
                    if (n==='ve_acompanhar_modalidades_agendadas' && window.falhaAgenda)return {error:{}};
                    if (n==='ve_entregas_permissoes') return {data:perm};
                    if (n==='ve_admin_contexto') return {data:{editar:perm.editar,entregadores:[1,2].map(usuario=>({usuario:String(usuario),ativo:true,nome:motorista[usuario-1],empresas:['A']}))}};
                    if (n==='ve_admin_rotas') {
                        const copia = structuredClone(rotas);
                        if (window.conflitoUnico) { copia[0].id='antiga'; window.conflitoUnico=false; }
                        return {data:copia};
                    }
                    if (n==='ve_admin_mapa_modalidades') return {data:itens.map(({agendada_em,tipo,solicitante_login,...p})=>p)};
                    if (n==='ve_admin_mapa_config') return {data:{}};
                    if (n==='ve_admin_pedidos_rota_modalidades') return {data:[]};
                    if (n==='ve_acompanhar_modalidades_agendadas') return {data:structuredClone(itens)};
                    if (n==='ve_admin_atribuir_rota' && window.confirmarAtribuicao) {
                        const item=itens.find(x=>x.chave===a.p_proposta);
                        Object.assign(item,{entregador_id:a.p_usuario,entregador:'Lucas',rota_id:'r1'});
                        rotas.push({id:'r1',usuario:a.p_usuario,paradas:[{...item,entregue:false}]});
                        return {data:{confirmado:true,id:'r1',usuario:a.p_usuario}};
                    }
                    if (n==='ve_admin_atribuir_rota') return {error:{message:'Conflito de atribuição'}};
                    if (n==='ve_admin_salvar_rota') return {error:{message:'Rota alterada'}};
                    throw Error('RPC inesperada '+n);
                },
                functions:{invoke:async(n,{body})=>{
                    calls.push([n,body]);
                    if(body.acao==='otimizar')return {data:{confirmado:true,
                        atual:{ordem:['p90','p15','p16','p42'],segundos:3600,atrasados:1},
                        melhor:{ordem:['p15','p16','p42','p90'],segundos:3200,atrasados:0,
                            previsoes:Object.fromEntries(itens.map(p=>[p.chave,'2030-01-18T17:00:00Z']))}}};
                    return {data:{confirmado:true,previsoes:Object.fromEntries(itens.map(p=>[p.chave,'2030-01-18T18:00:00Z']))}};
                }}
            };
            class Bounds { extend(){} isEmpty(){return false;} }
            class MapMock {
                addListener(_,fn){window.cliquePonto=fn;return {remove(){window.cliquePonto=null;}};}
                panTo(pos){window.centro=pos;} constructor(el){el.textContent='Mapa simulado';} fitBounds(){}}
            class Marker {constructor(o){Object.assign(this,o);pins.push(this);} addListener(_,fn){this.click=fn;}}
            class Line {constructor(o){Object.assign(this,o);lines.push(this);} setMap(m){this.map=m;}}
            window.geo={ativas:0,max:0,buscas:[]};
            class Geocoder {async geocode({address}){
                geo.buscas.push(address);
                geo.max=Math.max(geo.max,++geo.ativas);
                await Promise.resolve();
                geo.ativas--;
                if(address==='Impreciso') return {results:[]};
                const x=address.startsWith('Rua Teste')?Number(address.split(', ')[1]):0;
                return {results:[{geometry:{location_type:'ROOFTOP',location:{toJSON:()=>({lat:-30-x/1000,lng:-51})}}}]};}}
            class Info {close(){}}
            const Route={computeRoutes:async r=>{window.trajeto=r;return {routes:[{path:[r.origin,r.destination]}]};}};
            window.google={maps:{LatLngBounds:Bounds,importLibrary:async()=>({Map:MapMock,AdvancedMarkerElement:Marker,Polyline:Line,Geocoder,InfoWindow:Info,Route})}};
        });
        for (const nome of ['entregas-mapa.js','entregas-avulsas.js']) await p.addScriptTag({content:fonte(nome)});
        const js=fonte('script.js');
        await p.addScriptTag({content:funcoesERP(js)+'\n'+js.slice(js.indexOf('// INICIO PAINEL ENTREGAS'),js.indexOf('// FIM GESTAO ENTREGAS'))});
        await p.evaluate(async()=>{await EntregasAcesso.atualizar();showView('view-entregas');});
        const texto = sel=>p.$eval(sel,e=>e.textContent);
        const contar = sel=>p.$$eval(sel,els=>els.length);
        const clicar = sel=>p.click(sel);
        const esperar = sel=>p.waitForSelector(sel,{visible:true});
        await esperar('.ve-parada');
        await p.waitForFunction(()=>lines.length===2);
        assert.equal(await p.evaluate(()=>geo.max),3,'Localização paralela limitada a três endereços');
        assert.equal(await p.evaluate(()=>geo.buscas.filter(a=>a==='Rua Teste, 15').length),1);
        assert.deepEqual(erros,[]);
        assert.equal(await contar('.ve-item'),2);
        assert.match(await texto('#ve-indicadores'),/9Pendentes.*1Em rota.*8Concluídas hoje.*4Tentativas hoje/);
        await p.select('#ve-periodo','futuro');
        assert.equal(await contar('.ve-item'),1);
        await p.select('#ve-periodo','todos');
        assert.equal(await contar('.ve-item'),3);
        assert.match(await texto('#ve-grupos'),/Prontos3Produção1Conferir1/);
        assert.match(await texto('.ve-av'),/AV-12.*Coleta.*arte.demo.*14:45/);
        assert.equal(await contar('.ve-parada'),3);
        assert.match(await texto('.ve-parada:nth-child(2)'),/8102.*8103/);
        assert.deepEqual(await p.evaluate(()=>lines.map(l=>!!l.map)),[true,false]);
        const rotulo = pedido => p.evaluate(id=>{
            const m = pins.findLast(pin=>pin.map && pin.title.includes(id));
            return ['.ve-pin-ordem','.ve-pin-pedidos'].map(sel=>m.content.querySelector(sel)?.textContent || '');
        }, pedido);
        assert.deepEqual(await rotulo('8102'),['2','8102 · 8103']);
        assert.deepEqual(await p.$eval('[data-chave="p2"] .ve-ref-fila', el=>{
            const estilo=getComputedStyle(el);
            return [el.textContent,estilo.fontSize,estilo.fontWeight,estilo.color];
        }),['OS 8107','18px','700','rgb(255, 223, 84)']);
        const visiveis=()=>p.evaluate(()=>pins.filter(m=>m.map).map(m=>m.title).sort());
        assert.equal((await visiveis()).length,4,'Somente origem e três pontos do entregador selecionado');
        assert.ok(!(await visiveis()).some(t=>t.includes('8107')));
        await clicar('#ve-todas');
        assert.deepEqual(await p.evaluate(()=>lines.map(l=>!!l.map)),[true,true]);
        assert.deepEqual(await rotulo('8107'),['','8107']);
        assert.deepEqual(await rotulo('AV-12'),['','AV-12']);
        await p.evaluate(async()=>{
            const now=new Date();
            window.antes=itens[0].agendada_em;
            itens[0].agendada_em=now.toISOString();
            await tick();
        });
        await p.select('#ve-periodo','hoje');
        assert.equal(await contar('.ve-item'),1);
        assert.ok(!(await visiveis()).some(t=>t.includes('8107')),'Ver todas respeita o período das pendências');
        assert.ok((await visiveis()).some(t=>t.includes('8106')),'A rota continua inteira');
        assert.ok((await visiveis()).some(t=>t.includes('AV-12')));
        await p.evaluate(async()=>{itens[0].agendada_em=antes;await tick();});
        assert.equal(await contar('.ve-item'),0);
        assert.ok(!(await visiveis()).some(t=>t.includes('AV-12')));
        await p.select('#ve-periodo','todos');
        // Um endereço tem pedidos de duas rotas diferentes e um sem entregador.
        await p.evaluate(async()=>{
            itens.find(p=>p.chave==='p2').endereco='Rua Teste, 90';
            rotas[1].paradas[0].endereco='Rua Teste, 90';
            await EntregasPainel.abrir();
        });
        const compartilhado=()=>p.evaluate(()=>pins.findLast(m=>m.map && m.position.lat===-30.09)?.click());
        await clicar('.ve-motorista[data-usuario="2"]');
        assert.equal((await visiveis()).length,2);
        assert.match(await texto('#ve-mapa-status'),/1 de 1 pedido no mapa.*1 rota pelas ruas/);
        assert.equal(await contar('#ve-mapa-erros li'),0);
        await clicar('.ve-localizar-gps');
        await p.waitForFunction(()=>document.getElementById('ve-gps-status').textContent.includes('precisão de 10 m'));
        assert.deepEqual(await p.evaluate(()=>centro),{lat:1,lng:2});
        await clicar('#ve-itinerario .ve-nao-entregue');
        await p.select('#ve-motivo','ausente');
        await p.type('#ve-observacao','  ');
        await clicar('#ve-devolver-confirmar');
        assert.match(await texto('#ve-devolver-erro'),/observação/);
        await p.type('#ve-observacao','Portaria fechada');
        await clicar('#ve-devolver-confirmar');
        assert.match(await texto('#ve-devolver-confirmar'),/devolver à fila/);
        await clicar('#ve-devolver-confirmar');
        await p.waitForFunction(()=>calls.some(([n])=>n==='ve_devolver_fila') && !document.querySelector('#ve-devolver').open);
        const devolucao=await p.evaluate(()=>calls.find(([n])=>n==='ve_devolver_fila')[1]);
        assert.equal(devolucao.p_rota,'r2');
        assert.equal(devolucao.p_observacao,'Portaria fechada');
        await p.evaluate(async()=>{
            itens[1].nova_tentativa={numero:2,hora:new Date().toISOString(),motivo:'ausente',observacao:'Portaria fechada'};
            await EntregasPainel.abrir();
        });
        await clicar('#ve-filtrar-retornos');
        assert.equal(await contar('.ve-item'),1);
        assert.match(await texto('.ve-retorno'),/2ª TENTATIVA.*Portaria fechada/);
        await clicar('#ve-filtrar-retornos');
        await p.evaluate(async()=>{delete itens[1].nova_tentativa;await EntregasPainel.abrir();});
        await clicar('.ve-motorista[data-usuario="2"]');
        await compartilhado();
        assert.match(await texto('#ve-revisao-corpo'),/8106/);
        assert.doesNotMatch(await texto('#ve-revisao-corpo'),/8101|8107/);
        await clicar('#ve-voltar');
        await clicar('#ve-sem-rota');
        assert.deepEqual(await p.evaluate(()=>lines.filter(l=>l.map).length),0);
        assert.equal((await visiveis()).length,5);
        assert.match(await texto('#ve-mapa-status'),/4 de 5 pedidos/);
        assert.deepEqual(await rotulo('8107'),['','8107']);
        assert.doesNotMatch(await texto('#ve-mapa-status'),/pelas ruas/);
        assert.equal(await contar('#ve-mapa-erros li'),1);
        await compartilhado();
        assert.match(await texto('#ve-revisao-corpo'),/8107/);
        assert.doesNotMatch(await texto('#ve-revisao-corpo'),/8101|8106/);
        assert.equal(await contar('#ve-revisao select option[value="1"]:enabled'),1);
        assert.match(await texto('#ve-revisao select option[value="2"]:disabled'),/em rota/i);
        await clicar('#ve-voltar');
        await p.select('#ve-filtro-fila','aereo');
        assert.equal((await visiveis()).length,2);
        await p.select('#ve-filtro-fila','todas');
        await p.evaluate(()=>{itens.find(x=>x.chave==='p2').empresa='B';return EntregasPainel.abrir();});
        await clicar('[data-chave="p2"] .ve-texto');
        assert.equal(await contar('#ve-revisao select:disabled'),1);
        assert.match(await texto('#ve-revisao-corpo'),/acesso à empresa/);
        await clicar('#ve-voltar');
        await p.evaluate(()=>{itens.find(x=>x.chave==='p2').empresa='A';});
        await p.evaluate(async()=>{
            itens.find(p=>p.chave==='p2').endereco='Rua Teste, 2';
            rotas[1].paradas[0].endereco='Rua Teste, 50';
            await EntregasPainel.abrir();
        });
        assert.equal(await contar('#ve-sem-rota[aria-pressed=true]'),1);
        await clicar('#ve-grupos button:nth-child(2)');
        assert.equal(await contar('.ve-mais'),0);
        await clicar('#ve-grupos button:nth-child(3)');
        assert.match(await texto('#ve-fila-itens'),/8110/);
        await p.type('#ve-localizar input','AV-12'); await p.keyboard.press('Enter');
        await esperar('.ve-av.ve-selecionado');
        assert.equal(await contar('#ve-sem-rota[aria-pressed=true]'),1);
        await clicar('.ve-motorista[data-usuario="1"]');
        await clicar('.ve-av .ve-mais');
        assert.equal(await p.evaluate(async()=>{const n=calls.length;await tick();return n===calls.length;}),true);
        await clicar('#ve-voltar');
        assert.equal(await p.evaluate(()=>calls.some(([n])=>n==='ve_admin_atribuir_rota')),false);
        await clicar('.ve-av .ve-mais'); await clicar('#ve-aplicar');
        assert.match(await texto('#ve-mensagem'),/Conflito/);
        await clicar('.ve-parada:first-child .ve-mover:last-child');
        assert.match(await texto('#ve-revisao li'),/8102.*8103/);
        await clicar('#ve-voltar');
        await clicar('#ve-itinerario .ve-rodape .btn-ghost:nth-of-type(2)');
        await esperar('#ve-revisao[open]');
        assert.match(await texto('#ve-revisao'),/trânsito.*60 min.*54 min/s);
        await clicar('#ve-aplicar');
        await esperar('#ve-rota-editor[open]');
        assert.match(await texto('#ve-rota-sequencia li'),/8102/);
        assert.equal(await p.evaluate(()=>calls.some(([n])=>n==='ve_admin_salvar_rota')),false);
        await clicar('#ve-rota-salvar');
        assert.match(await texto('#ve-rota-msg'),/Rota alterada/);
        assert.deepEqual(await p.evaluate(()=>calls.find(([n])=>n==='ve_admin_salvar_rota')[1].p_ordem),['p15','p16','p42','p90']);
        await clicar('[data-ve-fechar="ve-rota-editor"]');
        await clicar('#ve-itinerario .btn-primary');
        await esperar('#ve-previsoes .ve-conflito');
        assert.match(await texto('#ve-previsoes'),/Previsão após o agendamento/);
        assert.equal(await p.evaluate(()=>calls.some(([,a])=>a?.acao==='iniciar')),false);
        await clicar('[data-ve-fechar="ve-deslocamento"]');
        await p.evaluate(async()=>{
            window.falhaAgenda=true;
            await tick();
        });
        assert.match(await texto('#ve-mensagem'),/Agenda indisponível/);
        assert.equal(await contar('#ve-itinerario .btn-primary:enabled'),0);
        await p.evaluate(async()=>{
            window.falhaAgenda=false;
            itens[0].agendada_em='2020-01-01T17:00:00Z';
            await tick();
        });
        assert.equal(await contar('#ve-itinerario .btn-primary:enabled'),1);
        assert.match(await texto('#ve-indicadores'),/1Atrasados/);
        await p.select('#ve-periodo','atrasados');
        assert.equal(await contar('.ve-item'),1);
        await p.select('#ve-periodo','todos');
        await clicar('.ve-motorista[data-usuario="2"]');
        assert.equal(await contar('.ve-mover'),0);
        assert.equal(await contar('.ve-mais:enabled'),0);
        await p.evaluate(()=>{document.querySelector('#ve-localizar input').value='OS 9997';document.getElementById('ve-localizar').requestSubmit();});
        await p.waitForFunction(()=>document.getElementById('ve-linhas').textContent.includes('CANCELADO'));
        assert.deepEqual(await p.evaluate(()=>calls.find(([n])=>n==='ve_buscar_referencia')[1]),{p_busca:'9997'});
        await clicar('[data-area="historico"]');
        assert.equal(await p.$eval('#ve-status',e=>e.value),'concluida');
        assert.equal(await p.$eval('#ve-operacao',e=>e.checkVisibility()),false);
        await clicar('[data-area="consulta"]');
        assert.equal(await p.$eval('#ve-de',e=>e.checkVisibility()),false);
        await clicar('[data-area="operacao"]'); await esperar('.ve-parada');
        // O recorte da tabela não limita a fila e uma AV recém-criada é revelada.
        await p.evaluate(()=>EntregasOperacao.novaAvulsa('p1'));
        await esperar('.ve-av.ve-selecionado');
        await p.evaluate(()=>EntregasOperacao.abrirRota(2));
        assert.match(await texto('.ve-motorista[aria-pressed=true]'),/Bia/);
        await p.evaluate(()=>EntregasOperacao.abrirRota(1));
        await esperar('.ve-mover');
        // Duas rotas em conferência, todas as OS já saíram do recorte operacional.
        await p.evaluate(()=>{
            window.snapshot=structuredClone({itens,rotas});
            itens=itens.filter(p=>!p.entregador_id);
            for(const r of rotas)for(const p of r.paradas)p.status_erp='ENTREGUE';
            rotas[0].paradas[0].entregue=true;
            calls.length=0;
            return EntregasOperacao.abrirRota(1);
        });
        assert.equal(await contar('.ve-motorista .ve-conflito'),2);
        assert.equal((await visiveis()).length,4,'Rota em conferência mantém origem e três paradas registradas');
        assert.equal(await p.evaluate(()=>lines.filter(l=>l.map).length),1);
        assert.equal(await contar('.ve-parada'),3);
        assert.match(await texto('#ve-itinerario'),/Somente consulta.*Entregue no ERP/s);
        assert.equal(await contar('.ve-mais:enabled,.ve-mover,#ve-itinerario .btn-primary'),0);
        await p.evaluate(()=>pins.find(m=>m.map && m.title.includes('8102')).click());
        assert.match(await texto('#ve-revisao-corpo'),/Entregue no ERP/);
        assert.equal(await contar('#ve-revisao select'),0);
        await clicar('#ve-voltar');
        await clicar('.ve-motorista[data-usuario="2"]');
        assert.equal((await visiveis()).length,2);
        assert.ok((await visiveis()).some(t=>t.includes('8106')));
        assert.equal(await p.evaluate(()=>lines.filter(l=>l.map).length),1);
        await clicar('#ve-todas');
        assert.equal(await p.evaluate(()=>lines.filter(l=>l.map).length),2);
        await clicar('#ve-sem-rota');
        assert.equal(await p.evaluate(()=>lines.filter(l=>l.map).length),0);
        assert.ok(!(await visiveis()).some(t=>/8101|8106/.test(t)));
        await clicar('[data-chave="p2"] .ve-texto');
        assert.equal(await contar('#ve-revisao select:enabled'),1);
        assert.match(await texto('#ve-revisao option[value="1"]:disabled'),/Lucas.*conferir rota/i);
        assert.match(await texto('#ve-revisao option[value="2"]:disabled'),/Bia.*conferir rota/i);
        await p.select('#ve-revisao select','1');
        assert.equal(await p.evaluate(()=>calls.some(([n])=>/atribuir|salvar|previsoes|retirar/.test(n))),false);
        await p.evaluate(()=>{
            document.getElementById('ve-revisao').close();
            rotas=[];
            return EntregasPainel.abrir();
        });
        assert.equal(await contar('.ve-motorista'),0);
        assert.equal(await contar('#ve-sem-rota[aria-pressed=true]'),1);
        await clicar('[data-chave="p2"] .ve-texto');
        assert.deepEqual(await p.$$eval('#ve-revisao option:enabled',op=>op.map(o=>o.textContent)),['Lucas','Bia']);
        await clicar('#ve-voltar');
        await p.evaluate(()=>{
            ({itens,rotas}=snapshot);
            return EntregasOperacao.abrirRota(1);
        });
        // Uma rota pode conservar uma parada pendente que o filtro da fila já não inclui.
        await p.evaluate(()=>{
            calls.length=0;
            rotas[1].paradas.push({...rotas[1].paradas[0],chave:'fora',pedido:9999});
            return EntregasPainel.abrir();
        });
        assert.equal(await contar('.ve-item'),3,'A fila válida deve continuar visível');
        assert.equal(await contar('.ve-motorista'),2);
        assert.match(await texto('#ve-mensagem'),/9999/);
        assert.equal(await p.evaluate(()=>calls.filter(([n])=>n==='ve_admin_rotas').length),2);
        assert.equal(await p.evaluate(()=>calls.filter(([n])=>n==='ve_admin_mapa_modalidades').length),2);
        await p.waitForFunction(()=>lines.filter(l=>l.map).length===1);
        assert.equal(await contar('.ve-mais:enabled'),3);
        assert.equal(await contar('.ve-mover:enabled'),4);
        await clicar('.ve-motorista[data-usuario="2"]');
        assert.match(await texto('#ve-itinerario'),/9999/);
        assert.equal(await contar('.ve-mover,#ve-itinerario .btn-primary,.ve-mais:enabled'),0);
        await p.evaluate(()=>{
            rotas[1].paradas.pop();
            rotas[0].id='outra-sessao';
            return EntregasOperacao.abrirRota(1);
        });
        await clicar('.ve-motorista[data-usuario="1"]');
        assert.match(await texto('#ve-itinerario'),/Conferir/);
        assert.equal(await contar('.ve-mais:enabled,.ve-mover,#ve-itinerario .btn-primary'),0);
        await clicar('.ve-item .ve-texto');
        assert.equal(await contar('#ve-revisao select option[value="1"]:enabled'),0);
        assert.match(await texto('#ve-revisao-corpo'),/Nenhum entregador disponível/);
        assert.match(await texto('#ve-revisao-corpo'),/conferir rota/i);
        assert.equal(await contar('#ve-revisao select:enabled'),1);
        assert.equal(await contar('#ve-revisao option:enabled'),0);
        await clicar('#ve-voltar');
        await p.evaluate(()=>{
            rotas[0].id='r1';
            itens.find(x=>x.chave==='p90').entregador_id=null;
            return EntregasPainel.abrir();
        });
        assert.equal(await contar('.ve-item'),3,'Item em conflito não pode reaparecer para atribuição');
        assert.match(await texto('#ve-mensagem'),/8101/);
        assert.equal(await p.evaluate(()=>calls.some(([n])=>/atribuir|salvar|previsoes|retirar/.test(n))),false);
        await p.evaluate(()=>{
            itens.find(x=>x.chave==='p90').entregador_id=1;
            calls.length=0;window.conflitoUnico=true;
            return EntregasOperacao.abrirRota(1);
        });
        assert.equal(await p.evaluate(()=>calls.filter(([n])=>n==='ve_admin_rotas').length),2);
        assert.equal(await contar('.ve-mover:enabled'),4);
        assert.doesNotMatch(await texto('#ve-mensagem'),/8101/);
        await p.evaluate(async()=>{
            rotas.splice(0,1); itens=itens.filter(x=>x.entregador_id!==1);
            await EntregasPainel.abrir();
        });
        assert.equal(await contar('.ve-mais:enabled'),3);
        await clicar('.ve-item .ve-mais');
        assert.equal(await contar('#ve-revisao option[value="1"]:enabled'),1);
        assert.equal(await contar('#ve-revisao option[value="2"]:enabled'),0);
        await clicar('#ve-voltar');
        await clicar('#ve-sem-rota');
        await clicar('[data-chave="p2"] .ve-texto');
        await p.evaluate(()=>{window.confirmarAtribuicao=true;calls.length=0;});
        await p.select('#ve-revisao select','1');
        await p.waitForFunction(()=>document.querySelectorAll('.ve-motorista').length===2);
        assert.deepEqual(await p.evaluate(()=>calls.filter(([n])=>n==='ve_admin_atribuir_rota')),
            [['ve_admin_atribuir_rota',{p_proposta:'p2',p_usuario:'1',p_anterior:null}]]);
        assert.equal(await contar('#ve-fila-itens [data-chave="p2"]'),0);
        assert.equal(await contar('#ve-sem-rota[aria-pressed=true]'),1);
        assert.ok(!(await visiveis()).some(t=>t.includes('8107')));
        await clicar('.ve-motorista[data-usuario="1"]');
        assert.match(await texto('#ve-itinerario'),/8107/);
        assert.ok((await visiveis()).some(t=>t.includes('8107')));
        await testarPrazos(p);
        await testarPonto(p);
        await p.evaluate(async()=>{perm.editar=false;await EntregasAcesso.atualizar();showView('view-entregas');});
        await esperar('.ve-parada');
        assert.equal(await contar('.ve-mais,.ve-mover,.ve-corrigir-ponto'),0);
        // Operação em consulta com uma AV, dois repasses no mesmo endereço e uma OS fora do dia.
        // Segurar o resumo e o histórico não deve bloquear a montagem da rota.
        await p.evaluate(()=>{
            const base=itens.find(p=>p.chave==='p2');
            const pendente={...base,entregador_id:1,rota_id:'r3',status_erp:'EM TRANSITO',entregue:false};
            const parada=(chave,pedido,extra={})=>({chave,pedido,entregador:'Lucas',modalidade:'motoboy',
                endereco:'Rua Teste, 12',entregue:true,...extra});
            const repasse={modalidade:'veppo',tipo_conclusao:'repasse'};
            const realizadas=[parada('av','AV-19',{avulsa:true}),parada('a','8123',repasse),
                parada('b','8124',{modalidade:'veppo',tipo_conclusao:'entrega',status_erp:'ENTREGUE'}),parada('c','8125')];
            itens=[pendente];
            rotas=[{usuario:1,id:'r3',iniciada_em:'2026-12-14T16:00:00Z',paradas:[pendente,...realizadas]}];
            const registros=realizadas.map(p=>({...p,entregador_id:1,concluida_em:'2026-12-15T20:43:00Z',
                foto:p.chave==='b'?null:p.chave+'.png'}));
            const rpc=vibeClient.rpc;
            window.fotos=[];window.buscas=[];
            vibeClient.rpc=async(n,a)=>{
                if (n==='ve_resumo_dia') return new Promise(ok=>{window.resumir=()=>ok({data:{concluidas:12}});});
                if (n==='ve_acompanhar_modalidades_agendadas' && a.p_filtro==='concluida') {
                    buscas.push(a.p_filtro);
                    return new Promise(ok=>{window.historico=()=>ok({data:registros.slice(0,3)});});
                }
                if (n==='ve_buscar_referencia') {
                    buscas.push(a.p_busca);
                    return {data:[{...registros[3],entregador_id:2},{...registros[3],chave:'outra'},
                        ...(window.corrigido?[{...registros[3],concluida_em:'2026-12-15T01:30:00Z'}]:[])]};
                }
                return rpc(n,a);
            };
            vibeClient.storage={from:bucket=>({createSignedUrl:async(path,ttl)=>{
                fotos.push([bucket,path,ttl]);
                if (path==='av.png') return {error:{}};
                return {data:{signedUrl:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jOuoAAAAASUVORK5CYII='}};
            }})};
            EntregasOperacao.abrirRota(1);
        });
        await esperar('.ve-conclusao');
        assert.match(await texto('#ve-itinerario'),/Em deslocamento.*AV-19.*Concluído/s);
        assert.equal(await contar('.ve-parada'),4);
        assert.equal(await contar('[data-chave="p2"] .ve-conclusao'),0);
        await p.evaluate(()=>{resumir();historico();});
        await esperar('.ve-repetir');
        assert.match(await texto('#ve-indicadores'),/12Concluídas/);
        assert.match(await texto('[data-chave="av"] .ve-conclusao'),/Concluído.*15\/12\/2026, 17:43/);
        assert.match(await texto('[data-chave="a"]'),/2\/2 concluídos.*OS 8123.*Repassado.*17:43.*OS 8124.*Entregue no ERP.*Sem foto/s);
        assert.match(await texto('[data-chave="c"]'),/Horário indisponível/);
        assert.equal(await contar('.ve-camera'),2);
        assert.deepEqual(await p.evaluate(()=>[buscas,fotos]),[['concluida','8125'],[]]);
        await p.evaluate(()=>{window.corrigido=true;});
        await clicar('.ve-repetir');
        await p.evaluate(()=>historico());
        await esperar('[data-chave="c"] .ve-camera');
        assert.match(await texto('[data-chave="c"]'),/14\/12\/2026, 22:30/);
        await clicar('.ve-camera[aria-label$="OS 8123"]');
        await p.waitForFunction(()=>document.getElementById('ve-comprovante').naturalWidth>0);
        assert.match(await texto('#ve-detalhe-titulo'),/8123/);
        assert.match(await texto('#ve-detalhe-texto'),/17:43/);
        assert.deepEqual(await p.evaluate(()=>fotos),[['vibe-entregas-comprovantes','a.png',60]]);
        await clicar('#ve-fechar');
        await p.waitForFunction(()=>!document.getElementById('ve-comprovante').hasAttribute('src'));
        await clicar('.ve-camera[aria-label$="AV-19"]');
        await esperar('#ve-detalhe[open]');
        assert.match(await texto('#ve-foto-erro'),/Não foi possível acessar/);
        assert.equal(await contar('#ve-comprovante[src],#ve-excluir-avulsa:not([hidden])'),0);
        await clicar('#ve-fechar');
        for (const width of [390,1024,1366]) {
            await p.setViewport({width,height:768});
            assert.ok(await p.$eval('.main-content',e=>e.scrollWidth<=e.clientWidth),'Largura '+width);
            assert.ok(await p.$$eval('.ve-conclusao',linhas=>linhas.every(l=>l.scrollWidth<=l.clientWidth)),'Conclusões '+width);
        }
        // Com uma só conclusão, usar a referência exata sem consultar a lista do dia.
        await p.evaluate(async()=>{
            window.anteriores=rotas[0].paradas;
            rotas[0].paradas=anteriores.filter(p=>!p.entregue || p.chave==='c');
            buscas.length=0;
            await EntregasOperacao.abrirRota(1);
        });
        await esperar('[data-chave="c"] .ve-camera');
        assert.deepEqual(await p.evaluate(()=>buscas),['8125']);
        await p.evaluate(async()=>{
            rotas[0].paradas=anteriores;
            await EntregasOperacao.abrirRota(1);
            perm.consultar=false;
            await EntregasAcesso.atualizar();
            historico();
        });
        assert.equal(await contar('.ve-camera,#ve-comprovante[src]'),0);
        assert.equal(await contar('.ve-parada,.ve-motorista,.ve-item'),0);
        await testarRecarga(browser,html,js,erros);
        assert.deepEqual(erros,[]);
        console.log('PASS: fila, mapa, rotas mistas, AV, conflitos, otimização revisável, histórico, horários, fotos, F5, carga progressiva, prazos do ERP e atrasos.');
    } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

async function testarPonto(p) {
    await p.evaluate(async()=>{
        window.salvas={itens,rotas,rpc:vibeClient.rpc};
        const parada=(n,entregue=true)=>({...itens[0],chave:'d'+n,pedido:9100+n,modalidade:'motoboy',
            avulsa:false,entregue,entregador_id:1,entregador:'Lucas',rota_id:'r9',endereco:'Rua Teste, '+(60+n)});
        itens=[{...parada(3,false),endereco:'Impreciso'}];
        rotas=[{id:'r9',usuario:1,iniciada_em:'2030-01-01T12:00:00Z',paradas:[parada(1),parada(2),itens[0],parada(4)]}];
        window.gravacoes=[];
        vibeClient.rpc=async(n,a)=>{
            if(n!=='ve_admin_corrigir_ponto') return salvas.rpc(n,a);
            gravacoes.push(a);
            if(window.conflitoPonto) return {error:{message:'Outro operador alterou o ponto.'}};
            rotas[0].pontos_mapa=a.p_lat===null?{}:{d3:{lat:a.p_lat,lng:a.p_lng,revisao:'rev1'}};
            return {data:{confirmado:true,revisao:'rev1'}};
        };
        await EntregasOperacao.abrirRota(1);
    });
    await p.waitForSelector('.ve-sem-ponto[data-chave="d3"]');
    await p.waitForSelector('#ve-mapa-status.ve-incompleto');
    assert.deepEqual(await p.evaluate(()=>[
        getComputedStyle(document.querySelector('.ve-sem-ponto .ve-numero')).backgroundColor,
        pins.find(m=>m.map && m.title.includes('9101')).content.style.backgroundColor,
        document.querySelector('#ve-legenda').textContent.includes('Concluído'),
        document.querySelector('#ve-mapa-status').textContent.includes('9103')
    ]),['rgb(185, 28, 28)','rgb(4, 115, 62)',true,true]);
    const estado=()=>p.evaluate(()=>({
        numeros:[...document.querySelectorAll('.ve-numero')].map(n=>n.textContent),
        verdes:pins.filter(m=>m.map && m.content.classList.contains('ve-pin-concluido')).map(m=>m.content.textContent),
        caminho:[...trajeto.intermediates.map(x=>x.location.lat),trajeto.destination.lat],
        otimizar:trajeto.optimizeWaypointOrder
    }));
    assert.deepEqual(await estado(),{numeros:['1','2','3','4'],verdes:['19101','29102','49104'],
        caminho:[-30.061,-30.062,-30.064],otimizar:false});
    const iniciar=()=>p.evaluate(()=>{
        document.querySelector('[data-chave="d3"] .ve-corrigir-ponto').click();
        cliquePonto({latLng:{toJSON:()=>({lat:-30.063,lng:-51})}});
    });
    const salvar=()=>p.$eval('.ve-editor-ponto .btn-primary',e=>e.click());
    await iniciar();
    await p.evaluate(async()=>{await tick();document.querySelector('.ve-editor-ponto button:last-child').click();});
    assert.deepEqual(await p.evaluate(()=>[cliquePonto,gravacoes.length,pins.some(m=>m.map && m.title==='Ponto a confirmar')]),[null,0,false]);
    await iniciar();
    await salvar();
    await p.waitForFunction(()=>document.querySelector('#ve-mapa-status').textContent.includes('4 de 4'));
    assert.deepEqual((await estado()).caminho,[-30.061,-30.062,-30.063,-30.064]);
    assert.equal((await estado()).verdes.length,3);
    assert.deepEqual(await p.evaluate(()=>gravacoes),[{p_rota:'r9',p_proposta:'d3',p_endereco:'Impreciso',
        p_revisao:null,p_lat:-30.063,p_lng:-51}]);
    await p.evaluate(async()=>{
        rotas[0].pontos_mapa.d3.lat=-30.061;
        rotas[0].retorno=true;
        await tick();
    });
    await p.waitForFunction(()=>document.querySelector('#ve-mapa-status').textContent.includes('4 de 4') && trajeto.destination.lat===-30);
    assert.deepEqual((await estado()).verdes,['29102','49104']);
    assert.equal((await estado()).caminho.at(-1),-30);
    await iniciar();
    await p.evaluate(()=>{window.conflitoPonto=true;});
    await salvar();
    await p.waitForFunction(()=>document.querySelector('.ve-editor-ponto').textContent.includes('Outro operador'));
    assert.equal(await p.evaluate(()=>gravacoes.at(-1).p_revisao),'rev1');
    await p.evaluate(async()=>{
        document.querySelector('.ve-editor-ponto button:last-child').click();
        window.conflitoPonto=false;
        document.querySelector('[data-chave="d3"] .ve-corrigir-ponto').click();
        const confirmar=window.confirm;
        window.confirm=()=>true;
        document.querySelector('.ve-editor-ponto .btn-ghost').click();
        window.confirm=confirmar;
    });
    await p.waitForSelector('#ve-mapa-status.ve-incompleto');
    assert.equal(await p.evaluate(()=>gravacoes.at(-1).p_lat),null);
    await p.evaluate(async()=>{
        rotas[0].paradas=itens.slice();
        await EntregasOperacao.atualizar();
    });
    await p.waitForSelector('#ve-mapa-status.ve-incompleto');
    assert.equal(await p.evaluate(()=>lines.filter(l=>l.map).length),0);
    await p.evaluate(async()=>{
        itens=salvas.itens;rotas=salvas.rotas;vibeClient.rpc=salvas.rpc;
        await EntregasOperacao.atualizar();
    });
    console.log('PASS: rota parcial 1,2,4, verdes, grupo misto, retorno, correção, cancelamento e conflito.');
}

async function testarRecarga(browser,html,js,erros) {
    const aba=await browser.newPage();
    aba.setDefaultTimeout(5000);
    aba.on('pageerror',e=>erros.push(e.message));
    await aba.setRequestInterception(true);
    const url='https://entregas.invalid/?painel=1';
    const pagina='<button hidden id="nav-entregas"></button><section id="view-inicio" class="view-section"></section>'+
        '<section id="view-outra" class="view-section"></section>'+html;
    aba.on('request',r=>r.url()===url?r.respond({contentType:'text/html',body:pagina}):r.abort());
    async function carregar(conta='operador') {
        if (aba.url()===url) await aba.reload(); else await aba.goto(url);
        await aba.evaluate(conta=>{
            window._currentUser={id:conta};
            window.podeAbrirView=id=>id!=='view-entregas'||window.EntregasAcesso.consultar;
            window.showView=id=>{
                document.querySelectorAll('.view-section').forEach(e=>e.classList.toggle('active',e.id===id));
                NavegacaoPainel.registrar(id);
            };
            window.chamadas=[];
            window.vibeClient={
                from:()=>({select:()=>({in:async()=>({data:[]})})}),
                auth:{getSession:async()=>({data:{session:{}}})},
                rpc:async(n,a)=>{
                    chamadas.push([n,a?.p_filtro]);
                    if(n==='ve_entregas_permissoes')return new Promise(ok=>{
                        window.acesso=consultar=>ok({data:{consultar,editar:true}});
                    });
                    if(n==='ve_admin_contexto')return new Promise(ok=>{
                        window.cadastro=()=>ok({data:{editar:true,entregadores:[]}});
                    });
                    const os={chave:'p1',pedido:9001,entregador:'Teste',entregador_id:'d',endereco:'Rua Teste, 1',
                        rota_id:'r',status_erp:'EM TRANSITO',modalidade:'motoboy',endereco_completo:true};
                    if(n==='ve_admin_rotas')return {data:[{id:'r',usuario:'d',paradas:[os]}]};
                    if(n==='ve_resumo_dia')return {data:{concluidas:5,tentativas:2}};
                    if(n==='ve_admin_mapa_config')return {error:{}};
                    if(n==='ve_admin_mapa_modalidades')return new Promise(ok=>{
                        window.fila=()=>ok({data:[os,{...os,chave:'p2',pedido:9002,rota_id:null,entregador_id:null,
                            status_erp:'EXPEDICAO',cliente:'Fila teste'}]});
                    });
                    if(n==='ve_acompanhar_modalidades_agendadas')return {data:[os]};
                    throw Error('Chamada inesperada '+n);
                }
            };
        },conta);
        for(const nome of ['navegacao-painel.js','entregas-mapa.js','entregas-avulsas.js'])
            await aba.addScriptTag({content:fonte(nome)});
        await aba.addScriptTag({content:funcoesERP(js)+'\n'+js.slice(js.indexOf('// INICIO PAINEL ENTREGAS'),js.indexOf('// FIM GESTAO ENTREGAS'))});
        await aba.evaluate(()=>{NavegacaoPainel.iniciar('view-inicio');});
        assert.deepEqual(await aba.evaluate(()=>chamadas.map(c=>c[0])),['ve_entregas_permissoes']);
    }
    const liberar=permitido=>aba.evaluate(async permitir=>{acesso(permitir);await EntregasAcesso.pronta;},permitido);
    const ativa=()=>aba.$eval('.view-section.active',e=>e.id);
    await carregar();
    await liberar(true);
    await aba.evaluate(()=>showView('view-entregas'));
    await carregar();
    await liberar(true);
    assert.equal(await ativa(),'view-entregas');
    await aba.evaluate(()=>NavegacaoPainel.dadosProntos());
    await aba.waitForFunction(()=>document.getElementById('ve-itinerario').textContent.includes('9001'));
    assert.match(await aba.$eval('#ve-indicadores',e=>e.textContent),/5Concluídas/);
    await aba.evaluate(()=>fila());
    await aba.waitForFunction(()=>document.getElementById('ve-fila-itens').textContent.includes('9002'));
    assert.equal(await aba.$('#ve-itinerario button,.ve-mais,.ve-mover'),null);
    await aba.evaluate(()=>cadastro());
    await aba.waitForSelector('.ve-parada');
    assert.equal(await aba.evaluate(()=>chamadas.filter(c=>c[0]==='ve_admin_rotas').length),1);
    for (const [area,filtro] of [['consulta','disponivel'],['historico','concluida']]) {
        await aba.evaluate(a=>document.querySelector('[data-area="'+a+'"]').click(),area);
        assert.deepEqual(await aba.evaluate(()=>history.state.idealNavegacaoV1.rota),{view:'view-entregas',area});
        await carregar();
        await aba.evaluate(()=>NavegacaoPainel.dadosProntos());
        await liberar(true);
        await aba.waitForSelector('#ve-linhas tr');
        assert.equal(await ativa(),'view-entregas');
        assert.equal(await aba.evaluate(()=>EntregasOperacao.area()),area);
        assert.deepEqual(await aba.evaluate(()=>chamadas.filter(c=>c[1])),[['ve_acompanhar_modalidades_agendadas',filtro]]);
        assert.equal(await aba.evaluate(()=>chamadas.some(c=>c[0]==='ve_admin_rotas')),false);
        await aba.evaluate(()=>cadastro());
    }
    await carregar();
    await aba.evaluate(()=>showView('view-outra'));
    await liberar(true);
    assert.equal(await ativa(),'view-outra','A permissão tardia não desfaz outra navegação');
    await aba.evaluate(()=>showView('view-entregas'));
    await carregar();
    await liberar(false);
    assert.equal(await ativa(),'view-inicio');
    assert.equal(await aba.evaluate(()=>chamadas.length),1);
    await carregar();
    await liberar(true);
    await aba.evaluate(()=>showView('view-entregas'));
    await carregar('outra-conta');
    await liberar(true);
    assert.equal(await ativa(),'view-inicio');
    assert.equal(aba.url(),url);
    await aba.evaluate(()=>showView('view-entregas'));
    await carregar('outra-conta');
    await aba.evaluate(()=>NavegacaoPainel.encerrarSessao());
    await liberar(true);
    assert.equal(await aba.$('#view-entregas.active'),null);
    assert.equal(await aba.evaluate(()=>chamadas.length),1);
    await aba.close();
}

async function testarPrazos(p) {
    const ordem=()=>p.$$eval('#ve-fila-itens .ve-item',els=>els.map(el=>el.dataset.chave));
    const texto=sel=>p.$eval(sel,e=>e.textContent);
    const periodo=valor=>p.select('#ve-periodo',valor);
    await periodo('todos');
    await p.evaluate(()=>{
        window.originalFila={itens,rotas,Date};
        const instante=Date.parse('2026-12-15T16:10:00Z');
        window.Date=class extends Date {
            constructor(...args){super(...(args.length?args:[instante]));}
            static now(){return instante;}
        };
        const base=itens.find(x=>x.chave==='p2');
        const os=n=>({...base,pedido:n,chave:'os'+n,endereco:'Rua Teste, '+n,entregador_id:null,rota_id:null,
            entregador:null,cliente:'Pedido '+n,status_erp:'EXPEDICAO'});
        itens=[os(7),os(6),os(5),os(4),os(3),os(2),os(1),
            {...os(8),chave:'av',pedido:'AV-42',avulsa:true,tipo:'coleta',agendada_em:'2026-12-15T15:00:00Z'},
            ...itens.filter(x=>x.entregador_id)];
        consultasERP.length=0;
        window.dadosERP={
            propostas_os:[1,2,3,4,5,6].map(id_int=>({id_int,
                data_termino:(id_int===1?'2026-12-14':id_int===6?'2026-12-16':'2026-12-15')+'T00:00:00'})),
            propostas_os_setores:[{id_int:2,hora:'00:00:00'},{id_int:3,hora:null},{id_int:3,hora:'13:00:00'},
                {id_int:4,hora:'14:00:00'},{id_int:6,hora:'09:30:00'}]
        };
        window.lerERP=t=>t==='propostas_os'?new Promise(ok=>{window.liberarERP=()=>ok({data:dadosERP[t]});})
            :{data:dadosERP[t]};
        return EntregasPainel.abrir();
    });
    assert.match(await texto('[data-chave="os3"]'),/Consultando prazo/);
    assert.equal(await p.evaluate(()=>consultasERP.length),2);
    for(const c of await p.evaluate(()=>consultasERP)){
        assert.equal(c.campo,'id_int');
        assert.equal(c.colunas,c.tabela==='propostas_os'?'id_int, data_termino':'id_int, hora');
        assert.deepEqual(c.ids.sort(),['1','2','3','4','5','6','7']);
    }
    // Um pedido localizado durante a consulta não pode desfazer uma escolha posterior.
    await p.evaluate(()=>{
        document.querySelector('#ve-localizar input').value='OS 6';
        document.getElementById('ve-localizar').requestSubmit();
    });
    await periodo('dia');
    await p.evaluate(()=>liberarERP());
    await p.waitForSelector('[data-chave="os3"].ve-atrasada');
    assert.equal(await p.$eval('#ve-periodo',el=>el.value),'dia');
    assert.equal(await p.$('[data-chave="os6"]'),null);
    await periodo('todos');
    assert.deepEqual(await ordem(),['os1','os2','av','os3','os4','os5','os6','os7']);
    assert.match(await texto('[data-chave="os2"]'),/ATRASADA.*15\/12\/2026 · 00:00/);
    assert.match(await texto('[data-chave="av"]'),/ATRASADA.*15\/12\/2026 · 12:00/);
    assert.match(await texto('[data-chave="os3"]'),/ATRASADA.*13:00/);
    assert.match(await texto('[data-chave="os5"]'),/15\/12\/2026 · sem horário/);
    assert.match(await texto('[data-chave="os7"]'),/Sem previsão/);
    assert.match(await texto('#ve-indicadores'),/4Atrasados/);
    await periodo('atrasados');
    assert.deepEqual(await ordem(),['os1','os2','av','os3']);
    await periodo('futuro');
    assert.deepEqual(await ordem(),['os6']);
    await periodo('hoje');
    assert.deepEqual(await ordem(),['os2','av','os3','os4','os5']);
    await periodo('dia');
    assert.deepEqual(await ordem(),['os1','os2','av','os3','os4','os5','os7']);
    await periodo('todos');
    assert.equal((await ordem()).length,8);
    // Combinar período e modalidade sem tocar nas rotas, inclusive pelo teclado.
    await p.select('#ve-filtro-fila','avulsa');
    await periodo('hoje');
    assert.deepEqual(await ordem(),['av']);
    await p.focus('#ve-periodo');
    await p.keyboard.press('ArrowDown');
    assert.equal(await p.$eval('#ve-periodo',el=>el.value),'futuro');
    assert.deepEqual(await ordem(),[]);
    await p.select('#ve-filtro-fila','todas');
    assert.deepEqual(await ordem(),['os6']);
    await periodo('todos');
    // A troca só do prazo deve atualizar a fila mesmo com a mesma assinatura das rotas.
    await p.evaluate(async()=>{
        dadosERP.propostas_os_setores.find(e=>e.id_int===4).hora='11:00:00';
        window.lerERP=t=>({data:dadosERP[t]});
        await tick();
    });
    await p.waitForSelector('[data-chave="os4"].ve-atrasada');
    assert.deepEqual(await ordem(),['os1','os2','os4','av','os3','os5','os6','os7']);
    await p.evaluate(async()=>{
        window.lerERP=t=>t==='propostas_os_setores'?{error:{}}:{data:dadosERP[t]};
        await EntregasPainel.abrir();
    });
    await p.waitForSelector('#ve-fila-info .ve-conflito');
    assert.match(await texto('[data-chave="os3"]'),/15\/12\/2026 · hora indisponível/);
    assert.equal(await p.$('[data-chave="os3"].ve-atrasada'),null);
    assert.match(await texto('[data-chave="os1"]'),/ATRASADA/);
    await p.evaluate(async()=>{
        window.lerERP=t=>t==='propostas_os'?{error:{}}:{data:dadosERP[t]};
        await EntregasPainel.abrir();
    });
    await p.waitForSelector('#ve-fila-info .ve-conflito');
    assert.match(await texto('[data-chave="os3"]'),/Prazo indisponível/);
    assert.equal((await ordem()).length,8);
    // Mesmo com a resposta antiga ainda em trânsito, vale a abertura mais recente.
    await p.evaluate(async()=>{
        window.lerERP=t=>t==='propostas_os'?new Promise(ok=>{
            window.anteriorERP=()=>ok({data:[{id_int:3,data_termino:'2026-12-01'}]});
        }):{data:dadosERP[t]};
        await EntregasPainel.abrir();
        window.lerERP=t=>({data:dadosERP[t]});
        await EntregasPainel.abrir();
    });
    await p.waitForSelector('[data-chave="os3"].ve-atrasada');
    await p.evaluate(()=>anteriorERP());
    assert.match(await texto('[data-chave="os3"]'),/15\/12\/2026 · 13:00/);
    await periodo('dia');
    await p.evaluate(()=>{
        document.querySelector('#ve-localizar input').value='OS 6';
        document.getElementById('ve-localizar').requestSubmit();
    });
    await p.waitForSelector('[data-chave="os6"].ve-selecionado');
    assert.equal(await p.$eval('#ve-periodo',el=>el.value),'todos');
    // Os contadores de cada aba e o mapa acompanham o mesmo período da fila.
    await p.evaluate(async()=>{
        itens.find(x=>x.chave==='os6').status_erp='EM PRODUCAO';
        Object.assign(itens.find(x=>x.chave==='os2'),{endereco_completo:false,endereco:''});
        await EntregasPainel.abrir();
    });
    await p.waitForSelector('[data-chave="os3"].ve-atrasada');
    await periodo('futuro');
    assert.deepEqual(await ordem(),[]);
    assert.match(await texto('#ve-grupos'),/Prontos0Produção1Conferir0/);
    assert.match(await texto('#ve-fila-itens'),/Há pedidos em Produção/);
    await p.click('#ve-grupos button:nth-child(2)');
    assert.deepEqual(await ordem(),['os6']);
    assert.equal(await p.$('.ve-item .ve-mais'),null);
    await periodo('atrasados');
    assert.match(await texto('#ve-grupos'),/Prontos4Produção0Conferir1/);
    await p.click('#ve-grupos button:nth-child(3)');
    assert.deepEqual(await ordem(),['os2']);
    await periodo('todos');
    await p.click('#ve-grupos button:nth-child(1)');
    // Mais de cem OS, sem consultar o ERP pedido a pedido.
    await p.evaluate(async()=>{
        const base=itens.find(p=>p.pedido===7);
        itens=Array.from({length:101},(_,i)=>({...base,pedido:200+i,chave:'lote'+i}));
        rotas=[];
        consultasERP.length=0;
        window.lerERP=(t,ids)=>({data:ids.includes('300')?[{id_int:300,
            ...(t==='propostas_os'?{data_termino:'2026-12-15'}:{hora:'10:45:00'})}]:[]});
        await EntregasPainel.abrir();
    });
    await p.waitForSelector('[data-chave="lote100"].ve-atrasada');
    assert.equal((await ordem())[0],'lote100');
    assert.deepEqual(await p.evaluate(()=>consultasERP.map(c=>c.ids.length).sort((a,b)=>a-b)),[1,1,100,100]);
    await p.evaluate(async()=>{
        window.Date=originalFila.Date;
        ({itens,rotas}=originalFila);
        delete window.lerERP;
        await EntregasPainel.abrir();
    });
}
