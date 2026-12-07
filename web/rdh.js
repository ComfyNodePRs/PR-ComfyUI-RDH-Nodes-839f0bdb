import { app } from '../../scripts/app.js';
import { calculateResolution, referenceRatio } from './resolution.js';
import { bindReferenceDrop, imageLink, readReferenceSize, createImageSource, setRatioLock } from './reference-input.js';
import { VERSION, ratioEdits } from './editor-state.js';
import { addPerformanceMonitor } from './performance-monitor.js';
import { installPanelLayout, installNodeSizing, installCanvasMark, previewViewportSize, aspectFrameSize } from './ui-layout.js';

const kinds = new Set(['RDHPrompt','RDHResolutionCalculator','RDHPerformanceMonitor']);
const fields = ['pixel_budget','aspect_ratio','ratio_width','ratio_height','multiple'];
const states = new WeakMap();
const brandedNodes = new WeakSet();
const palette = {header:'#161719', body:'#1C1D1F', inset:'#111214', line:'#353639', text:'#E2E2E3', muted:'#A3A4A7'};
const logoURL = new URL('./assets/rdh-mark.png', import.meta.url).href;
const typeOf = n => n.comfyClass ?? n.type;
const names = { RDHPrompt:'RDH Prompt', RDHResolutionCalculator:'RDH Resolution Calculator', RDHPerformanceMonitor:'RDH Performance Monitor' };
const findWidget = (node,name) => node.widgets?.find(w => w.name === name);
const linked = (node, keys) => node.inputs?.some(i => i.link != null && keys.includes(i.name));
function el(tag, styles, parent) {
  const item = document.createElement(tag); Object.assign(item.style,styles);
  if (parent) parent.appendChild(item); return item;
}
function panel() {
  return el('div',{boxSizing:'border-box',width:'100%',background:palette.inset,color:palette.text,
    borderTop:`1px solid ${palette.line}`,fontFamily:'system-ui, sans-serif',borderRadius:'0',overflow:'hidden'});
}
function smallHeader(root, label) {
  const row=el('div',{display:'flex',alignItems:'center',gap:'6px',color:palette.muted,fontSize:'10px',letterSpacing:'0.7px'},root);
  const icon=el('img',{width:'18px',height:'18px',objectFit:'contain',flex:'0 0 18px'},row);
  icon.src=logoURL; icon.alt='';
  const t=el('span',{},row); t.textContent=`${label} · v${VERSION}`;
  return row;
}
function theme(node) {
  node.shape='box'; node.color=palette.header; node.bgcolor=palette.body;
  // Preserve author titles; update both earlier default and marked default titles.
  const base=names[typeOf(node)];
  const old=String(node.title??'').replace(/^🔴\s*/u,'');
  if(base && (!old || old===base || (old.startsWith(base+' · ') && /^v\d+\.\d+\.\d+$/.test(old.slice(base.length+3))))) {
    node.title=`🔴 ${base} · v${VERSION}`;
  }
  for(const w of node.widgets??[]){const input=w.inputEl??w.element;if(input?.tagName==='TEXTAREA'){input.style.color=palette.text;input.style.backgroundColor=palette.inset;}}
  node.setDirtyCanvas?.(true,true);
}
function snapshot(node, keys) {
  const entries=keys.map(k=>[k,findWidget(node,k)]);
  if(entries.some(([,w])=>!w)) return null;
  return Object.fromEntries(entries.map(([k,w])=>[k,w.value]));
}
function watch(node, keys, refresh) {
  for(const key of keys) {
    const w=findWidget(node,key); if(!w) continue;
    const old=w.callback;
    w.callback=function(...args) {
      try { return old?.apply(this,args); }
      finally { queueMicrotask(refresh); }
    };
  }
}
function addResolution(node) {
  const shell=el('div',{boxSizing:'border-box',width:'100%',height:'100%',minHeight:'0',background:palette.inset,overflow:'hidden',display:'flex',flexDirection:'column'});
  const outer=el('div',{boxSizing:'border-box',width:'100%',height:'100%',minHeight:'0',background:palette.inset,display:'flex',flexDirection:'column'},shell);
  const bar=el('div',{display:'flex',alignItems:'center',gap:'8px',padding:'5px 10px',minHeight:'46px',flex:'0 0 46px',boxSizing:'border-box',pointerEvents:'auto'},outer);
  const reference=el('button',{color:palette.text,background:'#292A2D',border:'1px solid #494A4D',padding:'4px 8px',borderRadius:'3px',cursor:'pointer',whiteSpace:'nowrap',fontSize:'11px'},bar);
  reference.type='button'; reference.title='Open or drop a local image to set editable proportions. The file is not uploaded.';
  el('span',{display:'block'},reference).textContent='Load reference';
  el('span',{display:'block',fontSize:'10px',color:palette.muted,marginTop:'2px'},reference).textContent='(Open or just drop)';
  const status=el('span',{color:palette.muted,fontSize:'10px',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',minWidth:'0'},bar);status.textContent='Aspect ratio only';status.setAttribute('role','status');
  const file=el('input',{display:'none'},bar);file.type='file';file.accept='image/*';
  const result=el('div',{boxSizing:'border-box',display:'flex',alignItems:'center',gap:'10px',padding:'8px 10px',flex:'1 1 auto',minHeight:'92px',overflow:'hidden'},outer);
  const visual=el('div',{width:'76px',height:'76px',flex:'0 0 76px',display:'grid',placeItems:'center'},result);
  const frame=el('div',{background:'#292A2D',border:'1px solid #96989C',boxSizing:'border-box'},visual);
  const detail=el('div',{flex:'1',minWidth:'0'},result);
  smallHeader(detail,'OUTPUT SIZE');
  const dims=el('div',{fontSize:'21px',fontWeight:'600',margin:'3px 0',fontVariantNumeric:'tabular-nums'},detail);
  const info=el('div',{fontSize:'11px',color:palette.muted,lineHeight:'1.4'},detail);
  const layout=installPanelLayout(node,'rdh_resolution_preview',shell,outer,{minHeight:140,minWidth:340,width:420,legacySize:[440,410]});
  let previewSize=76,previewDimensions=null;
  function drawPreview(){
    const availableWidth=result.clientWidth-20-10-150;
    const availableHeight=result.clientHeight-16;
    previewSize=previewViewportSize(availableWidth,availableHeight,76,160);
    visual.style.width=`${previewSize}px`;visual.style.height=`${previewSize}px`;visual.style.flexBasis=`${previewSize}px`;
    if(previewDimensions){
      const fitted=aspectFrameSize(previewDimensions.width,previewDimensions.height,previewSize,4);
      frame.style.width=`${fitted.width}px`;frame.style.height=`${fitted.height}px`;
    }
  }
  const resizeObserver=typeof ResizeObserver==='function'?new ResizeObserver(drawPreview):null;
  resizeObserver?.observe(result);
  const removed=node.onRemoved;
  node.onRemoved=function(...args){resizeObserver?.disconnect();return removed?.apply(this,args);};
  let previous=null, busy=false, lastRender='', activeLink=null, measured=null;
  let request=0;
  const ratioFields=['aspect_ratio','ratio_width','ratio_height'];
  const source=createImageSource(node,()=>update(),undefined,()=>{measured=null;});
  function showDimensions(w,h,p,qualifier='') {
    const pixels=w*h,delta=100*(pixels/p-1);
    dims.textContent=`${w} × ${h}`;
    info.textContent=`${pixels.toLocaleString('en-US')} px · ${delta>=0?'+':''}${delta.toFixed(2)}% of target${qualifier}`;
    previewDimensions={width:w,height:h};drawPreview();frame.style.display='block';
  }
  function manualMessage(message) {if(imageLink(node)==null)status.textContent=message;}
  const originalConnectionChange=node.onConnectionsChange;
  node.onConnectionsChange=function() {
    try {return originalConnectionChange?.apply(this,arguments);}
    finally {update();}
  };
  const originalExecuted=node.onExecuted;
  node.onExecuted=function(message) {
    try {return originalExecuted?.apply(this,arguments);}
    finally {
      update();
      if(imageLink(node)!=null){measured=readReferenceSize(message);lastRender='';update();}
    }
  };
  function update(reset=false) {
    if(busy) return; busy=true;
    try {
      const wire=imageLink(node);
      if(wire!==activeLink) {
        activeLink=wire; measured=null; request++; previous=null; lastRender='';
        source.reset();
        reference.disabled=wire!=null;
        reference.style.opacity=wire!=null?'.5':'1';
        reference.style.cursor=wire!=null?'default':'pointer';
        setRatioLock(node,wire!=null);
      }
      if(wire!=null) {
        const live=source.read(wire);
        const size=measured??live;
        const r=size?referenceRatio(size.width,size.height):referenceRatio(16,9);
        let changed=false;
        for(const [name,value] of Object.entries(r)) {
          const w=findWidget(node,name);
          if(w&&w.value!==value){w.value=value;w.callback?.(value,app.canvas,node);changed=true;}
        }
        if(changed){node.graph?.change?.();node.setDirtyCanvas?.(true,true);}
        previous=snapshot(node,fields);
        status.textContent=size?`${size.width} × ${size.height} → ${r.ratio_width}:${r.ratio_height}`:'IMAGE · 16:9 preview';
        const settings=snapshot(node,['pixel_budget','multiple']);
        if(settings&&!linked(node,['pixel_budget','multiple'])) {
          const {w,h}=calculateResolution(settings.pixel_budget,r.aspect_ratio,r.ratio_width,r.ratio_height,settings.multiple);
          showDimensions(w,h,Number(settings.pixel_budget));
        } else if(measured) showDimensions(measured.output_width,measured.output_height,measured.pixel_budget);
        else throw Error('Linked budget or multiple resolves at execution');
        return;
      }
      if(linked(node,fields)) { previous=null; throw Error('Linked values resolve at execution'); }
      let current=snapshot(node,fields); if(!current) throw Error('Input values unavailable');
      const patch=ratioEdits(current,reset===true?null:previous);
      for(const [name,value] of Object.entries(patch)) {
        const w=findWidget(node,name); if(!w || w.value===value) continue;
        w.value=value;
        // Propagate the programmatic change through the same widget callback used by the editor.
        w.callback?.(value,app.canvas,node);
      }
      current=snapshot(node,fields); previous=current;
      if(Object.keys(patch).length) { node.graph?.change?.(); node.setDirtyCanvas?.(true,true); }
      const key=JSON.stringify(current); if(key===lastRender) return;
      status.textContent=`${current.ratio_width}:${current.ratio_height} · Aspect ratio only`;
      const {w,h}=calculateResolution(...fields.map(k=>current[k]));
      showDimensions(w,h,Number(current.pixel_budget));
      lastRender=key;
    } catch(error) { lastRender=''; dims.textContent='—'; info.textContent=error.message; frame.style.display='none'; }
    finally { busy=false; }
  }
  async function applyReference(selected) {
    if(!selected)return;
    const token=++request;
    if(imageLink(node)!=null)return;
    if(linked(node,ratioFields)) { manualMessage('Disconnect linked ratio inputs first');return; }
    let url;
    try {
      manualMessage('Reading dimensions…');
      url=URL.createObjectURL(selected);
      const image=new Image();
      image.src=url; await image.decode();
      if(token!==request||imageLink(node)!=null)return;
      if(linked(node,ratioFields))throw Error('Disconnect linked ratio inputs first');
      const patch=referenceRatio(image.naturalWidth,image.naturalHeight);
      const current=snapshot(node,fields);if(!current)throw Error('Inputs unavailable');
      // Validate before applying; do not silently change the target budget.
      calculateResolution(current.pixel_budget,patch.aspect_ratio,patch.ratio_width,patch.ratio_height,current.multiple);
      for(const [name,value] of Object.entries(patch))findWidget(node,name).value=value;
      for(const [name,value] of Object.entries(patch))findWidget(node,name).callback?.(value,app.canvas,node);
      node.graph?.change?.();node.setDirtyCanvas?.(true,true);update(true);
      manualMessage(`${patch.ratio_width}:${patch.ratio_height} · Aspect ratio only`);
    } catch(error) {if(token===request)manualMessage(error.message||'Cannot read image');}
    finally {if(url)URL.revokeObjectURL(url);}
  }
  for(const event of ['pointerdown','mousedown','dblclick'])reference.addEventListener(event,e=>e.stopPropagation());
  reference.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();if(imageLink(node)==null)file.click();});
  file.addEventListener('change',()=>{const selected=file.files?.[0];file.value='';void applyReference(selected);});
  bindReferenceDrop(node,bar,reference,applyReference);
  watch(node,fields,()=>update());
  states.set(node,{update(reset){update(reset);layout.sync();},fit:layout.fit}); update(true);
}
function attach(node, fresh=false) {
  if(!kinds.has(typeOf(node))) return;
  theme(node);
  if(!brandedNodes.has(node)){installCanvasMark(node,logoURL,palette,app,()=>openHelp(typeOf(node)));brandedNodes.add(node);}
  if(!states.has(node)) {
    if(typeOf(node)==='RDHResolutionCalculator') addResolution(node);
    else if(typeOf(node)==='RDHPerformanceMonitor') {
      const state=addPerformanceMonitor(node,{app,palette,logoURL});
      if(state) states.set(node,state);
    }
    else if(typeOf(node)==='RDHPrompt') {
      const layout=installNodeSizing(node,{minWidth:300,width:380,legacySize:[420,380]});
      states.set(node,{fit:layout.fit,update:layout.sync});
    }
  }
  states.get(node)?.fit(fresh);
}
// Replace the red marker in matching menu entries with the original PNG.
// Header branding uses a CSS overlay on the marker: no edits to Vue-owned text.
const socialLinks = [['GitHub','https://github.com/RedDevilHouse']];
const help = {
  RDHPerformanceMonitor: 'Add this node before Run; no connections are required. The server samples approximately every second, even while the window is hidden. System RAM and swap are system-wide. RSS is the server process footprint; GPU metrics are separate, not additive. Now is the current measurement; Run peak is the highest sampled value for the recorded run, not an allocator high-water mark. Select a memory row to switch the chart. Under System swap, choose Usage (GiB) or I/O (MiB/s). Swap In is solid blue; Swap Out is dashed amber. I/O rates are latest measured interval averages during execution and peak interval rates afterwards. On macOS and Linux, these measure logical page traffic, not physical disk throughput. Blank intervals and dashes mean unavailable measurements; zero is measured inactivity. Grey dashed memory lines indicate gaps. Scroll to zoom, drag to pan, double-click to reset. Expand Executed nodes for duration and share of total run time, sorted by duration; select an entry to highlight its server-observed interval. Intervals are not isolated kernel timings and shares may not sum to 100%. For MPS GPU graphs, amber indicates readings above the recommended GPU working-set size. Other bounded memory graphs use green below 80%, amber from 80% and red from 90% of their reference capacity. These colors do not measure OS memory pressure. Copy report includes sampler progress interval timings, swap totals and coverage (excluding unmeasured intervals and run edges), sample counts and collector timing, not total monitoring overhead. A warning appears at 5% or more missed sample slots, for stale or unavailable telemetry, or truncated history. No data leaves this server/browser.',
  RDHBanner: 'Welcome to Red Devil House. Follow my work, visual experiments and tools here:',
  RDHPrompt: 'Enter a natural-language prompt. This node passes text unchanged to the connected encoder. Use a separate negative prompt if required by your workflow.',
  RDHResolutionCalculator: 'Pixel Budget accepts integers from 4,096 to 16,777,216 inclusive and is a target, not a hard pixel or memory limit. Multiple accepts 8, 16, 32, or 64 only. Each dimension rounds independently to the nearest multiple; exact halfway values round up. The table shows preset dimensions for Pixel Budget 1,011,712 and Multiple 16. Open or drop a local reference to set editable proportions; the image is not uploaded or saved. An optional IMAGE connection takes priority over ratio controls. Pixel Budget and Multiple still apply. The connected image is not resized by this node. A connected image sets Custom and locks the ratio controls. Load Image updates the preview before execution; other sources use a 16:9 preview until dimensions are available. Disconnect IMAGE to keep the current proportions and edit them manually. Connect width and height to compatible size inputs, such as Empty Latent Image. Higher resolutions and larger batches use more memory; keep batch size at 1 on constrained systems.',
};
const resolutionHelpRows = [
  ['1:1','1008 × 1008','1,016,064'],['2:3','816 × 1232','1,005,312'],['3:2','1232 × 816','1,005,312'],
  ['3:4','864 × 1168','1,009,152'],['4:3','1168 × 864','1,009,152'],['4:5','896 × 1120','1,003,520'],
  ['5:4','1120 × 896','1,003,520'],['9:16','752 × 1344','1,010,688'],['16:9','1344 × 752','1,010,688'],
  ['13:19','832 × 1216','1,011,712'],['19:13','1216 × 832','1,011,712'],['21:9','1536 × 656','1,007,616']
];
function openHelp(kind) {
  if(!help[kind])return;
  const old=document.querySelector('dialog[data-rdh-help-dialog]');old?.remove();
  const dialog=document.createElement('dialog');dialog.dataset.rdhHelpDialog='1';
  Object.assign(dialog.style,{background:palette.body,color:palette.text,border:`1px solid ${palette.line}`,borderRadius:'4px',padding:'20px',maxWidth:'420px',maxHeight:'80vh',overflowY:'auto',fontFamily:'system-ui',lineHeight:'1.5'});
  const heading=el('h3',{margin:'0 0 12px'},dialog);heading.textContent=names[kind]??'Welcome to Red Devil House';
  const body=el('p',{margin:'0 0 16px'},dialog);body.textContent=help[kind];
  if(kind==='RDHResolutionCalculator'){
    const table=el('table',{borderCollapse:'collapse',width:'100%',fontSize:'12px',margin:'0 0 16px'},dialog);
    const head=document.createElement('thead'),headerRow=document.createElement('tr');
    for(const label of ['Aspect ratio','Width × height','Pixels']){
      const cell=document.createElement('th');cell.textContent=label;
      Object.assign(cell.style,{textAlign:'left',padding:'5px 7px',borderBottom:`1px solid ${palette.line}`});headerRow.appendChild(cell);
    }
    head.appendChild(headerRow);table.appendChild(head);
    const tbody=document.createElement('tbody');
    for(const values of resolutionHelpRows){
      const row=document.createElement('tr');
      for(const value of values){const cell=document.createElement('td');cell.textContent=value;Object.assign(cell.style,{padding:'4px 7px',borderBottom:`1px solid ${palette.line}`});row.appendChild(cell);}
      tbody.appendChild(row);
    }
    table.appendChild(tbody);
  }
  if(kind==='RDHBanner')for(const [label,url] of socialLinks){const a=el('a',{display:'block',color:'#389DF5',padding:'5px 0',textDecoration:'underline'},dialog);a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.textContent=label;}
  const close=el('button',{color:palette.text,background:'#303134',padding:'6px 12px',border:'1px solid #555'},dialog);close.textContent='Close';close.type='button';
  close.addEventListener('click',()=>dialog.close());dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  document.body.appendChild(dialog);
  if(typeof dialog.showModal==='function')dialog.showModal();else{dialog.remove();window.alert(help[kind]);}
}
function installHelpButton(header, kind, title) {
  let button=header.querySelector('button[data-rdh-help]');
  if(!kind) {button?.remove();return;}
  // The actual title row is nested inside the header container in Vue nodes.
  const pin=header.querySelector('[data-testid="node-pin-indicator"]');
  // Both pin states use the outer, full-width title row.
  const row=pin?.parentElement ?? Array.from(header.children).find(el=>el.contains(title));
  if(!row)return;
  if(button?.dataset.rdhHelp===kind && button.parentElement===row && (pin ? button.nextElementSibling===pin : button===row.lastElementChild)) return;
  button?.remove();
  button=document.createElement('button'); button.type='button';button.dataset.rdhHelp=kind;
  button.textContent='?';button.title=help[kind];button.setAttribute('aria-label',`${names[kind]??'Red Devil House'} help`);
  for(const event of ['pointerdown','mousedown','dblclick'])button.addEventListener(event,e=>e.stopPropagation());
  button.addEventListener('click',e=>{
    e.preventDefault();e.stopPropagation();
    openHelp(kind);
  });
  if(pin)row.insertBefore(button,pin);else row.appendChild(button);
}
function installBranding() {
  const selector='.litemenu-entry, .p-contextmenu .p-menuitem-text, .p-contextmenu-item-label';
  const namesList=Object.values(names);
  function isLabel(text){return text==='🔴 Red Devil House'||namesList.some(n=>text===`🔴 ${n} · v${VERSION}`);}
  function decorate(entry) {
    if(entry.querySelector('img[data-rdh-category-icon]')) return;
    if(!isLabel(entry.textContent.trim().replace(/\s*[>›▸]\s*$/u,'')))return;
    const walker=document.createTreeWalker(entry,NodeFilter.SHOW_TEXT);
    let t;while((t=walker.nextNode())) {
      if(!t.nodeValue.includes('🔴'))continue;
      const before=t.nodeValue,img=document.createElement('img');
      img.dataset.rdhCategoryIcon='1';img.src=logoURL;img.alt='';img.setAttribute('aria-hidden','true');
      Object.assign(img.style,{width:'20px',height:'20px',objectFit:'contain',verticalAlign:'middle',marginRight:'5px',pointerEvents:'none',display:'inline-block'});
      img.addEventListener('error',()=>{t.nodeValue=before;img.remove();},{once:true});
      t.nodeValue=before.replace('🔴 ','').replace('🔴','');t.parentNode.insertBefore(img,t);break;
    }
  }
  const style=document.createElement('style');style.textContent=`
    [data-rdh-title-mark] { position:relative; }
    [data-rdh-title-mark-custom] { padding-left:1.35em; box-sizing:border-box; }
    [data-rdh-title-mark]::before { content:'';position:absolute;left:0;top:50%;transform:translateY(-50%);width:1.2em;height:1.2em;background:#161719 url("${logoURL}") center/contain no-repeat;z-index:1;pointer-events:none; }
    [data-rdh-node-scope] textarea, [data-rdh-node-scope] .comfy-multiline-input { color:#E2E2E3 !important; background-color:#111214 !important; caret-color:#E2E2E3; }
    button[data-rdh-help] { appearance:none;display:inline-flex;align-items:center;justify-content:center;flex:0 0 18px;width:18px;height:18px;margin:0 5px 0 auto;padding:0;border:1px solid #E52626;border-radius:50%;background:transparent;color:#E52626;font:600 12px system-ui;cursor:help; }
    [data-rdh-setup] a[href^="https://"] { color:#389DF5 !important;text-decoration:underline;background:#222426;padding:1px 3px;border-radius:2px;overflow-wrap:anywhere; }
    [data-rdh-setup] code { color:#D0D0D0 !important;background:#222426;padding:1px 3px;white-space:normal;overflow-wrap:anywhere; }
  `;document.head.appendChild(style);
  function scan(root){if(root.nodeType!==1)return;if(root.matches(selector))decorate(root);root.querySelectorAll(selector).forEach(decorate);}
  const observer=new MutationObserver(records=>{for(const r of records)for(const n of r.addedNodes)scan(n);});
  observer.observe(document.body,{childList:true,subtree:true});scan(document.body);
  // Mark only our Vue nodes; remove stale markers if a DOM node is reused.
  function syncHeaders(){
    for(const title of document.querySelectorAll('[data-testid="node-title"]')) {
      const text=title.textContent.trim();
      const header=title.closest('[data-testid^="node-header-"], .lg-node-header');
      if(!header)continue;
      // Resolve the node by identity when possible, not just its default title.
      // This preserves branding and help when the author renames a Vue node.
      const id=header.getAttribute('data-testid')?.replace(/^node-header-/,'');
      const graph=app.canvas?.graph??app.graph;
      const node=id==null?null:graph?.getNodeById?.(id)??graph?._nodes?.find(n=>String(n.id)===id);
      const nodeKind=node&&kinds.has(typeOf(node))?typeOf(node):null;
      const defaultKind=Object.keys(names).find(k=>text.startsWith(`🔴 ${names[k]} · v`));
      const customKind=node?nodeKind:defaultKind;
      const kind=customKind??(text==='RED DEVIL HOUSE'?'RDHBanner':null),match=Boolean(customKind);
      const editable=title.firstElementChild,mark=match&&!title.querySelector('input');
      if(editable){
        editable.toggleAttribute('data-rdh-title-mark',mark);
        editable.toggleAttribute('data-rdh-title-mark-custom',mark&&!text.startsWith('🔴'));
      }
      installHelpButton(header,kind,title);
      const wrapper=header.closest('[data-node-id]') ?? header.closest('.lg-node');
      if(wrapper){
        wrapper.toggleAttribute('data-rdh-node-scope',match);
        wrapper.toggleAttribute('data-rdh-setup',text==='SETUP & DOWNLOADS');
      }
    }
  }
  syncHeaders();return syncHeaders;
}
function refreshGraph(graph, visited=new Set(), reset=false) {
  if(!graph||visited.has(graph))return; visited.add(graph);
  for(const node of graph._nodes??[]) {
    const state=states.get(node);
    if(reset)state?.fit?.(false);
    state?.update(reset);
    if(node.subgraph)refreshGraph(node.subgraph,visited,reset);
  }
}
app.registerExtension({
  name:'RedDevilHouse.UtilityNodes.v0.6.1',
  setup() {
    let syncHeaders=()=>{};
    try { syncHeaders=installBranding(); } catch(error) { console.warn('RDH: category icon unavailable',error); }
    // Some Vue/legacy widgets do not call the classic callback on every edit.
    // Read only the currently open graph, only while the UI is visible.
    setInterval(()=>{if(!document.hidden){refreshGraph(app.canvas?.graph??app.graph);syncHeaders();}},200);
  },
  nodeCreated(node) { try {attach(node,true);}catch(error){console.warn('RDH: UI setup',error);} },
  loadedGraphNode(node) { try {attach(node);queueMicrotask(()=>states.get(node)?.update(true));}catch(error){console.warn('RDH: UI restore',error);} },
  afterConfigureGraph() { refreshGraph(app.graph,new Set(),true); },
  afterLoadGraph() { refreshGraph(app.canvas?.graph??app.graph,new Set(),true); }
});
