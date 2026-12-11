// Default admission is permitted only once all live physical prerequisites
// and neutral are verified. Manual STOP, opt-out and safety faults latch off.
export class PhysicalAdmission {
  blocked = false;
  permits(ready, manualRequest=false) {
    return Boolean(ready && (!this.blocked || manualRequest));
  }
  enabled() { this.blocked=false; }
  inhibit() { this.blocked=true; }
}
