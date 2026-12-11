export const CONFIG = Object.freeze({
  fps:15, stability:250, loss:200, idleTransitionMs:1200,
  tiltOn:18, tiltOff:11, axisRatio:1.5, pinchOn:.30, pinchOff:.42, handScore:.75, angleOpen:140, angleClosed:130,
  neutralFrames:12, eventWindow:8000, pingMs:10000, pongMs:22000, reconnect:[1000,2000,4000,8000,15000],
  media:'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/vision_bundle.mjs',
  wasm:'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm',
  model:'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'
});
// Semantic labels, not remote IDs. Aliases come from CONTROL; ambiguity is rejected.
export const ALIASES=Object.freeze(Object.fromEntries(['DETENER','AVANZAR','RETROCEDER','IZQUIERDA','DERECHA','SUBIR_PALA','BAJAR_PALA','PALA_IZQUIERDA','PALA_DERECHA','LUCES','MUTE','VELOCIDAD'].map(name=>[name,[name]])));
export const GESTURES=Object.freeze(Object.keys(ALIASES));

// Exact official name first; older catalogs use GIRAR_ for the tracks.
export function resolveCvCommand(catalog, gesture) {
  const normalize = name => String(name ?? '').trim().toUpperCase().replace(/[ -]+/g,'_');
  if (!Object.hasOwn(ALIASES,gesture)) return null;
  const rows = (Array.isArray(catalog)?catalog:[]).filter(c=>c && c.activo!==false && Number.isInteger(Number(c.id_comando)) && Number(c.id_comando)>0 && Number.isInteger(Number(c.codigo)));
  const exact = rows.filter(c=>normalize(c.nombre)===gesture);
  if (exact.length) return exact.length===1?exact[0]:null;
  if (gesture!=='IZQUIERDA' && gesture!=='DERECHA') return null;
  const legacy=rows.filter(c=>normalize(c.nombre)==='GIRAR_'+gesture);
  return legacy.length===1?legacy[0]:null;
}
