import test from 'node:test';import assert from 'node:assert/strict';
import {stepTurret,isTurretCommand} from '../frontend/assets/js/twin/turret.js';
test('turret moves in opposite directions and limits dt',()=>{assert.ok(stepTurret(0,'TORRETA_IZQUIERDA',1)>0);assert.equal(stepTurret(0,'TORRETA_IZQUIERDA',1),stepTurret(0,'TORRETA_IZQUIERDA',.05));assert.equal(stepTurret(0,'TORRETA_DERECHA',1),-stepTurret(0,'TORRETA_IZQUIERDA',1));assert.throws(()=>stepTurret(0,'AVANZAR',.01));assert.equal(isTurretCommand('DETENER'),false);});
