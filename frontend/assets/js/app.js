import { configureSensorial, closeSensorial, sensorialEngaged, sensorialEvent } from './sensorial/panel.js?v=10';
import { closeCvPanel, configureCv, cvEngaged, cvEvent, cvCommandState } from './cv/panel.js?v=11';
import { resolveCvCommand } from './cv/config.js?v=11';
import { MonitorView } from './ui/monitor-view.js';
import { APP_CONFIG } from './config/app-config.js';
import { HttpClient, getAccessToken } from './api/http-client.js';
import { refreshAccessToken } from './api/auth-session.js';
import { VehicleApi } from './api/vehicle-api.js';
import { CommandApi } from './api/command-api.js';
import { DemoApi } from './api/demo-api.js';
import { HealthApi } from './api/health-api.js';
import { WebSocketClient } from './websocket/websocket-client.js';
import { CommandDispatcher } from './domain/command-dispatcher.js';
import { JoystickController } from './domain/joystick-controller.js';
import { DemoController } from './domain/demo-controller.js';
import { ConnectivityController } from './domain/connectivity-controller.js';
import { activeCommands, findStopCommand, getSecondaryCommands, resolveDirections, } from './domain/command-catalog.js';
import { DashboardView } from './ui/dashboard-view.js';
import { ConnectivityView } from './ui/connectivity-view.js';
import { JoystickView } from './ui/joystick-view.js';
import { ControlsView } from './ui/controls-view.js';
import { DemoView } from './ui/demo-view.js';
import { NotificationsView } from './ui/notifications-view.js';
import { $, setText } from './utils/dom.js';
import { friendlyError } from './utils/errors.js';
import { expectArray, validateCommand } from './utils/validation.js';

const http = new HttpClient(APP_CONFIG.API_BASE_URL, APP_CONFIG.REQUEST_TIMEOUT_MS);
// El primer ID viene de la lista autorizada cargada por el perfil de usuario.
// No se fija el ID 1: puede ser cualquier vehículo asignado en RDS.
let vehicleId = Number(window.__CONTROL_IOT_VEHICLE_ID__) || APP_CONFIG.VEHICLE_ID;
let switchingVehicle = false;
const vehicleApi = new VehicleApi(http, vehicleId);
const commandApi = new CommandApi(http, vehicleId, APP_CONFIG.MOVEMENT_ORIGIN);
const demoApi = new DemoApi(http, vehicleId);
const healthApi = new HealthApi(http, APP_CONFIG.HEALTH_PATH);
const dashboardView = new DashboardView();
const connectivityView = new ConnectivityView();
const notifications = new NotificationsView();
const monitorView = new MonitorView({ http, vehicleId });

