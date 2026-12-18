/* Execução das entregas atribuídas no Imposition. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const labels = { disponivel: 'Disponíveis', minha: 'Minha rota', concluida: 'Concluídas' };
  const reasons = { repasse: 'Repassado à transportadora', entregue: 'Entregue', ausente: 'Destinatário ausente', endereco: 'Endereço incorreto', recusa: 'Entrega recusada' };
  let pedidos = [], filtro = 'minha', atual = null, foto = null, fotoURL = '', carregandoFoto = false, enviando = false, instalacao;
  let usuario = null, modalidade = 'todas', destinoNavegacao = null;
  let demo = true, offset = 0, consulta = 0, operacao = null, debounce, fotoLeitura = 0;
  $('periodo').onchange = () => { offset=0; carregar(); };
  async function carregar() {
    if (demo) { render(); return; }
    const sequencia = ++consulta;
    $('periodo-bloco').hidden = filtro !== 'disponivel';
    try {
      const [rows] = await Promise.all([filtro === 'minha' ? VibeEntregas.minhas('', modalidade) : VibeEntregas.listar($('busca').value.trim(), offset, filtro, modalidade, $('periodo').value), RotasEntregas.carregar()]);
      if (sequencia !== consulta) return;
      pedidos = filtro === 'minha' ? rows : rows.slice(0, 50); $('paginacao').hidden=filtro === 'minha'; $('proxima').disabled = rows.length <= 50; $('anterior').disabled = offset === 0; render();
    } catch (e) { if(sequencia === consulta) { pedidos = []; RotasEntregas.limpar(); render(); aviso(e.message); } }
  }
  async function abrirSessao(conta) {
    usuario=conta;demo=false;offset=0;filtro='minha';$('periodo').value='dia';
    $('inicio').hidden=true;$('login').hidden=true;$('operacao').hidden=false;$('aviso-demo').hidden=true;
    $('identidade').textContent=usuario.email||'Entregador';$('paginacao').hidden=false;await carregar();
  }
  $('login').hidden = !VibeEntregas.ativo;
  $('login').onsubmit = async event => {
    event.preventDefault(); const b = $('login').querySelector('button'); b.disabled = true; $('login-erro').textContent = '';
    try {
      await abrirSessao(await VibeEntregas.entrar($('email').value.trim(), $('senha').value));
    } catch (e) { $('login-erro').textContent = e.message; }
    finally { $('senha').value = ''; b.disabled = false; }
  };
  $('anterior').onclick = () => { offset = Math.max(0, offset - 50); carregar(); };
  $('proxima').onclick = () => { offset += 50; carregar(); };
  function text(tag, value, cls) { const el = document.createElement(tag); el.textContent = value; if (cls) el.className = cls; return el; }
  function aviso(value) { $('mensagem').textContent = value; }
  function botao(label, acao) { const b = text('button', label); b.type = 'button'; b.onclick = acao; return b; }
  const coleta = p => p?.tipo === 'coleta';
  const horario = v => new Date(v).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'});
  function instrucoes(p) {
    return [p.solicitante_login && 'Solicitante · '+p.solicitante_login,
      p.agendada_em && 'Agendamento · '+horario(p.agendada_em)+' (Brasília)',p.informacoes].filter(Boolean).join('\n');
  }
  const repasse = p => ['veppo','aereo'].includes(p.modalidade) && p.registro?.resultado!=='entregue';
  const tipo = p => coleta(p) ? 'Coleta' : repasse(p) ? 'Repasse' : 'Entrega';
  function prazo(p) {
    if (!p.prazo) return '';
    const [dia,hora]=p.prazo.split('T');
    return dia.split('-').reverse().join('/') + (hora ? ' · '+hora.slice(0,5) : ' · sem horário');
  }
  function mostrarPrazo(card,p) {
    if(p.estado==='concluida')return;
    const titulo = {futuro:'Próximos dias',hoje:'Hoje',atrasados:'Atrasada'}[p.periodo];
    if (titulo) card.append(text('strong',titulo,'periodo '+p.periodo));
    if (!p.avulsa) card.append(text('p',prazo(p)?'Prazo solicitado · '+prazo(p)+' (Brasília)':'Sem prazo informado','prazo'));
    if (p.periodo==='futuro' && p.estado==='disponivel') {
      card.append(text('p','Só a expedição pode antecipar esta parada.','orientacao'));
    }
  }
  function render() {
    window.RotasEntregas?.atualizar();
    const rotaAtiva = RotasEntregas.atual();
    const proxima = rotaAtiva?.paradas?.find(p=>!p.entregue)?.chave;
    const impedimento=rotaAtiva?.conferir ? 'Confira a rota com a expedição.' :
      rotaAtiva?.iniciada_em && proxima ? 'Finalize a rota atual antes de assumir outra parada.' :
      proxima && rotaAtiva.paradas.length>=20 ? 'A rota atingiu o limite de 20 paradas.' : '';
    const ordem = new Map((rotaAtiva?.paradas || []).map((p,i)=>[p.chave,i]));
    $('titulo').textContent = labels[filtro];
    document.querySelectorAll('[data-modalidade]').forEach(b=>b.onclick=()=>{
    modalidade=b.dataset.modalidade;offset=0;consulta++;pedidos=[];
    document.querySelectorAll('[data-modalidade]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));
    $('busca').value='';$('modalidade-info').textContent=['todas','motoboy'].includes(modalidade)?'Expedição do dia + Prontos para Expedir.':
      (modalidade==='veppo'?'Veppo · CEP 90035-040, nº 70.':'Aéreo · Avenida Protásio Alves, 3908, Três Figueiras, Porto Alegre – RS, CEP 91310-000.')+' Pedidos incluídos individualmente na sua rota, junto com Motoboy.';
    render();carregar();
  });
  document.querySelectorAll('[data-filtro]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.filtro === filtro)));
    const busca = $('busca').value.trim().toLowerCase();
    const rows = pedidos.filter(p => p.estado === filtro && String(p.id).toLowerCase().includes(busca)).sort((a,b)=>(ordem.get(a.chave) ?? 999)-(ordem.get(b.chave) ?? 999));
    $('contador').textContent = `${rows.length} pedido${rows.length === 1 ? '' : 's'}`;
    $('lista').replaceChildren();
    if (impedimento && !rotaAtiva.conferir && filtro==='disponivel') $('lista').append(text('p',impedimento,'notice'));
    if (!rows.length && filtro==='disponivel') $('lista').append(text('p','Nenhuma parada disponível com estes filtros.','empty'));
    for (const p of rows) {
      const card = text('article', '', 'card');
      if (p.nova_tentativa && p.estado==='minha') {
        const t=p.nova_tentativa;
        card.append(text('p',t.numero+'ª TENTATIVA · '+reasons[t.motivo]+' · '+t.observacao,'retorno'));
      }
      const liberada = !rotaAtiva?.conferir && !!rotaAtiva?.iniciada_em && ordem.has(p.chave) && p.status_erp === 'EM TRANSITO';
      if (p.estado === 'minha' && p.chave === proxima && liberada) { card.classList.add('proxima-entrega'); card.append(text('p', coleta(p)?'PRÓXIMA COLETA':repasse(p)?'PRÓXIMO REPASSE':'PRÓXIMA ENTREGA', 'eyebrow')); }
      if (['NOVO','AGUARDANDO','EM PRODUCAO'].includes(p.status_erp)) { card.classList.add('aguardando'); card.append(text('p','Aguardando produção')); }
      card.append(text('span', p.estado === 'concluida' ? (p.registro?.resultado==='repasse'?'Repasse confirmado':demo ? 'Entrega simulada' : coleta(p)?'Coleta confirmada':'Entrega confirmada') : p.estado === 'minha' ? (p.status_erp === 'EM TRANSITO' ? 'Em deslocamento' : 'Aguardando início da rota') : (p.status_erp==='EXPEDICAO'?'Pronto para Expedir':'Expedição do dia · aguardando produção'), 'tag'), text('h2', `${coleta(p)?'Coleta':String(p.id).startsWith('AV-')?'Entrega':'Pedido'} ${p.id}`), text('p', p.nome), text('p', p.endereco), text('p', p.volumes == null ? 'Volumes não informados' : `${p.volumes} volume${p.volumes === 1 ? '' : 's'}`), text('p', p.nota));
      mostrarPrazo(card,p);
      if (instrucoes(p)) card.append(text('p',instrucoes(p),'agenda-av'));
      const envio = text('div', '', 'card-envio'), nomeEnvio = p.modalidade==='veppo'?'Veppo':p.modalidade==='aereo'?'Aéreo · Azul':'Motoboy';
      const logo = document.createElement('img'); logo.src = p.modalidade==='veppo'?'logo-veppo.png':p.modalidade==='aereo'?'logo-azul.png':'logo-motoboy.png'; logo.alt='';
      logo.onerror=()=>{logo.hidden=true;};envio.append(logo,text('span',nomeEnvio),text('span',tipo(p),'tipo '+(coleta(p)?'coleta':repasse(p)?'repasse':'entrega')));card.prepend(envio);
      if (p.prevista_em) card.append(text('p', 'Chegada prevista · '+horario(p.prevista_em)+' (Brasília)'));
      if (p.registro) card.append(text('p', `${coleta(p)&&p.registro.resultado==='entregue'?'Coletado':reasons[p.registro.resultado]} · ${p.registro.recebedor || (p.registro.resultado==='entregue' && !p.avulsa && p.status_erp==='ENTREGUE' ? 'Confirmação do ERP' : 'Tentativa registrada')} · ${new Date(p.registro.hora).toLocaleString('pt-BR')}`));
      const actions = text('div', '', 'actions');
      const rota = text('a', 'Navegar agora', 'route'); rota.href = 'https://www.google.com/maps/dir/?api=1&dir_action=navigate&travelmode=driving&destination=' + encodeURIComponent(p.endereco); rota.target = '_blank'; rota.rel = 'noopener noreferrer';
      rota.onclick=()=>{destinoNavegacao=p.chave;atualizarAtalho();};
      if (p.endereco && p.endereco.trim() && (liberada || p.estado === 'concluida')) actions.append(rota);
      else if(!p.endereco?.trim()) card.append(text('p', 'Endereço não informado. Confira com a expedição.'));
      if (p.estado === 'minha' && liberada) {
        if (['veppo','aereo'].includes(p.modalidade)) {
          const grupo=pedidos.filter(x=>x.estado==='minha'&&x.modalidade===p.modalidade&&ordem.has(x.chave)&&x.status_erp==='EM TRANSITO');
          const repassar=itens=>abrir({...p,id:itens.map(x=>x.id).join(', '),grupo:itens,rota_id:rotaAtiva.id,volumes:itens.every(x=>Number.isFinite(x.volumes))?itens.reduce((n,x)=>n+x.volumes,0):null});
          actions.append(botao('Informar repasse deste pedido',()=>repassar([p])));
          if(grupo.length>1&&p===grupo[0])actions.append(botao(`Repassar ${grupo.length} pedidos ${p.modalidade==='veppo'?'Veppo':'Aéreo'} desta rota`,()=>repassar(grupo)));
        } else {
          actions.append(botao(coleta(p)?'Informar coleta':'Informar entrega', () => abrir(p))); actions.append(botao(coleta(p)?'Não consegui coletar':'Não consegui entregar', () => abrir(p, coleta(p)?'ausente':'')));
        }
      }
      if(p.estado==='disponivel' && p.status_erp==='EXPEDICAO' && !demo && p.periodo!=='futuro'){
        const b=botao('Assumir '+tipo(p).toLowerCase(),()=>assumir(p,b));
        b.disabled=enviando || !!impedimento;
        actions.append(b);
      }
      card.append(actions); $('lista').append(card);
    }
    atualizarAtalho();
    if (!rows.length) $('lista').append(text('p', busca ? 'Nenhum pedido encontrado para esse número.' : 'Nenhum pedido nesta lista.', 'empty'));
  }
  let ultimoAviso;
  async function acompanharAviso(pedido, envio) {
    const painel=$('aviso-comprador'), dono=usuario;
    if(!painel)return;
    ultimoAviso=envio;
    const titulo='OS '+pedido+' · Entrega confirmada. ';
    painel.textContent=titulo+'Solicitando aviso ao comprador…';
    painel.hidden=false;
    const estado=await envio;
    if(usuario!==dono || ultimoAviso!==envio)return;
    const respostas={
      aguardando:'O ChatGuru aceitou o aviso. Recebimento ainda não confirmado.',
      enviado:'Aviso enviado pelo ChatGuru.',
      sem_contato:'Aviso não enviado. Peça à expedição para conferir o comprador no Vibe.',
      ocupado:'Conversa ocupada. Avise a expedição.',
      falhou:'O ChatGuru recusou o aviso. Avise a expedição.',
      indisponivel:'Aviso indisponível. Peça à expedição para conferir a entrega e a autorização de WhatsApp no Vibe.'
    };
    painel.textContent=titulo+(respostas[estado] || 'Aviso sem confirmação. Consulte a expedição. Não repita a entrega.');
  }

  function atualizarAtalho(){
    const p=pedidos.find(x=>x.chave===destinoNavegacao && x.estado==='minha' && x.status_erp==='EM TRANSITO');
    $('navegacao-atalho').hidden=!p;
    $('navegacao-entregar').textContent=p?'Informar '+tipo(p).toLowerCase():'Informar entrega';
    if(p)$('navegacao-pedido').textContent=`Destino: ${p.id} · ${p.nome || ''}`;
  }
  $('navegacao-voltar').onclick=()=>{destinoNavegacao=null;atualizarAtalho();$('lista').scrollIntoView({block:'start'});};
  $('navegacao-entregar').onclick=()=>{
    const p=pedidos.find(x=>x.chave===destinoNavegacao),r=RotasEntregas.atual();
    if(!p || p.estado!=='minha' || p.status_erp!=='EM TRANSITO' || r?.conferir || !r?.iniciada_em || !r.paradas?.some(x=>x.chave===p.chave)){atualizarAtalho();return;}
    abrir(['veppo','aereo'].includes(p.modalidade)?{...p,grupo:[p],rota_id:r.id}:p);
  };
  async function assumir(p, b) {
    if(enviando || demo || p.periodo==='futuro' || RotasEntregas.atual()?.conferir)return;
    if(!confirm(`Assumir ${tipo(p).toLowerCase()} · ${p.id}? A parada será incluída na sua rota.`))return;
    enviando=true;b.disabled=true;const dono=usuario?.id;
    try{await VibeEntregas.assumir(p.chave);if(usuario?.id!==dono)return;filtro='minha';offset=0;await carregar();aviso(coleta(p)?'Coleta atribuída a você. Confira sua rota antes de iniciar.':repasse(p)?'Repasse atribuído a você. Confira sua rota antes de iniciar.':'Entrega atribuída a você. Confira sua rota antes de iniciar.');}
    catch(e){if(usuario?.id===dono){await carregar();aviso(e.message);}}
    finally{enviando=false;b.disabled=false;if(usuario?.id===dono)render();}
  }
  $('iniciar-rota').onclick=async()=>{
    const rota=RotasEntregas.atual();if(enviando||demo||!rota||rota.iniciada_em||rota.conferir)return;

    enviando=true;$('iniciar-rota').disabled=true;const dono=usuario?.id;aviso('Calculando previsões e iniciando a rota…');
    try{
      // Revalidar inclusive as modalidades ocultas antes de confirmar a saída.
      const [itens,rotas]=await Promise.all([VibeEntregas.minhas('','todas'),VibeEntregas.rotasAtivas()]);
      if(usuario?.id!==dono || RotasEntregas.atual()?.id!==rota.id)return;
      const atualizada=rotas.find(r=>r.minha && r.id===rota.id);
      if(!atualizada || atualizada.iniciada_em || atualizada.conferir) {
        await carregar();
        throw Error('A rota mudou ou está em conferência. Confira com a expedição antes de sair.');
      }
      const agenda=[], futuras=[];
      for(const parada of atualizada.paradas.filter(p=>!p.entregue)){
        const item=itens.find(x=>x.chave===parada.chave);
        const av=parada.avulsa || String(parada.pedido).startsWith('AV-');
        if(!item || (av && !Object.hasOwn(item,'agendada_em')))throw Error('Confira a agenda com a expedição antes da saída.');
        const data=av && item.agendada_em ? horario(item.agendada_em) : prazo(item) || 'Sem horário';
        const linha=[tipo(item),item.id,data].join(' · ');
        if(item.periodo==='futuro') futuras.push(linha);
        else if(av) agenda.push(linha);
      }
      const alerta=futuras.length ? ['A expedição antecipou estas paradas. Confira os prazos de Brasília.',...futuras].join('\n') : '';
      if(!confirm(['Iniciar sua rota? Os pedidos passarão para em deslocamento.',alerta,agenda.join('\n')].filter(Boolean).join('\n\n'))) {aviso('Saída cancelada.');return;}
      await VibeEntregas.iniciarRota(rota.id);if(usuario?.id!==dono)return;await carregar();aviso('Rota iniciada. Siga para a próxima parada.');}
    catch(e){if(usuario?.id===dono)aviso(e.message);}
    finally{enviando=false;$('iniciar-rota').disabled=false;}
  };
  function limparFoto() { fotoLeitura++; carregandoFoto = false; if (fotoURL) URL.revokeObjectURL(fotoURL); fotoURL = ''; foto = null; $('preview').hidden = true; $('preview').removeAttribute('src'); $('foto-rotulo').textContent='Tirar foto do comprovante'; $('foto-status').textContent='Fotografe o pacote no local da entrega.'; }
  async function abrir(p, motivo = 'entregue') { atual = {...p,rota_id:p.rota_id || RotasEntregas.atual()?.id}; operacao = crypto.randomUUID(); $('registro').reset(); $('observacao-bloco').open=false; limparFoto(); $('erro').textContent = ''; $('resumo').textContent = `${p.grupo?'Repasse do grupo · ':''}${p.id} · ${p.volumes == null ? 'Volumes não informados' : p.volumes + ' volume(s)'} · ${p.nome}`; $('resultado').value = motivo; $('resultado').disabled=!!p.grupo; $('resultado').querySelector('[value="entregue"]').textContent=p.grupo?'Repasse à transportadora':coleta(p)?'Coletado':'Entregue';
    $('resultado').querySelector('[value="recusa"]').textContent=coleta(p)?'Coleta recusada':'Entrega recusada';
    $('recebimento').querySelector('label').textContent=coleta(p)?'Nome de quem entregou os volumes':'Nome de quem recebeu';
    $('volumes-texto').textContent=coleta(p)?' Coletei todos os volumes':' Entreguei todos os volumes';
    if(instrucoes(p))$('resumo').textContent+='\n'+instrucoes(p);
    if(coleta(p))$('foto-status').textContent='Fotografe os volumes no local da coleta.';
    try { const r = await RascunhosEntregas.ler(usuario.id, p.chave); if(r && r.rota_id===atual.rota_id && (motivo==='entregue')===(r.resultado==='entregue')) { operacao=r.operacao; for(const id of ['resultado','recebedor','observacao']) $(id).value=r[id]; $('volumes').checked=r.volumes; foto=r.foto; if(foto){fotoURL=URL.createObjectURL(foto);$('preview').src=fotoURL;$('preview').hidden=false;} $('erro').textContent='Rascunho recuperado. Confira antes de confirmar.'; } } catch { $('erro').textContent='Não foi possível recuperar o rascunho neste aparelho.'; }
    if(p.grupo)$('resultado').value='entregue';
    $('observacao-bloco').open=!!$('observacao').value; resultado(); $('formulario').showModal(); if($('resultado').value==='entregue')$('recebedor').focus(); }
  function resultado() { const entregue = $('resultado').value === 'entregue'; $('recebimento').hidden = !entregue; $('foto-bloco').hidden = !entregue; $('recebedor').required = entregue; $('volumes').required = entregue;
    const devolver=!entregue && !coleta(atual);
    $('resultado').querySelector('[value="entregue"]').disabled=devolver;
    $('resultado').required=devolver;
    $('observacao').required=devolver;
    $('observacao-bloco').querySelector('summary').textContent=devolver?'Observação obrigatória':'Adicionar observação (opcional)';
    if(devolver)$('observacao-bloco').open=true;
    $('resultado-bloco').hidden=entregue; $('volumes-bloco').hidden=!entregue;
    $('form-titulo').textContent=atual?.grupo?'Confirmar repasse':coleta(atual)?(entregue?'Confirmar coleta':'Não consegui coletar'):entregue?'Confirmar entrega':'Não consegui entregar';
    $('revisar-registro').textContent=entregue?'Continuar':'Revisar tentativa';
    if(foto){$('foto-rotulo').textContent='Trocar foto';$('foto-status').textContent='Foto pronta para enviar.';}
  }
  $('resultado').onchange = () => { resultado(); salvarRascunho(); };
  async function salvarRascunho(){ if(!atual || !usuario) return; try { await RascunhosEntregas.salvar(usuario.id, atual.chave, {operacao,rota_id:atual.rota_id,resultado:$('resultado').value,recebedor:$('recebedor').value,observacao:$('observacao').value,volumes:$('volumes').checked,foto}); } catch { $('erro').textContent='Rascunho não salvo neste aparelho. Mantenha a tela aberta até confirmar.'; } }
  $('registro').addEventListener('input', salvarRascunho);
  $('foto').onchange = async () => {
    limparFoto(); $('erro').textContent = '';
    const file = $('foto').files[0]; if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) { $('erro').textContent = 'Escolha uma foto JPEG, PNG ou WebP de até 10 MB.'; $('foto').value = ''; return; }
    carregandoFoto = true; $('foto-status').textContent='Preparando foto…'; const leitura = fotoLeitura;
    try {
      const imagem = await createImageBitmap(file);
      if(leitura !== fotoLeitura) { imagem.close(); return; }
      if (imagem.width * imagem.height > 48000000) throw new Error('Imagem muito grande.');
      const scale = Math.min(1, 1600 / Math.max(imagem.width, imagem.height));
      const canvas = document.createElement('canvas'); canvas.width = Math.round(imagem.width * scale); canvas.height = Math.round(imagem.height * scale);
      canvas.getContext('2d').drawImage(imagem, 0, 0, canvas.width, canvas.height); imagem.close();
      const pronta = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .82));
      if(leitura !== fotoLeitura) return;
      foto = pronta;
      if (!foto) throw new Error('Foto inválida.');
      fotoURL = URL.createObjectURL(foto); $('preview').src = fotoURL; $('preview').hidden = false; $('foto-rotulo').textContent='Trocar foto'; $('foto-status').textContent='Foto pronta para enviar.';
    } catch { if(leitura === fotoLeitura) { $('erro').textContent = 'Não foi possível abrir a foto. Tire outra ou escolha uma imagem compatível.'; $('foto').value = ''; } }
    finally { if(leitura === fotoLeitura) { carregandoFoto = false; await salvarRascunho(); } }
  };
  $('registro').onsubmit = event => {
    event.preventDefault(); $('erro').textContent = '';
    if (carregandoFoto) { $('erro').textContent = 'Aguarde o processamento da foto.'; return; }
    if ($('resultado').value === 'entregue' && (!$('recebedor').value.trim() || !foto || !$('volumes').checked)) { $('erro').textContent = coleta(atual)?'Informe quem entregou os volumes, confira e tire a foto.':'Informe quem recebeu, confira todos os volumes e tire a foto.'; return; }
    const devolver=$('resultado').value!=='entregue' && !coleta(atual);
    if(devolver && (!$('resultado').value || !$('observacao').value.trim())){
      $('observacao-bloco').open=true; $('erro').textContent='Escolha o motivo e preencha a observação.'; return;
    }
    const confirmarAcao=coleta(atual)?'Confirmar coleta':'Confirmar entrega';
    $('confirmar-titulo').textContent = atual.grupo ? 'Confirmar repasse do grupo?' : $('resultado').value === 'entregue' ? confirmarAcao+'?' : 'Registrar tentativa?';
    $('confirmar-resumo').textContent = `${atual.id} · ${atual.grupo?'Repasse à transportadora':$('resultado').selectedOptions[0].textContent}${$('resultado').value === 'entregue' ? (atual.grupo?' · Transportadora recebeu: ':coleta(atual)?' · Entregue por ':' · Recebido por ') + $('recebedor').value.trim() : ''}`;
    $('confirmar-aviso').textContent = demo ? 'Simulação: este registro não altera o ERP.' : atual.grupo ? 'Confirme os pedidos acima. O repasse à transportadora não conclui a entrega ao cliente.' : coleta(atual)?'Confira a coleta e o nome de quem entregou os volumes.':'Confira o pedido e o nome de quem recebeu.';
    if(!demo && VibeEntregas.avisaComprador?.(atual,$('resultado').value)){
      $('confirmar-aviso').textContent+=' Após a confirmação, o ChatGuru tentará avisar o comprador pelo WhatsApp.';
    }
    $('confirmar').textContent = demo ? 'Confirmar simulação' : atual.grupo ? 'Confirmar repasse' : $('resultado').value==='entregue' ? confirmarAcao : 'Registrar tentativa'; $('envio-erro').textContent = '';
    if(devolver){
      $('confirmar-titulo').textContent='Devolver à fila pendente?';
      $('confirmar-resumo').textContent+=' · '+$('observacao').value.trim();
      $('confirmar-aviso').textContent='O pedido sairá desta rota. Combine a devolução dos volumes com a expedição.';
      $('confirmar').textContent='Confirmar e devolver à fila';
    }
    $('formulario').close(); $('confirmacao').showModal();
  };
  $('confirmar').onclick = async () => {
    if (enviando || !atual || atual.estado !== 'minha') return;
    enviando = true; $('confirmar').disabled = true;
    const registro = { operacao, volumes: $('volumes').checked, resultado: $('resultado').value, recebedor: $('resultado').value === 'entregue' ? $('recebedor').value.trim() : '', hora: new Date().toISOString(), observacao: $('observacao').value.trim() };
    $('voltar').disabled = true;
    try {
      if (!demo) {
        if (!navigator.onLine) throw new Error('Sem conexão. Mantenha esta tela aberta e tente novamente quando o sinal voltar.');
        const r = await VibeEntregas.registrar(atual, registro, foto);
        registro.hora = r.hora || registro.hora;
        if(r.avisoComprador)acompanharAviso(atual.id,r.avisoComprador);
      }
      if(atual.grupo)registro.resultado='repasse';
      const devolvida=registro.resultado!=='entregue' && !coleta(atual) && !atual.grupo;
      if(devolvida){
        destinoNavegacao=null; filtro='minha'; modalidade='todas';
        document.querySelectorAll('[data-modalidade]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.modalidade===modalidade)));
        pedidos=pedidos.filter(p=>p.chave!==atual.chave);
        RotasEntregas.limpar();
      }
      atual.registro = registro;
    if (['entregue','repasse'].includes(atual.registro.resultado)) { atual.estado = 'concluida'; filtro = 'minha'; }
      await RascunhosEntregas.remover(usuario.id, atual.chave).catch(()=>{});
      $('confirmacao').close(); limparFoto(); atual = null; $('busca').value=''; offset=0; render(); await carregar(); aviso(demo ? 'Registro simulado. Nenhum dado foi enviado ao ERP. Os exemplos são reiniciados ao sair ou recarregar.' : devolvida ? 'Pedido devolvido à fila da expedição.' : 'Registro confirmado pelo servidor.');
    } catch(e) { $('envio-erro').textContent = e.message; }
    finally { enviando = false; $('confirmar').disabled = false; $('voltar').disabled = false; }
  };
  $('voltar').onclick = () => { if(enviando) return; operacao = crypto.randomUUID(); salvarRascunho(); $('confirmacao').close(); $('formulario').showModal(); };
  $('confirmacao').addEventListener('cancel', event => { event.preventDefault(); $('voltar').click(); });
  $('fechar').onclick = () => $('formulario').close();
  $('formulario').addEventListener('close', () => { /* Foto preservada ao revisar a confirmação. */ });
  $('sair').onclick = async () => { try { if(!demo) { await VibeEntregas.sair(); await RascunhosEntregas.limpar(usuario.id); } usuario=null; $('gps-status').hidden=true; if($('aviso-comprador')){ $('aviso-comprador').hidden=true; $('aviso-comprador').textContent=''; } destinoNavegacao=null; $('navegacao-atalho').hidden=true; consulta++; window.RotasEntregas?.limpar(); pedidos = []; atual = null; limparFoto(); $('busca').value = ''; $('lista').replaceChildren(); $('operacao').hidden = true; $('inicio').hidden = false; $('login').hidden = !VibeEntregas.ativo; aviso(''); } catch(e) { aviso(e.message); } };
  $('busca').oninput = () => { if(demo) render(); else { clearTimeout(debounce); consulta++; offset=0; debounce=setTimeout(carregar,300); } };
  document.querySelectorAll('[data-filtro]').forEach(b => b.onclick = () => { filtro = b.dataset.filtro; offset=0; carregar(); });
  function conexao() { $('conexao').textContent = navigator.onLine ? '' : 'Sem conexão. Você pode preencher o comprovante; tente enviar quando o sinal voltar.'; }
  async function atualizar(){if(usuario && !enviando && !document.hidden) await carregar();}
  $('atualizar').onclick=atualizar;
  document.addEventListener('visibilitychange', atualizar);
  window.addEventListener('online', atualizar);
  setInterval(atualizar, 60000);
  // O GPS só é consultado quando há um pedido da expedição na rota atual.
  let localizando=false;
  async function verificarPosicao(){
    const rota=RotasEntregas.atual(), dono=usuario?.id;
    if(demo || !dono || document.hidden || localizando || !rota?.id || !rota.iniciada_em || rota.conferir || !VibeEntregas.posicao) return;
    const vigente=()=>usuario?.id===dono && RotasEntregas.atual()?.id===rota.id && !document.hidden;
    const status=$('gps-status');
    localizando=true;
    try{
      const {pedido}=await VibeEntregas.posicao(rota.id,'pendente');
      if(!pedido || !vigente())return;
      status.hidden=false;
      status.textContent='A expedição solicitou a posição deste aparelho. Obtendo GPS…';
      let dados;
      try{
        const {coords}=await new Promise((ok,erro)=>navigator.geolocation.getCurrentPosition(ok,erro,
          {maximumAge:0,enableHighAccuracy:true,timeout:15000}));
        dados={p_estado:'ok',p_lat:coords.latitude,p_lng:coords.longitude,p_precisao:coords.accuracy};
      }catch(e){dados={p_estado:e.code===1?'bloqueada':e.code===3?'tempo':'indisponivel'};}
      if(!vigente()){status.hidden=true;return;}
      const resposta=await VibeEntregas.posicao(rota.id,'responder',{p_pedido:pedido,...dados});
      if(vigente())status.textContent=!resposta.confirmada?'Solicitação encerrada.':dados.p_estado==='ok'
        ?'Posição enviada à expedição às '+new Date().toLocaleTimeString('pt-BR')
        :'Localização indisponível. Confira o GPS e a permissão do navegador.';
    }catch{if(!status.hidden && vigente())status.textContent='Não foi possível confirmar a localização.';}
    finally{localizando=false;}
  }
  setInterval(verificarPosicao,15000);
  document.addEventListener('visibilitychange',verificarPosicao);
  window.addEventListener('online', conexao); window.addEventListener('offline', conexao); conexao();
  window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); instalacao = event; $('instalar').hidden = false; });
  $('instalar').onclick = async () => { if (instalacao) { await instalacao.prompt(); instalacao = null; $('instalar').hidden = true; } };
  window.RotasEntregas?.iniciar({pedidos:()=>pedidos, identidade:nome=>{if(nome)$('identidade').textContent=nome;}});
  async function restaurarEntrada(){
    if(!VibeEntregas.ativo)return;
    const b=$('login').querySelector('button');b.disabled=true;$('login').hidden=true;$('login-erro').textContent='Verificando sessão…';
    try{const conta=await VibeEntregas.restaurarSessao();$('login-erro').textContent='';if(conta)await abrirSessao(conta);}
    catch(e){$('login-erro').textContent=e.message;}
    finally{b.disabled=false;$('login').hidden=!!usuario;}
  }
  restaurarEntrada();
  const versao=$('versao'), status=$('versao-status');
  const ocupado=()=>enviando || carregandoFoto || !!document.querySelector('dialog[open]');
  if ('serviceWorker' in navigator) {
    const registrar=()=>navigator.serviceWorker.register('./sw.js', {scope:'./',updateViaCache:'none'}).catch(()=>{
      status.textContent='Atualização indisponível. Verifique sua conexão.';
    });
    const registro=registrar();
    versao.onclick=async()=>{
      if(ocupado())return;
      versao.disabled=true;
      try {
        const reg=await registro || await registrar();
        if(!reg || !navigator.onLine) throw Error();
        if(!reg.waiting) await reg.update();
        if(reg.installing){
          status.textContent='Baixando atualização…';
          const sw=reg.installing;
          await new Promise(resolve=>sw.addEventListener('statechange',()=>{
            if(['installed','activated','redundant'].includes(sw.state))resolve();
          }));
          if(sw.state==='redundant')throw Error();
        }
        if(!reg.waiting){status.textContent='Aplicativo atualizado.';return;}
        if(ocupado() || !confirm('Atualização disponível. Reabrir o aplicativo agora?')){
          status.textContent='Atualização pronta. Toque em Verificar atualização quando terminar.';return;
        }
        const sw=reg.waiting;
        sw.addEventListener('statechange',()=>{
          if(sw.state==='activated'){
            if(!ocupado()) location.reload();
            else status.textContent='Reabra o aplicativo após finalizar o registro.';
          }
        });
        sw.postMessage('ativar');
      } catch {status.textContent='Não foi possível verificar. Confira a conexão e tente novamente.';}
      finally {versao.disabled=false;}
    };
  } else versao.hidden=true;
})();
