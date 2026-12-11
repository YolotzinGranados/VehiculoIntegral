export const CONFIG = Object.freeze({
  fps:15, stability:250, loss:200,
  tiltOn:12, tiltOff:7, axisRatio:1.5, pinchOn:.30, pinchOff:.42, handScore:.75, angleOpen:140, angleClosed:130,
  neutralFrames:8, eventWindow:8000, pingMs:10000, pongMs:22000, reconnect:[1000,2000,4000,8000,15000],
  media:'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/vision_bundle.mjs',
  wasm:'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm',
  model:'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'
});
// Semantic labels, not remote IDs. Aliases come from CONTROL; ambiguity is rejected.
export const ALIASES=Object.freeze({AVANZAR:['AVANZAR'],RETROCEDER:['RETROCEDER'],IZQUIERDA:['IZQUIERDA','GIRAR_IZQUIERDA'],DERECHA:['DERECHA','GIRAR_DERECHA'],SUBIR_BRAZO:['SUBIR_BRAZO','SUBIR_PALA','PALA_ARRIBA'],BAJAR_BRAZO:['BAJAR_BRAZO','BAJAR_PALA','PALA_ABAJO'],ABRIR_PALA:['ABRIR_PALA'],CERRAR_PALA:['CERRAR_PALA'],LUZ:['LUZ','LUCES'],SONIDO:['SONIDO'],DETENER:['DETENER','DETENER_TODO']});
export const GESTURES=Object.freeze(Object.keys(ALIASES));