let solActive = false, solLoad = null, solGeneration = 0;
let activeCatalog = [];
function closeSolPanel() {
  solActive = false; solGeneration++;
  window.__SOL_NATIVE_API__?.disconnect();
  delete window.__CONTROL_SOL__;
}
async function openSolPanel() {
  if (solActive) return;
  solActive = true;
  const generation = ++solGeneration, selected = vehicleId;
  const allowed = () => solActive && generation === solGeneration && !$('#view-sol').hidden && vehicleId === selected
    && !switchingVehicle && Boolean(getAccessToken());
  const check = () => { if (!allowed()) throw new Error('Sesión SOL no disponible.'); };
  window.__CONTROL_SOL__ = Object.freeze({
    context: () => allowed() ? { vehicleId:selected, token:getAccessToken(), name:$('#vehicle-name').textContent,
      ready:hasControlAccess() && !demoController.isActive() && !manualControlActive(),
      powerReady:hasApiControlAccess() && Boolean(stopCommand) && !demoController.isActive() && !dispatcher.isBusy(),
      stopReady:ownsPhysicalControl && !switchingVehicle && vehicleActive && Boolean(stopCommand),
      powerEnabled:manualControlEnabled, demoActive:demoController.isActive(),
      apiReady, rdsReady, espReady:espReadyForVehicle, vehicleActive,
      powerAvailable:activeCatalog.some(c=>c.nombre==='ENCENDIDO'), stopAvailable:Boolean(stopCommand),
      busy:dispatcher.isBusy() || manualControlActive(),
      demoOrder:demoController.currentOrder, demoTotal:demoController.total } : null,
    async togglePower(expected, proposal=null) {
      check();
      if (manualControlEnabled !== expected) throw new Error('El estado de control cambió; vuelve a comprobarlo.');
      const candidates=activeCatalog.filter(c=>c.nombre==='ENCENDIDO' && (!proposal || (c.id_comando===proposal.id_comando && c.codigo===proposal.codigo && c.nombre===proposal.nombre)));
      if(candidates.length!==1)throw new Error('ENCENDIDO no disponible o catálogo ambiguo.');
      return toggleControlPower(candidates[0]);
    },
    async command(proposal) {
      check();
      const c = activeCatalog.find(c => c.id_comando === proposal.id_comando && c.nombre === proposal.nombre && c.codigo === proposal.codigo);
      if (!c) throw new Error('Comando no disponible.');
      if (c === stopCommand || ['DETENER','DETENER_TODO'].includes(c.nombre)) return dispatcher.stop();
      if (c.nombre === 'ENCENDIDO') return toggleControlPower(c);
      return dispatcher.send(c, {source:'sol'});
    },
    async listDemos() {
      check();
      const rows = await demoApi.getDemos(); check();
      if (!Array.isArray(rows)) throw new Error("Catálogo de DEMOS inválido.");
      return rows.filter(d => d.activo === true);
    },
    async startDemo(id) {
      check();
      if (!hasControlAccess() || manualControlActive() || dispatcher.isBusy() || demoController.isActive()) throw new Error('Control no disponible.');
      await demoController.load(); check();
      if (!hasControlAccess() || manualControlActive() || dispatcher.isBusy() || demoController.isActive()) throw new Error('Control no disponible.');
      if (!demoController.demos.some(d => Number(d.id_demo) === Number(id))) throw new Error('DEMO no asignada.');
      demoController.select(id); return runDemoRequest(() => demoController.start());
    },
    async cancelDemo(explicit=false) { check(); if (explicit || demoController.isActive()) return runDemoRequest(() => demoController.cancel()); }
  });
  const host = $('#sol-native-root');
  if (!host.shadowRoot) {
    const root = host.attachShadow({mode:'open'});
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = './voice-assistant/assets/styles.css';
    const native = document.createElement('link');
    native.rel = 'stylesheet'; native.href = './assets/css/sol-native.css?v=5';
    const theme = document.createElement('link');
    theme.rel = 'stylesheet'; theme.href = './assets/css/integral-theme.css?v=1';
    root.append(css, native, theme, $('#sol-native-template').content.cloneNode(true));
  }
  try {
    if (!solLoad) solLoad = import('../../voice-assistant/assets/app.js?v=sol-native-12').catch(error=>{solLoad=null;throw error;});
    await solLoad;
    if (allowed()) await window.__SOL_NATIVE_API__.connect();
  } catch (error) {
    if (allowed()) host.shadowRoot.getElementById('recordStatus').textContent = 'No se pudo cargar SOL: '+error.message;
  }
}
function bindViews() {
  const tabs = [$('#tab-control'), $('#tab-monitor'), $('#tab-sol'), $('#tab-cv'), $('#tab-sensorial')];
  const mobileSelect = $('#mobile-view-select');

  const select = (index) => {
    if (!Number.isInteger(index) || index < 0 || index >= tabs.length) return;
    if (mobileSelect) mobileSelect.value = String(index);
    if (index !== 0) neutralizeBoth();
    if (index !== 2) closeSolPanel();
    if (index !== 3) closeCvPanel();
    if (index !== 4) closeSensorial();

    tabs.forEach((tab, i) => {
      tab.setAttribute('aria-selected', String(i === index));
      tab.tabIndex = i === index ? 0 : -1;

      const panel = document.getElementById(tab.getAttribute('aria-controls'));
      panel.hidden = i !== index;
      if (i === index) panel.scrollTop = 0;
    });

    if (index === 1 || index === 3 || index === 4) {
      monitorView.refresh();
    }
    if (index === 2) openSolPanel();
    if (index === 3 || index === 4) void connectivityController.checkHealth();
  };

  mobileSelect?.addEventListener('change', () => select(Number(mobileSelect.value)));

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => select(index));

    tab.addEventListener('keydown', (event) => {
      if (![
        'ArrowLeft',
        'ArrowRight',
        'Home',
        'End',
      ].includes(event.key)) {
        return;
      }

      event.preventDefault();

      const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
      select(next);
      tabs[next].focus();
    });
  });

  $('#cv-history-refresh').addEventListener('click', () => monitorView.refresh());
  $('#monitor-refresh').addEventListener(
    'click',
    () => monitorView.refresh()
  );
}

let demoRequests = 0;

