'use strict';
(() => {
  const origin='http://localhost:9012';
  let sequence=0;
  async function localFetch(path,options={},timeout=180000) {
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout);
    try {
      return await fetch(origin+path,{...options,credentials:'omit',cache:'no-store',signal:controller.signal});
    } catch(error) {
      if(error.name==='AbortError')throw Error('A ponte não confirmou a resposta no prazo. Confira o estado antes de repetir.');
      throw Error('Não foi possível conectar à Ponte Imposition. Confira se está aberta e se o navegador permite acesso à rede local.');
    } finally {clearTimeout(timer);}
  }
  function chooseFile(result) {
    return new Promise(resolve=>{
      const dialog=document.createElement('dialog');
      dialog.style.cssText='max-width:480px;padding:24px;border:1px solid #64748b;border-radius:12px;background:#1e293b;color:#f8fafc';
      const title=document.createElement('h3');title.textContent=result.selection_title||'Escolher origem do documento';
      const text=document.createElement('p');text.textContent=result.message||'Abrir do disco ou do Drive? A arte salva será preservada.';
      const actions=document.createElement('div');actions.style.cssText='display:flex;gap:10px;flex-wrap:wrap';
      dialog.append(title,text,actions);
      let finished=false;
      const finish=value=>{if(finished)return;finished=true;dialog.close();dialog.remove();resolve(value);};
      for(const [label,value,enabled] of [['Abrir do disco','disk',result.disk_available],['Abrir do Drive','drive',result.drive_available],...(result.pdf_available?[['Criar do PDF atual','pdf',true]]:[]),['Cancelar',null,true]]) {
        const button=document.createElement('button');button.type='button';button.textContent=label;button.disabled=!enabled;
        button.className='btn btn-primary';button.style.cssText='padding:9px 14px;border-radius:6px;cursor:pointer';
        button.addEventListener('click',()=>finish(value));actions.append(button);
      }
      dialog.addEventListener('cancel',event=>{event.preventDefault();finish(null);});
      document.body.append(dialog);dialog.showModal();
    });
  }
  function choosePdfFonts(result) {
    return new Promise(resolve=>{
      const dialog=document.createElement('dialog');
      dialog.style.cssText='max-width:560px;padding:24px;border:1px solid #64748b;border-radius:12px;background:#1e293b;color:#f8fafc';
      const title=document.createElement('h3');title.textContent='Como abrir o PDF no CorelDRAW?';
      const text=document.createElement('p');text.textContent=result.message;
      const detail=document.createElement('p');
      detail.textContent='Abrir em curvas mantém os desenhos das letras incorporadas no PDF. O texto passa a ser editado como formas.';
      const fonts=document.createElement('p');
      fonts.textContent=result.library_fonts?.length
        ? 'Disponíveis na biblioteca interna: '+result.library_fonts.join(', ')+'. Disponibilize as fontes no Corel Font Manager e verifique novamente para editar o texto.'
        : result.missing_fonts?.length ? 'Disponibilize as fontes ausentes no Corel Font Manager e verifique novamente para editar o texto.' : '';
      const limitation=document.createElement('p');
      limitation.textContent=result.curves_available?'':
        'Curvas indisponíveis: confira se todas as fontes estão incorporadas no PDF e se a Ponte está atualizada. Nenhuma fonte será presumida.';
      const actions=document.createElement('div');actions.style.cssText='display:flex;gap:10px;flex-wrap:wrap';
      dialog.append(title,text,detail,fonts,limitation,actions);
      let finished=false;
      const finish=value=>{if(finished)return;finished=true;dialog.close();dialog.remove();resolve(value);};
      for(const [label,value,enabled] of [
        ['Abrir como texto editável','text',result.text_available],
        ['Abrir em curvas','curves',result.curves_available],
        ['Verificar fontes novamente','retry',true],['Cancelar',null,true]]) {
        const button=document.createElement('button');button.type='button';button.textContent=label;
        button.disabled=!enabled;button.className='btn btn-primary';button.addEventListener('click',()=>finish(value));actions.append(button);
      }
      dialog.addEventListener('cancel',event=>{event.preventDefault();finish(null);});
      document.body.append(dialog);dialog.showModal();
    });
  }
  function chooseAttachmentPage(result) {
    return new Promise(resolve=>{
      const dialog=document.createElement('dialog');
      dialog.style.cssText='max-width:480px;padding:24px;border:1px solid #64748b;border-radius:12px;background:#1e293b;color:#f8fafc';
      const title=document.createElement('h3');title.textContent='Qual página do PDF deseja inserir?';
      const destination=document.createElement('p');destination.textContent='Destino: '+result.attachment_destination;
      const label=document.createElement('label');label.textContent='Página do PDF: ';
      const select=document.createElement('select');
      for(let i=1;i<=result.attachment_pages;i++) {
        const option=document.createElement('option');option.value=String(i);option.textContent='Página '+i;select.append(option);
      }
      label.append(select);
      const actions=document.createElement('div');actions.style.cssText='display:flex;gap:10px;margin-top:18px';
      let finished=false;
      const finish=value=>{if(finished)return;finished=true;dialog.close();dialog.remove();resolve(value);};
      for(const [text,value] of [['Inserir página',true],['Cancelar',false]]) {
        const button=document.createElement('button');button.type='button';button.className='btn btn-primary';button.textContent=text;
        button.addEventListener('click',()=>finish(value?Number(select.value):null));actions.append(button);
      }
      dialog.addEventListener('cancel',event=>{event.preventDefault();finish(null);});
      dialog.append(title,destination,label,actions);document.body.append(dialog);dialog.showModal();
    });
  }
  async function resolveDocument({order,model}) {
    const {data, error} = await supabaseClient.rpc('imposition_tracedraw_documento_resolver', {
      p_pedido: Number(order), p_modelo: Number(model), p_reservar: false
    });
    if (error || typeof data?.habilitado !== 'boolean' ||
        !Array.isArray(data.modelos) || !data.modelos.some(id => String(id) === String(model)) ||
        new Set(data.modelos.map(String)).size !== data.modelos.length ||
        !(data.escopo === 'produto' && /^produto-[1-9]\d*$/.test(data.documento) ||
          data.escopo === 'modelo' && data.documento === 'modelo-'+model && data.modelos.length === 1)) {
      throw Error('Não foi possível confirmar o documento deste modelo. Reabra o pedido e confira o vínculo.');
    }
    return data;
  }
  async function request(action,data) {
    const healthResponse=await localFetch('/health',{},5000);
    if(!healthResponse.ok)throw Error('Ponte local indisponível.');
    const health=await healthResponse.json();
    if(health.application!=='Ponte Imposition'||health.protocol!==1||health.direct_transport!==true)
      throw Error('Atualize a Ponte Imposition para a versão 1.3.0 ou superior.');
    if(data.gabarito&&!health.features?.includes('gabaritos'))throw Error('Atualize a Ponte Imposition para utilizar Gab.');
    if(action==='attachment') {
      if(data.editor==='tracedraw') {
        if(!health.features?.includes('anexos-tracedraw'))
          throw Error('Atualize a Ponte Imposition para importar anexos no TraceDraw.');
        if(!health.editors?.includes('tracedraw'))
          throw Error('TraceDraw indisponível. Confira a instalação do TraceDraw e reinicie a Ponte.');
      } else if(!health.features?.includes('anexos-corel')) {
        throw Error('Atualize a Ponte Imposition para a versão 1.10.0 ou superior para importar anexos.');
      }
    }
    if(!health.ready)throw Error(health.message||'A ponte precisa de atenção.');
    if (data.document_scope_v2 && !health.features?.includes('documentos-arte-v2'))
      throw Error('Atualize a Ponte Imposition para editar os modelos pelo documento de arte.');
    if(action==='prepare' && data.use_open_editor && !health.features?.includes('atualizar-tracedraw')) {
      if(health.editors?.includes('coreldraw') && !health.editors.includes('tracedraw')) data={...data,editor:'coreldraw'};
      else throw Error('Atualize a Ponte Imposition para usar o último editor aberto ao atualizar a arte.');
    }
    if(action==='open_cdr' && !health.editors?.includes('tracedraw'))
      throw Error('TraceDraw indisponível. Confira a instalação do TraceDraw e reinicie a Ponte.');
    if(action==='open_cdr' && !health.features?.includes('tracedraw-cdr'))
      throw Error('Atualize a Ponte Imposition para abrir o CDR no TraceDraw.');
    if(data.editor==='coreldraw'&&!health.editors?.includes('coreldraw'))
      throw Error('CorelDRAW indisponível na ponte. Confira a instalação do programa e atualize a Ponte Imposition.');
    const {data:auth,error}=await supabaseClient.auth.getSession();
    if(error||!auth?.session?.access_token)throw Error('Entre novamente no Imposition.');
    const response=await localFetch('/api/editor/producao/'+action,{method:'POST',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({data,token:auth.session.access_token})});
    const result=await response.json();
    if(!response.ok) {
      const error=Error(result.message||'Operação não confirmada.');
      if (result.code === 'protected_art_mismatch' && ['coreldraw','tracedraw'].includes(result.editor))
        Object.assign(error,{code:result.code,editor:result.editor});
      throw error;
    }
    if(action==='attachment'&&data.editor==='coreldraw'&&result.requires_attachment_page===true) {
      const page=await chooseAttachmentPage(result);
      if(!page)throw Error('Importação cancelada; documento preservado.');
      return request(action,{...data,attachment_page:page,attachment_signature:result.attachment_signature,
        attachment_target:result.attachment_target});
    }
    if((action==='open'||(action==='attachment'&&data.editor==='coreldraw'))&&result.requires_font_selection===true) {
      const mode=await choosePdfFonts(result);
      if(!mode)throw Error('Abertura cancelada; arquivos preservados.');
      return request(action,{...data,origin:result.origin||data.origin,
        ...(result.attachment_target?{attachment_target:result.attachment_target}:{}),
        pdf_font_mode:mode==='retry'?null:mode,pdf_font_signature:result.pdf_font_signature});
    }
    if((action==='open'||action==='open_cdr')&&result.requires_selection===true) {
      const origin=await chooseFile(result);
      if(!origin)throw Error('Abertura cancelada; arquivos preservados.');
      return request(action,{...data,origin,selection_token:result.selection_token});
    }
    return result;
  }
  let importingAttachment=false;
  async function importarAnexo(data,button,editor,nomeEditor) {
    if(importingAttachment){toast('Aguarde a importação do anexo em andamento.','info');return;}
    importingAttachment=true;
    const previous=button.textContent;button.disabled=true;button.textContent='Importando…';
    try {
      // O destino do anexo é a página ativa. A estação identifica o modelo depois desta consulta do pedido.
      const activation = await supabaseClient.rpc('imposition_tracedraw_pedido_habilitado',{p_pedido:Number(data.order)});
      if (activation.error || typeof activation.data !== 'boolean') throw Error('Não foi possível confirmar o pedido do anexo.');
      const result=await request('attachment',{...data,editor,...(activation.data?{document_scope_v2:true}:{})});
      toast(result.message||`Anexo inserido na página ativa do ${nomeEditor}.`,'success');
    } catch(error) {toast(error.message||'Não foi possível importar o anexo.','error');}
    finally {importingAttachment=false;button.disabled=false;button.textContent=previous;}
  }
  window.importarAnexoCorel=(data,button)=>importarAnexo(data,button,'coreldraw','CorelDRAW');
  window.importarAnexoTraceDraw=(data,button)=>importarAnexo(data,button,'tracedraw','TraceDraw');
  async function compose(binding,draft) {
    const original=state.osItens[binding.osId]?.[binding.index];
    if(!original||String(original.id)!==binding.model)throw Error('Modelo mudou de posiÃ§Ã£o. Reabra o pedido.');
    const container=document.getElementById('amostras-itens-container');
    for(const prefix of ['amostra-item-arte-','amostra-item-arte-verso-']) {
      if(container.querySelector('#'+prefix+binding.index)?.files?.length)throw Error('Existe upload manual selecionado. Conclua ou remova essa seleÃ§Ã£o antes do CorelDRAW.');
    }
    const item={...original,arte_url:draft.files.front,verso_arte_url:draft.files.back||null,_dbLoaded:true,_needsSnapshot:false};
    delete item._snapshotTimer;delete item._cacheArteAmostra;
    const hasNumberingId=Object.hasOwn(draft,'numbering_id');
    if(hasNumberingId) {
      const numberingId=String(draft.numbering_id ?? '');
      item.amostra_num_id=numberingId;
      item.numeracao_id=numberingId;
    }
    const cor=state.cores.find(row=>String(row.id)===String(item.amostra_cor_id));
    let num=state.numeracoes.find(row=>String(row.id)===String(item.amostra_num_id));
    if(hasNumberingId) {
      if(!item.amostra_num_id||!num)throw Error(`Numeração do modelo ${binding.model} confirmada pela Ponte indisponível no catálogo. Reabra o pedido.`);
      window.VersoDoModelo.aplicar(item,num);
    }
    num=resolverNumeracaoParaModelo(num,item);
    const fmt=formatoDoModelo(item,cor,num);
    if(!fmt?.width_mm||!fmt?.height_mm)throw Error('Formato da composiÃ§Ã£o nÃ£o confirmado.');
    await garantirFontesCarregadas(fontesDosElementos(num?.elements));
    const idx=-(++sequence),osKey='tracedraw_'+crypto.randomUUID(),key=osKey+'_'+idx;
    const host=document.createElement('div');host.style.cssText='position:absolute;left:-100000px;pointer-events:none';
    host.setAttribute('aria-hidden','true');
    const make=(tag,id)=>{const node=document.createElement(tag);node.id=id;host.append(node);return node;};
    const front=make('canvas',`amostra-item-canvas-${idx}`),back=make('canvas',`amostra-item-canvas-verso-${idx}`);
    const emptyFront=make('span',`amostra-item-empty-${idx}`),emptyBack=make('span',`amostra-item-empty-verso-${idx}`);
    const viewer=make('div',`amostra-pdf-viewer-${idx}`);viewer.dataset.pdfOs=osKey;
    const pdfCanvas=make('canvas',`amostra-pdf-canvas-${idx}`);
    make('span',`amostra-pdf-page-info-${idx}`);make('div',`amostra-pdf-nav-${idx}`);
    state.osItens[osKey]=[];state.osItens[osKey][idx]=item;container.append(host);
    const current=()=>original===state.osItens[binding.osId]?.[binding.index] && host.isConnected;
    try {
      // Reutiliza o desenhista oficial, sem upload, autosnapshot ou alteracao do item real.
      await preloadAmostraItemPdfElements(num,idx,osKey,item);
      await drawAmostraFace(item,'front',front,emptyFront,fmt,cor,num,idx,osKey,150/25.4,current);
      if(draft.files.back)await drawAmostraFace(item,'back',back,emptyBack,fmt,cor,num,idx,osKey,150/25.4,current);
      if(!current())throw Error('A janela mudou durante a composiÃ§Ã£o.');
      const result={};
      for(const face of Object.keys(draft.files)) {
        const canvas=face==='back'?back:item.modo_pdf?pdfCanvas:front;
        if(!canvas.width||!canvas.height||canvas.style.display==='none')throw Error('Face da amostra nÃ£o foi desenhada.');
        if(item.modo_pdf&&pdfViewerState[key]?.erro)throw Error('PrÃ©via paginada incompleta.');
        result[face]=canvas.toDataURL('image/png');
      }
      return result;
    } finally {
      if(pdfViewerState[key]?.pdf)await pdfViewerState[key].pdf.destroy();
      delete pdfViewerState[key];delete pdfViewerState[idx];delete state.osItens[osKey];host.remove();
    }
  }
  window.ImpositionTraceDraw.configure({request,compose,resolveDocument,
    confirmRecovery:()=>confirmarNaTela({
      titulo:'Criar uma cópia pelos PDFs vigentes?',
      mensagem:'Salve as edições no editor. A Ponte preservará o rascunho anterior e abrirá outra cópia para conferir as páginas.',
      textoConfirmar:'Criar cópia de trabalho',
    }),
    async baixarCdr({order,model}) {
      const {data,error}=await supabaseClient.auth.getSession();
      if(error||!data?.session?.access_token)throw Error('Entre novamente no Imposition.');
      const {documento} = await resolveDocument({order,model});
      const query=new URLSearchParams({pedido:order,modelo:model,documento});
      const response=await fetch(API_PAINEL+'/api/corel/conferencia?'+query,{
        headers:{Authorization:'Bearer '+data.session.access_token},cache:'no-store'});
      if(!response.ok) {
        const erro=await response.json().catch(()=>null);
        throw Error(erro?.detail||'Não foi possível baixar o CDR do Drive.');
      }
      if(response.headers.get('Content-Type')!=='application/octet-stream')
        throw Error('O serviço não retornou um CDR.');
      const url=URL.createObjectURL(await response.blob());
      const link=document.createElement('a');
      link.href=url;link.download=`Pedido-${order}-Modelo-${model}-conferencia.cdr`;
      document.body.append(link);
      try {link.click();} finally {link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
    },
    async confirmPasted(binding) {
      return confirmarNaTela({
        titulo:'Abrir a arte colada no CorelDRAW?',
        mensagem:`A arte colada no modelo ${binding.model} será usada para sincronizar as páginas do destino. Se já houver conteúdo nessas páginas no CDR, ele poderá ser substituído pela ponte. Salve suas edições antes de continuar e confira o resultado antes de Atualizar.`,
        textoConfirmar:'Abrir e sincronizar',
      });
    },
    canEdit:()=>window._currentPerms?.perm_lista_arte_edit===true,
    async status(binding) {
      const {data,error}=await supabaseClient.rpc('imposition_tracedraw_estado',{p_pedido:Number(binding.order),p_modelo:Number(binding.model)});
      if(error)throw error;
      if(data?.manifesto?.backup_job_id) {
        const backup=await supabaseClient.rpc('imposition_tracedraw_backup_estado',{p_pedido:Number(binding.order),p_modelo:Number(binding.model)});
        if(backup.error) return {...data,backup_pending:true};
        return {...data,backup_pending:backup.data.pending,backup_failed:backup.data.failed,
          backup_waiting:backup.data.waiting,backup_awaiting_station:backup.data.awaiting_station};
      }
      return {...data,backup_pending:false};
    },
    async reload(binding) {
      await loadOSItens(binding.osId,{atualizar:true,obrigatorio:true});
      renderAmostrasOSItens(binding.osId,{atualizarDados:true});
    }
  });
})();
