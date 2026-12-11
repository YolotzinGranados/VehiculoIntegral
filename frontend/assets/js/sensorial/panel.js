import {config,resolveCommand,labels} from './config.js';
import {modeIntent} from './mode.js';
import {SensorManager,fresh,sampleIsFresh} from './sensor-manager.js';
import {orientationStep,relative} from './orientation-engine.js';
import {shakeStep} from './shake-engine.js';
import {CommandController} from './command-controller.js';
const el=id=>document.getElementById('sen-'+id);
const set=(id,value)=>{if(el(id).textContent!==value)el(id).textContent=value};
const sensors=new SensorManager(), now=()=>performance.now();
let bridge,controller,neutral,orientation,shake={},lastPose,lastMotion,started=false,sim=false,shakeAt,manual,pointer=null;
const visible=()=>!document.getElementById('view-sensorial').hidden;
const ctx=()=>bridge.context();
const lookup=intent=>resolveCommand(ctx().catalog,intent);
let catalogKey='',lastPulse=null,mode='orugas',powerPending=false;
function blockers(c,valid){return [!c.authorized&&'sesión',!c.vehicleActive&&'vehículo activo',c.switching&&'cambio de vehículo',!c.api&&'API',!c.rds&&'RDS',!c.ws&&'WSS',!c.esp&&'ESP8266',!c.power&&'encendido',!lookup('STOP')&&'DETENER',!started&&'sensores',!valid&&'lecturas vigentes',!neutral&&'calibración',sim&&'salir del simulador',c.demo&&'DEMO activa',c.manualBusy&&'control manual ocupado'].filter(Boolean);}
function selectMode(next){if(!['orugas','pala'].includes(next)||next===mode)return;const wasRemote=controller.remote;controller.stop('Cambio de modo',wasRemote);controller.held=false;pointer=null;controller.remote=false;el('remote').checked=false;mode=next;shake={};lastPulse=null;manual=undefined;orientation=lastPose=undefined;neutral=undefined;set('calibration','Cambio de modo · calibra en neutral');set('operation','DETENER · Cambio de modo; vuelve a calibrar');for(const b of el('mode').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.mode===mode));set('mode-hint',mode==='pala'?'Atrás: subir · enfrente: bajar · izquierda: pala derecha · derecha: pala izquierda':'Atrás: avanzar · enfrente: retroceder · izquierda: derecha · derecha: izquierda');}

