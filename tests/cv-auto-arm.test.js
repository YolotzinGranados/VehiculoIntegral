import test from 'node:test';
import assert from 'node:assert/strict';
import {AutoArm} from '../frontend/assets/js/cv/auto-arm.js';
test('auto arm requires explicit camera request, readiness and sustained neutral',()=>{
 const a=new AutoArm(250,200);
 assert.equal(a.observe('NEUTRO',0,true),false);
 a.request();
 assert.equal(a.observe('AVANZAR',0,true),false);
 assert.equal(a.observe('NEUTRO',100,false),false);
 for(const t of [200,300,400])assert.equal(a.observe('NEUTRO',t,true),false);
 assert.equal(a.observe('NEUTRO',500,true),true);
 assert.equal(a.pending,false);
});
test('no auto rearm after cancel; frame interruption resets neutral',()=>{
 const a=new AutoArm(250,200);a.request();
 a.observe('NEUTRO',0,true);a.observe('NEUTRO',100,true);
 assert.equal(a.observe('NEUTRO',400,true),false);
 a.cancel();
 for(const t of [500,600,700,800])assert.equal(a.observe('NEUTRO',t,true),false);
});
