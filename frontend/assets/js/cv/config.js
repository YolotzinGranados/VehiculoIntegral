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
