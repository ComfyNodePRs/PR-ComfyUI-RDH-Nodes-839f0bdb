export const keys = ['system_used','process_rss','gpu_allocated','gpu_managed','swap_used','swap_in_bps','swap_out_bps'];
export const swapSeries=[{key:'swap_in_bps',label:'Swap In',color:'#62B5E5'},{key:'swap_out_bps',label:'Swap Out',color:'#D9BF64'}];
export const mibRate=n=>{
  if(!Number.isFinite(n))return '—';
  const rate=n/1048576;
  if(rate>0 && rate.toFixed(2)==='0.00')return '<0.01 MiB/s';
  return `${rate.toFixed(2)} MiB/s`;
};
export function swapScale(samples){
  const max=samples.reduce((m,p)=>Math.max(m,...swapSeries.map(({key})=>Number.isFinite(p[key])?p[key]/1048576:0)),0);
  if(max<=0)return 1;
  const base=10**Math.floor(Math.log10(max));
  return ([1,2,2.5,5,10].find(v=>v*base>=max)??10)*base;
}
export function swapReport(run){
  const s=run?.swapIO;
  return [`Swap I/O source: ${s?.source??'unavailable'}`,...swapSeries.flatMap(({key,label})=>[
    `${label} observed total: ${swapTotal(s?.totals?.[key])}`,
    `${label} peak interval rate: ${mibRate(run?.peaks?.[key])}`,
    `${label} measured coverage: ${Number.isFinite(s?.coverage?.[key])?s.coverage[key].toFixed(2)+' s':'—'} (${s?.intervals?.[key]??0} intervals)`]),
    'Swap I/O is system-wide logical page traffic, not physical disk throughput or ComfyUI-only I/O. Totals cover valid measured intervals only; start/end edges and missing intervals are excluded.'];
}

const finite = n => typeof n === 'number' && Number.isFinite(n);
export function normalized(s) {
  return {...s,system_used:finite(s.system_total)&&finite(s.system_available)?Math.max(0,s.system_total-s.system_available):null};
}
export function startRun(id, now, baseline) {
  return {id,status:'Running',started:now,ended:null,baseline:baseline??null,last:null,peaks:{},count:0,samples:[],stages:[],cached:[]};
}
export function addSample(run, raw, now=run.started) {
  const sample=normalized(raw);run.last=sample;run.count++;
  for(const key of keys)if(finite(sample[key]))run.peaks[key]=Math.max(run.peaks[key]??0,sample[key]);
  // Keep the latest 4 hours at 1 Hz; retain whole-run numeric peaks separately.
  run.samples.push({t:Math.max(0,(now-run.started)/1000),...Object.fromEntries(keys.map(k=>[k,sample[k]??null]))});
  if(run.samples.length>14400){run.samples.shift();run.historyTruncated=true;}
  return run;
}
export function finishRun(run,status,now) {closeStage(run,now);run.status=status;run.ended=Math.max(run.started,now);return run;}
export function swapDelta(run) {const a=run?.baseline?.swap_used,b=run?.last?.swap_used;return finite(a)&&finite(b)?b-a:null;}
export function elapsed(run,now) {return run?Math.max(0,(run.ended??now)-run.started)/1000:null;}
export function gib(n) {return finite(n)?`${(n/1073741824).toFixed(2)} GiB`:'—';}
// Do not turn measured nonzero traffic into an apparent zero through rounding.
export function swapTotal(n) {
  if(!finite(n)||n<0)return '—';
  if(n===0||n>=1073741824)return gib(n);
  if(n>=1048576)return `${(n/1048576).toFixed(2)} MiB`;
  if(n>=1024)return `${(n/1024).toFixed(2)} KiB`;
  return `${n} B`;
}
export function formatRunTime(seconds) {
  if(!finite(seconds)||seconds<0)return '—';
  const tenths=Math.round(seconds*10),h=Math.floor(tenths/36000),m=Math.floor(tenths/600)%60;
  const sec=(tenths%600/10).toFixed(1).padStart(4,'0');
  return h?`${h}:${String(m).padStart(2,'0')}:${sec}`:`${m}:${sec}`;
}
export function stageShare(stage,total) {
  return finite(total)&&total>0?100*stageDuration(stage,total)/total:null;
}
export function stageShareLabel(stage,total) {
  const share=stageShare(stage,total);return share==null?'—':`${share.toFixed(1)}%`;
}
// Usage and I/O belong to the same System Swap row. Live rates are interval
// averages; completed runs show measured peaks, never the last idle sample.
export function swapRateLabels(run,stale=false) {
  const running=run?.status==='Running';
  const values=running?(stale?null:run.last):run?.peaks;
  return swapSeries.map(({key,label,color})=>({key,color,label:running||!run?label:label.replace('Swap ','Peak '),value:mibRate(values?.[key])}));
}
// Routine sampling details belong in Copy report. Only material data loss,
// stale connections and truncated history need a visible warning.
export function telemetryWarning(run,error,stale) {
  if(error)return error;
  if(stale)return 'Telemetry stale';
  const o=run?.overhead,notes=[];
  if(o?.expected>0&&o.missed/o.expected>=0.05)notes.push(`${(100*o.missed/o.expected).toFixed(1)}% samples missed`);
  if(run?.historyTruncated)notes.push('Chart history truncated');
  if(run?.eventsTruncated)notes.push('Execution events truncated');
  return notes.join(' · ');
}


