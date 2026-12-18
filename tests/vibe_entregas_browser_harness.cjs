/* Dados sinteticos, servidor local, nenhuma conexao ao ERP. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const os = require('node:os');
const puppeteer = require('puppeteer');
const root = path.resolve(__dirname, '../frontend');
(async () => {
  let atualizarCache=false;
  const server = http.createServer((req,res) => {
    const pathname = decodeURIComponent(new URL(req.url,'http://local').pathname);
    if(pathname==='/entregas/aba.html'){res.setHeader('Content-Type','text/html');return res.end('<title>Outra aba</title>');}
    const file = path.resolve(root, '.' + pathname, pathname.endsWith('/') ? 'index.html' : '');
    if(!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()){res.writeHead(404);res.end();return;}
    const mime = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
    res.setHeader('Content-Type',mime[path.extname(file)] || 'application/octet-stream');const body=fs.readFileSync(file);
    res.end(atualizarCache && pathname==='/entregas/sw.js'?body.toString().replace('vibe-entregas-v17','vibe-entregas-v18-teste'):body);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({headless:true});
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'vibe-entregas-test-'));
  try {
    const page = await browser.newPage(); await page.setBypassServiceWorker(true); const errors=[];const external=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.setRequestInterception(true);
    page.on('request',req=>{if(req.url().startsWith(base)||req.url().startsWith('blob:')||req.url().startsWith('data:'))req.continue();else{external.push(req.url());req.abort();}});
    await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true});

    await page.setRequestInterception(false);
    await page.setRequestInterception(true);
    page.removeAllListeners('request');
    const interceptar=req=>{
      if(req.url().endsWith('/entregas/api.js')) return req.respond({contentType:'text/javascript',body:`
        window.VibeEntregas={ativo:true,entrar:async()=>{localStorage.setItem('sessao-teste','ativa');return{id:'driver-a',email:'teste@example.invalid'};},restaurarSessao:async()=>localStorage.getItem('sessao-teste')?{id:'driver-a',email:'teste@example.invalid'}:null,sair:async()=>{localStorage.removeItem('sessao-teste');},
        minhas:async()=>window.fixture.filter(p=>p.estado==='minha'),listar:async()=>window.fixture.filter(p=>p.estado==='concluida'),
        rotasAtivas:async()=>[{id:'rota-teste',minha:true,iniciada_em:'2026-10-18',paradas:[{chave:'b',pedido:1002,entregue:fixture.find(x=>x.chave==='b')?.estado==='concluida',entregador:'Motorista teste'},{chave:'a',pedido:1001},{chave:'c',pedido:1003}]}],
        avisaComprador:(p,r)=>p.chave==='b'&&!p.avulsa&&r==='entregue',
        registrar:async(p)=>{if(window.falhar)throw Error('Falha de conexão simulada');window.fixture.find(x=>x.chave===p.chave).estado='concluida';return{confirmada:true,hora:new Date().toISOString(),avisoComprador:Promise.resolve('aguardando')};}};
        window.fixture=[{chave:'a',id:'1001',nome:'Cliente A',endereco:'Endereço A',estado:'minha',status_erp:'EM TRANSITO',volumes:1},{chave:'b',id:'1002',nome:'Cliente B',endereco:'Endereço B',estado:'minha',status_erp:'EM TRANSITO',volumes:2},{chave:'c',id:'1003',nome:'Cliente C',estado:'minha',status_erp:'EM PRODUCAO'}];
      `});
      if(req.url().startsWith(base)||req.url().startsWith('blob:')||req.url().startsWith('data:'))req.continue();else{external.push(req.url());req.abort();}
    };page.on('request',interceptar);
    const login=async()=>{await page.type('#email','teste@example.invalid');await page.type('#senha','senha-sintetica');await page.click('#login button');await page.waitForFunction(()=>document.querySelectorAll('.card').length===3);};
    await page.goto(base+'/entregas/',{waitUntil:'networkidle0'});await login();
    assert.equal(await page.$eval('#titulo',e=>e.textContent),'Minha rota');
    assert.match(await page.$eval('.proxima-entrega',e=>e.textContent),/1002/);
    assert.match(await page.$eval('footer',e=>e.textContent),/v17/);
    await page.evaluate(()=>{
      window.gps=[];
      VibeEntregas.posicao=async(id,acao,dados)=>{
        if(acao==='pendente')return gps.length?{}:{pedido:'g1'};
        gps.push({id,acao,dados});return {confirmada:true};
      };
      Object.defineProperty(navigator,'geolocation',{configurable:true,value:{
        getCurrentPosition(ok){ok({coords:{latitude:1,longitude:2,accuracy:10}});}
      }});
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForFunction(()=>gps.length===1);
    assert.equal(await page.evaluate(()=>gps[0].dados.p_precisao),10);
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    assert.equal(await page.evaluate(()=>gps.length),1);
    await page.type('#busca','1001');
    await page.waitForFunction(()=>document.querySelectorAll('.card').length===1);
    assert.equal(await page.$('.proxima-entrega'),null);
    await page.$eval('#busca',e=>{e.value='';e.dispatchEvent(new Event('input'));});
    await page.waitForFunction(()=>document.querySelectorAll('.card').length===3);
    assert.equal(await page.$$eval('.aguardando button',e=>e.length),0);
    assert.equal(await page.$eval('#identidade',e=>e.textContent),'Motorista teste');
    assert.equal(await page.$$eval('.card-envio img',els=>els.every(e=>e.src.endsWith('logo-motoboy.png'))),true);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.evaluate(()=>{
      const b=fixture[1];
      window.original={...b};
      Object.assign(b,{id:'AV-27',avulsa:true,tipo:'coleta',agendada_em:'2030-01-18T17:45:00Z',
        solicitante_login:'teste.demo',informacoes:'Portaria <teste>'});
    });
    await page.click('#atualizar');
    await page.waitForFunction(()=>document.querySelector('.proxima-entrega')?.textContent.includes('Coleta AV-27'));
    assert.match(await page.$eval('.agenda-av',e=>e.textContent),/teste.demo[\s\S]*14:45[\s\S]*Portaria <teste>/);
    await page.click('.proxima-entrega button');
    await page.waitForFunction(()=>document.getElementById('formulario').open);
    assert.match(await page.$eval('#form-titulo',e=>e.textContent),/Confirmar coleta/);
    assert.match(await page.$eval('#volumes-bloco',e=>e.textContent),/Coletei/);
    await page.click('#fechar');
    await page.evaluate(()=>fixture[1]=original);
    await page.click('#atualizar');
    await page.waitForFunction(()=>document.querySelector('.proxima-entrega')?.textContent.includes('1002'));
    const href=await page.$eval('.proxima-entrega a.route',e=>e.href);
    assert.equal(new URL(href).searchParams.get('dir_action'),'navigate');
    assert.equal(new URL(href).searchParams.get('travelmode'),'driving');
    await page.$eval('.proxima-entrega a.route',e=>{e.addEventListener('click',ev=>ev.preventDefault());e.click();});
    assert.equal(await page.$eval('#navegacao-atalho',e=>e.hidden),false);
    await page.click('#navegacao-entregar');await page.waitForFunction(()=>document.getElementById('formulario').open);
    assert.equal(await page.$eval('#resultado-bloco',e=>e.hidden),true);
    assert.equal(await page.$eval('#observacao-bloco',e=>e.open),false);
    await page.click('#fechar');await page.click('#navegacao-voltar');
    assert.equal(await page.$eval('#navegacao-atalho',e=>e.hidden),true);
    await page.click('.proxima-entrega button');await page.waitForFunction(()=>document.getElementById('formulario').open);await page.type('#recebedor','Pessoa teste');await page.click('#volumes');
    await page.click('#registro button[type=submit]');assert.match(await page.$eval('#erro',e=>e.textContent),/foto/);
    const foto=path.join(dir,'foto.png');
    const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=20;c.height=20;c.getContext('2d').fillRect(0,0,20,20);return c.toDataURL().split(',')[1];});
    fs.writeFileSync(foto,Buffer.from(png,'base64'));await(await page.$('#foto')).uploadFile(foto);
    await page.waitForFunction(async()=>!!(await RascunhosEntregas.ler('driver-a','b'))?.foto);
    assert.equal(await page.evaluate(()=>RascunhosEntregas.ler('driver-b','b')),undefined);
    await page.reload({waitUntil:'networkidle0'});await page.waitForFunction(()=>!document.getElementById('operacao').hidden && document.querySelectorAll('.card').length===3);assert.equal(await page.$eval('#login',e=>e.hidden),true);await page.click('.proxima-entrega button');
    await page.waitForFunction(()=>document.getElementById('formulario').open);
    assert.equal(await page.$eval('#recebedor',e=>e.value),'Pessoa teste');assert.equal(await page.$eval('#preview',e=>e.hidden),false);
    await page.evaluate(()=>window.falhar=true);await page.click('#registro button[type=submit]');await page.click('#confirmar');
    await page.waitForFunction(()=>document.getElementById('envio-erro').textContent.includes('Falha'));
    assert.match(await page.$eval('#confirmar-aviso',e=>e.textContent),/ChatGuru/);
    assert.equal(await page.$eval('#aviso-comprador',e=>e.hidden),true);
    assert.ok(await page.evaluate(()=>RascunhosEntregas.ler('driver-a','b')));
    await page.evaluate(()=>window.falhar=false);await page.click('#confirmar');
    await page.waitForFunction(()=>document.querySelectorAll('.card').length===2);
    assert.match(await page.$eval('#aviso-comprador',e=>e.textContent),/OS 1002.*Entrega confirmada.*ChatGuru aceitou/);
    assert.match(await page.$eval('.proxima-entrega',e=>e.textContent),/1001/);
    assert.equal(await page.evaluate(()=>RascunhosEntregas.ler('driver-a','b')),undefined);
    await page.evaluate(()=>{
      VibeEntregas.registrar=async(p,r)=>{window.enviada={p,r};return {confirmada:true,devolvida:true};};
    });
    await page.click('.proxima-entrega button:last-child');
    await page.waitForSelector('#formulario[open]');
    assert.equal(await page.$eval('#resultado',e=>e.value),'');
    await page.select('#resultado','ausente');
    await page.type('#observacao','   ');
    await page.click('#revisar-registro');
    assert.match(await page.$eval('#erro',e=>e.textContent),/observação/);
    await page.type('#observacao','Portaria fechada');
    await page.click('#revisar-registro');
    assert.match(await page.$eval('#confirmar-resumo',e=>e.textContent),/Portaria fechada/);
    await page.click('#confirmar');
    await page.waitForFunction(()=>document.getElementById('mensagem').textContent.includes('devolvido'));
    assert.equal(await page.evaluate(()=>enviada.p.rota_id),'rota-teste');
    assert.equal(await page.evaluate(()=>enviada.r.observacao),'Portaria fechada');
    await page.evaluate(()=>{VibeEntregas.rotasAtivas=async()=>[{minha:true,paradas:[{chave:'a',pedido:1001}]}];});
    await page.click('#atualizar');await page.waitForFunction(()=>document.getElementById('rota-progresso').textContent.includes('Rota pronta para iniciar'));
    assert.equal(await page.$$eval('.card button',e=>e.length),0);
    const avisos=[];
    let cancelar=false;
    page.on('dialog',d=>{avisos.push(d.message());return cancelar?d.dismiss():d.accept();});
    await page.evaluate(()=>{
      window.claimFail=true;window.startFail=true;
      VibeEntregas.listar=async()=>[{chave:'d',id:'1004',estado:'disponivel',status_erp:'EXPEDICAO',nome:'Disponivel teste'}];
      VibeEntregas.assumir=async()=>{if(claimFail)throw Error('Pedido ja atribuido');fixture.push({chave:'d',id:'1004',estado:'minha',status_erp:'EXPEDICAO'});return{confirmado:true};};
      VibeEntregas.iniciarRota=async()=>{if(startFail)throw Error('Google indisponivel');fixture.find(p=>p.chave==='a').status_erp='EM TRANSITO';VibeEntregas.rotasAtivas=async()=>[{minha:true,iniciada_em:'2026-10-19',paradas:[{chave:'a',pedido:1001}]}];return{confirmado:true};};
    });
    await page.click('[data-filtro="disponivel"]');await page.waitForFunction(()=>document.querySelector('.card button')?.textContent==='Assumir entrega');
    await page.evaluate(()=>{
      window.disponiveis=VibeEntregas.listar;
      window.rotaOriginal=VibeEntregas.rotasAtivas;
      VibeEntregas.rotasAtivas=async()=>[{minha:true,conferir:true,paradas:[{chave:'a'},{chave:'fora'}]}];
      VibeEntregas.listar=async(q,o,f,m,periodo)=>periodo==='futuro'?
        [{id:'AV-17',tipo:'coleta',avulsa:true,periodo,agendada_em:'2030-12-26T17:00:00Z',estado:'disponivel',status_erp:'EXPEDICAO'}]:
        [{id:'1004',estado:'disponivel',status_erp:'EXPEDICAO',periodo:'atrasados',prazo:'2026-11-21T00:00:00',prevista_em:'2026-11-21T16:00:00Z'}];
    });
    await page.click('#atualizar');
    await page.waitForSelector('#rota-ativa.conferir');
    assert.equal(await page.$eval('#iniciar-rota',b=>b.hidden),true);
    assert.equal(await page.$eval('.card button',b=>b.disabled),true);
    assert.match(await page.$eval('.card',e=>e.innerText),/Atrasada[\s\S]*Prazo solicitado · 21\/11\/2026 · 00:00[\s\S]*Chegada prevista/);
    await page.evaluate(()=>VibeEntregas.rotasAtivas=rotaOriginal);
    await page.select('#periodo','futuro');
    await page.waitForSelector('.tipo.coleta');
    assert.match(await page.$eval('.card',e=>e.innerText),/Próximos dias[\s\S]*expedição pode antecipar/);
    assert.equal(await page.$('.card button'),null);
    await page.evaluate(()=>VibeEntregas.listar=disponiveis);
    await page.select('#periodo','dia');
    await page.waitForSelector('.card button');
    await page.click('.card button');await page.waitForFunction(()=>document.getElementById('mensagem').textContent.includes('ja atribuido'));
    assert.equal(await page.$eval('.card button',e=>e.disabled),false);
    await page.evaluate(()=>claimFail=false);await page.click('.card button');await page.waitForFunction(()=>document.getElementById('mensagem').textContent.includes('atribuída a você'));
    assert.equal(await page.$eval('#titulo',e=>e.textContent),'Minha rota');
    await page.evaluate(()=>{
      const r=RotasEntregas.atual();
      r.paradas.push({avulsa:true,pedido:'AV-3',chave:'fora'});
      VibeEntregas.rotasAtivas=async()=>[r];
    });
    await page.click('#iniciar-rota');
    await page.waitForFunction(()=>document.getElementById('mensagem').textContent.includes('Confira a agenda'));
    await page.evaluate(()=>{
      RotasEntregas.atual().paradas.pop();
      Object.assign(fixture.find(p=>p.chave==='a'),{periodo:'futuro',prazo:'2030-12-26T15:30:00'});
    });
    cancelar=true;
    await page.click('#iniciar-rota');
    await page.waitForFunction(()=>document.getElementById('mensagem').textContent.includes('Saída cancelada'));
    assert.match(avisos.at(-1),/expedição antecipou[\s\S]*1001 · 26\/12\/2030 · 15:30/);
    cancelar=false;
    await page.click('#iniciar-rota');await page.waitForFunction(()=>document.getElementById('mensagem').textContent.includes('Google indisponivel'));
    assert.equal(await page.$eval('#iniciar-rota',e=>e.disabled),false);
    await page.evaluate(()=>startFail=false);await page.click('#iniciar-rota');await page.waitForFunction(()=>document.getElementById('mensagem').textContent.includes('Rota iniciada'));
    assert.equal(await page.$eval('#iniciar-rota',e=>e.hidden),true);
    await page.evaluate(()=>{
      fixture=[{chave:'m1',id:'2000',nome:'Motoboy',modalidade:'motoboy',estado:'minha',status_erp:'EM TRANSITO',endereco:'Rua Sintetica 10',volumes:1},{chave:'v1',id:'2001',nome:'Veppo A',modalidade:'veppo',estado:'minha',status_erp:'EM TRANSITO',endereco:'Destino Veppo 70',volumes:1},{chave:'v2',id:'2002',nome:'Veppo B',modalidade:'veppo',estado:'minha',status_erp:'EM TRANSITO',endereco:'Destino Veppo 70',volumes:2},{chave:'a1',id:'2003',nome:'Aereo',modalidade:'aereo',estado:'minha',status_erp:'EM TRANSITO',endereco:'Avenida Protásio Alves, 3908, Três Figueiras, Porto Alegre, RS, 91310-000, Brasil',volumes:1}];
      VibeEntregas.minhas=async(busca,modalidade)=>fixture.filter(p=>p.estado==='minha'&&(modalidade==='todas'||p.modalidade===modalidade));
      VibeEntregas.rotasAtivas=async()=>[{id:'rota-grupo',minha:true,iniciada_em:'2026-10-20',paradas:fixture.map(p=>({...p,pedido:p.id,entregue:p.estado==='concluida'}))}];
      VibeEntregas.registrar=async(p,r)=>{window.ultimoRepasse={pedidos:p.grupo.map(x=>x.id),rota:p.rota_id,recebedor:r.recebedor};for(const x of p.grupo)fixture.find(f=>f.chave===x.chave).estado='concluida';return{confirmada:true,tipo:'repasse'};};
    });
    await page.click('[data-modalidade="todas"]');await page.waitForFunction(()=>document.querySelectorAll('.card').length===4);
    await page.click('[data-modalidade="veppo"]');await page.waitForFunction(()=>document.querySelector('.card h2')?.textContent==='Pedido 2001');
    assert.equal(await page.$$eval('.card',e=>e.length),2);
    assert.equal(await page.$('.proxima-entrega'),null);
    assert.equal(await page.$eval('.tipo.repasse',e=>e.textContent),'Repasse');
    assert.ok(await page.$eval('.card-envio img',e=>e.src.endsWith('logo-veppo.png')));
    assert.match(await page.$eval('.card',e=>e.textContent),/Repassar 2 pedidos Veppo desta rota/);
    await page.type('#busca','2001');await page.waitForFunction(()=>document.querySelectorAll('.card').length===1);
    await page.click('.card button');await page.waitForFunction(()=>document.getElementById('formulario').open);
    assert.match(await page.$eval('#resumo',e=>e.textContent),/2001/);
    assert.equal(await page.$eval('#resultado',e=>e.disabled),true);
    await page.type('#recebedor','Recebedor transportadora');await page.click('#volumes');await(await page.$('#foto')).uploadFile(foto);
    await page.waitForFunction(()=>!document.getElementById('preview').hidden);
    await page.click('#registro button[type=submit]');assert.match(await page.$eval('#confirmar-aviso',e=>e.textContent),/não conclui a entrega ao cliente/);
    await page.click('#confirmar');await page.waitForFunction(()=>!!window.ultimoRepasse);
    assert.deepEqual(await page.evaluate(()=>ultimoRepasse.pedidos),['2001']);
    assert.equal(await page.evaluate(()=>ultimoRepasse.rota),'rota-grupo');
    await page.click('[data-modalidade="aereo"]');await page.waitForFunction(()=>document.querySelector('.card h2')?.textContent==='Pedido 2003');
    assert.ok(await page.$eval('.card-envio img',e=>e.src.endsWith('logo-azul.png')));
    assert.match(await page.$eval('#modalidade-info',e=>e.textContent),/Avenida Protásio Alves, 3908, Três Figueiras, Porto Alegre – RS, CEP 91310-000/);
    assert.equal(await page.$eval('.card .route',e=>new URL(e.href).searchParams.get('destination')),'Avenida Protásio Alves, 3908, Três Figueiras, Porto Alegre, RS, 91310-000, Brasil');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.evaluate(()=>{
      VibeEntregas.listar=async()=>[{chave:'a1',id:'2003',nome:'Aéreo',modalidade:'aereo',avulsa:false,estado:'concluida',status_erp:'ENTREGUE',
        registro:{resultado:'entregue',recebedor:null,hora:'2026-10-20T13:00:00Z'}}];
    });
    await page.click('[data-filtro="concluida"]');
    await page.waitForFunction(()=>document.querySelector('.card')?.textContent.includes('Confirmação do ERP'));
    assert.equal(await page.$eval('.tipo.entrega',e=>e.textContent),'Entrega');
    assert.doesNotMatch(await page.$eval('.card',e=>e.textContent),/Tentativa registrada|Repasse/);
    await page.evaluate(()=>RascunhosEntregas.salvar('driver-a','a',{recebedor:'Teste'}));
    await page.click('#sair');await page.waitForFunction(()=>document.getElementById('operacao').hidden);
    assert.equal(await page.evaluate(()=>RascunhosEntregas.ler('driver-a','a')),undefined);
    await page.reload({waitUntil:'networkidle0'});assert.equal(await page.$eval('#operacao',e=>e.hidden),true);assert.equal(await page.$eval('#login',e=>e.hidden),false);
    await login();
    await page.close();
    const reaberta=await browser.newPage();await reaberta.setBypassServiceWorker(true);await reaberta.setRequestInterception(true);reaberta.on('request',interceptar);
    await reaberta.goto(base+'/entregas/',{waitUntil:'networkidle0'});
    await reaberta.waitForFunction(()=>!document.getElementById('operacao').hidden && document.querySelectorAll('.card').length===3);
    assert.equal(await reaberta.$eval('#login',e=>e.hidden),true);
    await reaberta.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
    await reaberta.click('#versao');
    await reaberta.waitForFunction(()=>document.getElementById('versao-status').textContent.includes('atualizado'));
    assert.ok(await reaberta.evaluate(async()=> (await caches.keys()).includes('vibe-entregas-v17')));
    const aba=await browser.newPage();
    await aba.goto(base+'/entregas/aba.html');
    await aba.waitForFunction(()=>!!navigator.serviceWorker.controller);
    await reaberta.bringToFront();
    atualizarCache=true;
    reaberta.once('dialog',d=>d.dismiss());
    await reaberta.click('#versao');
    await reaberta.waitForFunction(()=>document.getElementById('versao-status').textContent.includes('pronta'));
    assert.equal(await reaberta.evaluate(async()=>!!(await navigator.serviceWorker.ready).waiting),true);
    reaberta.once('dialog',d=>d.accept());
    await Promise.all([reaberta.waitForNavigation(),reaberta.click('#versao')]);
    await reaberta.waitForFunction(async()=> (await caches.keys()).includes('vibe-entregas-v18-teste') && !document.getElementById('operacao').hidden);
    await aba.close();
    assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
    console.log('PASS: prazos, antecipação, conferência, atualização de versão, ordem ADM, próxima parada, produção bloqueada, rascunho com foto após recarregar, isolamento por usuário, falha/reenvio, próxima entrega, limpeza ao sair e layout móvel.');
  } finally {await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
