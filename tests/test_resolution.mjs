import {calculateResolution} from '../web/resolution.js';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const fixtures=JSON.parse(readFileSync(new URL('./fixtures.json',import.meta.url)));
for (const [args,expected] of fixtures) {
 const {w,h}=calculateResolution(...args); assert.deepEqual([w,h],expected);
}
assert.throws(()=>calculateResolution(0,'1:1',1,1,'8'));
assert.deepEqual(calculateResolution(4096,'1:1',1,1,'8'),{w:64,h:64,pixels:4096,delta:0});
assert.deepEqual(calculateResolution(16777216,'1:1',1,1,'64'),{w:4096,h:4096,pixels:16777216,delta:0});
assert.deepEqual([calculateResolution(4096,'Custom',81,64,'16').w,calculateResolution(4096,'Custom',81,64,'16').h],[80,64]);
assert.throws(()=>calculateResolution(4095,'1:1',1,1,'8'));
assert.throws(()=>calculateResolution(16777217,'1:1',1,1,'8'));
assert.throws(()=>calculateResolution(1048576,'1:1',1,1,'24'));
assert.throws(()=>calculateResolution(16777216,'Custom',1000,1,'8'));
console.log(`${fixtures.length} parity cases passed; budget boundaries, tie rounding, and invalid inputs checked.`);
