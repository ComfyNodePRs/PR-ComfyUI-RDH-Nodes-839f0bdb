// Compact RDH panels use the same height contract as ComfyUI's DOM widgets.
// The legacy canvas deducts 2*margin from computedHeight; reserve that space.
export const PANEL_MARGIN = 4;
const collapsed = node => Boolean(node.collapsed || node.flags?.collapsed);
const layoutStates = new WeakMap();

function dimensions(value) {
  // ComfyUI 1.59.15 exposes node.size as a mutation Proxy over a Float64Array.
  // Neither Array.isArray nor ArrayBuffer.isView accepts that proxy.
  // Read the two coordinates and always store an ordinary JSON-safe array.
  if(value==null || typeof value!=='object' || !(value.length>=2))return null;
  const w=value[0],h=value[1];
  return Number.isFinite(w)&&Number.isFinite(h)?[w,h]:null;
}

// ComfyUI calls nodeCreated before configure() replaces saved properties.
// Always use the current serializable object, not the constructor's old one.
function liveData(node,state){
  node.properties??={};
  const saved=node.properties.rdhResponsiveLayout;
  if(saved&&typeof saved==='object'&&!Array.isArray(saved))state.data=saved;
  else node.properties.rdhResponsiveLayout=state.data;
  return state.data;
}

function layoutState(node, width, legacySize) {
  let state=layoutStates.get(node);
  if(state){liveData(node,state);return state;}
  node.properties??={};
  let saved=node.properties.rdhResponsiveLayout;
  if(!saved || typeof saved!=='object' || Array.isArray(saved)) {
    saved={version:1,mode:'auto',autoWidth:width};
    node.properties.rdhResponsiveLayout=saved;
  }
  state={data:saved,internal:false,legacySize:dimensions(legacySize)};
  const originalCompute=node.computeSize;
  if(originalCompute)node.computeSize=function(...args){
    const size=originalCompute.apply(this,args);
    if(size)size[0]=Math.max(size[0]??0,width??0);
    return size;
  };
  const originalResize=node.onResize;
  node.onResize=function(...args){
    const result=originalResize?.apply(this,args);
    if(!state.internal && dimensions(this.size)){
      const data=liveData(this,state);
      data.version=1;
      data.mode='user';
      data.userSize=dimensions(this.size);
    }
    return result;
  };
  layoutStates.set(node,state);
  return state;
}

function applySize(node,size,state){
  if(size[0]===node.size?.[0] && size[1]===node.size?.[1])return;
  state.internal=true;
  try {
    if(node.setSize)node.setSize(size);
    else node.size=[...size];
    node.arrange?.();
    node.setDirtyCanvas?.(true,true);
  } finally {state.internal=false;}
}

function sameSize(a,b){
  return a&&b&&Math.abs(a[0]-b[0])<=2&&Math.abs(a[1]-b[1])<=2;
}

export function fitNode(node, width, fresh = false, legacySize = null) {
  const minimum = node.computeSize?.();
  if (!minimum || !node.setSize) return null;
  const [minWidth,minHeight]=minimum,current=dimensions(node.size)??[0,0];
  const state=layoutState(node,width,legacySize),data=state.data;
  if(!fresh&&state.freshData){
    // Older workflows have no RDH layout property. configure() still restores
    // node.size; preserve deliberate sizes but migrate the known legacy default.
    if(data===state.freshData&&data.mode==='auto'&&state.freshSize
      &&current[0]>0&&current[1]>0&&!sameSize(current,state.freshSize)
      &&!sameSize(current,state.legacySize)){
      data.mode='user';data.userSize=current;
    }
    delete state.freshData;delete state.freshSize;
  }
  const savedUserSize=dimensions(data.userSize);
  if(fresh){
    data.mode='auto';data.autoWidth=Math.max(width??0,minWidth);delete data.userSize;
  }else if(savedUserSize){
    data.mode='user';
  }else if(state.legacySize&&sameSize(current,state.legacySize)){
    data.mode='auto';data.autoWidth=Math.max(current[0],width??0,minWidth);
  }else if(!data.initialized && current[0]>0 && current[1]>0){
    // Unknown restored dimensions may be intentional. Preserve them once and
    // remember that preference for future updates and workflow reopenings.
    data.mode='user';data.userSize=current;
  }else if(!data.autoWidth){
    data.mode='auto';data.autoWidth=Math.max(current[0],width??0,minWidth);
  }
  data.initialized=true;
  const preferred=data.mode==='user'?dimensions(data.userSize):[data.autoWidth??width??0,minHeight];
  const next=[Math.max(minWidth,preferred?.[0]??current[0]),Math.max(minHeight,preferred?.[1]??minHeight)];
  if(collapsed(node))return null;
  applySize(node,next,state);
  if(fresh){state.freshData=data;state.freshSize=dimensions(node.size);}
  return minHeight;
}