function renderCatalog(catalog){const key=JSON.stringify(catalog);if(key===catalogKey)return;catalogKey=key;el('catalog').replaceChildren(...Object.entries(labels).map(([intent,label])=>{const item=document.createElement('li'),command=resolveCommand(catalog,intent);item.textContent=label+' · '+(command?command.nombre+' / '+command.codigo:'No disponible o ambiguo');item.dataset.available=String(Boolean(command));return item;}));}
function reset(){controller.release();neutral=orientation=lastPose=lastMotion=manual=undefined;shake={};lastPulse=null;set('calibration','Sin calibrar');}
function release(){const held=controller.held||pointer!==null;pointer=null;controller.release();if(held){set('operation','DETENER · Habilitación liberada');}}
export function sensorialEngaged(){return Boolean(powerPending||controller?.armed||controller?.active||controller?.pending||controller?.stopping)}
export function closeSensorial(){if(!controller)return;release();controller.remote=false;el('remote').checked=false;sensors.stop();started=sim=false;el('sim').checked=false;reset();set('status','Sensores apagados');}
export function sensorialEvent(m){if(visible()&&m.tipo==='movimiento')set('event',String(m.comando||'Movimiento')+' · '+String(m.codigo??''));}
function samples(t){if(!sim)return [sensors.orientation,sensors.motion];const d=shakeAt?t-shakeAt.t:Infinity,side=shakeAt?.sign===0,x=side?(d<75?9:d>=150&&d<225?-9:d>=300&&d<375?9:0):0,z=side?0:d<75?7*shakeAt.sign:d>=150&&d<220?-7*shakeAt.sign:0;return [{alpha:+el('alpha').value,beta:+el('beta').value,gamma:+el('gamma').value,screen:0,time:t},{x,y:0,z,vertical:z,time:t}];}
function loop(){if(!visible())return;const c=ctx(),t=now(),[pose,motion]=samples(t),valid=fresh(pose,motion,t,config.stale),poseValid=sampleIsFresh(pose,t,config.stale),motionValid=sampleIsFresh(motion,t,config.stale);
renderCatalog(c.catalog);
for(const [i,node] of [...el('links').querySelectorAll('[data-service]')].entries()){const online=Boolean([c.api,c.rds,c.ws,c.esp][i]);node.dataset.state=online?'online':'offline';const label=node.querySelector('small'),value=online?'Conectado':'No disponible';if(label.textContent!==value)label.textContent=value;}
el('power').disabled=powerPending||c.power||!c.powerReady||c.busy||sensorialEngaged()||sim;el('power').textContent=powerPending?'Encendiendo…':c.power?'Encendido aceptado':'Encender vehículo';
const missing=blockers(c,valid);set('physical-status',missing.length?'Pendiente: '+missing.join(' · '):'Listo para habilitar envío físico');el('remote').disabled=!controller.remote&&(missing.length>0||c.busy||sensorialEngaged());el('reconnect').disabled=c.busy||sensorialEngaged()||c.demo||c.manualBusy||c.switching;
if(controller.remote&&!c.ready){controller.stop('Conexión o control perdido');controller.remote=false;el('remote').checked=false;}
for(const node of el('readings').querySelectorAll('[data-reading]')){const k=node.dataset.reading,angular=['alpha','beta','gamma'].includes(k),value=(angular?pose:motion)?.[k],label=(angular?poseValid:motionValid)&&Number.isFinite(value)?value.toFixed(1)+(angular?'°':' m/s²'):'—';if(node.textContent!==label)node.textContent=label;}document.querySelector('.sensor-phone').style.transform='rotate('+(poseValid?Math.max(-30,Math.min(30,pose.gamma)):0)+'deg)';
if(started||sim)set('status',sim?'Simulación local':valid?'Sensores activos':poseValid?'Orientación activa · falta aceleración':motionValid?'Aceleración activa · falta orientación':'Esperando datos válidos');
const rotated=Boolean(neutral&&poseValid&&pose.screen!==neutral.screen);
if(!valid){controller.stop('Datos de sensores incompletos');shake={};lastMotion=undefined;}
if(rotated){controller.stop('Pantalla girada');neutral=orientation=lastPose=undefined;set('calibration','Pantalla girada · vuelve a calibrar');}
if(!poseValid){orientation=lastPose=undefined;set('gesture','Sin orientación');set('relative','—');}
else if(neutral){
  const delta=relative(pose,neutral);set('relative',Object.entries(delta).map(([k,v])=>k+' '+v.toFixed(1)+'°').join(' · '));
  if(lastPose!==pose.time){orientation=orientationStep(orientation,pose,neutral,pose.time,{...config,tiltOnly:true});lastPose=pose.time;}
  let pulseIntent;
  if(valid&&lastMotion!==motion.time){const prior=shake.phase;shake=shakeStep(shake,motion,motion.time,{...config,lightsOnly:true});lastMotion=motion.time;pulseIntent=shake.intent;if(pulseIntent==='LUZ'&&lookup('APAGAR_LUCES'))pulseIntent='APAGAR_LUCES';if(controller.active&&!controller.active.until&&!prior&&shake.phase)controller.stop('Sacudida durante desplazamiento');}
  const pulseNeutral=orientation.neutral && Math.abs(delta.beta)<config.tracks && Math.abs(delta.gamma)<config.tracks;
  if(pulseIntent&&pulseNeutral)lastPulse={intent:pulseIntent,until:t+1800};
  set('diagnostic', 'α relativo '+delta.alpha.toFixed(1)+'° · vertical '+(motionValid?motion.vertical.toFixed(2):'—')+' · '+(shake.phase||'reposo')+' · '+(motionValid?(motion.estimated?'gravedad estimada':'aceleración directa'):'sin aceleración'));
  if(pulseIntent&&!pulseNeutral)controller.stop('Sacudida fuera de neutral');
  const intent=manual||(pulseNeutral?pulseIntent:null)||(!shake.phase&&!pulseIntent?modeIntent(orientation.intent,mode):null);
  const shown=intent||(orientation.neutral&&lastPulse?.until>t?lastPulse.intent:null);
  set('gesture',shown?(labels[shown]||shown):orientation.conflict?'Conflicto de ejes':orientation.neutral?'Neutral':orientation.candidate?'Estabilizando · '+labels[modeIntent(orientation.candidate,mode)]:'Inclinación en transición');
  if(valid&&(controller.active?.until||!shake.phase||orientation.conflict))controller.tick(intent,{pulse:Boolean(manual||pulseIntent),neutral:!manual&&!pulseIntent&&orientation.neutral,conflict:orientation.conflict});
  manual=undefined;
}else{set('relative','—');set('diagnostic','Calibra para ver las fases');set('gesture','Calibración pendiente');}
set('arm',(controller.remote?'FÍSICO':'LOCAL')+' / '+(controller.armed?'HABILITADO':'DESARMADO'));for(const b of el('mechanisms').querySelectorAll('button'))b.disabled=!controller.armed||!orientation?.neutral||Boolean(controller.active)||controller.remote&&!lookup(b.dataset.intent);
}
export function configureSensorial(api){bridge=api;controller=new CommandController({now,lookup,pulse:config.pulse,canMove:()=>ctx().ready&&started&&!sim&&!document.hidden,canStop:()=>ctx().stopReady,send:async(c,stop)=>{const result=await (stop?bridge.stop():bridge.send(c));if(stop&&result?.alreadyStopped)return result;if(!result||result.ignored||result.duplicate||!Number.isInteger(result.clientes_notificados))throw Error('Orden no confirmada por API / RDS');return result;},report(type,d){if(type==='request')set('result','Enviando '+d.nombre);if(type==='request')set('requested',d.nombre+' · código '+d.codigo);if(type==='accepted')set('result',d?.alreadyStopped?'DETENER ya registrado':d?.comando?'Registrado: '+d.comando+' · clientes notificados: '+(d.clientes_notificados??'—'):'Respuesta recibida; verifica WSS');if(type==='error')set('result','Error: '+d);if(type==='gesture')set('operation','Movimiento activo · '+(labels[d]||d));if(type==='stop')set('operation','DETENER · '+d);}});
el('start').onclick=async()=>{closeSensorial();try{started=await sensors.start();if(visible()&&started)set('status','Esperando muestras');else sensors.stop();}catch(e){set('status',e.message);}};
el('off').onclick=closeSensorial;
el('sim').onchange=()=>{const on=el('sim').checked;closeSensorial();sim=el('sim').checked=on;};
el('mode').onclick=e=>{const b=e.target.closest('[data-mode]');if(b)selectMode(b.dataset.mode);};
for(const [id,sign] of [['shake',0]])el(id).onclick=()=>{if(sim)shakeAt={t:now(),sign}};
el('calibrate').onclick=()=>{const t=now(),[p,m]=samples(t);if(!fresh(p,m,t,config.stale)||Math.abs(p.beta)>35||Math.abs(p.gamma)>35||Math.abs(m.vertical)>1.5){set('calibration','Mantén el teléfono quieto, cerca de horizontal, con datos válidos');return;}reset();neutral=p;orientation=orientationStep(null,p,p,p.time,{...config,tiltOnly:true});set('calibration','Neutral calibrado');};
el('remote').onchange=()=>{release();const requested=el('remote').checked;controller.remote=el('remote').checked=requested&&controller.canMove()&&!sim&&Boolean(lookup('STOP'));if(requested&&!controller.remote)set('result','Envío no habilitado: '+el('physical-status').textContent);};
el('power').onclick=async()=>{try{const operation=bridge.power();powerPending=true;await operation;set('result','ENCENDIDO aceptado por API; sin confirmación física');}catch(e){set('result',e.message)}finally{powerPending=false;}};
el('refresh').onclick=()=>bridge.refresh();el('history-refresh').onclick=()=>bridge.history();el('reconnect').onclick=()=>{try{bridge.reconnect()}catch(e){set('result',e.message)}};
const press=()=>{const t=now(),[p,m]=samples(t);if(controller.press(Boolean(neutral&&orientation?.neutral&&!shake.phase&&p?.screen===neutral.screen&&fresh(p,m,t,config.stale)&&(!controller.remote||!ctx().busy))))set('operation','Habilitado · esperando gesto');else set('operation','Desarmado · requiere neutral y ambos sensores vigentes');};
const hold=el('hold');hold.onpointerdown=e=>{if((e.pointerType==='mouse'&&e.button!==0)||pointer!==null)return;e.preventDefault();pointer=e.pointerId;try{hold.setPointerCapture(pointer)}catch{}press()};for(const k of ['pointerup','pointercancel','lostpointercapture'])hold.addEventListener(k,e=>{if(e.pointerId===pointer)release()});
hold.onkeydown=e=>{if([' ','Enter'].includes(e.key)){e.preventDefault();if(!e.repeat)press();}};window.addEventListener('keyup',e=>{if([' ','Enter'].includes(e.key)&&pointer===null)release()});hold.onblur=()=>{if(pointer===null)release()};
el('stop').onclick=()=>{release();set('operation','DETENER · Parada manual');if(controller.remote&&!sim&&ctx().stopReady)bridge.stop().catch(e=>set('result',e.message));};
el('mechanisms').onclick=e=>{if(controller.armed&&orientation?.neutral&&!controller.active&&!shake.phase)manual=e.target.closest('[data-intent]')?.dataset.intent};
for(const event of ['blur','offline','pagehide'])window.addEventListener(event,()=>{if(visible())closeSensorial()});document.addEventListener('visibilitychange',()=>{if(document.hidden&&visible())closeSensorial()});setInterval(loop,25);
}