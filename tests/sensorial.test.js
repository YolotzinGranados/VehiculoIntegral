import test from 'node:test';import assert from 'node:assert/strict';import {resolveCommand} from '../frontend/assets/js/sensorial/config.js';import {CommandController} from '../frontend/assets/js/sensorial/command-controller.js';
const row=(nombre,id=1)=>({nombre,id_comando:id,codigo:9,activo:true});
test('normaliza nombres de giro de pala y rechaza ambigüedad',()=>{const c=row('pala derecha');assert.equal(resolveCommand([c],'CABINA_DER'),c);assert.equal(resolveCommand([c,row('PALA_DERECHA',2)],'CABINA_DER'),null);assert.equal(resolveCommand([row('SUBIR_BRAZO')],'ELEVAR'),null);});
test('liberar con movimiento pendiente solicita parada en orden',async()=>{const calls=[];let finish;const c=new CommandController({now:()=>0,lookup:i=>row(i),canMove:()=>true,canStop:()=>true,send:(_,stop)=>{calls.push(stop);return stop?Promise.resolve():new Promise(r=>finish=r)},report:()=>{},pulse:500});c.remote=true;assert.equal(c.press(true),true);c.tick('AVANCE');c.release();assert.deepEqual(calls,[false,true]);assert.equal(c.armed,false);finish();await Promise.resolve();});
test('simulador no envía movimientos',()=>{const c=new CommandController({now:()=>0,lookup:()=>null,canMove:()=>false,canStop:()=>false,send:()=>assert.fail('envío físico'),report:()=>{},pulse:500});assert.equal(c.press(true),true);c.tick('AVANCE');c.release();});

import {orientationStep} from '../frontend/assets/js/sensorial/orientation-engine.js';import {config} from '../frontend/assets/js/sensorial/config.js';
test('inclinacion sostenida reconoce avance y retorno neutral',()=>{const n={alpha:0,beta:0,gamma:0,screen:0};let s=orientationStep(null,n,n,0,config);for(let ms=25;ms<=600;ms+=25)s=orientationStep(s,{...n,beta:-25},n,ms,config);assert.equal(s.intent,'AVANCE');for(let ms=625;ms<=1000;ms+=25)s=orientationStep(s,n,n,ms,config);assert.equal(s.neutral,true);});

import {shakeStep} from '../frontend/assets/js/sensorial/shake-engine.js';
test('seis direcciones invertidas',()=>{const n={alpha:0,beta:0,gamma:0,screen:0};for(const [axis,value,expected] of [['beta',-25,'AVANCE'],['beta',25,'RETROCESO'],['gamma',-25,'DERECHA'],['gamma',25,'IZQUIERDA'],['alpha',-30,'CABINA_DER'],['alpha',30,'CABINA_IZQ']]){let s=orientationStep(null,n,n,0,config);for(let ms=25;ms<=600;ms+=25)s=orientationStep(s,{...n,[axis]:value},n,ms,config);assert.equal(s.intent,expected);}});
test('vertical y agitación lateral son excluyentes',()=>{for(const sign of [1,-1]){let s={};for(const [time,z] of [[0,7*sign],[150,-7*sign],[225,0],[425,0]])s=shakeStep(s,{x:0,y:0,vertical:z},time,config);assert.equal(s.intent,sign===1?'ELEVAR':'BAJAR');}let s={};for(const [time,x] of [[0,9],[150,-9],[300,9]])s=shakeStep(s,{x,y:0,vertical:0},time,config);assert.equal(s.intent,'LUZ');});

test('movimiento vertical moderado y frenado sostenido',()=>{let s={};for(const [time,z] of [[0,3],[90,-3],[120,-3],[180,0],[300,0]])s=shakeStep(s,{x:0,y:0,vertical:z},time,config);assert.equal(s.intent,'ELEVAR');});