export function fitChangedContent(node, previousMin) {
  if (collapsed(node)) return previousMin;
  const minimum = node.computeSize?.(), current = dimensions(node.size);
  if (!minimum || !current || !node.setSize) return previousMin;
  const [minWidth,minHeight]=minimum,state=layoutStates.get(node);
  if(!state)return previousMin;
  const data=liveData(node,state);
  const preferred=data.mode==='user'?dimensions(data.userSize):[data.autoWidth??current[0],minHeight];
  const next=[Math.max(minWidth,preferred?.[0]??current[0]),Math.max(minHeight,preferred?.[1]??minHeight)];
  applySize(node,next,state);
  return minHeight;
}

export function installNodeSizing(node,{minWidth,width,legacySize}={}){
  layoutState(node,minWidth??width,legacySize);
  let previousMin=null;
  return {
    fit(fresh=false){previousMin=fitNode(node,width,fresh,legacySize);return previousMin;},
    sync(){previousMin=fitChangedContent(node,previousMin);return previousMin;}
  };
}

// A content minimum is separate from the allocated widget height. Callers
// should supply intrinsic content dimensions, never the stretched shell.
export function installPanelLayout(node,name,root,content,{fallbackHeight,minHeight,minWidth,width,legacySize}) {
  let previousMin=null;
  const contentMinimum=()=>{
    const value=typeof minHeight==='function'?minHeight():minHeight;
    if(Number.isFinite(value))return value;
    const fallback=typeof fallbackHeight==='function'?fallbackHeight():fallbackHeight;
    if(Number.isFinite(fallback))return fallback;
    return Math.max(content.scrollHeight||0,content.offsetHeight||0);
  };
  const panelHeight=()=>Math.ceil(contentMinimum()+2*PANEL_MARGIN);
  const widget=node.addDOMWidget(name,'rdh_preview',root,{
    serialize:false,hideOnZoom:true,margin:PANEL_MARGIN,
    getMinHeight:panelHeight,getMaxHeight:()=>Number.POSITIVE_INFINITY
  });
  widget.serialize=false;
  const state=layoutState(node,minWidth??width,legacySize);
  function fit(fresh=false){
    previousMin=fitNode(node,width,fresh,legacySize);
  }
  function sync(){
    if(collapsed(node))return previousMin;
    previousMin=fitChangedContent(node,previousMin);
    return previousMin;
  }
  return {fit,sync,panelHeight,widget,state};
}

// Fit the actual output aspect ratio into both available axes. No fixed cap.
export function aspectFrameSize(width,height,availableWidth,availableHeight,inset=4){
  if(![width,height,availableWidth,availableHeight,inset].every(Number.isFinite)||width<=0||height<=0)return {width:0,height:0};
  const scale=Math.min(Math.max(0,availableWidth-inset)/width,Math.max(0,availableHeight-inset)/height);
  return {width:width*scale,height:height*scale};
}

