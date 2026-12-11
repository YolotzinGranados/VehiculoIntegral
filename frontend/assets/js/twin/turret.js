// Platform yaw, DEMO only; arm remains fixed. Sampled surface check is not continuous validation.
export const VALIDATED_MODEL_SHA256='1c76a87f0d502e6e1a146212fb769c4ade49de8e7fc651d3106e179418039dba';
export const isTurretCommand=c=>c==='TORRETA_IZQUIERDA'||c==='TORRETA_DERECHA';
export function stepTurret(angle,command,dt){
 if(!Number.isFinite(angle)||!Number.isFinite(dt)||dt<0||!isTurretCommand(command))throw Error('Invalid turret step');
 const next=angle+(command==='TORRETA_IZQUIERDA'?1:-1)*Math.PI/6*Math.min(dt,.05);
 return Math.atan2(Math.sin(next),Math.cos(next));
}
export async function matchesValidatedModel(buffer){
 if(!globalThis.crypto?.subtle)return false;
 const bytes=new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',buffer));
 return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')===VALIDATED_MODEL_SHA256;
}
