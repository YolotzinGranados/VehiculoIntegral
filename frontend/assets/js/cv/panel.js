import {Camera} from './camera.js';
import {HandTracker} from './hand-tracker.js';
import {features,interpret,calibration,openPalm} from './gesture-engine.js';
import {CONFIG} from './config.js';
import {AutoArm,trackingLossAction} from './auto-arm.js';
const auto=new AutoArm(CONFIG.stability,CONFIG.loss);
let resumingAfterStop=false;
const $=id=>document.getElementById('cv-'+id);
const say=(id,value)=>{$(id).textContent=value;};
let stopPending=false, lastRequest=null, toggleLatch=null, reconnectPending=false, idleAmbiguousSince=null;
const toggles=new Set(['LUCES','MUTE','VELOCIDAD']);
let bridge=null,armed=false,moving=false,pending=false,neutralSeen=false,candidate=null,since=0,controlEpoch=0,powerPending=false;
export const cvEngaged=()=>armed||moving||pending||powerPending||stopPending;
export function configureCv(value){bridge=value;}
let lastHistoryPoll=0;
export function cvCommandState(payload){
  if(document.getElementById('view-cv').hidden)return;
  if(payload.source!=='cv'&&!payload.isStop)return;
  const name=payload.command?.nombre||'DETENER';
  if(payload.state==='sending'){say('request',name+' · enviando a FastAPI');return;}
  if(payload.state==='error'){say('request',name+' · error: '+(payload.error?.message||'Sin respuesta'));void bridge?.history();return;}
  if(payload.state==='accepted'||payload.state==='stopped'){
    const r=payload.response;
    if(!r||r.comando!==name)return;
    say('accepted',r.comando+' · código '+r.codigo+' · '+(r.fecha_hora||'Fecha no disponible'));
    say('request',name+' · registro confirmado por API · '+r.clientes_notificados+' cliente(s) WSS notificados');
    void bridge?.history();
  }
}
export function cvEvent(message){
 if(document.getElementById('view-cv').hidden||message.tipo!=='movimiento')return;
 if(Number(message.id_vehiculo)!==Number(bridge?.context().vehicleId))return;
 say('event',(message.comando||'Movimiento')+' · código '+(message.codigo??'—')+' · evento WSS recibido');
}
let camera,tracker,epoch=0,running=false,starting=false,neutral=null,samples=null,previous={},last=0;
function buttons(){ $('start').disabled=running||starting; $('close').disabled=!running&&!starting; $('calibrate').disabled=!running; $('swap').disabled=running||starting; }
export function closeCvPanel(reason='Calibración pendiente.'){
  if(!camera)return;
  if(!running&&!starting&&!cvEngaged())return;
  void disarm('Cámara cerrada');
  ++epoch; running=starting=false; tracker.stop(); camera.stop(); neutral=samples=null; previous={}; last=0;
  $('placeholder').hidden=false; say('state','Apagada'); say('message',reason);
  for(const id of ['left','right','gesture'])say(id,'—'); buttons();
}
function frame(hands,ts,aspect){
  if(!running)return;
  if(performance.now()-last>CONFIG.loss)handleTrackingLoss('Interrupción de fotogramas');
  last=performance.now();
  const l=features(hands.left?.points,aspect),r=features(hands.right?.points,aspect);
  if(samples!==null){
    if(openPalm(l)&&(!r||openPalm(r))){
      samples.push(l); say('message','Mantén las palmas abiertas: '+samples.length+'/'+CONFIG.neutralFrames);
      if(samples.length>=CONFIG.neutralFrames){neutral=calibration(samples);samples=neutral?null:[];say('message',neutral?'Calibración completada.':'Centro inestable; vuelve a intentarlo.');}
    }else{samples=[];say('message','Muestra la palma izquierda abierta y quieta.');}
  }
  const result=interpret(l,r,neutral,previous);previous=result;
  say('left',result.left??(l?'No clasificada':'Sin seguimiento'));
  say('right',result.right??(r?'No clasificada':'Sin seguimiento'));
  say('gesture',result.command??'Sin gesto válido');
  say('diagnostic',result.reason||'Gesto clasificado');
  if(result.command&&result.command!=='NEUTRO'){const c=bridge?.context().commands?.find(c=>c.nombre===result.command);say('mapping',c?'ID '+c.id_comando+' · código '+c.codigo:'Comando no disponible en el catálogo');}else say('mapping','—');
  // An acknowledged normal stop permits waiting with no hands visible.
  // Connection loss or an explicit stop still cancels any automatic rearm,
  // including while the stop request is in flight.
  if((auto.pending||resumingAfterStop)&&result.command==='DETENER')void disarm('Rearme cancelado: gesto DETENER');
  if(resumingAfterStop&&!bridge?.context().ready)void disarm('Rearme cancelado: conexión o autorización perdida');
  if(!armed&&auto.observe(result.command,ts,canArm()))arm(true);
  processGesture(result.command,ts,Boolean(l||r));
}
async function start(){
  if(running||starting||document.hidden||document.getElementById('view-cv').hidden)return;
  const id=++epoch;starting=true;buttons();say('state','Iniciando…');
  try{
    await camera.start(()=>{if(id===epoch)closeCvPanel('Cámara desconectada.');});
    if(id!==epoch)return;
    $('placeholder').hidden=true;say('message','Cargando modelo MediaPipe…');
    await tracker.start(frame,e=>{if(id===epoch)closeCvPanel('Error de reconocimiento: '+e.message);},$('swap').checked);
    if(id!==epoch)return;
    running=true;starting=false;last=performance.now();auto.request();say('state','Activa');say('message','Habilitación automática al detectar neutral. Calibra para controlar con la izquierda.');buttons();
  }catch(e){if(id===epoch)closeCvPanel('No se pudo iniciar: '+e.message);}
}
if($('video')){
  camera=new Camera($('video'));tracker=new HandTracker($('video'),$('canvas'));
  $('start').addEventListener('click',start);
  $('close').addEventListener('click',()=>closeCvPanel());
  $('calibrate').addEventListener('click',()=>{if(running){const resume=auto.pending||(armed&&!moving&&!pending&&!stopPending);void disarm('Nueva calibración');if(resume)auto.request();neutral=null;samples=[];previous={};say('message','Muestra la palma izquierda abierta y quieta.');}});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)closeCvPanel();});
  window.addEventListener('pagehide',()=>closeCvPanel());
  $('refresh').onclick=()=>bridge?.refresh();
  $('reconnect').onclick=async()=>{if(!bridge||reconnectPending||cvEngaged())return;reconnectPending=true;try{await bridge.reconnect();}catch(e){say('diagnostic','WSS: '+e.message);}finally{reconnectPending=false;}};
  $('power').onclick=async()=>{if(!bridge||powerPending)return;powerPending=true;try{await bridge.power();say('control','Encendido aceptado; muestra neutral.');}catch(e){say('control',e.message);}finally{powerPending=false;}};
  $('arm').onclick=()=>{if(armed||auto.pending){void disarm('Desarmado por usuario');return;}if(!canArm())return;arm(false);};
  $('stop').onclick=()=>void disarm('Parada solicitada',true);
  window.addEventListener('offline',()=>void disarm('Red desconectada'));
  setInterval(()=>{
    if(!bridge||document.getElementById('view-cv').hidden)return;
    const c=bridge.context();
    if(performance.now()-lastHistoryPoll>=5000){lastHistoryPoll=performance.now();void bridge.history();}
    const label=s=>s==='online'?'Conectado':s==='checking'?'Verificando':s==='offline'?'Desconectado':'Sin verificar';
    say('links','API: '+label(c.api)+' · RDS: '+label(c.rds)+' · WSS: '+label(c.ws)+' · ESP8266: '+(c.esp?'Lista':'No lista')+' · Catálogo: '+c.catalog);
    $('power').textContent=c.power?'Vehículo encendido':'Encender vehículo';
    say('power-state',c.power?'Control encendido en esta sesión · '+(c.esp?'ESP8266 lista':'ESP8266 no lista'):'Control no habilitado en esta sesión');
    $('power-state').dataset.enabled=String(c.power);
    $('power').disabled=powerPending||c.power||c.busy||!c.esp||c.rds!=='online'||c.ws!=='online'||cvEngaged();
    $('reconnect').disabled=reconnectPending||cvEngaged()||c.ws==='online'||c.ws==='connecting'||c.ws==='reconnecting';
    say('ws-detail',c.wsDetail||'Sin incidencias reportadas');
    $('arm').disabled=!armed&&!auto.pending&&!canArm();$('arm').textContent=armed?'Deshabilitar gestos':auto.pending?'Cancelar habilitación automática':'Habilitar gestos';
    if(!armed)say('arm-reason',auto.pending&&canArm()?'Automático: muestra una palma abierta en neutral.':armReason(c));else say('arm-reason','Gestos habilitados; no se repiten automáticamente.');
    if(!armed&&!moving&&!pending&&!stopPending && !$('arm').disabled && $('control').textContent==='Nueva calibración')say('control','Listo para habilitar');
    if((armed||resumingAfterStop)&&!c.ready)void disarm('Conexión o autorización perdida');
    if(running&&performance.now()-last>CONFIG.loss){handleTrackingLoss('Sin fotogramas');previous={};if(samples!==null)samples=[];for(const id of ['left','right','gesture'])say(id,'Sin seguimiento');}
  },100);
}

