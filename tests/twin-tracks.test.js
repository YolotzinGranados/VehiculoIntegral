import test from 'node:test';
import assert from 'node:assert/strict';
import {capsulePoint} from '../frontend/assets/js/twin/track-markers.js';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9);
test('track closed path is periodic and supports reverse',()=>{
 const h=.026,r=.009,p=4*h+2*Math.PI*r;
 for(const d of [0,.01,.052,.07,.11,-.03]){
  const a=capsulePoint(d,h,r),b=capsulePoint(d+p,h,r);
  near(a.x,b.x);near(a.z,b.z);
 }
 const a=capsulePoint(.01,h,r),b=capsulePoint(-.01,h,r);
 assert.notEqual(a.x,b.x);
});
test('track top and bottom move in opposite local directions',()=>{
 const h=.026,r=.009,bottom=2*h+Math.PI*r;
 assert.ok(capsulePoint(.01,h,r).x>capsulePoint(0,h,r).x);
 assert.ok(capsulePoint(bottom+.01,h,r).x<capsulePoint(bottom,h,r).x);
 assert.throws(()=>capsulePoint(NaN,h,r));
});
