import {CONFIG} from './config.js';
const rad=180/Math.PI;
export const validPoints=p=>Array.isArray(p)&&p.length===21&&p.every(q=>q&&[q.x,q.y,q.z].every(Number.isFinite));
const sub=(a,b)=>[a.x-b.x,a.y-b.y,a.z-b.z];
const norm=a=>Math.hypot(...a);
export const distance=(a,b)=>norm(sub(a,b));
export function angle(a,b,c){const u=sub(a,b),v=sub(c,b),d=norm(u)*norm(v);return d>1e-9?Math.acos(Math.max(-1,Math.min(1,u.reduce((s,x,i)=>s+x*v[i],0)/d)))*rad:null;}
export function features(p, aspect=1, cfg=CONFIG){
 if(!validPoints(p)||!(aspect>0))return null;
 const q=p.map(({x,y,z})=>({x:-x,y:y/aspect,z})); // mirror x for user-visible tilt, keep raw handedness separate
 const v=sub(q[9],q[0]),scale=(distance(q[0],q[9])+distance(q[5],q[17]))/2;
 if(scale<1e-5||norm(v)<1e-5)return null;
 const joints=[[5,6,8],[9,10,12],[13,14,16],[17,18,20]];
 const angles=joints.map(([a,b,c])=>angle(q[a],q[b],q[c]));
 if(angles.some(a=>a===null))return null;
 const fingers=angles.map(a=>a>=cfg.angleOpen?'1':a<=cfg.angleClosed?'0':'?').join('');
 return {yaw:Math.atan2(v[0],-v[1])*rad,pitch:Math.atan2(v[2],Math.hypot(v[0],v[1]))*rad,pinch:distance(q[4],q[8])/scale,thumb:distance(q[4],q[9])/scale,thumbX:(q[4].x-q[5].x)/scale,thumbY:(q[4].y-q[5].y)/scale,fingers,angles};
}
export const openPalm=f=>!!f&&f.fingers.split('').filter(x=>x==='1').length>=3;
const fist=f=>!!f&&f.fingers==='0000'&&f.thumb<.85;
const delta=(a,b)=>((a-b+540)%360)-180;
export function leftGesture(f,neutral,previous,cfg=CONFIG){
 if(!f||!neutral)return null;
 const yaw=delta(f.yaw,neutral.yaw),pitch=f.pitch-neutral.pitch;
 const horizontal=previous==='IZQUIERDA'||previous==='DERECHA';
 const vertical=previous==='AVANZAR'||previous==='RETROCEDER';
 const xThreshold=horizontal?cfg.tiltOff:cfg.tiltOn, yThreshold=vertical?cfg.tiltOff:cfg.tiltOn;
 const x=Math.abs(yaw)>=xThreshold,y=Math.abs(pitch)>=yThreshold;
 if(!x&&!y)return openPalm(f)?'NEUTRO':null;
 if(!openPalm(f))return null;
 if(x&&y&&Math.max(Math.abs(yaw),Math.abs(pitch))<cfg.axisRatio*Math.min(Math.abs(yaw),Math.abs(pitch)))return null;
 return x&&(!y||Math.abs(yaw)>Math.abs(pitch))?(yaw>0?'DERECHA':'IZQUIERDA'):(pitch>0?'RETROCEDER':'AVANZAR');
}
export function rightGesture(f,previous,cfg=CONFIG){
 if(!f)return null;
 if(fist(f))return 'PUNO';
 // Permit one intermediate finger only for the non-moving neutral pose.
 if(/^[1?]{4}$/.test(f.fingers)&&openPalm(f)&&f.pinch>cfg.pinchOff)return 'NEUTRO';
 if(f.pinch<=(previous==='VELOCIDAD'?cfg.pinchOff:.36)&&f.fingers.slice(1)==='111')return 'VELOCIDAD';
 if(f.fingers.includes('?'))return null;
 if(f.fingers==='0000'&&f.thumb>1.05&&Math.abs(f.thumbX)>.45&&Math.abs(f.thumbX)>1.25*Math.abs(f.thumbY))return f.thumbX<0?'PALA_IZQUIERDA':'PALA_DERECHA';
 if(f.pinch<=cfg.pinchOn)return null;
 return ({'1000':'SUBIR_PALA','1100':'BAJAR_PALA','0001':'LUCES','0011':'MUTE'})[f.fingers]??null;
}
export function interpret(left,right,neutral,previous={},cfg=CONFIG){
 if(fist(left)||fist(right))return {command:'DETENER',left:fist(left)?'PUNO':null,right:fist(right)?'PUNO':null,reason:'Puño de parada'};
 const l=leftGesture(left,neutral,previous.left,cfg),r=rightGesture(right,previous.right,cfg);
 if(!left&&!right)return {command:null,left:l,right:r,reason:'Sin manos'};
 if(!left)return {command:r==='PUNO'?null:r,left:l,right:r,reason:'Mano derecha'};
 if(!right)return {command:l,left:l,right:r,reason:'Mano izquierda'};
 if(!neutral)return {command:null,left:l,right:r,reason:'Calibración pendiente'};
 if(!l||!r||r==='PUNO')return {command:null,left:l,right:r,reason:!l?'Izquierda: palma no abierta, inclinación diagonal o fuera de neutral':r==='PUNO'?'Derecha: puño aislado; vuelve a neutral':'Derecha: combinación de dedos no reconocida'};
 if(l!=='NEUTRO'&&r!=='NEUTRO')return {command:'DETENER',left:l,right:r,reason:'Conflicto simultáneo'};
 return {command:l==='NEUTRO'?r:l,left:l,right:r,reason:''};
}
export function calibration(samples){
 if(samples.length<2||samples.some(f=>!openPalm(f)||Math.abs(f.yaw)>45))return null;
 const yaw=samples.reduce((s,f)=>s+f.yaw,0)/samples.length,pitch=samples.reduce((s,f)=>s+f.pitch,0)/samples.length;
 if(samples.some(f=>Math.abs(delta(f.yaw,yaw))>8||Math.abs(f.pitch-pitch)>8))return null;
 return {yaw,pitch};
}

export function diagnostics(f,neutral=null){
 if(!f)return 'Sin landmarks válidos';
 const names=['Índice','Medio','Anular','Meñique'];
 const fingers=names.map((name,i)=>`${name}: ${f.fingers[i]==='1'?'abierto':f.fingers[i]==='0'?'cerrado':'intermedio'} (${Math.round(f.angles[i])}°)`).join(' · ');
 return `${fingers} | Pulgar/palma: ${f.thumb.toFixed(2)} | Pinza: ${f.pinch.toFixed(2)} | Lateral: ${Math.round(neutral?delta(f.yaw,neutral.yaw):f.yaw)}° | Frontal: ${Math.round(f.pitch-(neutral?.pitch??0))}°`;
}