function armReason(c=bridge?.context()){
  if(!c)return 'Inicializando sesión.';
  if(!c.authorized)return 'Inicia sesión de nuevo.';
  if(c.ws!=='online')return 'WebSocket no conectado; usa Reconectar WebSocket.';
  if(!c.esp)return 'ESP8266 no ha confirmado el vehículo seleccionado.';
  if(c.api!=='online'||c.rds!=='online')return 'Verifica API y RDS.';
  if(!c.power)return 'Enciende el vehículo.';
  if(!c.ready)return 'Control ocupado, vehículo no disponible o falta DETENER.';
  if(!running)return 'Activa la cámara.';
  if(samples!==null)return 'Completa la calibración izquierda.';
  if(performance.now()-last>CONFIG.loss)return 'Esperando fotogramas de cámara.';
  if(c.busy||pending||moving||stopPending||powerPending||reconnectPending)return 'Esperando que termine la orden anterior.';
  return 'Listo para habilitar gestos.';
}
function canArm(){return !document.hidden&&!document.getElementById('view-cv').hidden&&armReason()==='Listo para habilitar gestos.';}
function arm(fromNeutral){
  auto.cancel();resumingAfterStop=false;armed=true;controlEpoch++;neutralSeen=fromNeutral;candidate=fromNeutral?'NEUTRO':null;since=performance.now();toggleLatch=null;idleAmbiguousSince=null;
  say('control',fromNeutral?'Gestos habilitados automáticamente':'Armado: muestra una palma abierta en neutral.');
  say('gate',fromNeutral?'Neutral confirmado; listo para una orden.':'Esperando posición neutral.');
}
function handleTrackingLoss(reason){
  auto.resetNeutral();
  const action=trackingLossAction({armed,moving,pending});
  if(action==='safety-stop'){void disarm(reason);return;}
  if(action==='wait-neutral'){
    void disarm('En reposo: esperando una nueva posición neutral.');
    resumingAfterStop=true;auto.request();
  }
  // If a normal STOP is pending, wait for its result before rearming.
  // No hands or dropped frames reset neutral but cannot enable motion.
}
async function disarm(reason,force=false,resumeAfterStop=false){
  auto.cancel();resumingAfterStop=false;
  say('gate',reason);
  const mustStop=moving||pending||force;armed=false;neutralSeen=false;candidate=null;toggleLatch=null;idleAmbiguousSince=null;controlEpoch++;say('control',reason);
  if(mustStop&&bridge&&!stopPending){const generation=controlEpoch;moving=false;stopPending=true;resumingAfterStop=resumeAfterStop;try{const result=await bridge.stop();if(result?.comando==='DETENER'){say('accepted','DETENER registrado · código '+result.codigo);if(resumeAfterStop&&generation===controlEpoch&&running&&bridge.context().ready&&!document.hidden&&!document.getElementById('view-cv').hidden){resumingAfterStop=true;auto.request();say('control','Parada registrada; vuelve a neutral para habilitar automáticamente.');}else if(generation===controlEpoch){resumingAfterStop=false;}}else if(result?.alreadyStopped)say('accepted','DETENER ya registrado');else say('control','Parada solicitada; registro no confirmado.');}catch(e){say('control','PARADA NO CONFIRMADA: '+e.message);}finally{stopPending=false;if(!auto.pending&&generation===controlEpoch)resumingAfterStop=false;}}
}
function processGesture(command,ts,handVisible){
  if(!armed)return;
  if(!bridge.context().ready){void disarm('Control no disponible');return;}
  if(command==='DETENER'){void disarm('Gesto DETENER',true);return;}
  if(!command){
    // Nunca tolerar ambigüedad durante una orden activa. En reposo, permitir
    // la transición natural de dedos sin enviar nada ni desarmar al instante.
    if(moving||pending){void disarm('Seguimiento perdido o ambiguo');return;}
    if(!handVisible){handleTrackingLoss('Seguimiento perdido');return;}
    candidate=null;
    if(toggleLatch)neutralSeen=false;
    if(idleAmbiguousSince===null)idleAmbiguousSince=ts;
    if(ts-idleAmbiguousSince>700)neutralSeen=false;
    say('gate',neutralSeen?'Transición de gesto; sin enviar.':'Muestra neutral para iniciar una orden.');
    return;
  }
  if(idleAmbiguousSince!==null&&ts-idleAmbiguousSince>700)neutralSeen=false;
  idleAmbiguousSince=null;
  if(command==='NEUTRO'){
    if(toggleLatch&&!moving){if(pending)return;toggleLatch=null;candidate=null;neutralSeen=false;}
    if(moving||pending){void disarm('Neutral: solicitando parada',false,true);return;}
    if(candidate!=='NEUTRO'){candidate='NEUTRO';since=ts;}
    if(ts-since>=CONFIG.stability){neutralSeen=true;say('control','Armado · esperando gesto');say('gate','Neutral confirmado; listo para una orden.');}
    return;
  }
  if(toggleLatch){if(command!==toggleLatch&&!pending)void disarm('Vuelve a neutral antes de otro comando');return;}
  if(moving||pending){if(candidate!==command)void disarm('Cambio de gesto: parada y rearme requerido');return;}
  if(!neutralSeen){say('gate','No enviado: vuelve a neutral.');return;}
  if(candidate!==command){candidate=command;since=ts;return;}
  if(ts-since<CONFIG.stability){say('gate','Mantén el gesto estable.');return;}
  if(bridge.context().busy){say('gate','Despachador ocupado.');return;}
  say('gate','Enviando al despachador compartido.');
  const id=controlEpoch;pending=true;moving=!toggles.has(command);if(!moving)toggleLatch=command;neutralSeen=false;say('control','Enviando '+command);say('request',command+' · solicitud pendiente');lastRequest=command;
  bridge.send(command).then(response=>{
    if(id!==controlEpoch)return;
    if(!response||response.comando!==command||response.ignored||response.duplicate||!Number.isInteger(response.clientes_notificados))throw Error('Sin confirmación de registro');
    if(response.clientes_notificados===0)throw Error('RDS aceptó el movimiento, pero ningún cliente WSS fue notificado');
    say('accepted',response.comando+' · código '+response.codigo+' · clientes notificados: '+response.clientes_notificados);
    say('request',command+' · API aceptada / RDS registrado');
    say('gate','API confirmó el registro.');
    say('control','Orden aceptada; ejecución física no confirmada.');
    void bridge.history();
  }).catch(e=>{if(id===controlEpoch){say('request',command+' · error: '+e.message);void bridge.history();void disarm('Error: '+e.message);}}).finally(()=>{pending=false;});
}
