// A connected IMAGE is authoritative. Link ID 0 is a valid connection.
export function imageLink(node) {
  return node.inputs?.find(i=>i.name==='image')?.link ?? null;
}

// Validate authoritative dimensions reported by execution.
export function readReferenceSize(message) {
  const sizes=message?.rdh_reference_size;
  const data=Array.isArray(sizes)?sizes.at(-1):null;
  const keys=['width','height','output_width','output_height','pixel_budget','multiple'];
  if(!data||!keys.every(k=>Number.isSafeInteger(data[k])&&data[k]>0))return null;
  if(![8,16,32,64].includes(data.multiple)||data.pixel_budget<4096||data.pixel_budget>16777216)return null;
  if([data.output_width,data.output_height].some(v=>v<16||v>16384||v%data.multiple!==0))return null;
  return Object.fromEntries(keys.map(k=>[k,data[k]]));
}

// HTML drop zone (Vue / DOM widgets) plus LiteGraph's node-level fallback.
// Local image files only; no upload or URL fetch, no interference with link or workflow drops.
export function bindReferenceDrop(node,zone,button,applyReference) {
  const isImage=file=>file&&(file.type?.startsWith('image/')||(!file.type&&/\.(png|jpe?g|webp|gif|bmp|tiff?|avif|heic|heif|ico|svg)$/i.test(file.name??'')));
  function hasImage(e) {
    const dt=e.dataTransfer;if(!dt)return false;
    if(dt.files?.length)return Array.from(dt.files).some(isImage);
    const items=Array.from(dt.items??[]).filter(i=>i.kind==='file');
    return items.length?items.some(i=>!i.type||i.type.startsWith('image/')):Array.from(dt.types??[]).includes('Files');
  }
  let hovering=false, timer=null;
  const consumed=new WeakSet();
  function highlight(active) {
    hovering=active;
    button.style.background=active?'#29352B':'#292A2D';
    button.style.borderColor=active?'#91AF87':'#494A4D';
    button.style.boxShadow=active?'inset 0 0 0 1px #91AF87':'none';
    if(button.firstElementChild)button.firstElementChild.textContent=active?'Drop image here':'Load reference';
    if(timer!==null){clearTimeout(timer);timer=null;}
    // Canvas fallback has no reliable dragleave notification in every renderer.
    if(active)timer=setTimeout(()=>highlight(false),500);
  }
  function consume(e) {e.preventDefault?.();e.stopPropagation?.();}
  function over(e) {
    if(!hasImage(e))return false;
    consume(e);
    const enabled=imageLink(node)==null;
    if(e.dataTransfer)e.dataTransfer.dropEffect=enabled?'copy':'none';
    highlight(enabled);return true;
  }
  function drop(e) {
    if(consumed.has(e))return true;
    const file=Array.from(e.dataTransfer?.files??[]).find(isImage);
    if(!file){highlight(false);return false;}
    consumed.add(e);consume(e);highlight(false);
    if(imageLink(node)==null)void applyReference(file);
    return true;
  }
  for(const event of ['dragenter','dragover'])zone.addEventListener(event,over);
  zone.addEventListener('dragleave',e=>{if(hovering&&(!e.relatedTarget?.nodeType||!zone.contains(e.relatedTarget)))highlight(false);});
  zone.addEventListener('drop',drop);
  const oldOver=node.onDragOver,oldDrop=node.onDragDrop;
  node.onDragOver=function(e){return over(e)||oldOver?.apply(this,arguments);};
  node.onDragDrop=function(e){return drop(e)||oldDrop?.apply(this,arguments);};
}

// Resolve the selected native Load Image file, not a stale or resized preview.
export function loadImagePath(raw) {
  if(typeof raw==='object'&&raw!==null)raw=raw.filename;
  if(typeof raw!=='string'||!raw)return null;
  const annotation=raw.match(/\s+\[(input|output|temp)\]$/);
  const type=annotation?.[1]??'input';
  const path=(annotation?raw.slice(0,annotation.index):raw).replaceAll('\\','/');
  const slash=path.lastIndexOf('/');
  return {filename:path.slice(slash+1),subfolder:path.slice(0,Math.max(0,slash)),type};
}
export function setRatioLock(node,locked) {
  for(const w of node.widgets??[]) {
    if(!['aspect_ratio','ratio_width','ratio_height'].includes(w.name))continue;
    w.disabled=locked;
    if(w.options)w.options.disabled=locked;
  }
  node.setDirtyCanvas?.(true,true);
}
export function createImageSource(node,changed,load=async path=>{
  const {api}=await import('../../scripts/api.js');
  const img=new Image();
  img.src=api.apiURL('/view?'+new URLSearchParams(path));
  await img.decode();
  return {width:img.naturalWidth,height:img.naturalHeight};
}, sourceChanged=()=>{}) {
  let key=null, size=null, generation=0;
  return {
    reset(){key=null;size=null;generation++;},
    read(wire){
      if(imageLink(node)!==wire)return null;
      const graph=node.graph;
      const link=graph?.getLink?.(wire)??graph?.links?.get?.(wire)??graph?.links?.[wire];
      const upstream=link&&graph?.getNodeById?.(link.origin_id);
      const raw=upstream?.widgets?.find(w=>w.name==='image')?.value;
      const path=(upstream?.comfyClass??upstream?.type)==='LoadImage'?loadImagePath(raw):null;
      const next=path?JSON.stringify([wire,upstream.id,path]):null;
      if(next!==key){
        key=next;size=null;sourceChanged();const token=++generation;
        if(path)Promise.resolve().then(()=>load(path)).then(value=>{
          if(token!==generation||imageLink(node)!==wire)return;
          if(value?.width>0&&value?.height>0){size=value;changed();}
        }).catch(()=>{});
      }
      return size;
    }
  };
}
