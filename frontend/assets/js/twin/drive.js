// Differential-drive DEMO only. Units: metres, seconds, radians.
// These velocities are illustrative; no physical calibration is implied.
export const TRACK_GAUGE = 0.035;
export const MAX_DURATION = 1;
export const MAX_DT = 0.05;
export const MAX_RADIUS = 0.2;
const V = 0.025;
const commands = Object.freeze({
  AVANZAR: Object.freeze([V,V]),
  RETROCEDER: Object.freeze([-V,-V]),
  GIRAR_IZQUIERDA: Object.freeze([-V,V]),
  GIRAR_DERECHA: Object.freeze([V,-V]),
  DETENER: Object.freeze([0,0])
});
export function trackSpeeds(command) {
  return Object.hasOwn(commands, command) ? commands[command] : null;
}
export function initialPose() { return {x:0,z:0,yaw:0,left:0,right:0}; }
export function stepPose(pose, command, seconds) {
  const speed=trackSpeeds(command);
  if (!speed || !Number.isFinite(seconds) || seconds<0) throw new Error('Invalid DEMO step');
  if (!['x','z','yaw','left','right'].every(k=>Number.isFinite(pose[k]))) throw new Error('Invalid pose');
  const dt=Math.min(seconds,MAX_DT), [left,right]=speed;
  const v=(left+right)/2, omega=(right-left)/TRACK_GAUGE;
  const end=pose.yaw+omega*dt;
  const x=pose.x+(Math.abs(omega)<1e-9?v*dt*Math.cos(pose.yaw):v/omega*(Math.sin(end)-Math.sin(pose.yaw)));
  const z=pose.z+(Math.abs(omega)<1e-9?-v*dt*Math.sin(pose.yaw):v/omega*(Math.cos(end)-Math.cos(pose.yaw)));
  if(Math.hypot(x,z)>MAX_RADIUS) return {pose:{...pose},limited:true};
  return {pose:{x,z,yaw:Math.atan2(Math.sin(end),Math.cos(end)),left:pose.left+left*dt,right:pose.right+right*dt},limited:false};
}
