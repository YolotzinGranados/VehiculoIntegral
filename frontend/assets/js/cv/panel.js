import {Camera} from './camera.js';
import {HandTracker} from './hand-tracker.js';
import {features,interpret,calibration,openPalm} from './gesture-engine.js';
import {CONFIG} from './config.js';
const $=id=>document.getElementById('cv-'+id);
const say=(id,value)=>{$(id).textContent=value;};
let stopPending=false, lastRequest=null, toggleLatch=null, reconnectPending=false;
const toggles=new Set(['LUCES','MUTE','VELOCIDAD']);
let bridge=null,armed=false,moving=false,pending=false,neutralSeen=false,candidate=null,since=0,controlEpoch=0,powerPending=false;
export const cvEngaged=()=>armed||moving||pending||powerPending||stopPending;
export function configureCv(value){bridge=value;}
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
  if(armed&&performance.now()-last>CONFIG.loss){void disarm('Interrupción de fotogramas');}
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
  processGesture(result.command,ts);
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
    running=true;starting=false;last=performance.now();say('state','Activa');say('message','Pulsa Calibrar para comenzar.');buttons();
  }catch(e){if(id===epoch)closeCvPanel('No se pudo iniciar: '+e.message);}
}
if($('video')){
  camera=new Camera($('video'));tracker=new HandTracker($('video'),$('canvas'));
  $('start').addEventListener('click',start);
  $('close').addEventListener('click',()=>closeCvPanel());
  $('calibrate').addEventListener('click',()=>{if(running){void disarm('Nueva calibración');neutral=null;samples=[];previous={};say('message','Muestra la palma izquierda abierta y quieta.');}});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)closeCvPanel();});
  window.addEventListener('pagehide',()=>closeCvPanel());
  $('refresh').onclick=()=>bridge?.refresh();
  $('reconnect').onclick=async()=>{if(!bridge||reconnectPending||cvEngaged())return;reconnectPending=true;try{await bridge.reconnect();}catch(e){say('diagnostic','WSS: '+e.message);}finally{reconnectPending=false;}};
  $('power').onclick=async()=>{if(!bridge||powerPending)return;powerPending=true;try{await bridge.power();say('control','Encendido aceptado; habilita gestos.');}catch(e){say('control',e.message);}finally{powerPending=false;}};
  $('arm').onclick=()=>{if(armed){void disarm('Desarmado por usuario');return;}if(!canArm())return;armed=true;controlEpoch++;neutralSeen=false;candidate=null;toggleLatch=null;say('control','Armado: muestra una palma abierta en neutral.');};
  $('stop').onclick=()=>void disarm('Parada solicitada',true);
  window.addEventListener('offline',()=>void disarm('Red desconectada'));
  setInterval(()=>{
    if(!bridge||document.getElementById('view-cv').hidden)return;
    const c=bridge.context(),label=s=>s==='online'?'Conectado':s==='checking'?'Verificando':s==='offline'?'Desconectado':'Sin verificar';
    say('links','API: '+label(c.api)+' · RDS: '+label(c.rds)+' · WSS: '+label(c.ws)+' · ESP8266: '+(c.esp?'Lista':'No lista')+' · Catálogo: '+c.catalog);
    $('power').textContent=c.power?'Vehículo encendido':'Encender vehículo';
    say('power-state',c.power?'Control encendido en esta sesión · '+(c.esp?'ESP8266 lista':'ESP8266 no lista'):'Control no habilitado en esta sesión');
    $('power-state').dataset.enabled=String(c.power);
    $('power').disabled=powerPending||c.power||c.busy||!c.esp||c.rds!=='online'||c.ws!=='online'||cvEngaged();
    $('reconnect').disabled=reconnectPending||cvEngaged()||c.ws==='online'||c.ws==='connecting'||c.ws==='reconnecting';
    say('ws-detail',c.wsDetail||'Sin incidencias reportadas');
    $('arm').disabled=!armed&&!canArm();$('arm').textContent=armed?'Deshabilitar gestos':'Habilitar gestos';
    if(!armed&&!moving&&!pending&&!stopPending && !$('arm').disabled && $('control').textContent==='Nueva calibración')say('control','Listo para habilitar');
    if(armed&&!c.ready)void disarm('Conexión o autorización perdida');
    if(running&&performance.now()-last>CONFIG.loss){previous={};if(samples!==null)samples=[];for(const id of ['left','right','gesture'])say(id,'Sin seguimiento');if(armed)void disarm('Sin fotogramas');}
  },100);
}

function canArm(){const c=bridge?.context();return running&&samples===null&&performance.now()-last<=CONFIG.loss&&c?.ready&&!c.busy&&!pending&&!moving&&!stopPending&&!powerPending&&!reconnectPending;}
async function disarm(reason,force=false){
  say('gate',reason);
  const mustStop=moving||pending||force;armed=false;neutralSeen=false;candidate=null;toggleLatch=null;controlEpoch++;say('control',reason);
  if(mustStop&&bridge&&!stopPending){moving=false;stopPending=true;try{const result=await bridge.stop();if(result?.comando==='DETENER')say('accepted','DETENER registrado · código '+result.codigo);else if(result?.alreadyStopped)say('accepted','DETENER ya registrado');else say('control','Parada solicitada; registro no confirmado.');}catch(e){say('control','PARADA NO CONFIRMADA: '+e.message);}finally{stopPending=false;}}
}
function processGesture(command,ts){
  if(!armed){if(command&&command!=='NEUTRO')say('gate','No enviado: habilita gestos y muestra neutral.');return;}
  if(!bridge.context().ready){void disarm('Control no disponible');return;}
  if(!command||command==='DETENER'){void disarm(command==='DETENER'?'Gesto DETENER':'Seguimiento perdido o ambiguo',command==='DETENER');return;}
  if(command==='NEUTRO'){
    if(toggleLatch&&!moving){if(pending)return;toggleLatch=null;candidate=null;neutralSeen=false;}
    if(moving||pending){void disarm('Neutral: parada y rearme requerido');return;}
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
    if(!response||response.ignored||response.duplicate||!Number.isInteger(response.clientes_notificados))throw Error('Sin confirmación de registro');
    say('accepted',response.comando+' · código '+response.codigo+' · clientes notificados: '+response.clientes_notificados);
    say('request',command+' · API aceptada / RDS registrado');
    say('gate','API confirmó el registro.');
    say('control','Orden aceptada; ejecución física no confirmada.');
    void bridge.history();
  }).catch(e=>{if(id===controlEpoch){say('request',command+' · error: '+e.message);void disarm('Error: '+e.message);}}).finally(()=>{pending=false;});
}
