const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');

async function transport({editor='coreldraw',cancel=false,old=false,missingEditor=false,pilot=true}={}) {
 const requests=[],notices=[];let dialogs=0,adapter;
 const traceDraw=editor==='tracedraw';
 const attachmentUrl=traceDraw?'https://example.test/image.png':'https://example.test/file.pdf';
 function node(tag){return {tag,children:[],style:{},listeners:{},value:'1',append(...children){this.children.push(...children)},
  addEventListener(event,fn){this.listeners[event]=fn},close(){},remove(){},showModal(){
   dialogs++;const actions=this.children.at(-1);
   if(dialogs===1){this.children[2].children[0].value='2';queueMicrotask(()=>actions.children[cancel?1:0].listeners.click());}
   else queueMicrotask(()=>actions.children[1].listeners.click());
  }};}
 const ctx={window:{ImpositionTraceDraw:{configure:x=>adapter=x}},document:{createElement:node,body:{append(){}}},
  toast:(...args)=>notices.push(args),setTimeout,clearTimeout,AbortController,
  supabaseClient:{auth:{getSession:async()=>({data:{session:{access_token:'synthetic'}}})},
    rpc:async(name,params)=>{
      assert.equal(name,'imposition_tracedraw_pedido_habilitado');
      assert.equal(params.p_pedido,10);
      return {data:pilot};
    }},
  fetch:async(url,options)=>{
   if(url.endsWith('/health'))return {ok:true,json:async()=>({
    application:'Ponte Imposition',protocol:1,direct_transport:true,ready:true,
    editors:missingEditor?['coreldraw']:['coreldraw','tracedraw'],
    features:old?(traceDraw?['anexos-corel']:[]):['anexos-corel','anexos-tracedraw',...(pilot?['documentos-arte-v2']:[])]
   })};
   assert.equal(url,'http://localhost:9012/api/editor/producao/attachment');
   const data=JSON.parse(options.body).data;requests.push(data);
   let value={};
   if(!traceDraw&&requests.length===1)
    value={requires_attachment_page:true,attachment_pages:3,attachment_signature:'filehash',attachment_target:'target',attachment_destination:'Modelo / Frente'};
   if(!traceDraw&&requests.length===2)
    value={requires_font_selection:true,pdf_font_signature:'pdfhash',curves_available:true,text_available:false,missing_fonts:['Fonte'],attachment_target:'target'};
   return {ok:true,json:async()=>value};
  }};
 vm.runInNewContext(fs.readFileSync('frontend/tracedraw-runtime.js','utf8'),ctx);
 const label=traceDraw?'TraceDraw':'Corel';
 const button={textContent:label,disabled:false};
 await ctx.window['importarAnexo'+label]({order:10,attachment_url:attachmentUrl},button);
 assert.equal(button.textContent,label);assert.equal(button.disabled,false);
 if(old){
  assert.equal(requests.length,0);
  assert.match(notices[0][0],traceDraw?/Atualize.*TraceDraw/:/1\.10\.0/);
  return;
 }
 if(missingEditor){assert.equal(requests.length,0);assert.match(notices[0][0],/TraceDraw indisponível/);return;}
 for(const data of requests){
  assert.equal(data.editor,editor);
  assert.equal(data.order,10);
   assert.equal(data.document_scope_v2,pilot || undefined);
  assert.equal(data.attachment_url,attachmentUrl);
 }
 if(cancel){assert.equal(requests.length,1);assert.match(notices[0][0],/cancelada/);return;}
 assert.equal(requests.length,traceDraw?1:3);
 assert.equal(dialogs,traceDraw?0:2);
 const finalRequest=requests.at(-1);
 assert.equal(finalRequest.attachment_page,traceDraw?undefined:2);
 assert.equal(finalRequest.attachment_signature,traceDraw?undefined:'filehash');
 assert.equal(finalRequest.attachment_target,traceDraw?undefined:'target');
 assert.equal(finalRequest.pdf_font_mode,traceDraw?undefined:'curves');
 assert.equal(finalRequest.pdf_font_signature,traceDraw?undefined:'pdfhash');
 assert.match(notices[0][0],traceDraw?/página ativa do TraceDraw/:/página ativa do CorelDRAW/);
 assert.equal(notices[0][1],'success');
}

async function list() {
 const source=fs.readFileSync('frontend/script.js','utf8');
 const fn=source.slice(source.indexOf('async function loadAnexosPedido('),source.indexOf('async function uploadAnexoPedido('));
 const calls=[];let html='';
 const buttons={};
 const container={set innerHTML(value){
  html=value;
  for(const key of ['data-corel-anexo','data-tracedraw-anexo']){
   buttons[key]=Array.from(value.matchAll(new RegExp(key+'="(\\d+)"','g')),m=>({
    getAttribute:name=>name===key?m[1]:null,addEventListener(e,f){this.click=f}
   }));
  }
 },querySelectorAll:selector=>buttons[selector.slice(1,-1)]};
 const rows=[{arquivos:[
  {id:1,nome:'A.pdf',url:'https://test/A.pdf'},
  {id:2,nome:'B.png',url:'https://test/B.png'},
  {id:3,nome:'Hidden.png',url:'https://test/hidden',oculto:true},
  {id:4,nome:'C.TIFF',url:'https://test/C.TIFF'},
  {id:5,nome:'D.svg',url:'https://test/D.svg'}
 ]}];
 const ctx={window:{
  importarAnexoCorel:(data)=>calls.push(['coreldraw',data]),importarAnexoTraceDraw:(data)=>calls.push(['tracedraw',data])
 },console,crypto:require('node:crypto').webcrypto,
  document:{getElementById:id=>id.startsWith('anexos-pedido-container')?container:null},
  supabaseClient:{from:()=>({select:()=>({eq:async()=>({data:rows})})})},updateAnexoSelectionCount(){},toast(){}};
 vm.runInNewContext(fn,ctx);await ctx.loadAnexosPedido('os1','10');
 assert.equal(buttons['data-corel-anexo'].length,4);
 assert.equal(buttons['data-tracedraw-anexo'].length,2);
 buttons['data-corel-anexo'][0].click();
 buttons['data-tracedraw-anexo'][0].click();
 buttons['data-tracedraw-anexo'][1].click();
 assert.deepEqual(calls.map(([editor,data])=>[editor,data.order,data.attachment_url]),[
  ['coreldraw',10,'https://test/A.pdf'],['tracedraw',10,'https://test/B.png'],['tracedraw',10,'https://test/C.TIFF']
 ]);
 assert.match(html,/Inserir na página ativa do TraceDraw/);
 assert.match(html,/Baixe o PDF e use Arquivo > Importar no TraceDraw/);
 assert.match(html,/Preview/);assert.match(html,/Download/);assert.match(html,/Ocultar/);
}
(async()=>{
 await transport();
 await transport({pilot:false});
 await transport({cancel:true});
 await transport({old:true});
 await transport({editor:'tracedraw'});
 await transport({editor:'tracedraw',old:true});
 await transport({editor:'tracedraw',missingEditor:true});
 await list();
 console.log('Anexos CorelDRAW e TraceDraw: vínculo, página do PDF, curvas no Corel, cancelamento e compatibilidade OK');
})().catch(e=>{console.error(e);process.exitCode=1;});
