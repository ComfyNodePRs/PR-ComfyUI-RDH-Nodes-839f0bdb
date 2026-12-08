import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,copyFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {formatRunTime,stageShareLabel,swapRateLabels,telemetryWarning} from '../web/performance-state.js';
import {chartGeometry} from '../web/performance-chart.js';

const MiB=1048576,GiB=1073741824;
const compactChart=chartGeometry(500,220),tallChart=chartGeometry(900,620),shortChart=chartGeometry(230,110);
assert.equal(compactChart.B,132);assert.equal(compactChart.trackY,139);assert.equal(compactChart.timeY,214);
assert.equal(tallChart.B,532);assert.equal(tallChart.trackY,539);assert.equal(tallChart.timeY,614);
assert.equal(tallChart.width,900);assert.equal(tallChart.plotWidth,846);assert.equal(tallChart.plotHeight,515);
assert.equal(shortChart.height,160);assert.ok(tallChart.plotHeight>compactChart.plotHeight);
assert.equal(formatRunTime(1019.6),'16:59.6');
assert.equal(formatRunTime(59.96),'1:00.0');
assert.equal(formatRunTime(3600),'1:00:00.0');
assert.equal(formatRunTime(0),'0:00.0');
assert.equal(formatRunTime(null),'—');
assert.equal(stageShareLabel({start:0,end:835.281},1019.6),'81.9%');
assert.equal(stageShareLabel({start:0,end:0},0),'—');
assert.equal(stageShareLabel({start:2,end:null},10),'80.0%');
const rates={status:'Running',last:{swap_in_bps:0,swap_out_bps:null},peaks:{swap_in_bps:10*MiB,swap_out_bps:20*MiB}};
assert.deepEqual(swapRateLabels(rates).map(x=>[x.label,x.value]),[['Swap In','0.00 MiB/s'],['Swap Out','—']]);
assert.deepEqual(swapRateLabels(rates,true).map(x=>x.value),['—','—']);
assert.deepEqual(swapRateLabels({...rates,status:'Completed'}).map(x=>[x.label,x.value]),[['Peak In','10.00 MiB/s'],['Peak Out','20.00 MiB/s']]);
assert.equal(telemetryWarning({overhead:{missed:5,expected:1020}},'',false),'');
assert.equal(telemetryWarning({overhead:{missed:5,expected:100}},'',false),'5.0% samples missed');
assert.equal(telemetryWarning({overhead:{missed:0,expected:0}},'',false),'');
assert.equal(telemetryWarning(null,'Telemetry unavailable',true),'Telemetry unavailable');
assert.equal(telemetryWarning(null,'',true),'Telemetry stale');
assert.equal(telemetryWarning({historyTruncated:true,eventsTruncated:true},'',false),'Chart history truncated · Execution events truncated');
console.log('16 performance UI state assertions passed');

