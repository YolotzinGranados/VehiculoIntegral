import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rightGesture,interpret,leftGesture} from '../frontend/assets/js/cv/gesture-engine.js';
const f=(fingers,extra={})=>({fingers,thumb:1,pinch:.7,thumbX:0,thumbY:0,yaw:0,pitch:0,...extra});
test('CV uses real catalog names',()=>{for(const [pose,name] of Object.entries({'1000':'SUBIR_PALA','1100':'BAJAR_PALA','0001':'LUCES','0011':'MUTE'}))assert.equal(rightGesture(f(pose)),name);});
test('lateral thumb and qualified pinch',()=>{assert.equal(rightGesture(f('0000',{thumb:1.3,thumbX:-.8})), 'PALA_IZQUIERDA');assert.equal(rightGesture(f('0000',{thumb:1.3,thumbX:.8})), 'PALA_DERECHA');assert.equal(rightGesture(f('0111',{pinch:.2})),'VELOCIDAD');assert.equal(rightGesture(f('0100')),null);});
test('neutral and stop',()=>{assert.equal(rightGesture(f('1111')),'NEUTRO');assert.equal(interpret(null,f('0000',{thumb:.4}),null).command,'DETENER');assert.equal(interpret(null,null,null).command,null);});

test('tilt dead zone and conflict safety',()=>{const n={yaw:0,pitch:0};assert.equal(interpret(f('1111',{yaw:14}),null,n).command,'NEUTRO');assert.equal(interpret(f('1111',{yaw:25}),null,n).command,'DERECHA');assert.equal(interpret(f('1111',{yaw:25}),f('1000'),n).command,'DETENER');assert.equal(interpret(f('0000',{thumb:.4}),f('1000'),n).command,'DETENER');});

test('neutral tolerates one intermediate finger but not a closed finger or a pinch',()=>{
 for(const pose of ['?111','1?11','11?1','111?'])assert.equal(rightGesture(f(pose)),'NEUTRO');
 for(const pose of ['??11','0111','1011','1101','1110'])assert.notEqual(rightGesture(f(pose)),'NEUTRO');
 assert.equal(rightGesture(f('0111',{pinch:.2})),'VELOCIDAD');
 assert.equal(rightGesture(f('100?')),null);
});
test('all four calibrated directions retain their catalog labels',()=>{
 const n={yaw:0,pitch:0};
 for(const [pose,command] of [[{yaw:-25},'IZQUIERDA'],[{yaw:25},'DERECHA'],[{pitch:-25},'AVANZAR'],[{pitch:25},'RETROCEDER']])assert.equal(leftGesture(f('1111',pose),n),command);
});
test('one ambiguous neutral finger does not override an opposing active gesture',()=>{
 const n={yaw:0,pitch:0};
 assert.equal(interpret(f('1111',{yaw:25}),f('1000'),n).command,'DETENER');
 assert.equal(interpret(f('1111'),f('111?'),n).command,'NEUTRO');
});