let apiReady = false;
let rdsReady = false;
let vehicleActive = false;
let espReadyForVehicle = false;
let directionCommands = {};
let stopCommand = null;
let manualControlEnabled = false;
let ownsPhysicalControl = false;
function renderControlRole(){const button=$('#take-control');if(button){button.hidden=!espReadyForVehicle||ownsPhysicalControl;button.disabled=dispatcher.isBusy()||demoController?.isActive();}const label=$('#control-role');if(label)label.textContent=ownsPhysicalControl?'Control físico autorizado':espReadyForVehicle?'Modo monitoreo · otro dispositivo controla':'Control no autorizado';}
let demoController;
let joystickController;
let joystickView;
let controlsView;
let demoView;

function hasApiControlAccess() {
  return ownsPhysicalControl && !switchingVehicle
    && apiReady
    && rdsReady
    && vehicleActive
    && espReadyForVehicle;
}

function hasControlAccess() {
  return manualControlEnabled && hasApiControlAccess() && Boolean(stopCommand);
}

function manualControlActive() {
  return joystickController.currentDirection !== 'neutral'
    || controlsView.palaJoystick.currentDirection !== 'neutral';
}

function neutralizeBoth(sendStop = true) {
  joystickView?.forceNeutral({ sendStop });
  controlsView?.palaJoystick?.forceNeutral({ sendStop });
}

function updateControlAvailability() {
  renderControlRole();
  const demoActive = demoController?.isActive() || false;
  const enabled = hasControlAccess() && !demoActive;

  const movementEnabled = enabled
    && Object.values(directionCommands).some(Boolean);

  if (!movementEnabled) {
    joystickView?.forceNeutral();
  }

  joystickController?.setEnabled(movementEnabled);
  joystickView?.setEnabled(movementEnabled);
  controlsView?.setEnabled(enabled);
  controlsView?.setControlPower(manualControlEnabled);

  demoView?.setAvailability({
    enabled: manualControlEnabled && hasApiControlAccess(),
    cancelEnabled: ownsPhysicalControl && !switchingVehicle && vehicleActive,
    active: demoActive,
  });

  const canStop = ownsPhysicalControl && !switchingVehicle
    && vehicleActive
    && (Boolean(stopCommand) || demoActive);

  const help = demoActive
    ? 'DETENER prioriza la cancelación de la DEMO activa.'
    : stopCommand
      ? 'DETENER tiene prioridad sobre movimientos pendientes.'
      : 'El catálogo debe contener un comando DETENER activo.';

  controlsView?.setStopEnabled(canStop, help);
}

function showError(title, error) {
  notifications.show(title, friendlyError(error), 'error');
}

function handleCommandState(payload) {
  cvCommandState(payload);
  if (['accepted', 'stopped'].includes(payload.state)) {
    monitorView.refresh();
  }

  if (payload.isStop || payload.state === 'stopping') {
    controlsView?.setStopState(
      payload.state === 'error'
        ? 'error'
        : payload.state === 'stopped'
          ? 'accepted'
          : 'sending'
    );
  } else if (payload.source === 'joystick') {
    joystickView?.setCommandState(payload.state);
  }

  if (payload.state === 'sending') {
    notifications.show(
      'Enviando comando',
      payload.command?.nombre || 'Comando',
      'warning'
    );
  } else if (payload.state === 'accepted') {
    notifications.show(
      'Comando registrado',
      `${payload.response.comando} registrado. Clientes notificados: ${payload.response.clientes_notificados}. La ejecución física no está confirmada.`,
      'success'
    );
  } else if (payload.state === 'stopped') {
    notifications.show(
      'DETENER registrado',
      'La API confirmó el registro de DETENER.',
      'success'
    );
  } else if (payload.state === 'stopping') {
    notifications.show(
      'Prioridad de detención',
      payload.message,
      'warning'
    );
  } else if (payload.state === 'error') {
    showError(
      'No se pudo confirmar el comando',
      payload.error
    );
  }
}

function socketUrl(id) {
  return new URL(
    String(id),
    APP_CONFIG.WS_VEHICLES_URL
  ).href;
}

