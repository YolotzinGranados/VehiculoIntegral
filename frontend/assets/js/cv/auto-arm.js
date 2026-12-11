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