import {modeIntent} from '../frontend/assets/js/sensorial/mode.js';
test('cuatro inclinaciones conservadas y reasignadas solo en modo pala',()=>{const n={alpha:0,beta:0,gamma:0,screen:0};for(const [axis,value,base,pala] of [['beta',-25,'AVANCE','ELEVAR'],['beta',25,'RETROCESO','BAJAR'],['gamma',-25,'DERECHA','CABINA_DER'],['gamma',25,'IZQUIERDA','CABINA_IZQ']]){let s=orientationStep(null,n,n,0,{...config,tiltOnly:true});for(let ms=25;ms<=600;ms+=25)s=orientationStep(s,{...n,[axis]:value},n,ms,{...config,tiltOnly:true});assert.equal(modeIntent(s.intent,'orugas'),base);assert.equal(modeIntent(s.intent,'pala'),pala);}});
test('no se interpreta rotación como movimiento de pala',()=>{assert.equal(modeIntent('CABINA_DER','pala'),null);});
test('modo luces no emite movimiento vertical',()=>{let s={};for(const [time,z] of [[0,7],[150,-7],[300,0],[500,0]])s=shakeStep(s,{x:0,y:0,vertical:z},time,{...config,lightsOnly:true});assert.equal(s.intent??null,null);});

const flush=()=>new Promise(resolve=>setTimeout(resolve,0));
function autoFixture(send){
 let time=0,ready=true;const calls=[];
 const controller=new CommandController({now:()=>time,lookup:i=>row(i),canMove:()=>ready,canStop:()=>true,send:(c,stop)=>{calls.push(c.nombre);return send?send(c,stop):Promise.resolve({});},report:()=>{},pulse:500,neutralDelay:250});
 controller.remote=true;
 return {controller,calls,advance:(ms)=>{time+=ms},disconnect:()=>{ready=false}};
}
test('automatic control requires explicit enable, neutral, stop completion and fresh neutral between moves',async()=>{
 const {controller:c,calls,advance}=autoFixture();
 c.tick('AVANCE');assert.deepEqual(calls,[]);
 assert.equal(c.enableAutomatic(false),false);assert.equal(c.enableAutomatic(true),true);
 c.tick('AVANCE');assert.deepEqual(calls,[]);
 c.tick(null,{neutral:true});advance(250);c.tick(null,{neutral:true});
 c.tick('AVANCE');await flush();assert.deepEqual(calls,['AVANCE']);
 c.tick(null,{neutral:true});assert.deepEqual(calls,['AVANCE','STOP']);assert.equal(c.automatic,true);
 c.tick('DERECHA');await flush();c.tick('DERECHA');assert.equal(calls.length,2);
 c.tick(null,{neutral:true});advance(250);c.tick(null,{neutral:true});
 c.tick('DERECHA');await flush();assert.deepEqual(calls,['AVANCE','STOP','DERECHA']);
 c.stop('manual',true);await flush();c.tick(null,{neutral:true});advance(500);c.tick(null,{neutral:true});c.tick('AVANCE');
 assert.equal(c.automatic,false);assert.deepEqual(calls,['AVANCE','STOP','DERECHA','STOP']);
});
test('failed STOP or lost connection disables auto rearm',async()=>{
 const {controller:c,calls,advance}=autoFixture((_,stop)=>stop?Promise.reject(Error('STOP failed')):Promise.resolve({}));
 c.enableAutomatic(true);c.tick(null,{neutral:true});advance(250);c.tick(null,{neutral:true});c.tick('AVANCE');await flush();
 c.tick(null,{neutral:true});await flush();assert.equal(c.automatic,false);
 c.tick(null,{neutral:true});advance(500);c.tick(null,{neutral:true});c.tick('DERECHA');assert.deepEqual(calls,['AVANCE','STOP']);
 const other=autoFixture();other.controller.enableAutomatic(true);other.disconnect();other.controller.tick(null,{neutral:true});assert.equal(other.controller.automatic,false);
});
test('pulse ends with STOP and does not repeat while held outside neutral',async()=>{
 const {controller:c,calls,advance}=autoFixture();
 c.enableAutomatic(true);c.tick(null,{neutral:true});advance(250);c.tick(null,{neutral:true});c.tick('LUZ',{pulse:true});await flush();
 advance(500);c.tick('LUZ');await flush();assert.deepEqual(calls,['LUZ','STOP']);
 c.tick('LUZ');advance(500);c.tick('LUZ');assert.deepEqual(calls,['LUZ','STOP']);
});
