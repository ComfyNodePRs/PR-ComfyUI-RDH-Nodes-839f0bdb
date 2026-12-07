// Frontend-only layout helpers. Keep user-saved sizes unless content needs more room.
export function fitNode(node, width, fresh = false) {
  const minimum = node.computeSize?.();
  if (!minimum || !node.setSize) return;
  const [w,h] = minimum, current = node.size ?? [0,0];
  const next = fresh ? [Math.max(w,width),h] : [Math.max(w,current[0]),Math.max(h,current[1])];
  if (next[0] !== current[0] || next[1] !== current[1]) node.setSize(next);
}

// A compact panel can grow when its content changes, and shrink back only if
// it was previously fitted. Do not repeatedly overwrite a user's manual size.
export function fitChangedContent(node, previousMin) {
  const minimum = node.computeSize?.(), current = node.size;
  if (!minimum || !current || !node.setSize) return previousMin;
  const [w,h] = minimum;
  if (h === previousMin) return h;
  const fitted = Number.isFinite(previousMin) && Math.abs(current[1]-previousMin) <= 8;
  const next = [Math.max(w,current[0]),fitted?h:Math.max(h,current[1])];
  if (next[0] !== current[0] || next[1] !== current[1]) node.setSize(next);
  node.setDirtyCanvas?.(true,true);
  return h;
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

// Legacy canvas renderer: preserve the default title and pin, replacing only
// the branded marker visually. The Vue renderer keeps its own existing overlay.
export function installCanvasMark(node, logoURL, palette, app) {
  if (!node.drawTitleText || typeof Image !== 'function') return;
  const previous = node.onDrawTitleText;
  const logo = new Image();
  logo.addEventListener('load',()=>node.setDirtyCanvas?.(true,true),{once:true});
  logo.src = logoURL;
  const hook = function(ctx,titleHeight,size,scale,font,selected) {
    const title = String(this.getTitle?.() ?? this.title ?? '');
    const fallback = () => {
      if (previous) return previous.call(this,ctx,titleHeight,size,scale,font,selected);
      this.onDrawTitleText = undefined;
      try {
        this.drawTitleText(ctx,{scale,title_height:titleHeight,
          default_title_color:app.canvas?.node_title_color ?? palette.muted,low_quality:scale<0.5});
      } finally { this.onDrawTitleText = hook; }
    };
    if (!title.startsWith('🔴 RDH ') || !logo.complete || !logo.naturalWidth || scale<0.5) return fallback();
    if (this.collapsed || this.flags?.collapsed) return fallback();
    ctx.save();
    try {
      ctx.font = font;
      let available = size[0]-titleHeight*2;
      for (const button of this.title_buttons ?? []) if (button.visible) available -= button.getWidth(ctx)+2;
      const icon = Math.min(20,titleHeight*0.7), start=titleHeight+icon+4;
      const textWidth=available-icon-4;
      if (textWidth<=0) return fallback();
      const label=title.replace(/^🔴\s*/u,'')+(this.pinned?' 📌':'');
      let shown=label;
      if(ctx.measureText(shown).width>textWidth){
        const chars=Array.from(shown);
        while(chars.length && ctx.measureText(chars.join('')+'…').width>textWidth)chars.pop();
        shown=chars.join('')+'…';
      }
      ctx.drawImage(logo,titleHeight,(-titleHeight-icon)/2,icon,icon);
      ctx.font=font;ctx.textAlign='left';ctx.textBaseline='alphabetic';
      ctx.fillStyle=selected?(globalThis.LiteGraph?.NODE_SELECTED_TITLE_COLOR??'#FFF')
        :(this.constructor.title_text_color||app.canvas?.node_title_color||palette.muted);
      ctx.fillText(shown,start,(globalThis.LiteGraph?.NODE_TITLE_TEXT_Y??Math.round(titleHeight*2/3))-titleHeight);
    } finally {ctx.restore();}
  };
  node.onDrawTitleText=hook;
}