// Measure actual progress intervals, excluding the initial load/first step.
export function samplerProgress(run, node, value, max, now) {
  if(!run || run.status!=="Running" || !finite(value) || !finite(max) || max<=0 || value<0 || value>max)return;
  const key=String(node);run.samplers??={};
  const old=run.samplers[key];
  if(!old||old.max!==max||value<old.lastValue){run.samplers[key]={firstValue:value,lastValue:value,firstAt:now,lastAt:now,max};return;}
  if(value>old.lastValue){old.lastValue=value;old.lastAt=now;}
}
export function samplerSpeed(run) {
  const ss=Object.values(run?.samplers??{});let steps=0,ms=0;
  for(const s of ss){const d=s.lastValue-s.firstValue,t=s.lastAt-s.firstAt;if(d>0&&t>0){steps+=d;ms+=t;}}
  return steps&&ms?{steps,seconds:ms/1000,secondsPerStep:ms/1000/steps}:null;
}

// Executing events are independent of polling, so short stages are retained.
export function closeStage(run,now){
  const s=run?.stages?.at(-1);if(s&&s.end===null)s.end=Math.max(s.start,(now-run.started)/1000);
}
export function beginStage(run,id,name,now){
  if(!run||run.status!=='Running')return;
  closeStage(run,now);
  if(id!=null)run.stages.push({id:String(id),name:String(name),start:Math.max(0,(now-run.started)/1000),end:null});
}
export function stageDuration(stage,total){return Math.max(0,(stage.end??total)-stage.start);}
export function memoryLimit(metric,s){return metric==='swap_io'||metric==='swap_used'?null:metric==='system_used'||metric==='process_rss'?s?.system_total:s?.gpu_limit;}
export function loadColor(value,limit){const p=limit>0?value/limit:0;return p>=.9?'#E45247':p>=.8?'#D9BF64':'#91AF87';}
export function chartLoadColor(value,metric,snapshot){const limit=memoryLimit(metric,snapshot);if(String(snapshot?.device??'').startsWith('mps')&&(metric==='gpu_managed'||metric==='gpu_allocated'))return limit>0&&value>limit?'#D9BF64':'#91AF87';return loadColor(value,limit);}
export function zoomRange(start,end,total,anchor,factor){
  const span=Math.min(total,Math.max(Math.min(total,.05),(end-start)*factor));
  const f=Math.max(0,Math.min(1,anchor));let a=start+(end-start)*f-span*f;
  a=Math.max(0,Math.min(total-span,a));return [a,a+span];
}
export function panRange(start,end,total,delta){const span=end-start;const a=Math.max(0,Math.min(total-span,start+delta));return [a,a+span];}
// Groups for hit targets only; the true timeline coordinates remain unchanged.
export function markerGroups(stages,start,end,width,total,minGap=16){
  const groups=[];const span=Math.max(.001,end-start);
  for(const [index,s] of stages.entries()){
    const stop=s.end??total;if(stop<start||s.start>end)continue;
    const a=Math.max(start,s.start),b=Math.min(end,stop),x=(a-start)/span*width,w=(b-a)/span*width;
    const last=groups.at(-1);
    if(w<minGap&&last?.short&&x-last.right<minGap){last.indices.push(index);last.right=Math.max(last.right,x+w);}
    else groups.push({x,right:x+w,short:w<minGap,indices:[index]});
  }return groups;
}

export function mergeServerRun(run,data,now,graph,resolveNode,samplerNode){
  if(!data)return run;
  if(!run||String(run.id)!==String(data.id)){
    run=startRun(data.id,now-data.elapsed*1000,data.baseline);run.graph=graph;run.eventCursor=0;run.sampleCursor=0;
  }
  // Use the server's monotonic timeline; browser throttling cannot skew stages.
  run.started=now-data.elapsed*1000;run.status='Running';run.ended=null;
  for(const ev of data.events??[]){
    if(ev.seq<=run.eventCursor)continue;run.eventCursor=ev.seq;
    const d=ev.data??{},at=run.started+ev.t*1000;
    if(ev.type==='executing'&&d.node!==undefined)beginStage(run,d.node,d.node==null?'':resolveNode(run.graph,d.node,d.display_node),at);
    if(ev.type==='execution_cached')run.cached.push(...(d.nodes??[]).map(String));
    if(ev.type==='progress'&&samplerNode(run.graph,d.node))samplerProgress(run,d.node,d.value,d.max,ev.t*1000);
  }
  for(const p of data.samples??[]){if(p.seq>run.sampleCursor){run.samples.push(p);run.sampleCursor=p.seq;}}
  if(run.samples.length>14400)run.samples.splice(0,run.samples.length-14400);
  run.count=data.count;run.peaks=data.peaks??{};run.baseline=data.baseline;run.last=data.last;run.overhead=data.overhead;
  run.historyTruncated=data.historyTruncated;run.eventsTruncated=data.eventsTruncated;run.swapIO=data.swap_io??null;
  if(data.status!=='Running')finishRun(run,data.status,run.started+data.elapsed*1000);
  return run;
}
