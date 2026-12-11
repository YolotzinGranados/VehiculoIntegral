import test from 'node:test';
import assert from 'node:assert/strict';
import {initialPose,stepPose,trackSpeeds,MAX_RADIUS} from '../frontend/assets/js/twin/drive.js';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9);
test('DEMO avanzar y retroceder sin deriva lateral',()=>{
 let p=initialPose();
 for(let i=0;i<20;i++)p=stepPose(p,'AVANZAR',.05).pose;
 near(p.x,.025);near(p.z,0);near(p.yaw,0);
 for(let i=0;i<20;i++)p=stepPose(p,'RETROCEDER',.05).pose;
 near(p.x,0);near(p.left,0);near(p.right,0);
});
test('DEMO giro diferencial izquierda y derecha con signos opuestos',()=>{
 const a=stepPose(initialPose(),'GIRAR_IZQUIERDA',.05).pose,b=stepPose(initialPose(),'GIRAR_DERECHA',.05).pose;
 assert.ok(a.yaw>0&&b.yaw<0);near(a.x,0);near(a.z,0);near(a.yaw,-b.yaw);
 assert.ok(a.left<0&&a.right>0);
});
test('DEMO STOP, delta acotado y entradas rechazadas',()=>{
 const p=initialPose();assert.deepEqual(stepPose(p,'DETENER',100).pose,p);
 near(stepPose(p,'AVANZAR',100).pose.x,.00125);
 assert.equal(trackSpeeds('SUBIR_BRAZO'),null);assert.equal(trackSpeeds('constructor'),null);
 assert.throws(()=>stepPose(p,'AVANZAR',NaN));assert.throws(()=>stepPose(p,'SUBIR_BRAZO',.01));
});
test('DEMO límite espacial no acumula desplazamiento',()=>{
 const p={...initialPose(),x:MAX_RADIUS};
 const r=stepPose(p,'AVANZAR',.05);assert.ok(r.limited);assert.deepEqual(r.pose,p);
});
