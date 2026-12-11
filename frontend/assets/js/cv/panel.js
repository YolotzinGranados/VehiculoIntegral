import {Camera} from './camera.js';
import {HandTracker} from './hand-tracker.js';
import {features,interpret,calibration,openPalm} from './gesture-engine.js';
import {CONFIG} from './config.js';
const $=id=>document.getElementById('cv-'+id);
const say=(id,value)=>{$(id).textContent=value;};
let camera,tracker,epoch=0,running=false,starting=false,neutral=null,samples=null,previous={},last=0;
function buttons(){ $('start').disabled=running||starting; $('close').disabled=!running&&!starting; $('calibrate').disabled=!running; $('swap').disabled=running||starting; }
export function closeCvPanel(reason='Calibración pendiente.'){
  if(!camera)return;
  ++epoch; running=starting=false; tracker.stop(); camera.stop(); neutral=samples=null; previous={}; last=0;
  $('placeholder').hidden=false; say('state','Apagada'); say('message',reason);
  for(const id of ['left','right','gesture'])say(id,'—'); buttons();
}
function frame(hands,ts,aspect){
  if(!running)return; last=performance.now();
  const l=features(hands.left?.points,aspect),r=features(hands.right?.points,aspect);
  if(samples!==null){
    if(openPalm(l)&&openPalm(r)&&r.pinch>CONFIG.pinchOff){
      samples.push(l); say('message','Mantén las palmas abiertas: '+samples.length+'/'+CONFIG.neutralFrames);
      if(samples.length>=CONFIG.neutralFrames){neutral=calibration(samples);samples=neutral?null:[];say('message',neutral?'Calibración completada.':'Centro inestable; vuelve a intentarlo.');}
    }else{samples=[];say('message','Muestra ambas palmas abiertas y quietas.');}
  }
  const result=interpret(l,r,neutral,previous);previous=result;
  say('left',result.left??(l?'No clasificada':'Sin seguimiento'));
  say('right',result.right??(r?'No clasificada':'Sin seguimiento'));
  say('gesture',result.command??'Sin gesto válido');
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
  $('calibrate').addEventListener('click',()=>{if(running){neutral=null;samples=[];previous={};say('message','Muestra ambas palmas abiertas y quietas.');}});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)closeCvPanel();});
  window.addEventListener('pagehide',()=>closeCvPanel());
  setInterval(()=>{if(running&&performance.now()-last>CONFIG.loss){previous={};if(samples!==null)samples=[];for(const id of ['left','right','gesture'])say(id,'Sin seguimiento');}},100);
}