// Shared production DOM layout, also used by the browser regression fixture.
export function createResolutionWorkspace(palette){
  function el(tag,styles,parent){
    const item=document.createElement(tag);Object.assign(item.style,styles);
    if(parent)parent.appendChild(item);return item;
  }
  const shell=el('div',{boxSizing:'border-box',width:'100%',height:'100%',minHeight:'0',background:palette.inset,color:palette.text,overflow:'hidden',display:'flex',flexDirection:'column',fontFamily:'system-ui, sans-serif'});
  const outer=el('div',{boxSizing:'border-box',width:'100%',height:'100%',minHeight:'0',background:palette.inset,display:'flex',flexDirection:'column'},shell);
  // The compact bar is 46px (36px button + 10px vertical padding).
  // Allow the button to double in height, then give all surplus to the result.
  const bar=el('div',{display:'flex',alignItems:'center',gap:'8px',padding:'5px 10px',minHeight:'46px',maxHeight:'82px',flex:'1 0 46px',boxSizing:'border-box',pointerEvents:'auto'},outer);
  const reference=el('button',{color:palette.text,background:'#292A2D',border:'1px solid #494A4D',padding:'3px 8px',borderRadius:'3px',cursor:'pointer',fontSize:'11px',lineHeight:'1.2',flex:'1 1 0%',minWidth:'0',minHeight:'0',alignSelf:'stretch',boxSizing:'border-box'},bar);
  reference.type='button';reference.title='Open or drop a local image to set editable proportions. The file is not uploaded.';
  el('span',{display:'block'},reference).textContent='Load reference';
  el('span',{display:'block',fontSize:'10px',color:palette.muted,marginTop:'2px'},reference).textContent='(Open or just drop)';
  const status=el('span',{color:palette.muted,fontSize:'10px',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',minWidth:'0',maxWidth:'42%',flex:'0 1 auto'},bar);
  status.textContent='Aspect ratio only';status.setAttribute('role','status');
  const result=el('div',{boxSizing:'border-box',display:'flex',alignItems:'center',gap:'10px',padding:'8px 10px',flex:'3 0 92px',minHeight:'92px',overflow:'hidden',borderTop:`1px solid ${palette.line}`},outer);
  const visual=el('div',{minWidth:'0',minHeight:'0',flex:'1 1 0%',alignSelf:'stretch',display:'grid',gridTemplateColumns:'minmax(0,1fr)',gridTemplateRows:'minmax(0,1fr)',placeItems:'center',overflow:'hidden'},result);
  const frame=el('div',{background:'#292A2D',border:'1px solid #96989C',boxSizing:'border-box',display:'none'},visual);
  const detail=el('div',{flex:'0 0 170px',minWidth:'0',overflowWrap:'anywhere'},result);
  let current=null;
  function redraw(){
    if(!current||visual.clientWidth<=0||visual.clientHeight<=0)return;
    const size=aspectFrameSize(current.width,current.height,visual.clientWidth,visual.clientHeight);
    frame.style.width=`${size.width}px`;frame.style.height=`${size.height}px`;
  }
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(redraw):null;
  observer?.observe(visual);
  return {shell,outer,bar,reference,status,result,visual,frame,detail,redraw,
    setDimensions(width,height){current={width,height};frame.style.display='block';redraw();},
    clear(){current=null;frame.style.display='none';},
    disconnect(){observer?.disconnect();}
  };
}

// Avoid drawing rotated labels outside the SVG viewport. Near the right edge
// anchor the text at its end so it extends back into the chart.
export function stageLabelPlacement(x, width, right, length, short) {
  const estimate = length * (short ? 5.4 : 5.8) + 4;
  if (short) return x + estimate > width-right
    ? {x:x-1,anchor:'end',angle:55}
    : {x:x-1,anchor:'start',angle:55};
  const half=estimate/2;
  return {x:Math.max(half,Math.min(width-right-half,x)),anchor:'middle',angle:0};
}

// Canvas header: draw and hit-test the same help geometry in both expanded
// and collapsed states. Native title_buttons are not rendered/clickable when
// collapsed in ComfyUI frontend 1.59.15.
export function installCanvasMark(node,logoURL,palette,app,openHelp=()=>{}) {
  if(!node.drawTitleText||typeof Image!=='function')return;
  const logo=new Image();
  logo.addEventListener('load',()=>node.setDirtyCanvas?.(true,true),{once:true});
  logo.src=logoURL;
  let hit=null;
  const previousMouseDown=node.onMouseDown;
  node.onMouseDown=function(event,pos,...args){
    if(hit&&hit.collapsed===collapsed(this)&&(event.button==null||event.button===0)
      &&pos&&pos[0]>=hit.x&&pos[0]<=hit.x+hit.w&&pos[1]>=hit.y&&pos[1]<=hit.y+hit.h){
      openHelp();
      return true;
    }
    return previousMouseDown?.call(this,event,pos,...args);
  };
  node.onDrawTitleText=function(ctx,titleHeight,size,scale,font,selected){
    hit=null;
    const title=String(this.getTitle?.()??this.title??'');
    const isCollapsed=collapsed(this),w=size[0];
    ctx.save();
    try{
      ctx.font=font;
      let reserved=0;
      if(!isCollapsed)for(const button of this.title_buttons??[])if(button.visible)reserved+=button.getWidth(ctx)+2;
      const icon=Math.min(20,titleHeight*.7),y=-titleHeight/2;
      const iconX=titleHeight, start=iconX+icon+4;
      const helpSize=Math.min(20,titleHeight*.78),rightInset=isCollapsed?titleHeight*.65:8;
      const helpX=w-reserved-rightInset-helpSize;
      const hasHelp=helpX>=start+4;
      const end=hasHelp?helpX-5:w-reserved-rightInset;
      if(logo.complete&&logo.naturalWidth){
        const ratio=logo.naturalWidth/(logo.naturalHeight||logo.naturalWidth),iw=ratio>=1?icon:icon*ratio,ih=ratio>=1?icon/ratio:icon;
        ctx.drawImage(logo,iconX+(icon-iw)/2,y-ih/2,iw,ih);
      }else{
        ctx.fillStyle='#E52626';ctx.beginPath();ctx.arc(iconX+icon/2,y,icon*.32,0,Math.PI*2);ctx.fill();
      }
      ctx.font=font;ctx.textAlign='left';ctx.textBaseline='middle';
      ctx.fillStyle=selected?(globalThis.LiteGraph?.NODE_SELECTED_TITLE_COLOR??'#FFF')
        :(this.constructor.title_text_color||app.canvas?.node_title_color||palette.muted);
      const label=title.replace(/^🔴\s*/u,'')+(this.pinned?' 📌':'');
      const available=end-start;
      if(available>ctx.measureText('…').width){
        let shown=label;
        if(ctx.measureText(shown).width>available){
          const chars=Array.from(shown);
          while(chars.length&&ctx.measureText(chars.join('')+'…').width>available)chars.pop();
          shown=chars.join('')+'…';
        }
        ctx.fillText(shown,start,y);
      }
      if(hasHelp){
        ctx.strokeStyle='#E52626';ctx.lineWidth=1.2;ctx.beginPath();
        ctx.arc(helpX+helpSize/2,y,helpSize/2-2,0,Math.PI*2);ctx.stroke();
        ctx.font='600 '+Math.round(helpSize*.7)+'px system-ui';
        ctx.fillStyle='#E52626';ctx.textAlign='center';ctx.textBaseline='middle';
        ctx.fillText('?',helpX+helpSize/2,y);
        hit={x:helpX,y:y-helpSize/2,w:helpSize,h:helpSize,collapsed:isCollapsed};
      }
    }finally{ctx.restore();}
  };
}

// Resolve branding by the actual graph node, never by its editable title.
export function resolveRDHHeaderKind(graph,id,kinds){
  if(id==null)return null;
  const node=graph?.getNodeById?.(id)??graph?._nodes?.find(n=>String(n.id)===String(id));
  const kind=node?.comfyClass??node?.type;
  return kinds.has(kind)?kind:null;
}
