import assert from 'node:assert/strict';
import {fitNode,fitChangedContent,stageLabelPlacement,installCanvasMark} from '../web/ui-layout.js';
let min=[320,300];const node={size:[440,450],computeSize:()=>min,setSize(size){this.size=size;}};
fitNode(node,440,true);assert.deepEqual(node.size,[440,300]);
node.size=[500,550];fitNode(node,440,false);assert.deepEqual(node.size,[500,550]);
node.size=[500,300];min=[320,450];assert.equal(fitChangedContent(node,300),450);assert.deepEqual(node.size,[500,450]);
min=[320,300];fitChangedContent(node,450);assert.deepEqual(node.size,[500,300]);
node.size=[500,700];min=[320,450];fitChangedContent(node,300);assert.deepEqual(node.size,[500,700]);
assert.equal(stageLabelPlacement(490,500,10,12,true).anchor,'end');
assert.equal(stageLabelPlacement(100,500,10,12,true).anchor,'start');
assert.ok(stageLabelPlacement(490,500,10,12,false).x<490);
const originalImage=globalThis.Image;
try {
  globalThis.Image=class {complete=true;naturalWidth=20;addEventListener(){}};
  const calls=[];const canvasNode={title:'🔴 RDH Prompt · v0.6.1',drawTitleText(){calls.push('default');},constructor:{},title_buttons:[]};
  const ctx={save(){},restore(){},measureText(s){return {width:s.length*8};},drawImage(){calls.push('mark');},fillText(s){calls.push(s);}};
  installCanvasMark(canvasNode,'local.png',{muted:'#aaa'},{canvas:{}});
  canvasNode.onDrawTitleText(ctx,30,[440,200],1,'14px sans-serif',false);
  assert.deepEqual(calls,['mark','RDH Prompt · v0.6.1']);
  canvasNode.title='Author title';canvasNode.onDrawTitleText(ctx,30,[440,200],1,'14px sans-serif',false);
  assert.equal(calls.at(-1),'default');
} finally {if(originalImage===undefined)delete globalThis.Image;else globalThis.Image=originalImage;}
console.log('UI layout, edge labels and canvas branding assertions passed');