let cvWsDetail = '';
const websocketClient = new WebSocketClient(socketUrl(vehicleId), {
  getProtocols: () => {
    const token = getAccessToken();
    return token ? ['bearer', token] : [];
  },
  refreshAuth: () => refreshAccessToken(APP_CONFIG.API_BASE_URL),
  reconnectBaseMs: APP_CONFIG.WS_RECONNECT_BASE_MS,
  reconnectMaxMs: APP_CONFIG.WS_RECONNECT_MAX_MS,
  pingIntervalMs: APP_CONFIG.WS_PING_INTERVAL_MS,
  pongTimeoutMs: APP_CONFIG.WS_PONG_TIMEOUT_MS,

  onState: (state) => {
    connectivityController.setWebSocketState(state);
    document.dispatchEvent(new CustomEvent('iot:twin-connection',{detail:{state,vehicleId}}));
    monitorView.setConnection(state);

    if (state !== 'online') {
      espReadyForVehicle = false;
      ownsPhysicalControl = false;
      manualControlEnabled = false;
      updateControlAvailability();
    }

    if (state === 'online') {
      cvWsDetail = '';
      monitorView.refresh();
    }
  },

  onError: (error) => {
    const detail = error?.message || 'Error de transporte WSS; revisa TLS y red.';
    cvWsDetail = cvWsDetail && detail!==cvWsDetail ? cvWsDetail+' · '+detail : detail;
    notifications.show(
      'Problema con WebSocket',
      'Comprueba la conexión WSS y el certificado del servidor.',
      'warning'
    );
  },

  onMessage: handleWebSocketMessage,
});

const connectivityController = new ConnectivityController({
  healthApi,
  websocketClient,
  intervalMs: APP_CONFIG.HEALTH_INTERVAL_MS,

  onState: (state) => {
    connectivityView.render(state);

    if (state.api !== 'checking') {
      apiReady = state.api === 'online';
      rdsReady = state.rds === 'online';
    }

    updateControlAvailability();

    dashboardView.showGlobalAlert(
      state.api === 'offline'
        ? `No se pudo verificar AWS: ${state.healthMessage || 'sin respuesta'}`
        : ''
    );
  },
});

async function runDemoRequest(action) {
  demoRequests += 1;

  try {
    return await action();
  } finally {
    demoRequests -= 1;
  }
}

const dispatcher = new CommandDispatcher({
  commandApi,
  hasAccess: hasControlAccess,
  hasOverrideAccess: hasApiControlAccess,
  hasStopAccess: () => {
    return ownsPhysicalControl && !switchingVehicle
      && vehicleActive
      && Boolean(stopCommand);
  },
  isDemoActive: () => demoController?.isActive() || false,
  cancelDemo: () => {
    return runDemoRequest(() => demoController.cancel());
  },
  onState: handleCommandState,
});

joystickController = new JoystickController({
  dispatcher,

  onDirection: (direction) => {
    const labels = {
      up: 'Avanzar',
      down: 'Retroceder',
      left: 'Izquierda',
      right: 'Derecha',
      neutral: 'Zona neutral',
    };

    setText(
      $('#joystick-status'),
      `● ${labels[direction] || 'Zona neutral'}`
    );
  },
});

joystickView = new JoystickView({
  joystickController,
});

async function toggleControlPower(powerCommand) {
  if (!powerCommand || powerCommand.nombre !== 'ENCENDIDO') throw new Error('ENCENDIDO no está disponible.');
  if (!hasApiControlAccess() || !stopCommand) throw new Error('Verifica API, RDS, ESP8266 y el comando DETENER.');
  if (dispatcher.isBusy() || manualControlActive() || demoController.isActive()) throw new Error('Control ocupado; detén la operación actual.');
  const encender = !manualControlEnabled;
  if (!encender) { neutralizeBoth(false); await dispatcher.stop(); }
  const response = await dispatcher.send(powerCommand, {source:'power',allowWhenDisabled:true});
  if (!response || response.ignored || response.duplicate || !Number.isInteger(response.clientes_notificados)) throw new Error('El servidor no confirmó el comando de encendido.');
  manualControlEnabled = encender;
  updateControlAvailability();
  notifications.show(encender?'Vehículo encendido':'Vehículo apagado','El servidor aceptó ENCENDIDO; sin confirmación física.','success');
  return response;
}
controlsView = new ControlsView({
  dispatcher,

  onToggleControl: async (powerCommand) => {
    try { await toggleControlPower(powerCommand); }
    catch (error) { showError('No se pudo cambiar el estado del vehículo', error); updateControlAvailability(); }
  },

  onCommand: async (command, button) => {
    controlsView.setButtonState(button, 'sending');

    try {
      const result = await dispatcher.send(command, {
        source: 'button',
      });

      controlsView.setButtonState(
        button,
        result?.ignored ? 'normal' : 'accepted'
      );
    } catch (error) {
      controlsView.setButtonState(button, 'error');
      showError('Acción no enviada', error);
    }
  },

  onStop: async () => {
    neutralizeBoth(false);
    controlsView.setStopState('sending');

    try {
      await dispatcher.stop();
      controlsView.setStopState('accepted');
    } catch (error) {
      controlsView.setStopState('error');
      showError('No se pudo detener', error);
    }
  },
});

