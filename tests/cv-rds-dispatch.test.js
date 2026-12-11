import test from 'node:test';
import assert from 'node:assert/strict';
import {CommandApi} from '../frontend/assets/js/api/command-api.js';
import {CommandDispatcher} from '../frontend/assets/js/domain/command-dispatcher.js';
import {normalizeHistory} from '../frontend/assets/js/domain/monitor-data.js';
test('CV sends catalog ID through the same movement endpoint and prioritizes STOP',async()=>{
 const calls=[], events=[], rows=[];
 const http={post:async(path,body)=>{
   calls.push({path,body});
   const comando=body.id_comando===6?'SUBIR_PALA':'DETENER',codigo=body.id_comando===6?5:0;
   const fecha_hora='2026-12-11T12:00:00Z';
   rows.push({id_historial:rows.length+1,id_vehiculo:1,comando,codigo,fecha_hora,origen:body.origen});
   return {id_vehiculo:1,id_comando:body.id_comando,comando,codigo,fecha_hora,clientes_notificados:2};
 }};
 const d=new CommandDispatcher({commandApi:new CommandApi(http,1),hasAccess:()=>true,onState:x=>events.push(x)});
 d.setStopCommand({id_comando:1,nombre:'DETENER',codigo:0});
 const movement=d.send({id_comando:6,nombre:'SUBIR_PALA',codigo:5},{source:'cv'});
 const stop=d.stop();await Promise.all([movement,stop]);
 assert.deepEqual(calls,[{path:'/vehiculos/1/movimientos',body:{id_comando:6,origen:'WEB'}},{path:'/vehiculos/1/movimientos',body:{id_comando:1,origen:'WEB'}}]);
 assert.equal(events.find(e=>e.state==='accepted').source,'cv');
 assert.equal(events.find(e=>e.state==='stopped').response.comando,'DETENER');
 assert.deepEqual(normalizeHistory({id_vehiculo:1,movimientos:rows},1).map(r=>r.comando),['DETENER','SUBIR_PALA']);
});
test('CV cannot send when shared control is locked',async()=>{
 let count=0;const d=new CommandDispatcher({commandApi:{executeMovement:async()=>{count++}},hasAccess:()=>false});
 await assert.rejects(d.send({id_comando:6,nombre:'SUBIR_PALA'},{source:'cv'}),{code:'CONTROL_LOCKED'});
 assert.equal(count,0);
});
