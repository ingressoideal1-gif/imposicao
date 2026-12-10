const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),puppeteer=require('puppeteer');
(async()=>{
 const browser=await puppeteer.launch({headless:true});
 try {
  const p=await browser.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));
  const root=path.resolve(__dirname,'..');const html=fs.readFileSync(path.join(root,'frontend/index.html'),'utf8');
  const section=html.match(/<section id="view-entregas"[\s\S]*?<\/section>/)[0];
  await p.setContent('<button id="nav-entregas"></button>'+section);
  await p.addStyleTag({path:path.join(root,'frontend/style.css')});
  await p.emulateTimezone('America/Manaus');
  const informacoes='<img src=x onerror="window.injetou=true">\nApresentar na portaria.';
  const coletaId='00000000-0000-4000-8000-000000000002';
  const motoristaId='00000000-0000-4000-8000-000000000091';
  await p.evaluate(()=>{
   window.role='operador';window.showView=id=>document.getElementById(id).classList.add('active');window.calls=0;window.fotos=0;window.legadas=0;
   window.exclusoes=[];window.exclusaoFalhou=true;
   window.rows=[{pedido:1001,chave:'00000000-0000-4000-8000-000000001001',cliente:'<img src=x onerror="window.injetou=true">',status_erp:'EXPEDICAO',entregador:'Motorista teste',foto:'pasta/foto.jpg',tentativas:[{registrada_em:new Date().toISOString(),motivo:'ausente',observacao:'Teste'}]}];
   window.vibeClient={
    auth:{getSession:async()=>({data:{session:{}}})},
    rpc:async (nome,args)=>{
     if(nome==='ve_entregas_permissoes')return{data:{consultar:['admin','atendimento'].includes(role),editar:role==='admin'}};
     if(nome==='ve_rotas_status')return{data:[]};
     if(nome==='ve_admin_excluir_avulsa'){
      exclusoes.push(args);
      if(exclusaoFalhou)return{error:{message:'A coleta foi alterada em outra sessão.'}};
      window.rows=rows.filter(row=>row.chave!==args.p_id);
      return{data:{confirmado:true,id:args.p_id}};
     }
     if(nome==='ve_acompanhar_modalidades'){
      window.legadas++;
      return window.migracaoPendente?{data:window.rows.slice(0,1)}:{error:{code:'PGRST202'}};
     }
     if(nome!=='ve_acompanhar_modalidades_agendadas')throw Error('RPC inesperado: '+nome);
     window.calls++;
     if(window.pendente)return new Promise(resolve=>{window.resolver=resolve});
     return window.erro||window.migracaoPendente?{error:{code:'PGRST202'}}:{data:window.rows};
    },
    storage:{from:()=>({createSignedUrl:async()=>{window.fotos++;return{data:{signedUrl:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jOuoAAAAASUVORK5CYII='}};}})}
   };
  });
  await p.evaluate((informacoes,coletaId,motoristaId)=>rows.push(
   {pedido:'AV-2',chave:coletaId,cliente:'Local sintético',avulsa:true,tipo:'coleta',agendada_em:'2030-01-17T18:45:00Z',solicitante_login:'solicitante@example.test',informacoes,status_erp:'EM TRANSITO',entregador_id:motoristaId,entregador:'Motorista teste'},
   {pedido:'AV-3',cliente:'Local legado',avulsa:true},
   {pedido:'AV-4',chave:'00000000-0000-4000-8000-000000000004',cliente:'Local concluído',avulsa:true,tipo:'entrega',status_erp:'EXPEDICAO',concluida_em:'2030-01-17T19:00:00Z'}
  ),informacoes,coletaId,motoristaId);
  const script=fs.readFileSync(path.join(root,'frontend/script.js'),'utf8').split('// INICIO PAINEL ENTREGAS')[1].split('// FIM PAINEL ENTREGAS')[0];await p.addScriptTag({content:script});
  await p.evaluate(()=>showView('view-entregas'));assert.equal(await p.evaluate(()=>calls),0);
  await p.evaluate(async()=>{role='admin';await EntregasAcesso.atualizar();showView('view-entregas')});await p.waitForFunction(()=>document.querySelector('#ve-linhas button'));
  assert.equal(await p.$eval('#ve-linhas',e=>e.querySelectorAll('img').length),0);assert.equal(await p.evaluate(()=>window.injetou),undefined);
  assert.equal(await p.$eval('#ve-linhas tr:first-child',e=>e.classList.contains('ve-pedido-avulso')),false);
  const avulsa=await p.$eval('#ve-linhas tr:nth-child(2).ve-pedido-avulso',e=>e.textContent);
  const tituloAvulsa=await p.$eval('#ve-linhas tr:nth-child(2) .ve-titulo-avulsa',e=>e.textContent);
  assert.equal(tituloAvulsa,'Coleta · solicitante@example.test');
  assert.match(await p.$eval('#ve-linhas tr:nth-child(2) td:first-child',e=>e.textContent),/AV-2.*Local sintético/);
  const cores=await p.$$eval('#ve-linhas tr td:first-child',els=>els.map(e=>getComputedStyle(e).backgroundColor));
  assert.notEqual(cores[0],cores[1]);
  assert.match(avulsa,/17\/01\/(?:20)?30.*15:45/);
  assert.match(await p.$eval('#ve-linhas tr:nth-child(3) td:first-child',e=>e.textContent),/AV-3.*Local legado/);
  await p.click('#ve-linhas tr:nth-child(2) button');
  assert.match(await p.$eval('#ve-historico',e=>e.textContent),/Apresentar na portaria\./);
  assert.equal(await p.$$eval('#ve-historico img',e=>e.length),0);
  assert.equal(await p.evaluate(()=>window.injetou),undefined);
  await p.click('#ve-fechar');
  await p.click('#ve-linhas button');
  assert.equal(await p.$eval('#ve-excluir-avulsa',e=>e.checkVisibility()),false);
  await p.waitForFunction(()=>!document.getElementById('ve-comprovante').hidden);assert.equal(await p.evaluate(()=>fotos),1);
  await p.click('#ve-fechar');await p.waitForFunction(()=>!document.getElementById('ve-comprovante').getAttribute('src'));
  await p.click('#ve-linhas tr:nth-child(4) button');
  assert.equal(await p.$eval('#ve-excluir-avulsa',e=>e.checkVisibility()),false);
  await p.click('#ve-fechar');
  await p.evaluate(async()=>{role='atendimento';await EntregasAcesso.atualizar();showView('view-entregas');});
  await p.waitForSelector('#ve-linhas tr:nth-child(2) button');
  await p.click('#ve-linhas tr:nth-child(2) button');
  assert.equal(await p.$eval('#ve-excluir-avulsa',e=>e.checkVisibility()),false);
  await p.click('#ve-fechar');
  await p.evaluate(async()=>{role='admin';await EntregasAcesso.atualizar();showView('view-entregas');});
  await p.waitForSelector('#ve-linhas tr:nth-child(2) button');
  await p.click('#ve-linhas tr:nth-child(2) button');
  assert.equal(await p.$eval('#ve-excluir-avulsa',e=>e.checkVisibility()),true);
  await p.click('#ve-excluir-avulsa');
  assert.equal(await p.$eval('#ve-excluir-avulsa-confirmar',e=>e.checkVisibility()),true);
  assert.equal(await p.$eval('#ve-excluir-avulsa-pergunta',e=>e.textContent),'Excluir coleta AV-2? A parada será retirada da rota.');
  assert.equal(await p.evaluate(()=>exclusoes.length),0);
  await p.click('#ve-excluir-avulsa-cancelar');
  assert.equal(await p.$eval('#ve-excluir-avulsa-confirmar',e=>e.checkVisibility()),false);
  assert.equal(await p.evaluate(()=>exclusoes.length),0);
  await p.click('#ve-excluir-avulsa');await p.click('#ve-excluir-avulsa-confirmar');
  await p.waitForFunction(()=>document.getElementById('ve-excluir-avulsa-status').textContent.includes('outra sessão'));
  assert.equal(await p.$eval('#ve-detalhe',e=>e.open),true);
  assert.match(await p.$eval('#ve-linhas',e=>e.textContent),/AV-2/);
  await p.evaluate(()=>{exclusaoFalhou=false;});
  if(!await p.$eval('#ve-excluir-avulsa-confirmar',e=>e.checkVisibility()))await p.click('#ve-excluir-avulsa');
  await p.click('#ve-excluir-avulsa-confirmar');
  await p.waitForFunction(()=>!document.getElementById('ve-detalhe').open&&!document.getElementById('ve-linhas').textContent.includes('AV-2')&&document.getElementById('ve-mensagem').textContent.includes('AV-2'));
  assert.equal(await p.$eval('#ve-mensagem',e=>e.textContent),'Coleta AV-2 excluída.');
  const requisicao={p_id:coletaId,p_entregador_anterior:motoristaId};
  assert.deepEqual(await p.evaluate(()=>exclusoes),[requisicao,requisicao]);
  assert.match(await p.$eval('#ve-linhas',e=>e.textContent),/AV-3/);
  await p.evaluate(()=>{window.migracaoPendente=true;return EntregasPainel.abrir()});
  assert.equal(await p.evaluate(()=>legadas),1);
  assert.equal(await p.$$eval('#ve-linhas tr',els=>els.length),1);
  assert.match(await p.$eval('#ve-linhas',e=>e.textContent),/1001/);
  await p.evaluate(()=>{window.migracaoPendente=false;});
  const calls=await p.evaluate(()=>window.calls);await p.click('#ve-demo');assert.equal(await p.evaluate(()=>window.calls),calls);assert.match(await p.$eval('#ve-mensagem',e=>e.textContent),/DEMONSTRAÇÃO/);
  await p.evaluate(()=>{erro=true;document.getElementById('ve-filtros').requestSubmit()});await p.waitForFunction(()=>document.getElementById('ve-mensagem').textContent.includes('não implantada'));
  await p.evaluate(()=>{erro=false;pendente=true;EntregasPainel.abrir()});await p.waitForFunction(()=>typeof window.resolver==='function');
  await p.evaluate(async()=>{role='operador';await EntregasAcesso.atualizar();resolver({data:rows})});await p.evaluate(()=>new Promise(resolve=>setTimeout(resolve,30)));
  assert.equal(await p.$$eval('#ve-linhas tr',els=>els.length),0);assert.deepEqual(errors,[]);
  console.log('PASS: agendamento e destaque, detalhes seguros, exclusão confirmada, erro e reenvio, permissões, fallback e comprovante.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
