// Compact RDH panels use the same height contract as ComfyUI's DOM widgets.
// The legacy canvas deducts 2*margin from computedHeight; reserve that space.
export const PANEL_MARGIN = 4;
const collapsed = node => Boolean(node.collapsed || node.flags?.collapsed);

export function fitNode(node, width, fresh = false) {
  if (collapsed(node)) return null;
  const minimum = node.computeSize?.();
  if (!minimum || !node.setSize) return null;
  const [w,h] = minimum, current = node.size ?? [0,0];
  const next = [Math.max(w,fresh?width:current[0]||width),h];
  if (next[0] !== current[0] || next[1] !== current[1]) node.setSize(next);
  node.setDirtyCanvas?.(true,true);
  return h;
}

export function fitChangedContent(node, previousMin) {
  if (collapsed(node)) return previousMin;
  const minimum = node.computeSize?.(), current = node.size;
  if (!minimum || !current || !node.setSize) return previousMin;
  const [w,h] = minimum;
  const fitted = Number.isFinite(previousMin) && Math.abs(current[1]-previousMin) <= 12;
  const next = [Math.max(w,current[0]),fitted?h:Math.max(h,current[1])];
  if (next[0] !== current[0] || next[1] !== current[1]){
    node.setSize(next);
    node.setDirtyCanvas?.(true,true);
  }
  return h;
}

// Natural content sits inside a separate scrollable shell: measuring the
// allocated outer widget would cause feedback loops and hide clipped controls.
export function installPanelLayout(node,name,root,content,{fallbackHeight,minWidth,width}) {
  let lastMeasured=null,previousMin=null,pendingFit=true;
  const panelHeight=()=>{
    if(!collapsed(node)){
      const measured=Math.max(content.offsetHeight||0,content.scrollHeight||0);
      if(measured>0)lastMeasured=measured;
    }
    const fallback=typeof fallbackHeight==='function'?fallbackHeight():fallbackHeight;
    return Math.ceil((lastMeasured??fallback)+2*PANEL_MARGIN+4);
  };
  const widget=node.addDOMWidget(name,'rdh_preview',root,{
    serialize:false,hideOnZoom:true,margin:PANEL_MARGIN,getMinHeight:panelHeight,getMaxHeight:panelHeight
  });
  widget.serialize=false;
  widget.computeSize=()=>[minWidth,panelHeight()];
  // Legacy computeSize uses widget height but ignores its width.
  const originalSize=node.computeSize;
  if(originalSize)node.computeSize=function(...args){
    const size=originalSize.apply(this,args);
    size[0]=Math.max(size[0],minWidth);
    return size;
  };
  function fit(fresh=false){
    pendingFit=true;
    if(collapsed(node))return;
    previousMin=fitNode(node,width,fresh);
    pendingFit=previousMin==null;
  }
  function sync(){
    if(collapsed(node))return;
    if(pendingFit){fit();return;}
    previousMin=fitChangedContent(node,previousMin);
  }
  if(typeof ResizeObserver==='function'){
    const observer=new ResizeObserver(sync);observer.observe(content);
    const removed=node.onRemoved;
    node.onRemoved=function(...args){observer.disconnect();return removed?.apply(this,args);};
  }
  return {fit,sync,panelHeight,widget};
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
