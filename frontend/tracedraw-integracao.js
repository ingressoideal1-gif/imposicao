'use strict';
// Somente a Lista de Arte interna. O portal e o motor continuam independentes.
(() => {
  let adapter = null, busy = false, pasting = false;
  const mounted = new Map();
  const pendingClears = [];
  const storageFallback = new Map();
  const pasteKey = b => `imposition_corel_colagem_${b.order}_${b.model}`;
  const receiptKey = b => `imposition_ponte_recibo_${b.order}_${b.model}`;
  function readFlag(key) {
    if (storageFallback.has(key)) return storageFallback.get(key);
    try { return localStorage.getItem(key); } catch (_) { return null; }
  }
  function writeFlag(key, raw) {
    try {
      if (raw) localStorage.setItem(key, raw); else localStorage.removeItem(key);
      storageFallback.delete(key);
    } catch (_) { storageFallback.set(key,raw); }
  }
  function storedFaces(key) {
    const faces={};
    for (const side of ['front','back','legacy']) {
      const token=readFlag(key+'_'+side);
      if (token) faces[side]=token;
    }
    return faces;
  }
  function pendingFaces(b) {
    const key=pasteKey(b), faces=storedFaces(key);
    if (!Object.keys(faces).length && readFlag(key)==='1') faces.legacy='1';
    return faces;
  }
  function pendingPaste(b) {
    return Object.keys(pendingFaces(b)).length > 0;
  }
  function confirmFaces(b, before, sources, legacyEditor=false) {
    const key=pasteKey(b);
    const current = pendingFaces(b);
    const matches = side => sources && Object.hasOwn(sources, side) &&
      (sources[side] || null) === (b.item[side === 'front' ? 'arte_url' : 'verso_arte_url'] || null);
    for (const side of Object.keys(before)) {
      if (current[side] === before[side] &&
          (legacyEditor || (side === 'legacy' ? matches('front') && matches('back') : matches(side)))) {
        writeFlag(key+'_'+side,null);
        delete current[side];
      }
    }
    if (!Object.keys(current).length && !Object.keys(storedFaces(key)).length) writeFlag(key,null);
  }
  function label(entry) {
    if (entry?.art_origin !== 'tracedraw' || !Number.isInteger(entry.art_revision)) return '';
    const editor = entry.manifesto?.editor === 'coreldraw' ? 'CorelDRAW' : 'TraceDraw';
    let backup = 'backup confirmado';
    if (entry.backup_failed) backup = 'falha no backup do Drive';
    else if (entry.backup_awaiting_station) backup = 'backup no Drive aguardando envio da estação';
    else if (entry.backup_pending ?? Boolean(entry.manifesto?.backup_job_id)) backup = 'backup no Drive pendente';
    return `Arte gerada pelo ${editor} · revisão ${entry.art_revision} · ${backup}`;
  }
  function setPonteState(binding, entry) {
    if (!entry) return;
    const job = entry.manifesto?.backup_job_id;
    if (job && job === binding.entry?.manifesto?.backup_job_id) {
      const {backup_pending, backup_failed, backup_waiting, backup_awaiting_station} = binding.entry;
      binding.entry = {backup_pending, backup_failed, backup_waiting, backup_awaiting_station, ...entry};
    } else {
      binding.entry = entry;
    }
  }
  function configure(value) {
    if (adapter || !['request', 'compose', 'reload', 'canEdit'].every(k => typeof value?.[k] === 'function')) {
      throw Error('Adaptador de produção inválido.');
    }
    adapter = value;
  }
  function refresh() {
    for (const [host, b] of mounted) {
      if (!host.isConnected) {mounted.delete(host);continue;}
      b.open.disabled = busy || pasting || !adapter.canEdit();
      const consulta = somenteConferencia(b.item);
      b.trace.disabled = b.open.disabled || consulta;
      b.gab.disabled = b.update.disabled = b.open.disabled || consulta;
      if (b.recovery) b.recovery.disabled = b.update.disabled;
      if (readFlag(receiptKey(b))) {
        if (!b.receiptButton) {
          const button=document.createElement('button');
          button.type='button'; button.className='btn btn-sm btn-secondary';
          button.textContent='Conferir envio anterior'; button.style.gridColumn='1 / -1';
          button.onclick=()=>action(b,'check_receipt'); b.controls.append(button); b.receiptButton=button;
        }
        b.receiptButton.disabled=b.open.disabled;
      } else if (b.receiptButton) { b.receiptButton.remove(); b.receiptButton=null; }
      b.open.title = consulta ? 'Baixar o CDR do Drive para conferência' : 'Abrir no CorelDRAW';
      b.badge.textContent = label(b.entry);
      b.badge.hidden = !b.badge.textContent;
    }
  }
  function somenteConferencia(item) {
    return window.modeloEstaAprovado?.(item) || [item.status_impressao, item.impressao]
      .some(status => String(status || '').trim().toUpperCase() === 'IMPRESSO');
  }
  async function action(binding, name, editor, face, origin) {
    if (busy || pasting || !adapter.canEdit()) return;
    const consulta = somenteConferencia(binding.item);
    const checkReceipt=name==='check_receipt';
    if (consulta && !checkReceipt && (name !== 'open' || editor === 'tracedraw')) return;
    const started=Date.now();
    busy = true; refresh();
    const earlierFeedback = binding.feedback.textContent;
    binding.feedback.textContent = name === 'open' ? `Abrindo no ${editor==='coreldraw'?'CorelDRAW':'TraceDraw'}…` : 'Preparando…';
    try {
      const identity = {order:Number(binding.order), model:Number(binding.model),editor:'coreldraw'};
      if (consulta && !checkReceipt) {
        binding.feedback.textContent = 'Buscando o CDR no Drive…';
        await adapter.baixarCdr(binding);
        binding.feedback.textContent = 'Download do CDR de conferência iniciado.';
        return;
      }
      const resolved = adapter.resolveDocument ? await adapter.resolveDocument(binding) : null;
      if (resolved?.nova_reserva_pausada) throw Error('A abertura de novos arquivos está pausada para este pedido. O modelo ' +
        binding.model + ' aguarda a reativação.');
      const scope = resolved?.habilitado === true ? resolved : null;
      const documentIds = scope && new Set(scope.modelos.map(String));
      if (scope) Object.assign(identity,{document_scope_v2:true,documento:scope.documento});
      const members = [...mounted.values()].filter(b => b.order===binding.order && b.controls.isConnected &&
        (!documentIds || documentIds.has(b.model)));
      const beforeOpen = new Map(members.map(b => [b.model,pendingFaces(b)]));
      if(name==='clear')identity.face=face;
      if(editor)identity.editor=editor;
      if (origin === 'recovery') {
        if (!scope || !await adapter.confirmRecovery()) { binding.feedback.textContent=earlierFeedback; return; }
        identity.origin=origin;
      }
      if(name==='open'&&editor==='coreldraw'&&binding.gab.checked)identity.gabarito=true;
      let result;
      if (name === 'update' || checkReceipt) {
        const marker=readFlag(receiptKey(binding));
        let prior;
        if (checkReceipt && marker) try { prior=JSON.parse(marker); } catch (_) {}
        if (checkReceipt && (!scope || scope.documento!==prior?.documento ||
            !['coreldraw','tracedraw'].includes(prior.editor))) throw Error('O envio anterior pertence a outro documento.');
        const pending = [];
        for (const model of documentIds || members.map(b=>b.model)) {
          const faces = Object.keys(pendingFaces({order:binding.order,model}));
          if (faces.length) pending.push(model + ' (' + faces.map(side =>
            side === 'front' ? 'frente' : side === 'back' ? 'verso' : 'conferir faces').join(' e ') + ')');
        }
        if (!checkReceipt && pending.length) throw Error('Há arte colada no modelo ' + pending.join(', ') +
          '. Abra o documento no editor escolhido e confira as páginas antes de Atualizar.');
        delete identity.editor;
        if (checkReceipt) binding.feedback.textContent='Conferindo o recibo no banco…';
        const draft = await adapter.request('prepare', {...identity,...(checkReceipt ?
          {editor:prior.editor,confirm_pending_only:true} : {use_open_editor:true})});
        identity.editor = draft.editor || 'coreldraw';
        const preparedAt=Date.now();
        if (scope && (draft.documento !== scope.documento || !Array.isArray(draft.document_models) ||
            draft.document_models.length !== documentIds.size ||
            new Set(draft.document_models.map(String)).size !== documentIds.size ||
            draft.document_models.some(id=>!documentIds.has(String(id))))) {
          throw Error('A composição do documento mudou. Reabra o cartão para conferir as páginas.');
        }
        if (checkReceipt && draft.recovered !== true) {
          binding.feedback.textContent='O banco ainda não confirmou esse envio. Confira o estado antes de repetir a atualização.';
          return;
        }
        if(!Array.isArray(draft.drafts))throw Error('A ponte está executando a versão antiga, que atualiza apenas um modelo. Reinicie a ponte antes de publicar o documento.');
        if (scope && draft.recovered === true) {
          const receipts = draft.receipts, models = draft.models;
          if (draft.confirmed !== true || draft.atomic_document !== true || draft.drafts.length ||
              !Array.isArray(models) || !models.length || !Array.isArray(receipts) || receipts.length !== models.length ||
              new Set(receipts.map(row=>row.operacao)).size !== models.length ||
              (checkReceipt && (!Array.isArray(prior.parts) || prior.parts.length!==receipts.length ||
                prior.parts.some(p=>!receipts.some(r=>r.operacao===p.operation && Number(r.modelo)===p.model)))) ||
              new Set(models.map(String)).size !== models.length || models.some(model=>
                !documentIds.has(String(model)) || !receipts.some(row=>row.operacao &&
                  Number(row.pedido)===identity.order && String(row.modelo)===String(model)))) {
            throw Error('Não foi possível confirmar os recibos da tentativa anterior.');
          }
          if (readFlag(receiptKey(binding))===marker) writeFlag(receiptKey(binding),null);
          await adapter.reload(binding);
          for (const member of mounted.values()) if (member.order===binding.order &&
              (member.model===binding.model || models.some(model=>String(model)===member.model))) {
            member.feedback.textContent='Publicação anterior confirmada para os modelos ' + models.join(', ') + '.';
          }
          return;
        }
        if (draft.unchanged === true) {
          setPonteState(binding,draft.state);
          binding.feedback.textContent='Todas as páginas do documento já estão atualizadas.';
          return;
        }
        if(Array.isArray(draft.drafts)) {
          if (scope && draft.atomic_document !== true) throw Error('A Ponte não confirmou publicação atômica deste documento.');
          const prepared=[],completed=[];
          const stageTimes={};
          const collectTimes=performance=>{
            for(const [name,row] of Object.entries(performance?.stages||{}))
              if(Number.isFinite(row.seconds))stageTimes[name]=(stageTimes[name]||0)+row.seconds;
          };
          collectTimes(draft.performance);
          const ids=new Set();
          for(const part of draft.drafts) {
            if(!part.operation||ids.has(String(part.model))||(documentIds && !documentIds.has(String(part.model))))throw Error('Mapa de publicação inválido.');
            ids.add(String(part.model));
            const member=[...mounted.values()].find(b=>b.order===binding.order&&b.model===String(part.model)&&b.osId===binding.osId&&b.controls.isConnected);
            if(!member)throw Error('Abra todos os modelos do documento antes de atualizar.');
            if(somenteConferencia(member.item))throw Error('Documento contém uma atualização para modelo aprovado ou impresso.');
            binding.feedback.textContent=`Gerando amostra ${prepared.length+1}/${draft.drafts.length}…`;
            prepared.push({part,member,samples:await adapter.compose(member,part)});
          }
          const composedAt=Date.now();
          try {
            if (prepared.some(({member}) => somenteConferencia(member.item)))
              throw Error('Um dos modelos foi aprovado ou impresso durante a preparação. Reabra o pedido.');
            if(draft.atomic_document===true) {
              binding.feedback.textContent=`Publicando documento com ${prepared.length} modelo(s)…`;
              const parts=prepared.map(({part,samples})=>({
                model:Number(part.model),operation:part.operation,samples,
                ...(Object.hasOwn(part,'numbering_id')?{numbering_id:part.numbering_id}:{}),
              }));
              const sent=scope && JSON.stringify({documento:scope.documento,editor:identity.editor,
                parts:parts.map(({model,operation})=>({model,operation}))});
              if (sent) writeFlag(receiptKey(binding),sent);
              const receipt=await adapter.request('publish_document',{...identity,parts});
              const received=receipt.receipts;
              if(receipt.confirmed!==true||(scope && receipt.documento!==scope.documento)||Number(receipt.pedido)!==identity.order||!Array.isArray(received)||received.length!==prepared.length)
                throw Error('Documento sem todos os recibos de publicação.');
              for(const {part} of prepared)if(!received.some(r=>Number(r.modelo)===Number(part.model)&&r.operacao===part.operation&&Number(r.pedido)===identity.order))
                throw Error('Recibo do documento divergente.');
              if (sent && readFlag(receiptKey(binding))===sent) writeFlag(receiptKey(binding),null);
              collectTimes(receipt.performance);
              completed.push(...prepared.map(({part})=>Number(part.model)));
            } else {
            for(const {part,member,samples} of prepared) {
              binding.feedback.textContent=`Atualizando modelo ${completed.length+1}/${prepared.length}…`;
              const receipt=await adapter.request('publish',{...identity,model:Number(part.model),operation:part.operation,samples});
              collectTimes(receipt.performance);
              if(receipt.confirmed!==true||Number(receipt.modelo)!==Number(part.model)||Number(receipt.pedido)!==identity.order)
                throw Error('Persistência não confirmada.');
              completed.push(Number(part.model));setPonteState(member,receipt.state);
              member.feedback.textContent=receipt.message||'PDF e amostra atualizados.';
            }
            }
          } catch(error) {
            if(completed.length)await adapter.reload(binding);
            throw Error(`${completed.length}/${prepared.length} modelos confirmados. ${error.message} Confira o documento antes de repetir.`);
          }
          const publishedAt=Date.now();
          await adapter.reload(binding);
          for(const member of mounted.values())if(member.order===binding.order&&ids.has(member.model)) {
            member.feedback.textContent=`Documento atualizado: ${completed.length} modelo(s) em ${Math.round((Date.now()-started)/1000)} s. Preparação: ${((preparedAt-started)/1000).toFixed(1)} s; amostras: ${((composedAt-preparedAt)/1000).toFixed(1)} s; publicação: ${((publishedAt-composedAt)/1000).toFixed(1)} s.`;
            member.feedback.title=Object.entries(stageTimes).map(([name,seconds])=>`${name}: ${seconds.toFixed(2)} s`).join('; ');
          }
          return;
        }
      } else {
        if (!origin && name === 'open' && editor === 'coreldraw' && pendingPaste(binding) && adapter.confirmPasted
            && !await adapter.confirmPasted(binding)) return;
        result = await adapter.request(editor === 'tracedraw' ? 'open_cdr' : name, identity);
      }
      if (name !== 'open' && name !== 'clear') {
        if (result.confirmed !== true || Number(result.modelo) !== identity.model || Number(result.pedido) !== identity.order) {
          throw Error('Persistência não confirmada. Recarregue antes de repetir.');
        }
        // Apenas o recibo confirmado permite atualizar a interface oficial.
        await adapter.reload(binding);
      }
      if (name === 'open' && (scope || editor !== 'tracedraw' || result.document_models?.length)) {
        if (scope && (result.documento !== scope.documento || !Array.isArray(result.document_models) ||
            !result.document_models.some(id => String(id)===binding.model) ||
            result.document_models.some(id => !documentIds.has(String(id)))))
          throw Error('O editor não confirmou as páginas deste documento. Reabra o cartão.');
        const opened = new Set((result.document_models || [identity.model]).map(String));
        for (const member of members) {
          if (!opened.has(member.model)) continue;
          confirmFaces(member,beforeOpen.get(member.model),result.document_sources?.[member.model],!scope);
          if (member !== binding && !pendingPaste(member)) member.feedback.textContent='';
        }
      }
      setPonteState(binding,result.state);
      const message = result.message || 'Concluído.';
      binding.feedback.textContent = message;
      if (name === 'open' && scope) {
        const protectedIds = members.filter(member => somenteConferencia(member.item)).map(member => member.model);
        binding.feedback.textContent += scope.escopo === 'modelo' ? ' Arquivo individual do modelo ' + binding.model + '.' :
          ' Arquivo conjunto dos modelos ' + scope.modelos.join(', ') + '.';
        if (protectedIds.length) binding.feedback.textContent += ' Somente conferência nos modelos ' + protectedIds.join(', ') + '.';
        if (origin === 'recovery' && result.recovery_draft) binding.feedback.textContent += ' Rascunho anterior em ' + result.recovery_draft;
        if (binding.recovery) { binding.recovery.remove(); binding.recovery=null; }
      }
    } catch (error) {
      binding.feedback.textContent = error.message || 'Operação não concluída; confira a revisão vigente.';
      for(const member of mounted.values())if(member.order===binding.order&&member.model===binding.model)
        member.feedback.textContent=binding.feedback.textContent;
      if (name === 'update' && error.code === 'protected_art_mismatch' && adapter.confirmRecovery &&
          ['coreldraw','tracedraw'].includes(error.editor)) {
        if (!binding.recovery) {
          const button=document.createElement('button');
          button.type='button'; button.className='btn btn-sm btn-secondary';
          button.textContent='Criar cópia pelos PDFs vigentes'; button.style.gridColumn='1 / -1';
          binding.controls.append(button); binding.recovery=button;
        }
        binding.recovery.onclick=()=>action(binding,'open',error.editor,undefined,'recovery');
      }
    } finally {
      busy = false;refresh();
      const next=pendingClears.shift();
      if(next)await action(next.binding,'clear','coreldraw',next.face);
    }
  }
  function mount(container, order, items, osId) {
    if (!adapter || container.id !== 'amostras-itens-container' || !adapter.canEdit()) return;
    for (let i=0;i<items.length;i++) {
      const item=items[i], anchor=container.querySelector(`#amostra-item-arte-${i}`);
      if (!anchor || !item.id || item._produto_prateleira) continue;
      const host=anchor.parentElement, old=mounted.get(host);
      if (old?.model===String(item.id) && old.order===String(order)) {old.item=item;continue;}
      if (old) {old.controls.remove();mounted.delete(host);}
      const controls=document.createElement('span');
      controls.dataset.tracedrawControls='producao';
      controls.style.cssText='display:grid;grid-template-columns:minmax(0,1fr) repeat(3,max-content);gap:6px;align-items:center;margin-left:auto;flex:1 1 310px;min-width:min(100%,310px);padding-top:26px;align-self:flex-start';
      const open=document.createElement('button'),update=document.createElement('button');
      const trace=document.createElement('button');
      trace.textContent='TraceDraw';
      trace.title='Abrir uma cópia editável do CDR no TraceDraw';
      for (const button of [open,trace,update]) {
        button.type='button';button.className='btn btn-sm btn-secondary';
        button.style.cssText='height:36px;white-space:nowrap';
      }
      open.textContent='CorelDRAW';update.textContent='Atualizar';
      open.setAttribute('data-corel-conferencia','');
      update.title='Atualiza o documento do último editor aberto para este modelo. Salve suas edições antes de atualizar.';
      const gab=document.createElement('input'),gabLabel=document.createElement('label');
      gab.type='checkbox';gab.checked=false;gabLabel.style.cssText='justify-self:end;white-space:nowrap';
      gabLabel.title='Adicionar gabarito editável às páginas deste modelo. Desmarcar não remove elementos já inseridos.';
      gabLabel.append(gab,document.createTextNode(' Gab.'));
      const badge=document.createElement('span'), feedback=document.createElement('span');
      badge.className='badge badge-teal';feedback.setAttribute('role','status');
      badge.style.cssText='grid-column:1 / -1;justify-self:end';
      feedback.style.cssText='grid-column:1 / -1;text-align:right;overflow-wrap:anywhere;min-width:0';
      const binding={order:String(order),model:String(item.id),osId,index:i,item,gab,open,trace,update,badge,feedback,controls,entry:null};
      trace.onclick=()=>action(binding,'open','tracedraw');
      open.onclick=()=>action(binding,'open','coreldraw');update.onclick=()=>action(binding,'update');
      const toolbar=host.closest?.('[data-tracedraw-toolbar]')||host;
      controls.append(gabLabel,open,trace,update,badge,feedback);toolbar.append(controls);mounted.set(host,binding);
      if (typeof adapter.status==='function') {
        const poll=()=>adapter.status(binding).then(entry=>{binding.entry=entry;refresh();
          if((entry.backup_waiting ?? entry.backup_pending)&&host.isConnected)setTimeout(poll,5000);
        }).catch(()=>{if(host.isConnected)setTimeout(poll,10000);});
        poll();
      }
    }
    refresh();
  }
  async function artRemoved(osId,model,face) {
    const binding=[...mounted.values()].find(b=>b.osId===osId&&b.model===String(model)&&b.controls.isConnected);
    if(!binding)return;
    binding.entry=null;
    const nativeFace=face==='verso'?'back':'front';
    if(busy || pasting){pendingClears.push({binding,face:nativeFace});binding.feedback.textContent='PDF excluído. A limpeza do CDR será iniciada ao terminar a operação atual.';return;}
    await action(binding,'clear','coreldraw',nativeFace);
  }
  function assertCanPaste() {
    if (busy || pasting) throw Error('Aguarde a operação da ponte terminar antes de colar a arte.');
    pasting = true; refresh();
    return () => {
      pasting = false; refresh();
      const next = pendingClears.shift();
      if (next) return action(next.binding, 'clear', 'coreldraw', next.face);
    };
  }
  function artPasted(osId, model, face) {
    const binding=[...mounted.values()].find(b=>b.osId===osId&&b.model===String(model)&&b.controls.isConnected);
    if (!binding) return;
    const key=pasteKey(binding);
    if (pendingFaces(binding).legacy) writeFlag(key+'_legacy','1');
    if (face === 'frente' || face === 'verso') writeFlag(key+(face==='frente'?'_front':'_back'),crypto.randomUUID());
    else writeFlag(key+'_legacy','1');
    // Uma aba com o painel anterior continua reconhecendo que este modelo tem colagem pendente.
    writeFlag(key,'1');
    binding.feedback.textContent='Arte colada. Abra o documento no editor escolhido e confira as páginas antes de Atualizar.';
    refresh();
  }
  window.ImpositionTraceDraw=Object.freeze({configure,mount,refresh,label,artRemoved,artPasted,assertCanPaste});
})();

