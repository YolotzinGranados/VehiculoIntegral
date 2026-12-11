import test from 'node:test';
import assert from 'node:assert/strict';
import {AutoArm,trackingLossAction} from '../frontend/assets/js/cv/auto-arm.js';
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

test('idle loss waits for neutral, active loss requires a safety stop',()=>{
 assert.equal(trackingLossAction({armed:true,moving:false,pending:false}),'wait-neutral');
 assert.equal(trackingLossAction({armed:true,moving:true,pending:false}),'safety-stop');
 assert.equal(trackingLossAction({armed:true,moving:false,pending:true}),'safety-stop');
 assert.equal(trackingLossAction({armed:false,moving:false,pending:false}),'reset-neutral');
});
test('normal stop rearm survives absent hands but requires fresh sustained neutral',()=>{
 const a=new AutoArm(250,200);a.request();
 a.observe('NEUTRO',0,true);a.observe(null,100,true);
 assert.equal(a.pending,true);
 assert.equal(a.observe('AVANZAR',200,true),false);
 for(const t of [300,400,500])assert.equal(a.observe('NEUTRO',t,true),false);
 assert.equal(a.observe('NEUTRO',600,true),true);
 // A manual or safety cancellation must never rearm on neutral alone.
 a.request();a.cancel();
 for(const t of [700,800,900,1000])assert.equal(a.observe('NEUTRO',t,true),false);
});
