// Vertical translation: one acceleration/braking pair. Shake: three alternating
// dominant lateral impulses on the same axis. Never emit both for one sequence.
export function shakeStep(state,motion,now,settings){
 if(now<(state.lockUntil??0))return {...state,intent:null};
 const vertical=motion.vertical*settings.signs.vertical;
 const horizontal=motion.horizontal??[motion.x,motion.y];
 const axis=Math.abs(horizontal[0])>=Math.abs(horizontal[1])?0:1;
 const lateral=horizontal[axis];
 const side=Math.abs(lateral)>=settings.shakeSide&&Math.abs(lateral)>1.2*Math.abs(vertical);
 const up=Math.abs(vertical)>=settings.shake&&Math.abs(vertical)>1.2*Math.max(...horizontal.map(Math.abs));
 const quiet=Math.max(Math.abs(vertical),...horizontal.map(Math.abs))<2;
 const finish=intent=>({lockUntil:now+settings.lock,intent});
 if(!state.phase){
   if(side)return {phase:'side',axis,sign:Math.sign(lateral),count:1,started:now,last:now};
   if(up&&!settings.lightsOnly)return {phase:'vertical',sign:Math.sign(vertical),started:now};
   return {};
 }
 if(state.phase==='side'){
   if(now-state.started>settings.shakeWindow||up)return finish(null);
   if(side&&axis===state.axis&&Math.sign(lateral)!==state.sign&&now-state.last>=60){
     const count=state.count+1;
     if(count>=3)return finish('LUZ');
     return {...state,count,sign:Math.sign(lateral),last:now};
   }
   return state;
 }
 if(side)return finish(null);
 if(state.phase==='vertical'){
   const elapsed=now-state.started;
   if(elapsed>settings.maxShake)return finish(null);
   if(up&&Math.sign(vertical)!==state.sign)return elapsed>=settings.minShake?{...state,phase:'settle',last:now,quietSince:null}:finish(null);
   return state;
 }
 if(state.phase==='settle'){
   if(now-state.last>settings.shakeWindow)return finish(null);
   if(up&&Math.sign(vertical)===state.sign)return finish(null);
   if(!quiet)return {...state,quietSince:null};
   const quietSince=state.quietSince??now;
   if(now-quietSince>=settings.shakeQuiet)return finish(state.sign>0?'ELEVAR':'BAJAR');
   return {...state,quietSince};
 }
 return {};
}
