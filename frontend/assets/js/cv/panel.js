import {Camera} from './camera.js';
import {HandTracker} from './hand-tracker.js';
import {features,interpret,calibration,openPalm,diagnostics} from './gesture-engine.js';
import {CONFIG,resolveCvCommand} from './config.js?v=11';
import {AutoArm,trackingLossAction,canResumeAfterStop} from './auto-arm.js';
const auto=new AutoArm(CONFIG.stability,CONFIG.loss);
let resumingAfterStop=false, enabled=false;
const $=id=>document.getElementById('cv-'+id);
const say=(id,value)=>{const el=$(id),text=String(value);if(el&&el.textContent!==text)el.textContent=text;};
let stopPending=false, lastRequest=null, toggleLatch=null, reconnectPending=false, idleAmbiguousSince=null;
const toggles=new Set(['LUCES','MUTE','VELOCIDAD']);
let bridge=null,armed=false,moving=false,pending=false,neutralSeen=false,candidate=null,since=0,controlEpoch=0,powerPending=false;
export const cvEngaged=()=>armed||moving||pending||powerPending||stopPending;
export function configureCv(value){bridge=value;}
let lastGateLog='';
function trace(stage,data){console.info('[LAB CV] '+stage,data);}
function delivery(r){return r?.evento_enviado_dispositivo===true?'ESP8266: envío WSS aceptado':r?.evento_enviado_dispositivo===false?'ESP8266: no enviado':'ESP8266: entrega no verificable (API anterior)';}
function gate(text){say('gate',text);if(text!==lastGateLog){lastGateLog=text;trace('compuerta',text);}}
export function cvCommandState(payload){
  if(document.getElementById('view-cv').hidden)return;
  if(payload.source!=='cv'&&!payload.isStop)return;
  const name=payload.command?.nombre||'DETENER';
  if(payload.state==='sending'){const c=payload.command;trace('POST /movimientos',{id_vehiculo:bridge?.context().vehicleId,id_comando:c?.id_comando,codigo:c?.codigo,comando:name,origen:'LAB_CV'});say('request',name+' · enviando a FastAPI');return;}
  if(payload.state==='error'){const e=payload.error;console.error('[LAB CV] POST rechazado',{comando:name,status:e?.status,code:e?.code,mensaje:e?.message});say('request',name+' · error: '+(e?.message||'Sin respuesta'));void bridge?.history();return;}
  if(payload.state==='accepted'||payload.state==='stopped'){
    const r=payload.response;
    if(!r||r.comando!==name)return;
    say('accepted',r.comando+' · código '+r.codigo+' · '+(r.fecha_hora||'Fecha no disponible'));
    trace('respuesta FastAPI',{comando:r.comando,codigo:r.codigo,id_comando:r.id_comando,origen:r.origen,estado_persistido:r.estado_persistido,evento_enviado_dispositivo:r.evento_enviado_dispositivo,confirmacion_fisica:r.confirmacion_fisica,clientes_notificados:r.clientes_notificados});
    say('request',name+' · RDS registrado · '+delivery(r));
    void bridge?.history();
  }
}
export function cvEvent(message){
 if(document.getElementById('view-cv').hidden||message.tipo!=='movimiento')return;
 if(Number(message.id_vehiculo)!==Number(bridge?.context().vehicleId))return;
 trace('WSS movimiento',{comando:message.comando,codigo:message.codigo,id_comando:message.id_comando,origen:message.origen,event_id:message.event_id,evento_enviado_dispositivo:message.evento_enviado_dispositivo});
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
  if($('details')?.open){say('left-detail',diagnostics(l,neutral));say('right-detail',diagnostics(r));}
  if(result.command&&result.command!=='NEUTRO'){const c=resolveCvCommand(bridge?.context().commands,result.command);say('mapping',c?'ID '+c.id_comando+' · código '+c.codigo:'Comando no disponible en el catálogo');}else say('mapping','—');
  // A held STOP gesture or absent hands cannot rearm: AutoArm requires fresh neutral.
  // A lost control session still cancels automatic rearm.
  if(resumingAfterStop&&!bridge?.context().ready)void disarm('Control deshabilitado: conexión o autorización perdida');
  if(enabled&&!armed&&auto.observe(result.command,ts,canArm()))arm(true);
  if(enabled&&!armed&&auto.pending&&!stopPending){gate(result.command==='NEUTRO'?'Confirmando neutral estable…':'Muestra una palma abierta antes del siguiente comando.');}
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
    running=true;starting=false;last=performance.now();enabled=true;auto.request();say('state','Activa');say('message','Habilitación automática al detectar neutral. Calibra para controlar con la izquierda.');buttons();
  }catch(e){if(id===epoch)closeCvPanel('No se pudo iniciar: '+e.message);}
}
if($('video')){
  camera=new Camera($('video'));tracker=new HandTracker($('video'),$('canvas'));
  $('start').addEventListener('click',start);
  $('close').addEventListener('click',()=>closeCvPanel());
  $('calibrate').addEventListener('click',()=>{if(running){const resume=enabled&&!moving&&!pending&&!stopPending;void disarm('Nueva calibración',false,resume);neutral=null;samples=[];previous={};say('message','Muestra la palma izquierda abierta y quieta.');}});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)closeCvPanel();});
  window.addEventListener('pagehide',()=>closeCvPanel());
  $('refresh').onclick=()=>bridge?.refresh();
  $('reconnect').onclick=async()=>{if(!bridge||reconnectPending||cvEngaged())return;reconnectPending=true;try{await bridge.reconnect();}catch(e){say('diagnostic','WSS: '+e.message);}finally{reconnectPending=false;}};
  $('power').onclick=async()=>{if(!bridge||powerPending)return;powerPending=true;try{await bridge.power();say('control','Encendido aceptado; muestra neutral.');}catch(e){say('control',e.message);}finally{powerPending=false;}};
  $('arm').onclick=()=>{if(enabled){void disarm('Deshabilitado por usuario');return;}if(!canArm())return;enabled=true;arm(false);};
  $('stop').onclick=()=>void disarm('Parada solicitada',true);
  window.addEventListener('offline',()=>void disarm('Red desconectada'));
  setInterval(()=>{
    if(!bridge||document.getElementById('view-cv').hidden)return;
    const c=bridge.context();
    const label=s=>s==='online'?'Conectado':s==='checking'?'Verificando':s==='offline'?'Desconectado':'Sin verificar';
    say('links','API: '+label(c.api)+' · RDS: '+label(c.rds)+' · WSS: '+label(c.ws)+' · ESP8266: '+(c.esp?'Lista':'No lista')+' · Catálogo: '+c.catalog);
    $('power').textContent=c.power?'Vehículo encendido':'Encender vehículo';
    say('power-state',c.power?'Control encendido en esta sesión · '+(c.esp?'ESP8266 lista':'ESP8266 no lista'):'Control no habilitado en esta sesión');
    $('power-state').dataset.enabled=String(c.power);
    $('power').disabled=powerPending||c.power||c.busy||!c.esp||c.rds!=='online'||c.ws!=='online'||cvEngaged();
    $('reconnect').disabled=reconnectPending||cvEngaged()||c.ws==='online'||c.ws==='connecting'||c.ws==='reconnecting';
    say('ws-detail',c.wsDetail||'Sin incidencias reportadas');
    $('arm').disabled=!enabled&&!canArm();$('arm').textContent=enabled?'Deshabilitar gestos':'Habilitar gestos';
    if(enabled){say('arm-reason',stopPending?'Gestos habilitados · esperando confirmación de DETENER.':armed?'Gestos habilitados · vuelve a neutral entre órdenes.':canArm()?'Gestos habilitados · muestra una palma abierta en neutral.':armReason(c));}else say('arm-reason',armReason(c));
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
  if(c.api==='offline'||c.rds!=='online')return 'Verifica API y RDS.';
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
  auto.cancel();resumingAfterStop=false;enabled=true;armed=true;controlEpoch++;neutralSeen=fromNeutral;candidate=fromNeutral?'NEUTRO':null;since=performance.now();toggleLatch=null;idleAmbiguousSince=null;
  say('control',fromNeutral?'Gestos habilitados automáticamente':'Armado: muestra una palma abierta en neutral.');
  gate(fromNeutral?'Neutral confirmado; listo para una orden.':'Esperando posición neutral.');
}
function handleTrackingLoss(reason){
  auto.resetNeutral();
  const action=trackingLossAction({armed,moving,pending});
  if(action==='safety-stop'){void disarm(reason+' · solicitando DETENER',false,true);return;}
  if(action==='wait-neutral'){
    void disarm('En reposo: esperando una nueva posición neutral.',false,true);
  }
  // If a normal STOP is pending, wait for its result before rearming.
  // No hands or dropped frames reset neutral but cannot enable motion.
}
async function disarm(reason,force=false,resumeAfterStop=false){
  const hadMotion=moving||pending;
  const mustStop=hadMotion||force;
  const keepEnabled=enabled&&resumeAfterStop;
  auto.cancel();resumingAfterStop=false;enabled=keepEnabled;
  armed=false;neutralSeen=false;candidate=null;toggleLatch=null;idleAmbiguousSince=null;
  const generation=++controlEpoch;
  gate(reason);say('control',reason);
  if(!mustStop){
    if(keepEnabled&&!stopPending){resumingAfterStop=true;auto.request();}
    return;
  }
  if(!bridge||stopPending){enabled=false;return;}
  moving=false;stopPending=true;resumingAfterStop=keepEnabled;
  try{
    const result=await bridge.stop();
    const confirmed=result?.comando==='DETENER'&&result.evento_enviado_dispositivo!==false&&Number.isInteger(result.clientes_notificados)&&result.clientes_notificados>0;
    if(confirmed)say('accepted','DETENER registrado · código '+result.codigo+' · '+delivery(result));
    else if(result?.alreadyStopped&&!hadMotion)say('accepted','DETENER ya registrado');
    else say('control','PARADA NO CONFIRMADA; no se habilitarán movimientos.');
    if(generation!==controlEpoch)return;
    if(canResumeAfterStop({enabled,requested:keepEnabled,confirmed,alreadyStopped:result?.alreadyStopped,hadMotion,ready:running&&bridge.context().ready&&!document.hidden&&!document.getElementById('view-cv').hidden})){
      auto.request();say('control','Gestos habilitados · parada registrada; espera neutral.');
    }else{enabled=false;resumingAfterStop=false;}
  }catch(e){
    if(generation===controlEpoch){enabled=false;resumingAfterStop=false;}
    say('control','PARADA NO CONFIRMADA: '+e.message);
  }finally{
    stopPending=false;
    if(generation===controlEpoch&&!auto.pending)resumingAfterStop=false;
    void bridge.history();
  }
}
function processGesture(command,ts,handVisible){
  if(!armed)return;
  if(!bridge.context().ready){void disarm('Control no disponible');return;}
  if(command==='DETENER'){void disarm('Gesto DETENER',true,true);return;}
  if(!command){
    // Nunca tolerar ambigüedad durante una orden activa. En reposo, permitir
    // la transición natural de dedos sin enviar nada ni desarmar al instante.
    if(moving||pending){void disarm('Seguimiento perdido o ambiguo · solicitando DETENER',false,true);return;}
    if(!handVisible){handleTrackingLoss('Seguimiento perdido');return;}
    candidate=null;
    if(toggleLatch)neutralSeen=false;
    if(idleAmbiguousSince===null)idleAmbiguousSince=ts;
    if(ts-idleAmbiguousSince>CONFIG.idleTransitionMs)neutralSeen=false;
    gate(neutralSeen?'Transición de gesto; sin enviar.':'Muestra neutral para iniciar una orden.');
    return;
  }
  if(idleAmbiguousSince!==null&&ts-idleAmbiguousSince>CONFIG.idleTransitionMs)neutralSeen=false;
  idleAmbiguousSince=null;
  if(command==='NEUTRO'){
    if(toggleLatch&&!moving){if(pending)return;toggleLatch=null;candidate=null;neutralSeen=false;}
    if(moving||pending){void disarm('Neutral: solicitando parada',false,true);return;}
    if(candidate!=='NEUTRO'){candidate='NEUTRO';since=ts;}
    if(ts-since>=CONFIG.stability){neutralSeen=true;say('control','Armado · esperando gesto');gate('Neutral confirmado; listo para una orden.');}
    return;
  }
  if(toggleLatch){if(command!==toggleLatch&&!pending)void disarm('Vuelve a neutral antes de otro comando',false,true);return;}
  if(moving||pending){if(candidate!==command)void disarm('Cambio de gesto: solicitando DETENER',false,true);return;}
  if(!neutralSeen){gate('No enviado: vuelve a neutral.');return;}
  if(candidate!==command){candidate=command;since=ts;gate('Confirmando gesto '+command+'…');return;}
  if(ts-since<CONFIG.stability){gate('Mantén el gesto estable.');return;}
  if(bridge.context().busy){gate('Despachador ocupado.');return;}
  const resolved=resolveCvCommand(bridge.context().commands,command);
  if(!resolved){gate('Comando no disponible o ambiguo en RDS: '+command);return;}
  gate('Enviando al despachador compartido.');
  const id=controlEpoch;pending=true;moving=!toggles.has(command);if(!moving)toggleLatch=command;neutralSeen=false;say('control','Enviando '+command);say('request',command+' · solicitud pendiente');lastRequest=command;
  bridge.send(command).then(response=>{
    if(id!==controlEpoch)return;
    if(!response||Number(response.id_comando)!==Number(resolved.id_comando)||Number(response.codigo)!==Number(resolved.codigo)||response.ignored||response.duplicate||!Number.isInteger(response.clientes_notificados))throw Error('La respuesta no coincide con la orden solicitada');
    if(response.evento_enviado_dispositivo===false)throw Error('RDS registró la orden, pero no se envió al ESP8266');
    if(response.clientes_notificados===0)throw Error('RDS aceptó el movimiento, pero ningún cliente WSS fue notificado');
    say('accepted',response.comando+' · código '+response.codigo+' · clientes notificados: '+response.clientes_notificados);
    say('request',command+' · API aceptada / RDS registrado');
    gate('RDS registrado · '+delivery(response));
    say('control','Orden aceptada; ejecución física no confirmada.');
    void bridge.history();
  }).catch(e=>{if(id===controlEpoch){say('request',command+' · error: '+e.message);void bridge.history();void disarm('Error: '+e.message);}}).finally(()=>{pending=false;});
}
