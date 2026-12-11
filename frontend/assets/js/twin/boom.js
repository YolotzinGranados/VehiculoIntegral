// Bounded illustrative V6 boom animation, not a calibrated hydraulic mechanism.
export const MAX_BOOM_ANGLE=Math.PI/18;
export const isBoomCommand=c=>c==='SUBIR_BRAZO'||c==='BAJAR_BRAZO';
export function stepBoom(angle,command,dt){
 if(!Number.isFinite(angle)||!Number.isFinite(dt)||dt<0||!isBoomCommand(command))throw Error('Invalid boom step');
 return Math.max(-MAX_BOOM_ANGLE,Math.min(MAX_BOOM_ANGLE,angle+(command==='SUBIR_BRAZO'?1:-1)*Math.PI/12*Math.min(dt,.05)));
}
// V6 coordinates: local X forward, Z up; negative rotation about Y raises X.
export function createBoomRig(THREE,model){
 const turret=model.getObjectByName('torreta'),boom=model.getObjectByName('boom');
 const names=['piston_boom_cuerpo','piston_boom_vastago','piston_stick_cuerpo','piston_stick_vastago','piston_bucket_cuerpo','piston_bucket_vastago'];
 const nodes=names.map(n=>model.getObjectByName(n));
 if(!turret||!boom||boom.parent!==turret||nodes.some(n=>!n||n.parent!==turret))return null;
 const base=boom.quaternion.clone(),pivot=boom.position.clone(),axis=new THREE.Vector3(0,-1,0);
 const originals=nodes.map(n=>({p:n.position.clone(),q:n.quaternion.clone()}));
 const x=new THREE.Vector3(1,0,0);
 return {apply(angle){
  const q=new THREE.Quaternion().setFromAxisAngle(axis,angle);
  const move=p=>p.clone().sub(pivot).applyQuaternion(q).add(pivot);
  boom.quaternion.copy(base).premultiply(q);
  // Both secondary cylinders move rigidly with the boom because their joints stay fixed.
  for(let i=2;i<nodes.length;i++){nodes[i].position.copy(move(originals[i].p));nodes[i].quaternion.copy(originals[i].q).premultiply(q);}
  // Main cylinder pivots at its fixed base and the rod follows its moving pin.
  const end=move(originals[1].p),delta=end.clone().sub(originals[0].p);
  if(delta.lengthSq()<1e-12)throw Error('Invalid hydraulic anchors');
  const orientation=new THREE.Quaternion().setFromUnitVectors(x,delta.normalize());
  nodes[0].position.copy(originals[0].p);nodes[0].quaternion.copy(orientation);
  nodes[1].position.copy(end);nodes[1].quaternion.copy(orientation);
 }};
}
