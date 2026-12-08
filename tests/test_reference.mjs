import assert from 'node:assert/strict';
import {referenceRatio,calculateResolution} from '../web/resolution.js';
assert.deepEqual(referenceRatio(1080,1920),{aspect_ratio:'Custom',ratio_width:9,ratio_height:16});
assert.deepEqual(referenceRatio(1920,1080),{aspect_ratio:'Custom',ratio_width:16,ratio_height:9});
assert.deepEqual(referenceRatio(4031,3023),{aspect_ratio:'Custom',ratio_width:4031,ratio_height:3023});
assert.throws(()=>referenceRatio(0,100));
assert.throws(()=>referenceRatio(1.5,100));
assert.deepEqual([calculateResolution(1011712,'Custom',9,16,16).w,calculateResolution(1011712,'Custom',9,16,16).h],[752,1344]);
console.log('6 reference-ratio checks passed');
