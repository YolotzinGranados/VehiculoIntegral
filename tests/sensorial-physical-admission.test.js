import test from 'node:test';
import assert from 'node:assert/strict';
import {PhysicalAdmission} from '../frontend/assets/js/sensorial/physical-admission.js';
test('default automatic admission cannot bypass live readiness or neutral',()=>{
 const a=new PhysicalAdmission();
 assert.equal(a.permits(false),false);
 assert.equal(a.permits(true),true);
 a.enabled();
 assert.equal(a.permits(false,true),false);
});
test('STOP, manual opt-out and safety fault latch off until deliberate valid re-enable',()=>{
 const a=new PhysicalAdmission();
 for(let i=0;i<3;i++){
  a.inhibit();
  assert.equal(a.permits(true),false);
  assert.equal(a.permits(false,true),false);
  assert.equal(a.blocked,true);
  assert.equal(a.permits(true,true),true);
  a.enabled();
  assert.equal(a.blocked,false);
 }
});