function createDemoController() {
  return new DemoController({
    demoApi,
    hasAccess: hasApiControlAccess,

    hasCancelAccess: () => {
      return !switchingVehicle && vehicleActive;
    },

    onState: (payload) => {
      demoView?.renderState(payload);

      if (payload.state === 'error') {
        controlsView?.setStopState('error');
      }

      if (payload.state === 'cancelled') {
        controlsView?.setStopState('accepted');
      }

      updateControlAvailability();

      const messages = {
        starting: [
          'Iniciando DEMO',
          'Solicitud enviada al servidor.',
          'warning',
        ],
        accepted: [
          'DEMO aceptada',
          'Esperando eventos de avance por WSS.',
          'success',
        ],
        uncertain: [
          'Resultado incierto',
          'No repitas el inicio. Puedes intentar cancelar la DEMO.',
          'warning',
        ],
        finished: [
          'DEMO finalizada',
          'El servidor notificó demo_fin.',
          'success',
        ],
        cancelled: [
          'DEMO cancelada',
          'El servidor confirmó la cancelación.',
          'warning',
        ],
      };

      if (messages[payload.state]) {
        notifications.show(...messages[payload.state]);
      }

      if (payload.state === 'step') {
        notifications.show(
          'Movimiento de DEMO',
          `${payload.message.comando} · paso ${payload.currentOrder} de ${payload.total || '?'}.`,
          'neutral'
        );
      }

      if (payload.state === 'error') {
        notifications.show(
          'Error en DEMO',
          payload.message?.mensaje || friendlyError(payload.error),
          'error'
        );
      }
    },
  });
}

demoController = createDemoController();

demoView = new DemoView({
  onSelect: (id) => {
    demoController.select(id);
    updateControlAvailability();
  },

  onStart: async () => {
    if (manualControlActive() || dispatcher.isBusy()) {
      notifications.show(
        'Control ocupado',
        'Suelta ambas palancas y espera la orden pendiente.',
        'warning'
      );
      return;
    }

    try {
      await runDemoRequest(() => demoController.start());
    } catch (error) {
      showError('No se pudo iniciar la DEMO', error);
    }
  },

  onCancel: async () => {
    try {
      if (
        !demoController.isActive()
        && (manualControlActive() || dispatcher.isBusy())
      ) {
        neutralizeBoth(false);
        await dispatcher.stop();
      }

      await runDemoRequest(() => demoController.cancel());
    } catch (error) {
      showError('No se pudo cancelar la DEMO', error);
    }
  },
});

function handleWebSocketMessage(message) {
  if (!message || typeof message.tipo !== 'string') {
    return;
  }

  if (
    message.id_vehiculo != null
    && Number(message.id_vehiculo) !== Number(vehicleId)
  ) {
    return;
  }

  if (!switchingVehicle) document.dispatchEvent(new CustomEvent('iot:twin-event',{detail:message}));

  if (message.tipo === 'rol_control') {
    const wasOwner=ownsPhysicalControl;
    ownsPhysicalControl=message.control===true;
    if(!ownsPhysicalControl){
      manualControlEnabled=false;
      if(wasOwner){neutralizeBoth(false);closeCvPanel();closeSensorial();closeSolPanel();}
    }else if(!wasOwner)manualControlEnabled=message.encendido===true;
    updateControlAvailability();
    return;
  }
  if (message.tipo === 'dispositivo_configurando') {
    espReadyForVehicle = false;
    setText($('#vehicle-feedback'), `Configurando ESP8266 para el vehículo #${vehicleId}…`);
    updateControlAvailability();
    return;
  }

  if (message.tipo === 'dispositivo_offline') {
    espReadyForVehicle = false;
    setText($('#vehicle-feedback'), 'El ESP8266 no está conectado al servidor. El control permanece bloqueado.');
    updateControlAvailability();
    return;
  }

  if (message.tipo === 'dispositivo_desvinculado') {
    espReadyForVehicle = false;
    setText($('#vehicle-feedback'), `La única placa ESP8266 fue cambiada al vehículo #${message.nuevo_id_vehiculo}.`);
    updateControlAvailability();
    return;
  }

  if (message.tipo === 'dispositivo_listo') {
    espReadyForVehicle = true;
    setText($('#vehicle-feedback'), `ESP8266 conectado y listo para el vehículo #${vehicleId}.`);
    notifications.show(
      'Vehículo conectado',
      `El ESP8266 recibió y confirmó el ID ${vehicleId}.`,
      'success'
    );
    updateControlAvailability();
    return;
  }

  monitorView.handleEvent(message);
  demoController.handleEvent(message);
  if (solActive) window.__SOL_NATIVE_API__?.event(message);
  cvEvent(message);
  sensorialEvent(message);

  if (message.tipo === 'estado_inicial') {
    dashboardView.setPhysicalState();

    if (message.comando) {
      notifications.show(
        'Estado inicial recibido',
        `Último comando registrado: ${message.comando}.`,
        'neutral'
      );
    }
  } else if (message.tipo === 'movimiento') {
    notifications.show(
      'Evento de movimiento',
      `${message.comando || 'Comando'} · vehículo ${message.id_vehiculo}. WSS no confirma ejecución física.`,
      'success'
    );
  } else if (message.tipo === 'error') {
    cvWsDetail = String(message.mensaje || 'Error del servidor WSS');
    notifications.show(
      'Error reportado por WSS',
      message.mensaje || 'Error del servidor.',
      'error'
    );
  }
}

