import {stageLabelPlacement} from './ui-layout.js';
import {gib,chartLoadColor,memoryLimit,zoomRange,panRange,markerGroups,stageDuration,swapSeries,swapScale} from './performance-state.js';
const NS='http://www.w3.org/2000/svg';
function svgEl(tag,attrs,parent,text){const n=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));if(text!=null)n.textContent=text;parent.appendChild(n);return n;}
const fmt=s=>s<10?`${s.toFixed(2)}s`:s<60?`${s.toFixed(1)}s`:`${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,'0')}`;
export function chartGeometry(width,height){
  width=Math.max(230,Number.isFinite(width)?width:500);height=Math.max(160,Number.isFinite(height)?height:220);
  const L=44,R=10,T=17,B=height-88,trackY=B+7,timeY=height-6;
  return {width,height,L,R,T,B,trackY,timeY,plotWidth:width-L-R,plotHeight:B-T};
}
export function createPerformanceChart(parent){
  const wrap=document.createElement('div');Object.assign(wrap.style,{position:'relative',width:'100%',minHeight:'160px',flex:'1 1 220px',alignSelf:'stretch',touchAction:'none'});parent.appendChild(wrap);
  const svg=document.createElementNS(NS,'svg');svg.setAttribute('width','100%');svg.setAttribute('height','100%');svg.setAttribute('role','img');svg.setAttribute('aria-label','Memory over time and execution timeline');wrap.appendChild(svg);
  const tip=document.createElement('div');Object.assign(tip.style,{display:'none',position:'absolute',top:'4px',left:'4px',right:'4px',background:'#222426',border:'1px solid #494A4D',padding:'6px',fontSize:'10px',whiteSpace:'pre-line',pointerEvents:'none',zIndex:'2',maxHeight:'135px',overflow:'hidden'});wrap.appendChild(tip);
  let current=null,metric='system_used',snapshot={},total=1,range=null,drag=null,selected=-1,lastWidth=0,lastHeight=0;
  const L=44,R=10,T=17;
  function getRange(){return range??[0,total];}
  function hide(){tip.style.display='none';}
  function draw(){
    const {width,height,L,R,T,B,trackY,timeY,plotWidth:pw}=chartGeometry(wrap.clientWidth||500,wrap.clientHeight||220);
    lastWidth=width;lastHeight=height;svg.setAttribute('viewBox',`0 0 ${width} ${height}`);svg.replaceChildren();
    if(!current){svgEl('text',{x:width/2,y:height/2,'text-anchor':'middle',fill:'#A3A4A7','font-size':11},svg,'Run a workflow to record memory and node timings');return;}
    const [a,b]=getRange(),span=Math.max(.001,b-a),x=t=>L+(t-a)/span*pw;
    const samples=current.samples??[],io=metric==='swap_io',limit=memoryLimit(metric,snapshot);
    const maxValue=samples.reduce((m,p)=>Math.max(m,p[metric]??0),0);
    const top=io?swapScale(samples)*1048576:limit>0?Math.max(limit,Math.ceil(maxValue/limit*4)*limit/4):Math.max(1073741824,Math.ceil(maxValue/1073741824)*1073741824);
    svg.setAttribute('aria-label',io?'Swap In and Swap Out in MiB/s and execution timeline':'Memory over time and execution timeline');
    const y=v=>B-v/top*(B-T);
    for(let i=0;i<=4;i++){const value=top*i/4,yy=y(value);svgEl('line',{x1:L,x2:width-R,y1:yy,y2:yy,stroke:'#353639','stroke-dasharray':'3 4'},svg);svgEl('text',{x:L-5,y:yy+3,'text-anchor':'end',fill:'#A3A4A7','font-size':9},svg,String(Number((value/(io?1048576:1073741824)).toPrecision(4))));}
    svgEl('text',{x:L,y:11,fill:'#A3A4A7','font-size':9},svg,io?'MiB/s':'GiB');
    const plot=svgEl('svg',{x:L,y:T,width:pw,height:B-T,viewBox:`${L} ${T} ${pw} ${B-T}`,overflow:'hidden'},svg);
    const stages=current.stages??[];
    if(selected>=0&&stages[selected]){const s=stages[selected];svgEl('rect',{x:x(s.start),y:T,width:Math.max(1,x(s.end??total)-x(s.start)),height:B-T,fill:'#D3E4B7',opacity:.07},plot);}
    // Draw only samples intersecting the visible range. Missing values break the line. Long gaps are grey dashed, not measured data.
    if(io){
      // Each rate is an interval average, drawn only over its measured interval.
      // Gaps remain blank; a missing direction never gets converted to zero.
      for(const {key,color} of swapSeries){
        const commands=[];let previousEnd=null,previousValue=null;
        for(const p of samples){
          const from=p.swap_from,to=p.swap_t,v=p[key];
          if(!Number.isFinite(v)||!Number.isFinite(from)||!Number.isFinite(to)||to<=from){previousEnd=null;continue;}
          if(to<a){previousEnd=null;continue;}if(from>b)break;
          const left=Math.max(a,from),right=Math.min(b,to);
          if(previousEnd!==null&&Math.abs(previousEnd-left)<1e-6)commands.push(`M${x(left).toFixed(2)},${y(previousValue).toFixed(2)}L${x(left).toFixed(2)},${y(v).toFixed(2)}`);
          commands.push(`M${x(left).toFixed(2)},${y(v).toFixed(2)}L${x(right).toFixed(2)},${y(v).toFixed(2)}`);
          previousEnd=right;previousValue=v;
        }
        if(commands.length)svgEl('path',{d:commands.join(' '),fill:'none',stroke:color,'stroke-width':key==='swap_in_bps'?2.1:1.6,...(key==='swap_out_bps'?{'stroke-dasharray':'5 3'}:{})},plot);
      }
    }else{
    let prev=null;const paths={};
    for(const p of samples){if(p.t<a-10){prev=p;continue;}if(p.t>b+10)break;const v=p[metric];if(prev&&Number.isFinite(v)&&Number.isFinite(prev[metric])){const color=p.t-prev.t>4?'#77797B':chartLoadColor(v,metric,snapshot);(paths[color]??=[]).push(`M${x(prev.t).toFixed(2)},${y(prev[metric]).toFixed(2)}L${x(p.t).toFixed(2)},${y(v).toFixed(2)}`);}prev=p;}
    for(const [color,commands] of Object.entries(paths))svgEl('path',{d:commands.join(' '),fill:'none',stroke:color,'stroke-width':color==='#77797B'?1.1:1.8,...(color==='#77797B'?{'stroke-dasharray':'4 5'}:{})},plot);
    }
    for(const s of stages){if(s.start>=a&&s.start<=b)svgEl('line',{x1:x(s.start),x2:x(s.start),y1:T,y2:trackY,stroke:'#686B6D','stroke-dasharray':'3 4'},svg);const stop=s.end??total;if(stop<a||s.start>b)continue;const left=x(Math.max(a,s.start)),right=x(Math.min(b,stop));svgEl('rect',{x:left,y:trackY,width:Math.max(.3,right-left),height:8,fill:stages[selected]===s?'#D3E4B7':s.end===null?'#D9BF64':'#626568'},svg);}
    const groups=markerGroups(stages,a,b,pw,total,16);let labelEnd=-Infinity;
    for(const g of groups){const xx=L+(g.x+g.right)/2,ss=g.indices.map(i=>stages[i]);const label=ss.length>1?`${ss.length} nodes`:ss[0].name;const short=g.right-g.x<Math.max(65,label.length*5.4);const avail=Math.max(0,width-R-xx);const shown=label.length>22?label.slice(0,20)+'…':label;
      if(short){svgEl('circle',{cx:xx,cy:trackY+4,r:2.5,fill:'#C6C7C8'},svg);const labelText=shown.length>12?shown.slice(0,10)+'…':shown;const pos=stageLabelPlacement(xx,width,R,labelText.length,true);if(xx-labelEnd>13&&(avail>7||pos.anchor==='end')){const angle=pos.anchor==='end'?-55:55;svgEl('text',{transform:`translate(${pos.x} ${trackY+14}) rotate(${angle})`,'text-anchor':pos.anchor,fill:'#B8B9BB','font-size':9},svg,labelText);labelEnd=xx+27;}}
      else{const pos=stageLabelPlacement(xx,width,R,shown.length,false);svgEl('text',{x:pos.x,y:trackY+20,'text-anchor':pos.anchor,fill:'#C6C7C8','font-size':10},svg,shown);labelEnd=pos.x+shown.length*2.7;}
      // A generous transparent target changes no time geometry. Adjacent short stages share a marker.
      const target=svgEl('rect',{x:Math.max(L,xx-Math.max(8,(g.right-g.x)/2)),y:trackY-3,width:Math.min(pw,Math.max(16,g.right-g.x)),height:Math.max(16,height-trackY-3),fill:'transparent'},svg);
      target.style.cursor='pointer';const text=ss.slice(0,15).map(s=>`${s.name} [${s.id}] · ${fmt(stageDuration(s,total))}`).join('\n')+(ss.length>15?'\nMore in Executed nodes':'');svgEl('title',{},target,text);
      target.addEventListener('pointerenter',()=>{tip.textContent=text;tip.style.display='block';});target.addEventListener('pointerleave',hide);target.addEventListener('click',e=>{e.stopPropagation();selected=g.indices[0];draw();tip.textContent=text;tip.style.display='block';});
    }
    for(let i=0;i<=4;i++){const t=a+(b-a)*i/4;svgEl('text',{x:x(t),y:timeY,'text-anchor':i===0?'start':i===4?'end':'middle',fill:'#A3A4A7','font-size':9},svg,fmt(t));}
    if(!samples.some(p=>io?swapSeries.some(({key})=>Number.isFinite(p[key])):Number.isFinite(p[metric])))svgEl('text',{x:width/2,y:80,'text-anchor':'middle',fill:'#A3A4A7','font-size':11},svg,io?'No measured Swap I/O intervals':'No samples for this metric');
  }
  function fraction(e){const r=svg.getBoundingClientRect();return Math.max(0,Math.min(1,((e.clientX-r.left)*lastWidth/r.width-L)/(lastWidth-L-R)));}
  wrap.addEventListener('wheel',e=>{if(!current)return;e.preventDefault();e.stopPropagation();const [a,b]=getRange();range=zoomRange(a,b,total,fraction(e),Math.exp(Math.max(-1,Math.min(1,e.deltaY*.002))));hide();draw();},{passive:false});
  wrap.addEventListener('pointerdown',e=>{e.stopPropagation();if(e.button!==0||!current)return;drag={x:e.clientX,range:getRange(),id:e.pointerId,moved:false};});
  wrap.addEventListener('pointermove',e=>{if(!drag)return;const dx=e.clientX-drag.x;if(Math.abs(dx)>3){drag.moved=true;wrap.setPointerCapture?.(e.pointerId);}if(!drag.moved)return;const [a,b]=drag.range;range=panRange(a,b,total,-dx/(wrap.clientWidth-L-R)*(b-a));hide();draw();});
  for(const event of ['pointerup','pointercancel','lostpointercapture'])wrap.addEventListener(event,()=>{drag=null;});
  wrap.addEventListener('dblclick',e=>{e.preventDefault();e.stopPropagation();range=null;selected=-1;hide();draw();});
  wrap.addEventListener('mouseleave',hide);
  let resizeObserver=null;
  if(typeof ResizeObserver==='function'){resizeObserver=new ResizeObserver(()=>draw());resizeObserver.observe(wrap);}
  let lastSignature='';
  return {update(run,key,s,elapsed){if(run!==current){range=null;selected=-1;hide();lastSignature='';}current=run;metric=key;snapshot=s;total=Math.max(.05,elapsed??0);if(range){range=panRange(...range,total,0);}const sig=[key,run?.status,run?.count,run?.stages?.length,Math.floor(total),wrap.clientWidth,wrap.clientHeight,memoryLimit(key,s)].join(':');if(sig!==lastSignature){lastSignature=sig;draw();}},select(index){selected=index;const st=current?.stages[index];if(st){const [a,b]=getRange();if(st.start<a||(st.end??total)>b)range=null;}draw();},disconnect(){resizeObserver?.disconnect();}};
}