// Exercise the real monitor module and chart in an isolated temporary installation.
// A small DOM/API fixture avoids a frontend dependency or modifying local ComfyUI.
class Element {
  constructor(tag){this.tagName=tag;this.children=[];this.style={};this.attributes={};this.handlers={};this._text='';this.clientWidth=560;this.scrollTop=0;}
  appendChild(child){child.parentElement=this;this.children.push(child);return child;}
  replaceChildren(...children){this.children=[];this._text='';children.forEach(child=>this.appendChild(child));}
  set textContent(value){this._text=String(value);this.children=[];}
  get textContent(){return this._text+this.children.map(c=>c.textContent).join('');}
  setAttribute(name,value){this.attributes[name]=String(value);}
  addEventListener(name,fn){(this.handlers[name]??=[]).push(fn);}
  async fire(name){for(const fn of this.handlers[name]??[])await fn({stopPropagation(){},preventDefault(){}});}
}
const walk=(root)=>[root,...root.children.flatMap(walk)];
const shown=(el)=>el.style.display!=='none'&&(!el.parentElement||shown(el.parentElement));
const visible=(root)=>walk(root).filter(shown);
const text=(root)=>visible(root).map(e=>e._text).join('\n');
const find=(root,predicate)=>{const e=walk(root).find(predicate);assert.ok(e,'expected UI element');return e;};
const btn=(root,label)=>find(root,e=>e.tagName==='button'&&e.textContent.startsWith(label));
const tmp=mkdtempSync(join(tmpdir(),'rdh-performance-ui-'));
const originals={document:globalThis.document,navigator:Object.getOwnPropertyDescriptor(globalThis,'navigator'),setInterval:globalThis.setInterval,setTimeout:globalThis.setTimeout,performance:Object.getOwnPropertyDescriptor(globalThis,'performance')};
let pollTick,clock=10000,clipboard='',root;
try {
  mkdirSync(join(tmp,'extension','web'),{recursive:true});mkdirSync(join(tmp,'scripts'));
  writeFileSync(join(tmp,'package.json'),'{"type":"module"}');
  for(const name of ['performance-monitor.js','performance-state.js','performance-chart.js','ui-layout.js'])copyFileSync(new URL('../web/'+name,import.meta.url),join(tmp,'extension','web',name));
  writeFileSync(join(tmp,'scripts','api.js'),`export const api={clientId:'fixture',addEventListener(){},async fetchApi(){return {ok:true,json:async()=>globalThis.__rdhFixture};}};`);
  globalThis.document={hidden:false,createElement:tag=>new Element(tag),createElementNS:(_,tag)=>new Element(tag),addEventListener(){}};
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async value=>{clipboard=value;}}}});
  globalThis.setInterval=fn=>{pollTick=fn;return 0;};globalThis.setTimeout=()=>0;
  Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>clock}});
  const snap={device:'mps',gpu_name:'Apple Silicon / MPS',gpu_kind:'Metal driver',system_total:32*GiB,system_available:18*GiB,gpu_limit:24.96*GiB,gpu_managed:6*GiB,gpu_allocated:5*GiB,process_rss:GiB,swap_used:13.6*GiB};
  const events=[{seq:1,t:0,type:'executing',data:{node:'1'}},{seq:2,t:2,type:'executing',data:{node:'2'}},{seq:3,t:3,type:'progress',data:{node:'2',value:1,max:8}},{seq:4,t:9,type:'progress',data:{node:'2',value:7,max:8}}];
  const samples=[{seq:1,t:0.1,system_used:14*GiB,swap_used:13.6*GiB},{seq:2,t:1.1,system_used:15*GiB,swap_used:14*GiB,swap_from:.1,swap_t:1.1,swap_in_bps:10*MiB,swap_out_bps:20*MiB},{seq:3,t:2.1,system_used:14*GiB,swap_used:13.6*GiB,swap_from:1.1,swap_t:2.1,swap_in_bps:0,swap_out_bps:0}];
  const base={id:'fixture',status:'Running',elapsed:10,count:3,baseline:{swap_used:GiB},last:{...snap,swap_in_bps:0,swap_out_bps:0},peaks:{system_used:15*GiB,swap_used:14*GiB,swap_in_bps:10*MiB,swap_out_bps:20*MiB},samples,events,overhead:{cpu_seconds:.01,mean_ms:1,max_ms:2,missed:5,expected:1020,failures:0},swap_io:{source:'macOS Mach swap pages',totals:{swap_in_bps:10*MiB,swap_out_bps:20*MiB},coverage:{swap_in_bps:2,swap_out_bps:2},intervals:{swap_in_bps:2,swap_out_bps:2}}};
  globalThis.__rdhFixture={snapshot:snap,armed:true,run:base};
  const nodes=[{id:'18',type:'RDHPerformanceMonitor',addDOMWidget(name,type,element){root=element;return {}; }},{id:'1',type:'Loader',title:'Loader'},{id:'2',type:'KSampler',title:'KSampler'}];
  const graph={_nodes:nodes,getNodeById:id=>nodes.find(n=>n.id===String(id))};
  const {addPerformanceMonitor}=await import(pathToFileURL(join(tmp,'extension','web','performance-monitor.js')).href);
  const ui=addPerformanceMonitor(nodes[0],{app:{graph},palette:{inset:'#111214',text:'#E2E2E3',muted:'#A3A4A7'}});
  await new Promise(setImmediate);clock+=1000;ui.update();
  const swap=btn(root,'▥ System swap'),usage=btn(root,'Usage'),io=btn(root,'I/O');
  const status=find(root,e=>e.attributes.role==='status');
  const chart=find(root,e=>e.tagName==='svg'&&e.attributes.role==='img');
  assert.ok(text(root).includes('MEMORY · GiB'));
  assert.ok(!text(root).includes('Recommended:'));
  assert.ok(btn(root,'▥ Metal driver').title.includes('24.96 GiB'));
  assert.ok(!text(root).includes('Sampler speed'));
  assert.ok(!text(root).includes('Swap Δ'));
  assert.ok(!text(root).includes('32.00 GiB RAM'));
  assert.ok(!shown(status));assert.ok(!shown(usage));assert.ok(!shown(io));
  await swap.fire('click');
  assert.equal(swap.attributes['aria-pressed'],'true');assert.equal(usage.attributes['aria-pressed'],'true');assert.ok(shown(usage));
  assert.ok(!text(root).includes('Swap In:'));
  await io.fire('click');
  assert.equal(swap.attributes['aria-pressed'],'true');assert.equal(io.attributes['aria-pressed'],'true');assert.ok(text(root).includes('Swap In: 0.00 MiB/s'));
  assert.ok(chart.attributes['aria-label'].includes('MiB/s'));
  assert.ok(walk(chart).some(e=>e.attributes.stroke==='#62B5E5'));
  assert.ok(walk(chart).some(e=>e.attributes.stroke==='#D9BF64'));
  await btn(root,'▥ System RAM used').fire('click');assert.ok(!shown(io));assert.ok(chart.textContent.includes('GiB'));
  await swap.fire('click');assert.equal(usage.attributes['aria-pressed'],'true');await io.fire('click');
  // The actual final snapshot has zero latest traffic but nonzero whole-run peaks.
  globalThis.__rdhFixture={snapshot:snap,armed:true,run:{...base,status:'Completed',elapsed:10,samples:[],events:[]}};
  pollTick();await new Promise(setImmediate);clock+=1000;ui.update();
  assert.ok(text(root).includes('0:10.0'));
  assert.ok(text(root).includes('Peak In: 10.00 MiB/s'));
  assert.ok(text(root).includes('Peak Out: 20.00 MiB/s'));
  assert.ok(!text(root).includes('Last run interval'));
  assert.ok(!shown(status));
  await btn(root,'▸ Executed nodes').fire('click');
  const sampler=btn(root,'KSampler [2]'),loader=btn(root,'Loader [1]');
  assert.ok(sampler.textContent.includes('8.000 s'));assert.ok(sampler.textContent.includes('80.0%'));
  assert.ok(loader.textContent.includes('20.0%'));assert.equal(sampler.parentElement.children[0],sampler);
  // Sorted list keeps original timeline index: selected stage begins at 2 of 10 seconds.
  await sampler.fire('click');
  const rect=walk(chart).find(e=>e.tagName==='rect'&&e.attributes.opacity==='0.07');assert.ok(rect);assert.ok(Number(rect.attributes.x)>44);
  await btn(root,'Copy report').fire('click');
  for(const expected of ['Generation time: 10.00 s','Sampler progress interval average: 1.00 s/step (6 intervals)','Missed sample slots: 5 / 1020','Swap change: +12.60 GiB','Swap In observed total: 10.00 MiB','Swap In peak interval rate: 10.00 MiB/s','KSampler [2]: 8.000 s (80.0% of run)'])assert.ok(clipboard.includes(expected),expected);
  // Material loss and stale connections remain visible, even with the concise UI.
  globalThis.__rdhFixture.run.overhead={...base.overhead,missed:51,expected:1020};pollTick();await new Promise(setImmediate);ui.update();assert.equal(status.textContent,'5.0% samples missed');assert.ok(shown(status));
  clock+=5000;ui.update();assert.equal(status.textContent,'Telemetry stale');
  console.log('Performance UI integration fixture passed: metric switching, rates, warning, timing shares, timeline selection and report.');
} finally {
  globalThis.document=originals.document;
  if(originals.navigator)Object.defineProperty(globalThis,'navigator',originals.navigator);else delete globalThis.navigator;
  if(originals.performance)Object.defineProperty(globalThis,'performance',originals.performance);else delete globalThis.performance;
  globalThis.setInterval=originals.setInterval;globalThis.setTimeout=originals.setTimeout;delete globalThis.__rdhFixture;
  rmSync(tmp,{recursive:true,force:true});
}