async function loadInitialData() {
  const [
    vehicleResult,
    commandsResult,
    demosResult,
  ] = await Promise.allSettled([
    vehicleApi.getVehicle(),
    commandApi.getCommands(),
    demoController.load(),
  ]);

  vehicleActive = false;

  if (vehicleResult.status === 'fulfilled') {
    vehicleActive = vehicleResult.value.activo === true;
    dashboardView.renderVehicle(vehicleResult.value);
  } else {
    dashboardView.showGlobalAlert(
      `No se pudo consultar el vehículo: ${friendlyError(vehicleResult.reason)}`
    );

    setText($('#vehicle-name'), 'Carrito no disponible');

    setText(
      $('#vehicle-feedback'),
      friendlyError(vehicleResult.reason)
    );
  }

  try {
    if (commandsResult.status === 'rejected') {
      throw commandsResult.reason;
    }

    const catalog = activeCommands(
      expectArray(commandsResult.value, 'comandos')
        .filter(validateCommand)
    );

    activeCatalog = catalog;
    directionCommands = resolveDirections(catalog);
    stopCommand = findStopCommand(catalog);

    dispatcher.setStopCommand(stopCommand);
    joystickController.setCatalog(directionCommands);
    joystickView.renderAvailability(directionCommands);
    controlsView.render(getSecondaryCommands(catalog));

    if (!stopCommand) {
      notifications.show(
        'Falta DETENER',
        'El catálogo debe incluir DETENER para habilitar movimientos manuales.',
        'warning'
      );
    }
  } catch (error) {
    activeCatalog = [];
    directionCommands = {};
    stopCommand = null;

    dispatcher.setStopCommand(null);
    joystickController.setCatalog({});
    joystickView.renderAvailability({});
    controlsView.render([]);

    showError('No se pudo cargar el catálogo', error);
  }

  if (demosResult.status === 'fulfilled') {
    demoView.renderDemos(demoController.demos);
    demoView.setSelected(demoController.selectedId);

    if (!demoController.isActive()) {
      demoView.renderState({ state: 'idle' });
    }
  } else {
    demoView.renderDemos([]);

    showError(
      'No se pudieron cargar las DEMO',
      demosResult.reason
    );
  }

  updateControlAvailability();
}

