const movement=Object.freeze({AVANCE:'ELEVAR',RETROCESO:'BAJAR',DERECHA:'CABINA_DER',IZQUIERDA:'CABINA_IZQ'});
export function modeIntent(intent,mode){if(!Object.hasOwn(movement,intent))return null;return mode==='pala'?movement[intent]:mode==='orugas'?intent:null;}
