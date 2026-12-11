import test from 'node:test';
import assert from 'node:assert/strict';
import {rightGesture,interpret} from '../frontend/assets/js/cv/gesture-engine.js';
import {ALIASES} from '../frontend/assets/js/cv/config.js';
const pose=(fingers,extra={})=>({fingers,pinch:.8,thumb:1.1,thumbX:0,thumbY:0,yaw:0,pitch:0,...extra});
test('CV uses current catalog names',()=>{
 const cases=[
 [pose('1000'),'SUBIR_PALA'],[pose('1100'),'BAJAR_PALA'],
 [pose('0000',{thumb:1.3,thumbX:-.8}),'PALA_IZQUIERDA'],
 [pose('0000',{thumb:1.3,thumbX:.8}),'PALA_DERECHA'],
 [pose('0001'),'LUCES'],[pose('0011'),'MUTE'],
 [pose('0111',{pinch:.2}),'VELOCIDAD']];
 for(const [gesture,name] of cases){assert.equal(rightGesture(gesture),name);assert.deepEqual(ALIASES[name],[name]);}
 for(const old of ['0100','0010','1010'])assert.equal(rightGesture(pose(old)),null);
});
test('neutral, pinch and stop are distinct',()=>{assert.equal(rightGesture(pose('1111')),'NEUTRO');assert.equal(rightGesture(pose('1000',{pinch:.1})),null);assert.equal(interpret(null,pose('0000',{thumb:.3}),null).command,'DETENER');});
