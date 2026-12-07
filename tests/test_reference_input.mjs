import assert from 'node:assert/strict';
import {imageLink,readReferenceSize,bindReferenceDrop} from '../web/reference-input.js';

assert.equal(imageLink({}),null);
assert.equal(imageLink({inputs:[{name:'ratio_width',link:0},{name:'image',link:null}]}),null);
assert.equal(imageLink({inputs:[{name:'image',link:0}]}),0);
const sample={width:1014,height:1448,output_width:832,output_height:1184,pixel_budget:985088,multiple:16};
assert.deepEqual(readReferenceSize({rdh_reference_size:[sample]}),sample);
assert.deepEqual(readReferenceSize({rdh_reference_size:[{...sample,width:1},sample]}),sample);
for(const bad of [null,{}, {rdh_reference_size:[]},{rdh_reference_size:[{...sample,width:0}]},{rdh_reference_size:[{...sample,output_width:831}]},{rdh_reference_size:[{...sample,multiple:24}]}])assert.equal(readReferenceSize(bad),null);

// Mock the event target to check drop routing without needing the ComfyUI browser.
const events={};
const zone={addEventListener:(name,fn)=>events[name]=fn,contains:()=>false};
const button={style:{},firstElementChild:{textContent:'Load reference'}};
let applied=[],oldOver=0,oldDrop=0;
const node={inputs:[{name:'image',link:null}],onDragOver:()=>{oldOver++;return false;},onDragDrop:()=>{oldDrop++;return false;}};
bindReferenceDrop(node,zone,button,file=>applied.push(file));
const png={type:'image/png',name:'depth.png'};
const json={type:'application/json',name:'workflow.json'};
function event(files=[],types=['Files'],items=[]){return {dataTransfer:{files,types,items,dropEffect:'none'},preventDefault(){this.prevented=true;},stopPropagation(){this.stopped=true;}};}
let e=event([],['Files'],[{kind:'file',type:'image/png'}]);events.dragover(e);
assert.equal(button.style.borderColor,'#91AF87');assert.equal(button.firstElementChild.textContent,'Drop image here');assert.equal(e.dataTransfer.dropEffect,'copy');assert.ok(e.prevented&&e.stopped);
e=event([png]);events.drop(e);assert.deepEqual(applied,[png]);assert.equal(button.style.borderColor,'#494A4D');assert.equal(button.firstElementChild.textContent,'Load reference');
// One native event cannot be processed twice by the DOM and canvas fallback.
assert.equal(node.onDragDrop(e),true);assert.equal(applied.length,1);
// Canvas fallback works independently of the DOM widget.
assert.equal(node.onDragOver(event([png])),true);assert.equal(node.onDragDrop(event([png])),true);assert.equal(applied.length,2);
// Non-image drops are left to ComfyUI, not opened or consumed by the calculator.
assert.equal(node.onDragOver(event([json])),false);assert.equal(node.onDragDrop(event([json])),false);assert.equal(oldOver,1);assert.equal(oldDrop,1);
assert.equal(node.onDragOver(event([],['text/plain'])),false);
// Connecting IMAGE prohibits replacement by dropped references, including link ID zero.
node.inputs[0].link=0;e=event([png]);events.dragover(e);assert.equal(e.dataTransfer.dropEffect,'none');events.drop(e);assert.equal(applied.length,2);assert.equal(button.style.borderColor,'#494A4D');
node.inputs[0].link=null;events.dragover(event([png]));events.dragleave({relatedTarget:null});assert.equal(button.style.borderColor,'#494A4D');events.drop(event([png]));assert.equal(applied.length,3);
console.log('Reference IMAGE metadata, drop routing, highlight, priority and disconnect checks passed.');
