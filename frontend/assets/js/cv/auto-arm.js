// Automatic admission requires fresh, continuous neutral and explicit camera start.
export class AutoArm {
  constructor(stability,loss){this.stability=stability;this.loss=loss;this.pending=false;this.resetNeutral();}
  request(){this.pending=true;this.resetNeutral();}
  cancel(){this.pending=false;this.resetNeutral();}
  resetNeutral(){this.since=null;this.last=null;}
  observe(command,ts,ready){
    if(!this.pending||!ready||command!=='NEUTRO'||!Number.isFinite(ts)){this.resetNeutral();return false;}
    if(this.last===null||ts-this.last>this.loss||ts<this.last)this.since=ts;
    this.last=ts;
    if(ts-this.since<this.stability)return false;
    this.cancel();return true;
  }
}

// Missing hands in confirmed idle never authorize a movement. A new sustained
// neutral is mandatory. Active/pending loss requires a stop before any resume.
export function trackingLossAction({armed,moving,pending}){
  if(armed&&(moving||pending))return 'safety-stop';
  if(armed)return 'wait-neutral';
  return 'reset-neutral';
}

// User enablement is distinct from movement permission. A fresh neutral is
// still required by AutoArm after this gate succeeds.
export function canResumeAfterStop({enabled,requested,confirmed,alreadyStopped,hadMotion,ready}){
  return Boolean(enabled&&requested&&ready&&(confirmed||(!hadMotion&&alreadyStopped)));
}
