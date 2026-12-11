export class CommandController {
  armed = false;
  remote = false;
  active = null;
  pending = null;
  held = false;
  automatic = false;
  neutralSince = null;
  stopping = false;

  constructor({ now, lookup, canMove, canStop, send, report, pulse, neutralDelay = 250 }) {
    Object.assign(this, { now, lookup, canMove, canStop, send, report, pulse, neutralDelay });
  }

  enableAutomatic(neutral) {
    if (!neutral || this.pending || this.stopping || (this.remote && !this.canMove())) return false;
    this.automatic = true;
    this.armed = false;
    this.held = false;
    this.neutralSince = null;
    return true;
  }

  press(neutral) {
    if (this.held) return false;
    this.held = true;
    this.armed = Boolean(neutral && !this.pending && !this.stopping && (!this.remote || this.canMove()));
    return this.armed;
  }

  release() {
    this.held = false;
    this.stop('Habilitación liberada');
  }

  tick(intent, { neutral, conflict, pulse = false } = {}) {
    if (!this.armed && !this.automatic) return;
    if (conflict || (this.remote && !this.canMove())) return this.stop('Conflicto o comunicación perdida');
    if (this.stopping) return;
    if (!this.armed && this.automatic) {
      // Fresh neutral after each STOP; no queued or replayed gestures.
      if (!neutral || intent || this.pending) { this.neutralSince = null; return; }
      const t = this.now();
      if (this.neutralSince === null) this.neutralSince = t;
      if (t - this.neutralSince < this.neutralDelay) return;
      this.armed = true;
      this.neutralSince = null;
      this.report('ready', 'Neutral confirmado');
      return;
    }
    if (this.active?.until) {
      if (this.now() >= this.active.until) this.stop('Fin de pulso', false, true);
      return;
    }
    if (this.active && (neutral || intent !== this.active.intent)) return this.stop('Neutral o cambio de gesto', false, true);
    if (!intent || this.active || this.pending) return;
    const command = this.lookup(intent);
    if (this.remote && !command) return this.stop('Comando ausente o ambiguo en catálogo');
    this.active = { intent, until: pulse ? this.now() + this.pulse : 0 };
    this.report('gesture', intent);
    if (this.remote) this.dispatch(command, false);
  }

  stop(reason, force = false, resume = false) {
    const hadControl = this.armed || Boolean(this.active) || Boolean(this.pending);
    this.automatic = this.automatic && resume;
    this.neutralSince = null;
    this.armed = false;
    this.active = null;
    if (!hadControl && !force) return;
    this.report('stop', reason);
    if (!this.remote || this.stopping) return;
    const command = this.lookup('STOP');
    if (command && this.canStop()) this.dispatch(command, true);
    else {
      this.automatic = false;
      this.report('error', 'DETENER sin canal REST o catálogo disponible.');
    }
  }

  dispatch(command, stop) {
    if (stop) this.stopping = true;
    // Invoke immediately so a subsequent stop reaches the shared priority queue in order.
    let operation;
    try { operation = Promise.resolve(this.send(command, stop)); }
    catch (error) { operation = Promise.reject(error); }
    if (!stop) this.pending = operation;
    const sequence = this.sequence = (this.sequence ?? 0) + 1;
    this.report('request', command);
    operation.then(result => {
      if (this.sequence === sequence) this.report('accepted', result);
    }, error => {
      if (this.sequence === sequence) this.report('error', error.message);
      this.automatic = false;
      this.neutralSince = null;
      this.armed = false;
      if (!stop) this.stop('Fallo REST');
    }).finally(() => {
      if (stop) this.stopping = false;
      else this.pending = null;
    });
  }
}
