import {initialPose,stepPose,trackSpeeds,MAX_DURATION} from './drive.js';
export function createLocalDemo({root,render,applyPose,canRun}) {
  const buttons=[...root.querySelectorAll('[data-twin-drive]')];
  const reset=root.querySelector('#twin-demo-reset');
  const state=root.querySelector('#twin-demo-state');
  const last=root.querySelector('#twin-demo-last');
  const poseLabel=root.querySelector('#twin-pose');
  const tracks=root.querySelector('#twin-track-state');
  let ready=false,pose=initialPose(),active=null,frame=0,deadline=0,previous=0;
  function showTracks(command) {
    const [l,r]=trackSpeeds(command);
    tracks.textContent='Izq. '+Math.round(l*1000)+' / Der. '+Math.round(r*1000)+' mm/s (simulados)';
  }
  function sync() {
    buttons.forEach(b=>{b.disabled=b.dataset.twinDrive==='DETENER'?!ready:(!ready||Boolean(active));});
    reset.disabled=!ready;
    poseLabel.textContent=ready?'Simulada · brazos fijos':'Estática · no validada';
  }
  function stop(reason='Detenido') {
    active=null;
    if(frame) cancelAnimationFrame(frame);
    frame=0;
    showTracks('DETENER');
    state.textContent=reason;
    sync();
  }
  function tick(now) {
    frame=0;
    if(!active) return;
    if(!ready||!canRun()||document.hidden) {stop('DEMO detenida por cambio de vista');return;}
    if(now>=deadline) {stop('Duración DEMO completada');return;}
    try {
      const result=stepPose(pose,active,Math.max(0,now-previous)/1000);
      previous=now;
      if(result.limited) {stop('Límite de desplazamiento DEMO');return;}
      pose=result.pose;
      applyPose(pose);render();
      frame=requestAnimationFrame(tick);
    } catch {stop('Error en la simulación local');}
  }
  function start(command) {
    if(command==='DETENER') {last.textContent='DETENER';stop();return;}
    if(!ready||active||!canRun()||document.hidden||!trackSpeeds(command)) return;
    active=command;last.textContent=command;state.textContent='Movimiento local · máximo 1 s';
    showTracks(command);sync();
    previous=performance.now();deadline=previous+MAX_DURATION*1000;
    frame=requestAnimationFrame(tick);
  }
  buttons.forEach(b=>b.addEventListener('click',()=>start(b.dataset.twinDrive)));
  reset.addEventListener('click',()=>{
    if(!ready)return;
    stop('Pose DEMO restablecida');pose=initialPose();applyPose(pose);render();last.textContent='—';
  });
  document.addEventListener('visibilitychange',()=>{if(document.hidden) stop('DEMO detenida por pérdida de visibilidad');});
  window.addEventListener('blur',()=>stop('DEMO detenida por pérdida de foco'));
  window.addEventListener('pagehide',()=>stop('DEMO detenida'));
  document.addEventListener('click',event=>{if(event.target.closest?.('.view-tabs [role="tab"]'))stop('DEMO detenida al cambiar de panel');},true);
  document.addEventListener('keydown',event=>{if(event.target.closest?.('.view-tabs [role="tab"]')&&['ArrowLeft','ArrowRight','Home','End'].includes(event.key))stop('DEMO detenida al cambiar de panel');},true);
  sync();
  return {stop,setReady(value){stop(value?'DEMO preparada':'Carga un modelo V6 compatible');ready=Boolean(value);pose=initialPose();last.textContent='—';sync();}};
}