// Biblioteca privada de fontes, no modulo ja sincronizado pelas estacoes.
(() => {
  let dialog, rows, status, search, files, license, note, upload, busy=false, catalog=[];
  const el=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;};
  const canEdit=()=>window._currentPerms?.perm_fontes_edit===true;
  async function api(action,body={}) {
    const {data,error}=await supabaseClient.auth.getSession();
    if(error||!data?.session?.access_token)throw Error('Entre novamente no Imposition.');
    const response=await fetch(API_PAINEL+'/api/fontes-corel/'+action,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token},body:JSON.stringify(body)});
    const result=await response.json();if(!response.ok)throw Error(result.message||result.error||'Biblioteca indisponível.');return result;
  }
  async function load() {
    const result=[];
    for(let offset=0;;offset+=200){const data=await api('listar',{offset});if(!Array.isArray(data.fontes))throw Error('Catálogo inválido.');result.push(...data.fontes);if(data.fontes.length<200)break;}
    catalog=result;
  }
  function render() {
    upload.disabled=busy||!canEdit();files.disabled=busy||!canEdit();rows.replaceChildren();
    const term=search.value.trim().toLocaleLowerCase('pt-BR');
    for(const f of catalog.filter(f=>[f.nome,f.familia,f.estilo,f.versao].join(' ').toLocaleLowerCase('pt-BR').includes(term))) {
      const tr=el('tr'),info=el('td'),actions=el('td'),download=el('button','Baixar');download.type='button';download.className='btn btn-secondary btn-sm';download.disabled=busy;
      info.append(el('strong',f.nome),el('div',`${f.estilo} · ${f.versao||'Versão não informada'}`),el('small',`SHA-256: ${f.sha256}`));
      download.onclick=()=>run(async()=>{
        const meta=await api('baixar',{sha256:f.sha256}),r=await fetch(meta.url);if(!r.ok)throw Error('Download indisponível.');
        const data=await r.arrayBuffer(),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');
        if(hash!==f.sha256||data.byteLength!==f.tamanho)throw Error('Arquivo recebido incompleto. Tente novamente.');
        const url=URL.createObjectURL(new Blob([data])),a=el('a');a.href=url;a.download=f.sha256+'.'+f.extensao;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);status.textContent='Download verificado.';
      });actions.append(download);tr.append(info,actions);rows.append(tr);
    }
  }
  async function run(work){if(busy)return;busy=true;render();status.textContent='Aguarde…';try{await work();}catch(e){status.textContent=e.message;}finally{busy=false;render();}}
  async function save() {
    const selected=Array.from(files.files||[]);
    await run(async()=>{
      if(!license.checked)throw Error('Confirme que a licença permite distribuir as fontes entre as estações.');
      if(!selected.length)throw Error('Selecione arquivos TTF/OTF.');
      const errors=[];let saved=0,duplicates=0;
      for(const file of selected) {
        try {
          if(!/\.(ttf|otf)$/i.test(file.name)||!file.size||file.size>10*1024*1024)throw Error('Use TTF/OTF até 10 MiB.');
          const data=new Uint8Array(await file.arrayBuffer());let raw='';for(let i=0;i<data.length;i+=8192)raw+=String.fromCharCode(...data.subarray(i,i+8192));
          const result=await api('salvar',{arquivo:btoa(raw),licenca_confirmada:true,licenca_nota:note.value});
          if(result.inalterado)duplicates++;else saved++;
        } catch(e){errors.push(file.name+': '+e.message);}
      }
      files.value='';license.checked=false;await load();status.textContent=`${saved} cadastrada(s); ${duplicates} já existente(s). ${errors.join(' ')}`;
    });
  }
  async function abrir() {
    if(!dialog){
      dialog=el('dialog');dialog.setAttribute('aria-label','Fontes internas CorelDRAW');dialog.style.cssText='width:min(960px,94vw);max-height:85vh;overflow:auto;background:var(--bg-card,#1e293b);color:inherit;border:1px solid #64748b;border-radius:12px;padding:24px';
      const close=el('button','Fechar');close.type='button';close.className='btn btn-secondary';close.onclick=()=>dialog.close();
      files=el('input');files.type='file';files.multiple=true;files.accept='.ttf,.otf';files.setAttribute('aria-label','Arquivos de fonte TTF ou OTF');
      license=el('input');license.type='checkbox';const label=el('label');label.append(license,document.createTextNode(' Confirmo que a licença permite compartilhar estas fontes entre as estações da empresa.'));
      note=el('input');note.type='text';note.maxLength=1000;note.placeholder='Origem ou licença (opcional)';note.setAttribute('aria-label','Origem ou licença');
      upload=el('button','Carregar fontes');upload.type='button';upload.className='btn btn-primary';upload.onclick=save;
      search=el('input');search.type='search';search.placeholder='Pesquisar nome, estilo ou versão';search.setAttribute('aria-label','Pesquisar fontes');search.oninput=render;
      for(const input of [files,note,search])input.style.cssText='display:block;width:100%;margin:12px 0';
      status=el('p');status.setAttribute('role','status');const table=el('table');table.style.width='100%';rows=el('tbody');table.append(rows);
      dialog.append(el('h2','Fontes internas — CorelDRAW'),el('p','Arquivos privados, até 10 MiB por fonte. Versões de mesmo nome são mantidas separadas. O catálogo web continua independente.'),close,files,label,note,upload,search,status,table);document.body.append(dialog);
    }
    dialog.showModal();await run(async()=>{await load();status.textContent='Biblioteca carregada.';});
  }
  window.FontesCorel=Object.freeze({abrir});
})();