function bindVehicleSelection() {
  const input = $('#vehicle-id');
  const submit = $('#vehicle-submit');
  const feedback = $('#vehicle-feedback');

  const allowedVehicles = Array.isArray(window.__CONTROL_IOT_ALLOWED_VEHICLES__)
    ? window.__CONTROL_IOT_ALLOWED_VEHICLES__
    : null;

  if (allowedVehicles) {
    input.replaceChildren(...allowedVehicles.map((vehicle) => {
      const option = document.createElement('option');
      option.value = String(Number(vehicle.id_vehiculo));
      option.textContent = `${vehicle.nombre || `Vehículo ${vehicle.id_vehiculo}`} · #${Number(vehicle.id_vehiculo)}`;
      return option;
    }));
  }

  input.value = String(vehicleId);
  // Con una sola unidad asignada, el selector queda bloqueado,
  // pero el botón Conectar debe seguir habilitado para configurar el ESP8266.
  const hasAssignedVehicle = !allowedVehicles || allowedVehicles.length > 0;
  const canChangeVehicle = !allowedVehicles || allowedVehicles.length > 1;

  input.disabled = !canChangeVehicle;
  submit.disabled = !hasAssignedVehicle;

  $('#vehicle-form').addEventListener('submit', async (event) => {
    event.preventDefault();

    const id = Number(input.value);

    if (
      switchingVehicle
      || !Number.isSafeInteger(id)
      || id < 1
      || (allowedVehicles && !allowedVehicles.some((vehicle) => Number(vehicle.id_vehiculo) === id))
    ) {
      return;
    }

    if (
      dispatcher.isBusy()
      || cvEngaged()
      || sensorialEngaged()
      || demoRequests
      || demoController.isActive()
      || manualControlActive()
    ) {
      setText(
        feedback,
        'Suelta ambas palancas, cancela la DEMO y espera las órdenes pendientes.'
      );
      return;
    }

    switchingVehicle = true;
    ownsPhysicalControl = false;
    document.dispatchEvent(new CustomEvent('iot:twin-vehicle',{detail:{id:null}}));
    input.disabled = true;
    submit.disabled = true;

    neutralizeBoth(false);

    vehicleActive = false;
    espReadyForVehicle = false;
    manualControlEnabled = false;
    activeCatalog = [];
    directionCommands = {};
    stopCommand = null;

    dispatcher.resetVehicle();
    joystickController.setCatalog({});
    joystickView.renderAvailability({});
    controlsView.render([]);
    controlsView.setStopState('idle');

    demoController = createDemoController();

    demoView.renderDemos([]);
    demoView.renderState({ state: 'idle' });

    updateControlAvailability();
    websocketClient.stop();

    closeSolPanel();
    $('#tab-control').click();
    vehicleId = id;
    document.dispatchEvent(new CustomEvent('iot:twin-vehicle',{detail:{id:vehicleId}}));
    monitorView.setVehicle(id);
    vehicleApi.vehicleId = id;
    commandApi.vehicleId = id;
    demoApi.vehicleId = id;

    websocketClient.url = socketUrl(id);

    setText($('#vehicle-name'), 'Consultando carrito…');
    setText($('#vehicle-meta'), `ID ${id}`);
    setText(feedback, `Consultando carrito ${id}…`);

    try {
      await loadInitialData();

      if (vehicleActive) {
        websocketClient.start();
        setText(feedback, `Solicitando al ESP8266 el cambio al vehículo #${id}…`);
      } else if (
        $('#vehicle-name').textContent !== 'Carrito no disponible'
      ) {
        setText(feedback, `El carrito ${id} está inactivo.`);
      }
    } catch (error) {
      vehicleActive = false;
      setText(feedback, friendlyError(error));
    } finally {
      switchingVehicle = false;
      input.disabled = !canChangeVehicle;
      submit.disabled = !hasAssignedVehicle;

      updateControlAvailability();
    }
  });
}

