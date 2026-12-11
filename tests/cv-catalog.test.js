import test from 'node:test';
import assert from 'node:assert/strict';
import {rightGesture,interpret} from '../frontend/assets/js/cv/gesture-engine.js';
import {ALIASES} from '../frontend/assets/js/cv/config.js';
const pose=fingers=>({fingers,pinch:.8,thumb:1.1,yaw:0,pitch:0});
test('CV uses current catalog names',()=>{for(const [pattern,name] of Object.entries({'1000':'SUBIR_PALA','1100':'BAJAR_PALA','0100':'PALA_IZQUIERDA','0010':'PALA_DERECHA','0001':'LUCES','0011':'MUTE','1010':'VELOCIDAD'})){assert.equal(rightGesture(pose(pattern)),name);assert.deepEqual(ALIASES[name],[name]);}});
test('neutral, pinch and stop are distinct',()=>{assert.equal(rightGesture(pose('1111')),'NEUTRO');assert.equal(rightGesture({...pose('1000'),pinch:.1}),null);assert.equal(interpret(null,{...pose('0000'),thumb:.3},null).command,'DETENER');});
