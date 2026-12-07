import {fitChangedContent} from './ui-layout.js';
import { api } from '../../scripts/api.js';
import { normalized,mergeServerRun,swapDelta,elapsed,gib,samplerSpeed,stageDuration,loadColor,swapSeries,swapReport,formatRunTime,stageShare,stageShareLabel,swapRateLabels,telemetryWarning } from './performance-state.js';

import { createPerformanceChart } from './performance-chart.js';

let run=null, latest=null, latestAt=0, pending=false, error='', installed=false;
let visibleGraph=null;
const typeOf=n=>n.comfyClass??n.type;
function hasMonitor(graph,seen=new Set()) {
  if(!graph||seen.has(graph))return false;seen.add(graph);
  return (graph._nodes??[]).some(n=>typeOf(n)==='RDHPerformanceMonitor'||hasMonitor(n.subgraph,seen));
}
const time=()=>performance.now();
function samplerNode(graph,id){
  const n=graph?.getNodeById?.(id)??graph?._nodes?.find(x=>String(x.id)===String(id));
  return n && ["KSampler","KSamplerAdvanced","SamplerCustom","SamplerCustomAdvanced"].includes(typeOf(n));
}
function resolveNode(graph,id,display){
  const direct=graph?.getNodeById?.(id)??graph?._nodes?.find(x=>String(x.id)===String(id));
  if(direct)return direct.title??typeOf(direct)??`Node ${id}`;
  // Subgraph/expanded IDs are not necessarily graph-local IDs; do not guess.
  const parent=display!=null?graph?.getNodeById?.(display):null;
  return parent?`${parent.title??typeOf(parent)} / ${id}`:`Node ${id}`;
}
function speedLabel(){const s=samplerSpeed(run);return s?`${s.secondsPerStep.toFixed(2)} s/step (${s.steps} intervals)` : "—";}
let armed=false, expectedId=null;
function install(app) {
  if(installed)return;installed=true;
  visibleGraph=()=>app.canvas?.graph??app.graph;
  api.addEventListener('execution_start',e=>{if(hasMonitor(visibleGraph())&&e.detail?.prompt_id!=null){expectedId=String(e.detail.prompt_id);if(run?.id!==expectedId)run=null;if(!document.hidden)void poll();}});
  for(const name of ['execution_success','execution_error','execution_interrupted','reconnected']){
    api.addEventListener(name,()=>{if(!document.hidden&&hasMonitor(visibleGraph()))void poll();});
  }
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void poll();});
  setInterval(()=>{if(!document.hidden&&(hasMonitor(visibleGraph())||armed))void poll();},1000);
}
function applyServerRun(data,now){
  if(!data)return;
  run=mergeServerRun(run,data,now,visibleGraph(),resolveNode,samplerNode);
}
async function poll(){
  if(pending||document.hidden)return;
  const enabled=hasMonitor(visibleGraph());if(!enabled&&!armed)return;
  pending=true;
  try {
    const q=new URLSearchParams({client_id:api.clientId??'',monitor:enabled?'1':'0',known_id:run?.id??'',after:String(run?.sampleCursor??0),after_event:String(run?.eventCursor??0)});
    if(expectedId)q.set('prompt_id',expectedId);
    const requestedId=expectedId;
    const res=await api.fetchApi('/rdh/performance/snapshot?'+q,{cache:'no-store',signal:AbortSignal.timeout(3500)});
    if(!res.ok)throw Error(`HTTP ${res.status}`);
    const data=await res.json();latest=normalized(data.snapshot??{});latestAt=time();error=enabled&&!data.armed?'Waiting for ComfyUI connection':'';armed=enabled&&data.armed;
    if(enabled&&requestedId===expectedId){
      if(data.run){applyServerRun(data.run,latestAt);}
      else if(expectedId){run=null;error='No server recording for this run — open monitor before Run';}
    }
  }catch(e){error='Telemetry unavailable';}
  finally{pending=false;}
}
function el(tag,styles,parent,text){const a=document.createElement(tag);Object.assign(a.style,styles);if(text!=null)a.textContent=text;if(parent)parent.appendChild(a);return a;}
function signed(n){return n==null?'—':`${n>=0?'+':'−'}${gib(Math.abs(n))}`;}
function overheadLines(){
  const o=run?.overhead;if(!o)return ['Telemetry overhead: —'];
  const sec=elapsed(run,time());return [`Collector CPU time: ${o.cpu_seconds.toFixed(3)} s${sec>0?' ('+(100*o.cpu_seconds/sec).toFixed(3)+'% of one CPU core)':''}`,`Mean sample duration: ${o.mean_ms==null?'—':o.mean_ms.toFixed(2)+' ms'}`,`Max sample duration: ${o.max_ms.toFixed(2)} ms`,`Missed sample slots: ${o.missed} / ${o.expected} (failed reads: ${o.failures})`,...(run.eventsTruncated?['Execution events truncated']:[])];
}
function report(){
  const s=run?.last??latest??{},total=elapsed(run,time());
  return ['RDH Performance Monitor','Status: '+(run?.status??'Idle'),'Device: '+(s.gpu_name??s.device??'Unknown'),`System RAM: ${gib(s.system_total)}`,`Generation time: ${total!=null?total.toFixed(2)+' s':'—'}`,`Sampler progress interval average: ${speedLabel()}`,`Samples: ${run?.count??0} (server, approx. 1 s interval)`,...overheadLines(),...(run?.historyTruncated?['Chart history truncated (latest 14,400 samples retained)']:[]),`Peak system RAM used: ${gib(run?.peaks.system_used)}`,`Peak server RSS: ${gib(run?.peaks.process_rss)}`,`Peak GPU tensors: ${gib(run?.peaks.gpu_allocated)}`,`Peak ${s.gpu_kind??'GPU managed'}: ${gib(run?.peaks.gpu_managed)}`,`GPU limit${String(s.device??'').startsWith('mps')?' (recommended on MPS)':''}: ${gib(s.gpu_limit)}`,`Swap change: ${signed(swapDelta(run))}`,`Peak system swap: ${gib(run?.peaks.swap_used)}`,...swapReport(run),`Cached node IDs: ${(run?.cached??[]).join(', ')||'none reported'}`,`Execution intervals (server events):`,...(run?.stages??[]).map(st=>`${st.name} [${st.id}]: ${stageDuration(st,total??0).toFixed(3)} s (${stageShareLabel(st,total)} of run)` ), 'System RAM uses total minus available; swap is system-wide. GPU and RSS are not additive. Sampled peaks can miss short spikes. Timing uses server execution events, not queue wait. Collector CPU time measures sampling thread work only; it is not total monitor overhead or slowdown. Node intervals are between server events, not isolated kernel times; percentages use total run time, so recorded intervals need not sum to 100%. Cached nodes are not timed. Sampler progress interval average excludes time before the first observed progress event and is not the full sampler execution time. No data leaves this server/browser.'].join('\n');
}
export function addPerformanceMonitor(node,{app,palette}){
  if(typeof node.addDOMWidget!=='function')return null;install(app);
  const root=el('div',{boxSizing:'border-box',background:palette.inset,color:palette.text,font:'12px system-ui',height:'100%',overflow:'auto'},null);
  const content=el('div',{boxSizing:'border-box',padding:'10px 12px',display:'flex',flexDirection:'column',gap:'6px'},root);
  const header=el('div',{display:'flex',alignItems:'center',gap:'6px'},content);
  const device=el('span',{color:palette.muted,flex:'1',fontSize:'10px'},header,'LOCAL PERFORMANCE');
  const state=el('span',{fontWeight:'600'},header,'Idle');
  const timing=el('div',{display:'flex',justifyContent:'space-between',alignItems:'baseline'},content);
  el('span',{color:palette.muted},timing,'GENERATION TIME');
  const duration=el('strong',{fontSize:'23px',fontVariantNumeric:'tabular-nums'},timing,'—');
  const ram=el('div',{display:'flex',justifyContent:'space-between'},content);el('span',{color:palette.muted},ram,'SYSTEM RAM');const ramValue=el('span',{},ram,'—');
  const track=el('div',{height:'6px',background:'#303134',borderRadius:'3px',overflow:'hidden',flexShrink:'0'},content);
  const bar=el('div',{height:'100%',width:'0%',background:'#91AF87'},track);
  const table=el('div',{display:'grid',gridTemplateColumns:'minmax(0,1fr) auto auto',gap:'4px 12px',fontVariantNumeric:'tabular-nums',fontSize:'11px'},content);
  for(const [i,t] of ['MEMORY · GiB','NOW','RUN PEAK'].entries())el('span',{color:palette.muted,fontSize:'10px',textAlign:i?'right':'left'},table,t);
  let metric='system_used',chart=null,chartDirty=true;
  const isSwap=()=>metric==='swap_used'||metric==='swap_io';
  const buttonStyle={background:'#26282A',color:palette.text,border:'1px solid #434547',borderRadius:'3px',textAlign:'left',padding:'2px 6px',font:'inherit',cursor:'pointer',minWidth:'0',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'};
  function selectMetric(key){metric=key;chartDirty=true;update();}
  function activate(button,active){
    button.style.background=active?'#35412F':'#26282A';button.style.borderColor=active?'#91AF87':'#434547';
    button.style.color=active?'#D3E4B7':palette.text;button.setAttribute('aria-pressed',String(active));
  }
  function action(parent,label,callback){
    const button=el('button',buttonStyle,parent,label);button.type='button';
    button.addEventListener('pointerdown',e=>e.stopPropagation());
    button.addEventListener('click',e=>{e.stopPropagation();callback();});return button;
  }
  const rows={};
  for(const [key,label] of [['system_used','System RAM used'],['process_rss','ComfyUI server RSS'],['gpu_allocated','GPU tensors'],['gpu_managed','Metal / GPU managed'],['swap_used','System swap']]){
    const name=action(table,'',()=>selectMetric(key==='swap_used'&&isSwap()?metric:key));
    name.title=key==='swap_used'?'Show swap usage or swap I/O':'Show this memory metric in the graph';
    const labelEl=el('span',{display:'block',overflow:'hidden',textOverflow:'ellipsis'},name,'▥ '+label);
    rows[key]={button:name,label:labelEl,now:el('span',{alignSelf:'center',textAlign:'right'},table,'—'),peak:el('span',{alignSelf:'center',textAlign:'right'},table,'—')};
  }
  // One swap row, with contextual Usage / I/O selectors, not a second metric row.
  const swapControls=el('div',{display:'none',gridColumn:'1 / -1',alignItems:'center',gap:'4px 8px',flexWrap:'wrap',paddingLeft:'6px',fontSize:'10px'},table);
  swapControls.setAttribute('role','group');swapControls.setAttribute('aria-label','System swap graph');
  const usageButton=action(swapControls,'Usage',()=>selectMetric('swap_used'));
  usageButton.title='Amount of system swap in use (GiB)';
  const ioButton=action(swapControls,'I/O',()=>selectMetric('swap_io'));
  ioButton.title='System-wide swap-in and swap-out rates (MiB/s)';
  const ioLegend=el('div',{display:'none',alignItems:'center',gap:'4px 12px',flexWrap:'wrap',flex:'1'},swapControls);
  ioLegend.title='System-wide logical page traffic, not physical disk throughput. Solid blue: Swap In; dashed amber: Swap Out. Missing intervals are blank.';
  const ioLabels=swapSeries.map(({key,color})=>{
    const item=el('span',{display:'inline-flex',gap:'4px',alignItems:'center',whiteSpace:'nowrap',color,fontVariantNumeric:'tabular-nums'},ioLegend);
    el('span',{width:'12px',borderTop:`2px ${key==='swap_out_bps'?'dashed':'solid'} ${color}`},item);
    return el('span',{},item,'—');
  });
  chart=createPerformanceChart(content);
  const listButton=el('button',{background:'#252729',color:palette.text,border:'1px solid #434547',borderRadius:'3px',padding:'5px 8px',textAlign:'left',font:'inherit',cursor:'pointer'},content,'▸ Executed nodes · 0');listButton.type='button';
  const list=el('div',{display:'none',maxHeight:'135px',overflow:'auto',flexShrink:'0',fontSize:'11px'},content);
  let expanded=false,listSignature='',lastChartAt=0;
  listButton.addEventListener('pointerdown',e=>e.stopPropagation());listButton.addEventListener('click',e=>{e.stopPropagation();expanded=!expanded;list.style.display=expanded?'block':'none';listSignature='';update();});
  list.addEventListener('wheel',e=>e.stopPropagation(),{passive:true});
  const footer=el('div',{display:'flex',gap:'8px',alignItems:'center',justifyContent:'flex-end'},content);
  const note=el('span',{display:'none',color:'#D9BF64',fontSize:'10px',flex:'1'},footer,'');note.setAttribute('role','status');
  const button=el('button',{background:'#292A2D',color:palette.text,border:'1px solid #494A4D',padding:'4px 8px',borderRadius:'3px',cursor:'pointer',whiteSpace:'nowrap'},footer,'Copy report');button.type='button';button.addEventListener('pointerdown',e=>e.stopPropagation());button.addEventListener('click',async e=>{e.stopPropagation();try{await navigator.clipboard.writeText(report());button.textContent='Copied';setTimeout(()=>button.textContent='Copy report',1200);}catch{button.textContent='Copy unavailable';}});
  // Measure the natural content, not the height allocated to the outer widget.
  const panelHeight=()=>Math.ceil(content.offsetHeight || (520+(expanded?135:0)+(isSwap()?34:0)+(note.style.display!=='none'?24:0)));
  const widget=node.addDOMWidget('rdh_performance_panel','rdh_preview',root,{serialize:false,hideOnZoom:true,getMinHeight:panelHeight,getMaxHeight:panelHeight});
  widget.serialize=false;widget.computeSize=()=>[0,panelHeight()];
  let previousMin=node.computeSize?.()[1];
  const syncSize=()=>{previousMin=fitChangedContent(node,previousMin);};
  if(typeof ResizeObserver==='function'){
    const observer=new ResizeObserver(syncSize);observer.observe(content);
    const removed=node.onRemoved;
    node.onRemoved=function(...args){observer.disconnect();return removed?.apply(this,args);};
  }
  const gibNumber=value=>gib(value).replace(' GiB','');
  function update(){
    if(document.hidden)return;
    const now=time(),s=latest??{},st=run?.status??'Idle',total=elapsed(run,now)??0;
    device.textContent=s.gpu_name??s.device??'LOCAL PERFORMANCE';state.textContent=st;
    state.style.color=st==='Running'?'#D0B46C':st==='Completed'?'#A5BE91':palette.muted;
    duration.textContent=run?formatRunTime(total):'—';duration.title=run?`${total.toFixed(2)} s`:'Generation time';
    ramValue.textContent=`${gibNumber(s.system_used)} / ${gibNumber(s.system_total)} GiB`;
    const pct=s.system_total&&s.system_used!=null?Math.min(100,100*s.system_used/s.system_total):0;bar.style.width=pct+'%';bar.style.background=loadColor(s.system_used,s.system_total);
    rows.gpu_managed.label.textContent='▥ '+(s.gpu_kind??'GPU allocator');
    const hasLimit=Number.isFinite(s.gpu_limit)&&s.gpu_limit>0;
    rows.gpu_managed.button.title=hasLimit?`Show memory history. ${String(s.device??'').startsWith('mps')?'MPS recommended GPU working-set size':'GPU capacity'}: ${gib(s.gpu_limit)}`:'Show this memory metric in the graph';
    for(const [key,row] of Object.entries(rows)){
      row.now.textContent=gibNumber(s[key]);row.peak.textContent=gibNumber(run?.peaks[key]);
      activate(row.button,key==='swap_used'?isSwap():metric===key);
    }
    swapControls.style.display=isSwap()?'flex':'none';
    activate(usageButton,metric==='swap_used');activate(ioButton,metric==='swap_io');
    ioLegend.style.display=metric==='swap_io'?'flex':'none';
    const stale=!!latestAt&&now-latestAt>4000;
    if(metric==='swap_io')for(const [i,{label,value}] of swapRateLabels(run,stale||!!error||!latestAt).entries())ioLabels[i].textContent=`${label}: ${value}`;
    const stages=run?.stages??[];
    listButton.textContent=`${expanded?'▾':'▸'} Executed nodes · ${stages.length}${run?.cached.length?' · '+run.cached.length+' cached':''}`;listButton.setAttribute('aria-expanded',String(expanded));
    // The shares of closed stages also change while a run is in progress.
    const sig=[run?.id??'',st,st==='Running'?Math.floor(total):total,stages.map(st=>st.id+':'+st.start+':'+st.end).join('|')].join('|');
    if(expanded&&sig!==listSignature){
      listSignature=sig;const scroll=list.scrollTop;list.replaceChildren();
      // Sort by duration for quick bottleneck discovery, preserving original timeline indices.
      const entries=stages.map((stage,index)=>({stage,index,seconds:stageDuration(stage,total)})).sort((a,b)=>b.seconds-a.seconds||a.index-b.index);
      for(const {stage,index,seconds} of entries){
        const entry=el('button',{display:'block',width:'100%',background:'transparent',border:'0',color:palette.text,textAlign:'left',font:'inherit',padding:'4px 5px',cursor:'pointer'},list);entry.type='button';
        const line=el('span',{display:'flex',justifyContent:'space-between',gap:'8px',alignItems:'center'},entry);
        el('span',{flex:'1',minWidth:'0',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'},line,`${stage.name} [${stage.id}]`);
        el('span',{whiteSpace:'nowrap',fontVariantNumeric:'tabular-nums'},line,`${seconds.toFixed(3)} s`);
        el('span',{whiteSpace:'nowrap',fontVariantNumeric:'tabular-nums',color:palette.muted,textAlign:'right',minWidth:'42px'},line,stageShareLabel(stage,total));
        const progress=el('span',{display:'block',marginTop:'3px',height:'3px',background:'#303134'},entry);
        el('span',{display:'block',height:'100%',width:`${Math.max(0,Math.min(100,stageShare(stage,total)??0))}%`,background:'#91AF87'},progress);
        entry.title=`${stage.name} [${stage.id}] · ${stageShareLabel(stage,total)} of run time`;
        entry.addEventListener('pointerdown',e=>e.stopPropagation());entry.addEventListener('click',e=>{e.stopPropagation();chart.select(index);});
      }
      if(!stages.length)el('div',{color:palette.muted,padding:'4px'},list,'No execution events yet.');list.scrollTop=scroll;
    }
    if(chartDirty||now-lastChartAt>=1000){chartDirty=false;lastChartAt=now;chart.update(run,metric,run?.last??s,total);}
    const warning=telemetryWarning(run,error,stale);
    note.textContent=warning;note.style.display=warning?'block':'none';
    note.title=warning?overheadLines().join('\n')+'\nGrey dashed memory lines indicate missing telemetry. Swap I/O gaps are blank.':'';
    syncSize();
  }
  update();void poll();return {update};
}
