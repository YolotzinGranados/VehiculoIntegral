import {normalizeCommandName} from '../domain/command-catalog.js';
// Read-only projection of existing WebSocket events. No network operations.
const movementTypes=new Set(['movimiento','demo_movimiento']);
const aliases=Object.freeze({IZQUIERDA:'GIRAR_IZQUIERDA',DERECHA:'GIRAR_DERECHA',PALA_IZQUIERDA:'TORRETA_IZQUIERDA',IZQUIERDA_PALA:'TORRETA_IZQUIERDA',ABRIR_PALA:'TORRETA_IZQUIERDA',PALA_DERECHA:'TORRETA_DERECHA',DERECHA_PALA:'TORRETA_DERECHA',CERRAR_PALA:'TORRETA_DERECHA',SUBIR_PALA:'SUBIR_BRAZO',PALA_ARRIBA:'SUBIR_BRAZO',BAJAR_PALA:'BAJAR_BRAZO',PALA_ABAJO:'BAJAR_BRAZO'});
const drive=new Set(['AVANZAR','RETROCEDER','GIRAR_IZQUIERDA','GIRAR_DERECHA','DETENER','TORRETA_IZQUIERDA','TORRETA_DERECHA','SUBIR_BRAZO','BAJAR_BRAZO']);
export function createTwinEventFilter(){
 let vehicle=null,online=false,watermark=0;
 const seen=new Map();
 return {
  select(id){vehicle=Number(id)||null;online=false;watermark=0;seen.clear();},
  connection(state){online=state==='online';},
  accept(message,now=Date.now()){
   if(!online||vehicle===null||!message||Number(message.id_vehiculo)!==vehicle)return null;
   if(message.tipo==='estado_inicial')return {kind:'snapshot',command:String(message.comando||'—')};
   if(['demo_fin','demo_cancelada','demo_error','dispositivo_offline','dispositivo_desvinculado','dispositivo_configurando','error'].includes(message.tipo))return {kind:'stop',command:'DETENER'};
   if(!movementTypes.has(message.tipo)||typeof message.event_id!=='string'||!message.event_id.trim())return null;
   const stamp=Date.parse(message.marca_temporal);
   if(!Number.isFinite(stamp)||stamp>now+5000||stamp<now-15000||stamp<watermark||seen.has(message.event_id))return null;
   seen.set(message.event_id,stamp);watermark=Math.max(watermark,stamp);
   for(const [id,t] of seen)if(t<now-15000)seen.delete(id);
   while(seen.size>512)seen.delete(seen.keys().next().value);
   const raw=normalizeCommandName(message.comando);
   const command=Object.hasOwn(aliases,raw)?aliases[raw]:raw;
   return {kind:'movement',command,source:String(message.origen|| (message.tipo==='demo_movimiento'?'DEMO':'WSS')),animated:drive.has(command),demo:message.tipo==='demo_movimiento'};
  }
 };
}