async function init() {
  document.dispatchEvent(new CustomEvent('iot:twin-vehicle',{detail:{id:vehicleId}}));
  window.__CONTROL_IOT_REFRESH_WSS__ = () => {const token=getAccessToken();if(token)websocketClient.send('renovar '+token);};
  window.__CONTROL_IOT_SHUTDOWN__ = () => {
    delete window.__CONTROL_IOT_REFRESH_WSS__;
    document.dispatchEvent(new CustomEvent('iot:twin-vehicle',{detail:{id:null}}));
    closeSensorial();
    closeCvPanel();
    closeSolPanel();
    neutralizeBoth();
    websocketClient.stop();
  };

  configureCv({
    context: () => ({api:connectivityController.state.api,rds:connectivityController.state.rds,ws:connectivityController.state.websocket,wsDetail:cvWsDetail,esp:espReadyForVehicle,power:manualControlEnabled,catalog:activeCatalog.length,commands:activeCatalog.map(({nombre,codigo,id_comando})=>({nombre,codigo,id_comando})),vehicleId,authorized:Boolean(getAccessToken()),ready:!$('#view-cv').hidden && Boolean(getAccessToken()) && hasControlAccess() && connectivityController.state.websocket==='online' && !demoController.isActive() && !manualControlActive(),busy:dispatcher.isBusy()}),
    power: async () => { if ($('#view-cv').hidden || !getAccessToken() || manualControlEnabled) throw new Error('Encendido no disponible.'); const c=activeCatalog.find(c=>c.nombre==='ENCENDIDO'); return toggleControlPower(c); },
    send: async gesture => {
      if ($('#view-cv').hidden || !getAccessToken() || !hasControlAccess() || connectivityController.state.websocket!=='online' || demoController.isActive() || manualControlActive()) throw new Error('Control no disponible.');
      const command=resolveCvCommand(activeCatalog,gesture);
      if(!command)throw new Error('Comando ausente o ambiguo: '+gesture);
      return dispatcher.send(command,{source:'cv'});
    },
    stop: () => dispatcher.stop({source:'cv'}),
    refresh: () => connectivityController.checkHealth(),
    history: () => monitorView.refresh(),
    reconnect: async () => {
      if ($('#view-cv').hidden || !getAccessToken() || switchingVehicle || demoController.isActive() || dispatcher.isBusy() || cvEngaged() || manualControlActive()) throw Error('No se puede reconectar mientras el control está ocupado.');
      // El cliente WSS renueva el JWT automáticamente si recibe 4401.
      if ($('#view-cv').hidden || switchingVehicle || demoController.isActive() || dispatcher.isBusy() || cvEngaged() || !getAccessToken()) throw Error('La sesión cambió; reconexión cancelada.');
      websocketClient.start();
      void connectivityController.checkHealth();
    }
  });
  configureSensorial({
    context: () => ({api:apiReady,rds:rdsReady,ws:connectivityController.state.websocket==='online',esp:espReadyForVehicle,power:manualControlEnabled,catalog:activeCatalog,vehicleId,authorized:Boolean(getAccessToken()),vehicleActive,switching:switchingVehicle,demo:demoController.isActive(),manualBusy:manualControlActive(),powerReady:hasApiControlAccess()&&Boolean(stopCommand)&&!demoController.isActive()&&!manualControlActive()&&connectivityController.state.websocket==='online',busy:dispatcher.isBusy(), ready:!$('#view-sensorial').hidden && Boolean(getAccessToken()) && hasControlAccess() && connectivityController.state.websocket==='online' && !demoController.isActive() && !manualControlActive(), stopReady:ownsPhysicalControl && !switchingVehicle && vehicleActive && Boolean(stopCommand) && Boolean(getAccessToken())}),
    power: () => { if ($('#view-sensorial').hidden || !getAccessToken() || sensorialEngaged() || manualControlEnabled || connectivityController.state.websocket!=='online') throw Error('Encendido no disponible'); return toggleControlPower(activeCatalog.find(c=>c.nombre==='ENCENDIDO')); },
    send: c => { if ($('#view-sensorial').hidden || !getAccessToken() || !hasControlAccess() || connectivityController.state.websocket!=='online' || demoController.isActive() || manualControlActive() || !activeCatalog.includes(c)) throw Error('Control no disponible'); return dispatcher.send(c,{source:'sensorial'}); },
    stop: () => dispatcher.stop(), refresh: () => connectivityController.checkHealth(), history: () => monitorView.refresh(), reconnect: () => {if ($('#view-sensorial').hidden || !getAccessToken() || switchingVehicle || demoController.isActive() || dispatcher.isBusy() || sensorialEngaged() || manualControlActive()) throw Error('No se puede reconectar durante una operación.'); websocketClient.start(); void connectivityController.checkHealth();}
  });
  $('#take-control').addEventListener('click',()=>{if(espReadyForVehicle&&!ownsPhysicalControl&&!dispatcher.isBusy()&&!demoController.isActive()&&window.confirm('¿Transferir el control físico a este dispositivo? El servidor solicitará DETENER antes del cambio.'))websocketClient.send('tomar_control');});
  bindViews();
  monitorView.refresh();

  window.addEventListener('pagehide', () => {
    closeSensorial();
    neutralizeBoth();
  });

  connectivityController.start();

  setText($('#vehicle-meta'), `ID ${vehicleId}`);

  try {
    await loadInitialData();
  } finally {
    bindVehicleSelection();
  }

  if (
    location.protocol === 'https:'
    && !APP_CONFIG.API_BASE_URL.startsWith('https://')
  ) {
    notifications.show(
      'Configuración HTTPS requerida',
      'La API debe usar HTTPS desde GitHub Pages.',
      'error'
    );
  }
}

init().catch((error) => {
  dashboardView.showGlobalAlert(
    `Error al iniciar: ${friendlyError(error)}`
  );

  showError('No se pudo iniciar la aplicación', error);
});