// Biblioteca de gabaritos distribuida no modulo ja sincronizado pelas estacoes.
'use strict';
(() => {
  let dialog, rows, status, search, busy=false, products=[], revisions=new Map();
  const allowed=()=>['admin','gerente','designer','atendimento'].includes(String(window._currentPerms?.role||'').toLowerCase())&&window._currentPerms?.perm_lista_arte_view!==false;
  const node=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;};
  async function api(action,body={}) {
    const {data,error}=await supabaseClient.auth.getSession();
    if(error||!data?.session?.access_token)throw Error('Entre novamente no Imposition.');
    const r=await fetch(API_PAINEL+'/api/gabaritos/'+action,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token},body:JSON.stringify(body)});
    const result=await r.json();
    if(!r.ok)throw Error(result.message||result.error||'Não foi possível acessar os gabaritos.');
    return result;
  }
  async function run(work) {
    if(busy)return;
    busy=true;render();status.textContent='Aguarde…';
    try{await work();}catch(e){status.textContent=e.message;}finally{busy=false;render();}
  }
  async function load() {
    const data=await api('listar');products=data.produtos;revisions=new Map(data.gabaritos.map(r=>[Number(r.produto),r.revisao]));render();
  }
  async function upload(product,file) {
    if(!file)return;
    await run(async()=>{
      if(!/\.pdf$/i.test(file.name)||!file.size||file.size>30*1024*1024)throw Error('Selecione um PDF de até 30 MiB.');
      const bytes=new Uint8Array(await file.arrayBuffer());
      const pdf=await PDFLib.PDFDocument.load(bytes);
      if(![1,2].includes(pdf.getPageCount()))throw Error('Use PDF com uma página ou duas páginas (Frente e Verso).');
      const anterior=revisions.get(product)||null;
      if(anterior&&!window.confirm('Substituir o gabarito deste produto? Documentos já editados no CorelDRAW serão preservados.')){status.textContent='Substituição cancelada.';return;}
      let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
      await api('salvar',{produto:product,anterior,nome:file.name,pdf:btoa(binary)});
      await load();status.textContent='Gabarito salvo.';
    });
  }
  function render() {
    if(!rows)return;rows.replaceChildren();
    const term=search.value.trim().toLocaleLowerCase('pt-BR');
    for(const p of products.filter(p=>(p.nomeReal+' '+p.id_produto).toLocaleLowerCase('pt-BR').includes(term))) {
      const tr=node('tr'), name=node('td',p.nomeReal+' · '+p.id_produto), actions=node('td');
      const input=node('input');input.type='file';input.accept='application/pdf,.pdf';input.hidden=true;
      input.onchange=()=>upload(Number(p.id_produto),input.files[0]);
      const send=node('button',revisions.has(Number(p.id_produto))?'Substituir PDF':'Carregar PDF');send.type='button';send.className='btn btn-secondary btn-sm';send.disabled=busy;send.onclick=()=>input.click();
      const download=node('button','Baixar PDF');download.type='button';download.className='btn btn-secondary btn-sm';download.disabled=busy||!revisions.has(Number(p.id_produto));
      download.onclick=()=>run(async()=>{
        const file=await api('baixar',{produto:Number(p.id_produto)});
        const response=await fetch(file.url);if(!response.ok)throw Error('Download indisponível. Tente novamente.');
        const url=URL.createObjectURL(await response.blob()),a=node('a');a.href=url;a.download=file.nome;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);status.textContent='Download iniciado.';
      });
      actions.append(send,download,input);tr.append(name,actions);rows.append(tr);
    }
  }
  async function abrir() {
    if(!allowed())return;
    if(!dialog) {
      dialog=node('dialog');dialog.style.cssText='width:min(900px,94vw);max-height:85vh;overflow:auto;background:var(--bg-card,#1e293b);color:inherit;border:1px solid #64748b;border-radius:12px;padding:24px';
      dialog.setAttribute('aria-label','Gabaritos por produto');
      const close=node('button','Fechar');close.type='button';close.className='btn btn-secondary';close.onclick=()=>dialog.close();
      search=node('input');search.type='search';search.placeholder='Pesquisar produto ou código';search.setAttribute('aria-label','Pesquisar produto');search.oninput=render;search.style.cssText='width:100%;margin:12px 0;padding:10px';
      status=node('p');status.setAttribute('role','status');
      const table=node('table');table.style.width='100%';rows=node('tbody');table.append(rows);
      dialog.append(node('h2','Gabaritos'),node('p','Um PDF por produto, até 30 MiB. Uma página: mesma base nas duas faces. Duas páginas: Frente e Verso. O gabarito será editável e fará parte da arte exportada.'),close,search,status,table);document.body.append(dialog);
    }
    dialog.showModal();await run(async()=>{await load();status.textContent='Selecione um produto para carregar ou baixar o PDF.';});
  }
  function atualizarAcesso(){const card=document.getElementById?.('card-gabaritos-arte');if(card){card.hidden=!allowed();card.style.display=allowed()?'':'none';}}
  window.Gabaritos=Object.freeze({abrir,atualizarAcesso});atualizarAcesso();
})();
