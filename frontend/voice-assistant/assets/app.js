const API = "https://44.196.22.143:8000";
const nativeRoot = document.getElementById("sol-native-root")?.shadowRoot || null;
const customerMode = !!nativeRoot || (typeof location !== "undefined" && new URLSearchParams(location.search).get("mode") === "customer");
let VEHICLE_ID = 1, customerBridge = null, customerPoll = null;
function customerContext(){try{return customerBridge?.context()||null;}catch{return null;}}
function customerPath(suffix){return "/vehiculos/"+VEHICLE_ID+suffix;}
const $ = (id) => (nativeRoot || document).getElementById(id);
let token = null, socket = null, commands = [], stopCommand = null;
let guestSessionId = null;
let mediaStream = null, voskModel = null, pcmNode = null, pcmSource = null, pcmMute = null;
let pcmClip = null, pcmLead = [], pcmLeadSamples = 0, modelLoadCancel = null;
let proposal = null, ready = false, busy = false, interpreting = false;
let audioContext = null, waveFrame = 0;
let voiceSession = false, requestingMic = false;
let proposalExecutable = false;
let directVoice = false, directEpoch = 0, powerPending = false;
const directNames = new Set(["AVANZAR","RETROCEDER","IZQUIERDA","DERECHA","GIRAR_IZQUIERDA","GIRAR_DERECHA","SUBIR_BRAZO","BAJAR_BRAZO","SUBIR_PALA","BAJAR_PALA","PALA_IZQUIERDA","PALA_DERECHA","PALA_ARRIBA","PALA_ABAJO","IZQUIERDA_PALA","DERECHA_PALA","ABRIR_PALA","CERRAR_PALA","DETENER","DETENER_TODO"]);
const directFunctions = new Set(["ENCENDIDO","LUCES","MUTE","VELOCIDAD"]);
function directCommand(result, catalog, includeFunctions=false) {
  if(result?.valido!==true || !(directNames.has(result.comando) || (includeFunctions && directFunctions.has(result.comando)))) return null;
  const matches=catalog.filter(c=>c.activo===true && c.id_comando===result.id_comando && c.nombre===result.comando && c.codigo===result.codigo);
  return matches.length===1?matches[0]:null;
}
function disarmDirectVoice(){
  directVoice=false; directEpoch++;

}

let pendingTest = null;
let demoCatalog = [], demoPreview = null;
function demoNode(id) { return $(id); }
function renderDemos() {
  const list=demoNode("demoList"); if(!list)return;
  list.replaceChildren();
  for(const d of demoCatalog){
    const b=document.createElement("button"); b.type="button"; b.className="secondary";
    b.textContent=d.nombre+" · ID "+d.id_demo; b.disabled=!!demoPreview;
    b.addEventListener("click",()=>startDemoPreview(d.id_demo)); list.append(b);
  }
  if(!demoCatalog.length)list.textContent="Sin DEMOS autorizadas disponibles.";
}
async function loadDemos() {
  const expected=token;
  try { const rows=customerMode && customerBridge?.listDemos ? await customerBridge.listDemos() : await api(customerMode ? customerPath("/demos") : guestSessionId ? guestPath("/demos") : "/invitado/vehiculos/"+VEHICLE_ID+"/demos"); if(token!==expected||!voiceAvailable())return;
    demoCatalog=Array.isArray(rows)?rows.filter(d=>!customerMode||d.activo===true):[]; renderDemos(); return true;
  } catch { if(token===expected){demoCatalog=[];renderDemos();demoNode("demoStatus").textContent="Catálogo de DEMOS no disponible.";} return false; }
}
function finishDemoPreview(text) {
  if(demoPreview)clearTimeout(demoPreview.timer);
  demoPreview=null;
  if(demoNode("demoStatus")){demoNode("demoStatus").textContent=text;demoNode("demoCancel").disabled=true;renderDemos();$("recordStatus").textContent=text;}
}
function startDemoPreview(id) {
  const selected=demoCatalog.find(d=>Number(d.id_demo)===Number(id));
  const error=!voiceAvailable()||document.hidden?"Sesión no disponible.":demoPreview?"Ya hay una simulación activa.":pendingTest||busy?"Espera a que termine la orden pendiente.":!selected?"DEMO no disponible en el catálogo.":null;
  if(error){$("recordStatus").textContent=error;return false;}
  clearSolProposal();
  if (customerMode) {
    if (!window.confirm("¿Confirmas iniciar físicamente la DEMO "+selected.nombre+"?")) return false;
    const run={id}; demoPreview=run; renderDemos();
    demoNode("demoCancel").disabled=false; demoNode("demoStatus").textContent="Solicitando DEMO…";
    void customerBridge.startDemo(id).catch(error=>{if(demoPreview===run)finishDemoPreview(error.message);});
    return true;
  }
  if (guestSessionId) {
    void startPersistentDemo(id);
    return true;
  }
  const rid=crypto.randomUUID();
  demoPreview={id,rid,timer:setTimeout(()=>{cancelDemoPreview();finishDemoPreview("Simulación sin respuesta; no se reintentará.");},310000)};
  demoNode("demoStatus").textContent="Solicitando simulación WSS…";
  demoNode("demoProgress").textContent="0 / —";demoNode("demoCurrent").textContent="—";demoNode("demoCancel").disabled=false;renderDemos();
  try {socket.send(JSON.stringify({tipo:"iniciar_demo_prueba",id_demo:id,request_id:rid}));}
  catch {finishDemoPreview("No se pudo solicitar la simulación.");$("recordStatus").textContent="No se pudo solicitar la simulación.";return false;}
  $("recordStatus").textContent="Solicitando DEMO "+id+" · "+selected.nombre;
  return true;
}
function cancelDemoPreview(includeExternal=false) {
  if(customerMode){if(demoPreview || includeExternal){const task=customerBridge?.cancelDemo(includeExternal);if(includeExternal)return task;void task?.catch(error=>{demoNode("demoStatus").textContent=error.message;});}return;}
  if(!demoPreview)return;
  if (guestSessionId) {
    demoPreview.cancelRequested = true;
    void updatePersistentDemo(demoPreview);
    return;
  }
  try {if(voiceAvailable())socket.send(JSON.stringify({tipo:"cancelar_demo_prueba",id_demo:demoPreview.id,request_id:demoPreview.rid}));}catch{}
  if(demoNode("demoStatus"))demoNode("demoStatus").textContent="Cancelación solicitada.";
}
async function startPersistentDemo(id) {
  const run = { id, busy: true };
  demoPreview = run;
  demoNode("demoStatus").textContent = "Iniciando simulación…";
  demoNode("demoProgress").textContent = "0 / —";
  demoNode("demoCurrent").textContent = "—";
  demoNode("demoCancel").disabled = false;
  renderDemos();
  try {
    showPersistentDemo(run, await api(guestPath("/demos/" + id + "/ejecuciones"), {method:"POST"}));
  } catch (error) {
    if (demoPreview === run) finishDemoPreview(error.message);
  } finally {
    run.busy = false;
    if (demoPreview === run && run.cancelRequested) void updatePersistentDemo(run);
  }
}
function showPersistentDemo(run, state) {
  if (demoPreview !== run) return;
  if (state.estado === "en_ejecucion") {
    run.executionId = state.id_ejecucion;
    demoNode("demoStatus").textContent = "DEMO en simulación";
    demoNode("demoProgress").textContent = state.indice + " / " + state.total_movimientos;
    demoNode("demoCurrent").textContent = (state.en_pausa ? "Pausa · " : "") + state.movimiento.comando;
    run.timer = setTimeout(() => void updatePersistentDemo(run), 300);
  } else {
    finishDemoPreview(state.estado === "finalizada" ? "Simulación finalizada." : "Simulación cancelada.");
  }
}
async function updatePersistentDemo(run) {
  if (demoPreview !== run || run.busy || !voiceAvailable()) return;
  clearTimeout(run.timer);
  run.busy = true;
  const cancelling = run.cancelRequested;
  run.cancelRequested = false;
  try {
    const path = "/demo-en-curso";
    const state = cancelling
      ? await api(guestPath(path + "/" + encodeURIComponent(run.executionId)), {method:"DELETE"})
      : await api(guestPath(path));
    showPersistentDemo(run, state);
  } catch (error) {
    if (demoPreview !== run) return;
    demoNode("demoStatus").textContent = error.message;
    // Continue polling the same execution after a transient failure.
    run.timer = setTimeout(() => void updatePersistentDemo(run), 1000);
  } finally {
    run.busy = false;
    if (demoPreview === run && run.cancelRequested) void updatePersistentDemo(run);
  }
}
function handleDemoEvent(m) {
  if(!demoPreview||m.simulacion!==true||m.id_vehiculo!==VEHICLE_ID)return;
  if(m.tipo==="demo_prueba_error" && !m.request_id){finishDemoPreview(m.mensaje||"Simulación rechazada.");return;}
  if(m.request_id!==demoPreview.rid||m.id_demo!==demoPreview.id)return;
  if(m.tipo==="demo_prueba_inicio"){demoNode("demoStatus").textContent=m.demo+" · Simulación";demoNode("demoProgress").textContent="0 / "+m.total_movimientos;$("recordStatus").textContent="DEMO "+m.id_demo+" iniciada · Solo simulación."; }
  if(m.tipo==="demo_prueba_movimiento"){if(movementRecord(m))renderMovementHistory();demoNode("demoProgress").textContent=m.indice+" / "+m.total_movimientos;demoNode("demoCurrent").textContent=m.comando+" · Código "+m.codigo;}
  if(m.tipo==="demo_prueba_fin")finishDemoPreview("Simulación finalizada · Sin movimiento físico.");
  if(m.tipo==="demo_prueba_cancelada")finishDemoPreview("Simulación cancelada.");
  if(m.tipo==="demo_prueba_error")finishDemoPreview(m.mensaje||"Simulación interrumpida.");
}

let deviceEpoch = 0;
let solMode = "off", recognizer = null, listenEpoch = 0, captureEpoch = 0;
let requestAbort = null;
let groqRequests = 0;
function diag(id, value) { $(id).textContent = String(value); }
function diagEvent(value) {
  diag("diagEvent", new Date().toLocaleTimeString("es-MX") + " · " + value);
  logActivity("Voz local", value);
}
function clearLocalText() {
  diag("diagTranscript", "—"); diag("diagConfidence", "—");
  diag("diagMatch", "—");
}
function localResultDiagnostic(result, intent) {
  diag("diagMatch", {wake:"Activación",sleep:"Desactivación",command:"Instrucción activa",ignore:"Sin coincidencia"}[intent]);
  if (!$("diagConsent").checked) return;
  diag("diagTranscript", String(result[0].transcript || "").slice(0,180));
  const confidence = result[0].confidence;
  diag("diagConfidence", typeof confidence === "number" && Number.isFinite(confidence) && confidence > 0 && confidence <= 1 ? Math.round(confidence*100)+" %" : "No informado");
}
function resetVoiceDiagnostics() {
  groqRequests = 0; diag("diagGroq",0); clearLocalText();
  diag("diagEngine","Sin iniciar"); diag("diagAudio","Sin detectar");
  diag("diagSpeech","Sin detectar"); diag("diagPackage","Sin verificar");
  diag("diagEvent","—"); diag("diagRestarts",0); diag("diagLevel","—");
  $("diagConsent").checked = false;
}

function localPhrase(text) {
  return String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9\s]/g," ").replace(/\s+/g," ").trim();
}
function solIntent(text, mode) {
  const phrase = localPhrase(text);
  if (/(^| )gracias sol( |$)/.test(phrase)) return "sleep";
  if (mode === "waiting" && (phrase === "sol" || phrase === "hola sol")) return "wake";
  if (mode === "active" && /^sol (?:abre|abrir|cierra|cerrar) (?:la |el )?(?:pala|cucharon|cazo)$/.test(phrase)) return "command";
  if (mode === "active" && /^sol (?:muestrame|muestra|consulta|lista|ejecuta|inicia|cancela|deten|que)\b/.test(phrase) && /\b(?:demos?|demostracion(?:es)?)\b/.test(phrase)) return "command";
  if (mode === "active" && phrase && !/(^| )sol( |$)/.test(phrase)) return "command";
  return "ignore";
}
function setSolMode(mode, detail) {
  solMode = mode;
  $("solState").textContent = mode === "active" ? "Activo" : mode === "waiting" ? "En espera" : "Micrófono apagado";
  $("solState").dataset.state = mode === "active" ? "ok" : "";
  recordLabel(mode === "off" ? "Habilitar Sol" : "Apagar micrófono");
  if (detail) $("recordStatus").textContent = detail;
}
function clearSolProposal() {
  proposal = null; proposalExecutable = false; showProposal(false);
}
function discardClip() {
  pcmClip = null; pcmLead = []; pcmLeadSamples = 0;
}
function sleepSol() {
  disarmDirectVoice();
  cancelDemoPreview();
  captureEpoch++;
  requestAbort?.abort();
  discardClip(); clearSolProposal();
  setSolMode("waiting", "En espera · Di «Sol» o «Hola Sol» para comenzar.");
  refreshVoiceControls();
}
function stopSol(detail = "Micrófono apagado.") {
  disarmDirectVoice();
  cancelDemoPreview();
  listenEpoch++; captureEpoch++;
  requestAbort?.abort();
  discardClip(); clearSolProposal();
  const cancel = modelLoadCancel; modelLoadCancel = null; if (cancel) cancel();
  recognizer = null;
  if (pcmNode) { pcmNode.onaudioprocess = null; try { pcmNode.disconnect(); } catch {} }
  if (pcmSource) { try { pcmSource.disconnect(); } catch {} }
  if (pcmMute) { try { pcmMute.disconnect(); } catch {} }
  pcmNode = pcmSource = pcmMute = null;
  const oldModel = voskModel; voskModel = null;
  if (oldModel) { try { oldModel.terminate(); } catch {} }
  mediaStream?.getTracks().forEach(t => t.stop()); mediaStream = null;
  stopWave();
  diag("diagEngine","Detenido"); diag("diagAudio","Inactivo"); diag("diagSpeech","Inactiva"); diag("diagLevel","—");
  clearLocalText(); $("diagConsent").checked = false;
  setSolMode("off", detail);
  refreshVoiceControls();
}
// WAV mono PCM16; the actual AudioContext rate is written into the header.
function encodeWav(blocks, rate) {
  const count = blocks.reduce((sum,b)=>sum+b.length,0);
  const bytes = new ArrayBuffer(44+count*2), view = new DataView(bytes);
  const tag=(offset,value)=>{for(let i=0;i<value.length;i++) view.setUint8(offset+i,value.charCodeAt(i));};
  tag(0,"RIFF"); view.setUint32(4,36+count*2,true); tag(8,"WAVE");
  tag(12,"fmt "); view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,1,true);
  view.setUint32(24,rate,true); view.setUint32(28,rate*2,true); view.setUint16(32,2,true); view.setUint16(34,16,true);
  tag(36,"data"); view.setUint32(40,count*2,true);
  let offset=44;
  for(const block of blocks) for(const sample of block) {
    const n=Number.isFinite(sample)?Math.max(-1,Math.min(1,sample)):0;
    view.setInt16(offset,n<0?n*32768:n*32767,true); offset+=2;
  }
  return new Blob([bytes],{type:"audio/wav"});
}
function collectActivePcm(samples, rate, rms) {
  if (solMode !== "active") return;
  // Only active mode has a bounded pre-roll. Never retain waiting audio.
  const block = new Float32Array(samples);
  if (!pcmClip) {
    if (rms < 0.006) {
      pcmLead.push(block); pcmLeadSamples += block.length;
      while (pcmLeadSamples > rate*0.45 && pcmLead.length) pcmLeadSamples -= pcmLead.shift().length;
      return;
    }
    clearSolProposal();
    pcmClip = {blocks:pcmLead, count:pcmLeadSamples, rate, epoch:captureEpoch, token, overflow:false, busyAtStart:interpreting||!!pendingTest};
    pcmLead=[]; pcmLeadSamples=0;
    diag("diagSpeech","Detectada");
    $("recordStatus").textContent = "Escuchando instrucción…";
  }
  if (!pcmClip.overflow) {
    if (pcmClip.count + block.length > rate*8) {
      pcmClip.blocks=[]; pcmClip.overflow=true;
      $("recordStatus").textContent="Instrucción demasiado larga; espera el final y repite.";
    } else { pcmClip.blocks.push(block); pcmClip.count+=block.length; }
  }
}
function handleVoskFinal(result) {
  const text=String(result?.text||"").trim();
  if (!text) { discardClip(); return; }
  const intent=solIntent(text,solMode);
  localResultDiagnostic([{transcript:text,confidence:undefined}],intent);
  diagEvent("Resultado local final: "+intent);
  diag("diagSpeech","Finalizada");
  // A final result containing the sleep phrase always wins over a command.
  if (intent==="sleep") { sleepSol(); return; }
  if (intent==="wake") {
    discardClip(); captureEpoch++;
    if(nativeRoot && voiceAvailable()){directVoice=true;directEpoch++;}
    setSolMode("active","Sol activo · Di una instrucción.");
    refreshVoiceControls();
    return;
  }
  const clip=pcmClip; discardClip();
  if (intent!=="command" || !clip || clip.overflow || clip.busyAtStart || interpreting || pendingTest || clip.epoch!==captureEpoch || clip.token!==token || !voiceAvailable() || document.hidden) return;
  const duration=Math.round(clip.count/clip.rate*1000);
  if (duration<150 || duration>8000) return;
  void submitAudio(encodeWav(clip.blocks,clip.rate),duration,clip.token,clip.epoch);
}
function awaitVoskModel(model) {
  return new Promise((resolve,reject)=>{
    let done=false;
    const finish=(error)=>{if(done)return;done=true;clearTimeout(timeout);modelLoadCancel=null;error?reject(error):resolve();};
    const timeout=setTimeout(()=>finish(Error("Tiempo de carga del modelo agotado")),120000);
    modelLoadCancel=()=>finish(Error("Carga cancelada"));
    model.on("load",m=>finish(m.result===true?null:Error("Vosk no pudo cargar el modelo")));
    model.on("error",()=>finish(Error("Error al cargar Vosk")));
    if(model.ready)finish(null);
  });
}
async function enableSol() {
  if (!voiceAvailable() || requestingMic || document.hidden) return;
  const AudioCtx=window.AudioContext||window.webkitAudioContext;
  if(!AudioCtx || !window.WebAssembly || !window.Worker || !navigator.mediaDevices?.getUserMedia || !window.Vosk?.Model) {
    diag("diagEngine","No disponible");
    setSolMode("off","Motor Vosk o capacidades de audio no disponibles. Comprueba la publicación y el navegador.");
    return;
  }
  const epoch=++listenEpoch, expectedToken=token;
  const current=()=>epoch===listenEpoch && token===expectedToken && voiceAvailable() && !document.hidden;
  requestingMic=true; refreshVoiceControls();
  try {
    // Start/resume within the user's click, necessary for Safari.
    audioContext=new AudioCtx();
    const ctx=audioContext;
    await ctx.resume();
    if(!current())return;
    diag("diagEngine","Solicitando micrófono");
    const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true},video:false});
    if(!current()){stream.getTracks().forEach(t=>t.stop());return;}
    mediaStream=stream;
    for(const track of stream.getAudioTracks()) track.addEventListener("ended",()=>{if(current())stopSol("El micrófono se desconectó.");});
    diag("diagEngine","Cargando Vosk"); diag("diagPackage","Cargando modelo español (~39 MB)");
    $("recordStatus").textContent="Cargando motor local de español…";
    const model=new window.Vosk.Model(new URL(nativeRoot ? "./voice-assistant/assets/vosk/vosk-model-small-es-0.42.tar.gz" : "./assets/vosk/vosk-model-small-es-0.42.tar.gz",document.baseURI).href,-2);
    voskModel=model;
    await awaitVoskModel(model);
    if(!current())return;
    if(ctx.state!=="running")throw Error("Audio suspendido; vuelve a habilitar Sol");
    const sr=new model.KaldiRecognizer(ctx.sampleRate); recognizer=sr;
    const live=()=>current()&&recognizer===sr&&voskModel===model;
    model.on("error",()=>{if(live())stopSol("Error del motor Vosk. Habilita Sol nuevamente.");});
    sr.on("result",m=>{if(live())handleVoskFinal(m.result);});
    // Partial text is not used to activate or dispatch commands.
    sr.on("partialresult",m=>{if(live()&&m.result?.partial)diag("diagSpeech","Detectada");});
    pcmSource=ctx.createMediaStreamSource(stream);
    pcmNode=ctx.createScriptProcessor(4096,1,1);
    pcmMute=ctx.createGain(); pcmMute.gain.value=0;
    pcmNode.onaudioprocess=e=>{
      if(!live())return;
      const data=e.inputBuffer.getChannelData(0);
      const rms=Math.sqrt(data.reduce((sum,v)=>sum+v*v,0)/data.length);
      diag("diagLevel",Math.round(rms*100)+" % RMS");
      diag("diagAudio",rms>=0.006?"Sonido detectado":"Activo · silencio");
      collectActivePcm(data,ctx.sampleRate,rms);
      try { sr.acceptWaveform(e.inputBuffer); } catch { stopSol("Error al procesar audio local."); }
    };
    ctx.addEventListener("statechange",()=>{if(live()&&ctx.state!=="running")stopSol("Audio suspendido por el navegador. Habilita Sol nuevamente.");});
    pcmSource.connect(pcmNode); pcmNode.connect(pcmMute); pcmMute.connect(ctx.destination);
    diag("diagPackage","Disponible · Vosk ES 0.42"); diag("diagEngine","Escuchando localmente · Vosk"); diagEvent("Motor Vosk iniciado");
    setSolMode("waiting","En espera · Di «Sol» o «Hola Sol» para comenzar.");
    startWave(stream,ctx);
  } catch(e){if(epoch===listenEpoch)stopSol("No se pudo habilitar Sol: "+e.message);}
  finally{requestingMic=false;refreshVoiceControls();}
}
let historyRequest=0, historyAbort=null;
function setRdsState(text, detail, state = "") {
  if (!nativeRoot) return;
  serviceState("rdsState", text, state);
  $("rdsDetail").textContent = detail;
}
function clearRdsHistory() {
  setRdsState("Sin verificar", "Esperando consulta del historial");
  historyRequest++; historyAbort?.abort(); historyAbort=null;
  $("rdsHistory").replaceChildren();
  $("rdsCount").textContent="— / "+(nativeRoot?5:10);
  $("rdsHistoryStatus").textContent="Conecta para consultar RDS.";
  $("refreshHistory").disabled=true;
}
function historyStamp(value) {
  // MySQL can return a naive timestamp. Do not invent its time zone.
  if(typeof value!=="string")return {day:"—",time:"—"};
  if(/(?:Z|[+-]\d{2}:\d{2})$/i.test(value))return movementDate(value);
  const m=/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.\d+)?$/.exec(value);
  return m?{day:m[3]+"/"+m[2]+"/"+m[1],time:m[4]}:{day:"—",time:"—"};
}
function persistedRows(data) {
  if(data?.id_vehiculo!==VEHICLE_ID||!Array.isArray(data.movimientos))throw Error("Respuesta de historial inválida");
  const seen=new Set();
  return data.movimientos.filter(r=>{
    if(r?.id_vehiculo!==VEHICLE_ID||!Number.isInteger(r.id_historial)||seen.has(r.id_historial))return false;
    seen.add(r.id_historial);return true;
  }).slice(0,nativeRoot?5:10);
}
function renderRdsHistory(rows) {
  const body=$("rdsHistory");body.replaceChildren();
  $("rdsCount").textContent=rows.length+" / "+(nativeRoot?5:10);
  if(!rows.length){
    const tr=document.createElement("tr"),td=document.createElement("td");
    td.colSpan=4;td.className="history-empty";td.textContent="No hay registros en RDS.";tr.append(td);body.append(tr);return;
  }
  for(const r of rows){
    const tr=document.createElement("tr");
    const stamp=historyStamp(r.fecha_hora);
    for(const value of [r.comando?.replaceAll("_"," ")||"Comando no disponible",r.codigo??"—",r.origen||"—",stamp.day+" · "+stamp.time]){
      const td=document.createElement("td");td.textContent=String(value);tr.append(td);
    }
    body.append(tr);
  }
}
async function loadRdsHistory() {
  if(!voiceAvailable())return;
  const expected=token, serial=++historyRequest;
  historyAbort?.abort();const abort=new AbortController();historyAbort=abort;
  $("refreshHistory").disabled=true;
  $("rdsHistoryStatus").textContent="Consultando Amazon RDS…";
  setRdsState("Verificando…", "Consultando historial");
  const current=()=>serial===historyRequest&&token===expected&&voiceAvailable()&&!abort.signal.aborted;
  try {
    const data=await api(customerMode ? customerPath("/historial") : "/invitado/vehiculos/"+VEHICLE_ID+"/historial",{signal:abort.signal});
    if(!current())return;
    renderRdsHistory(persistedRows(data));
    setRdsState("Conectado", "Consulta exitosa · "+new Date().toLocaleTimeString("es-MX"), "ok");
    $("rdsHistoryStatus").textContent="Fuente: Amazon RDS · Actualizado "+new Date().toLocaleTimeString("es-MX");
  }catch{
    if(current()) {
      setRdsState("Sin verificar", "Error al consultar historial", "error");
      $("rdsHistoryStatus").textContent="No se pudo actualizar RDS. Los registros visibles, si existen, pueden estar desactualizados.";
    }
  }finally{
    if(current()){$("refreshHistory").disabled=false;historyAbort=null;}
  }
}
let customerLatestVersion = 0, customerLatestTime = -Infinity;
function customerLatestRecord(message, vehicleId, snapshot = false) {
  if (!message || message.id_vehiculo !== vehicleId) return null;
  if (!snapshot && !["estado_inicial","movimiento","demo_movimiento"].includes(message.tipo)) return null;
  if (typeof message.comando !== "string" || !message.comando.trim() || !Number.isInteger(message.codigo)) return null;
  const initial = snapshot || message.tipo === "estado_inicial";
  const timestamp = initial ? message.fecha_actualizacion || message.marca_temporal : message.marca_temporal;
  if (!initial && !Number.isFinite(Date.parse(timestamp))) return null;
  return {command:message.comando, code:message.codigo, commandId:Number.isInteger(message.id_comando)?message.id_comando:null,
    origin:initial?"Estado registrado":message.tipo==="demo_movimiento"?"DEMO "+(message.id_demo??""):message.origen||"CONTROL",
    timestamp, snapshot:initial, simulated:false};
}
function resetCustomerLatest() {
  customerLatestVersion++; customerLatestTime=-Infinity;
  movementHistory.length=0; seenMovementIds.clear(); renderMovementHistory();
}
function applyCustomerLatest(record) {
  if (!record) return false;
  const time=Date.parse(record.timestamp);
  if (!record.snapshot && time<customerLatestTime) return false;
  if (!record.snapshot && Number.isFinite(time)) customerLatestTime=time;
  customerLatestVersion++;
  movementHistory.length=0; movementHistory.push(record); renderMovementHistory();
  return true;
}
async function refreshCustomerLatest() {
  if(!customerMode || !voiceAvailable())return;
  const version=customerLatestVersion, id=VEHICLE_ID, expected=token, bridge=customerBridge;
  try {
    const state=await api(customerPath("/estado"));
    if(version!==customerLatestVersion||id!==VEHICLE_ID||expected!==token||bridge!==customerBridge||!voiceAvailable())return;
    applyCustomerLatest(customerLatestRecord(state,id,true));
  } catch { /* Preserve the last valid event on a failed read. */ }
}
const movementHistory = [];
const seenMovementIds = new Set();

function movementRecord(message) {
  if (!message || message.id_vehiculo !== VEHICLE_ID) return null;
  const isDemo=message.tipo==="demo_prueba_movimiento";
  if (message.tipo !== "movimiento" && message.tipo !== "movimiento_prueba" && !isDemo) return null;
  if ((message.tipo === "movimiento_prueba" || isDemo) && message.simulacion !== true) return null;
  if (isDemo && (!demoPreview || message.request_id!==demoPreview.rid || message.id_demo!==demoPreview.id || message.confirmacion_fisica!==false || message.estado_persistido!==false)) return null;
  if (typeof message.event_id !== "string" || !message.event_id.trim()
      || typeof message.comando !== "string" || !message.comando.trim()
      || !Number.isInteger(message.codigo) || !Number.isInteger(message.id_comando)) return null;
  if (seenMovementIds.has(message.event_id)) return null;
  seenMovementIds.add(message.event_id);
  const record = {
    id:message.event_id, command:message.comando, code:message.codigo,
    commandId:message.id_comando, origin:isDemo?"DEMO "+message.id_demo:typeof message.origen === "string" ? message.origen : "No indicado",
    demoId:isDemo?message.id_demo:null, demoName:isDemo?String(message.demo||""):"",
    simulated:isDemo||message.tipo === "movimiento_prueba", timestamp:message.marca_temporal
  };
  movementHistory.unshift(record);
  if (movementHistory.length > 10) movementHistory.pop();
  return record;
}
function movementDate(value) {
  const date = typeof value === "string" && /(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? new Date(value) : null;
  if (!date || !Number.isFinite(date.getTime())) return {day:"—", time:"—"};
  return {day:date.toLocaleDateString("es-MX"), time:date.toLocaleTimeString("es-MX",{hour12:false})};
}
function renderMovementHistory() {
  const latest = movementHistory[0];
  if (!nativeRoot) $("historyCount").textContent = movementHistory.length + " / 10";
  $("latestSymbol").textContent = latest ? commandSymbol(latest.command) : "—";
  $("latestCommand").textContent = latest ? latest.command.replaceAll("_"," ") : "Sin movimientos";
  $("latestMeta").textContent = latest ? "Código " + latest.code + (latest.commandId == null ? "" : " · ID " + latest.commandId) + " · " + latest.origin : "Esperando un evento WSS.";
  $("latestKind").hidden = !latest;
  $("latestKind").textContent = latest ? (latest.simulated ? (latest.demoId?"Simulación WSS · "+latest.demoName+" · Sin movimiento físico":"Prueba WSS · Sin movimiento físico") : (latest.snapshot ? "Último estado registrado · Sin confirmación física" : "Evento de movimiento · Sin confirmación física")) : "";
  $("latestKind").dataset.kind = latest?.simulated ? "test" : "physical";
  const stamp = latest?.snapshot ? historyStamp(latest.timestamp) : movementDate(latest?.timestamp);
  $("latestDate").textContent = stamp.day;
  $("latestTime").textContent = stamp.time;
  const body = $("movementHistory");
  if (!body) return;
  body.replaceChildren();
  if (!latest) {
    const row = document.createElement("tr"), cell = document.createElement("td");
    cell.colSpan = 4; cell.className = "history-empty";
    cell.textContent = "Sin eventos de movimiento en esta sesión.";
    row.append(cell); body.append(row); return;
  }
  movementHistory.forEach((item, index) => {
    const row = document.createElement("tr");
    const number = document.createElement("td"); number.textContent = String(index + 1);
    const name = document.createElement("td");
    const label = document.createElement("strong"); label.textContent = item.command.replaceAll("_"," ");
    const kind = document.createElement("small"); kind.className = "event-kind";
    kind.dataset.kind = item.simulated ? "test" : "physical";
    kind.textContent = item.simulated ? (item.demoId?"DEMO "+item.demoId+" · Prueba":"Prueba") : "Evento físico";
    name.append(label, kind);
    const code = document.createElement("td"); code.textContent = String(item.code);
    const time = document.createElement("td"), when = movementDate(item.timestamp);
    time.textContent = when.time;
    const day = document.createElement("small"); day.textContent = when.day; time.append(day);
    row.append(number, name, code, time); body.append(row);
  });
}
function resetMovementHistory() {
  movementHistory.length = 0; seenMovementIds.clear(); renderMovementHistory();
}
function logActivity(kind, message) {
  const item = document.createElement("li");
  item.textContent = new Date().toLocaleTimeString("es-MX") + " · " + kind + " · " + message;
  const list = $("activityLog");
  list.prepend(item);
  while (list.children.length > 40) list.lastElementChild.remove();
}
function serviceState(id, text, state = "") {
  $(id).textContent = text;
  $(id).dataset.state = state;
  if (id === "wsState") {
    $("monitorWsState").textContent = "WSS · " + text;
    $("monitorWsState").dataset.state = state;
  }
}
function showProposal(visible) {
  $("proposal").hidden = !visible;
  $("proposalEmpty").hidden = visible;
}
function idleWave() {
  const canvas = $("waveform"), ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#73859e";
  for (let x = 4; x < canvas.width; x += 10) ctx.fillRect(x, canvas.height / 2 - 1, 4, 2);
}
function stopWave() {
  cancelAnimationFrame(waveFrame);
  waveFrame = 0;
  if (audioContext) audioContext.close().catch(() => {});
  audioContext = null;
  $("recordButton").classList.remove("recording");
  idleWave();
}
function startWave(stream, existingContext) {
  $("recordButton").classList.add("recording");
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    audioContext = existingContext;
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 256;
    audioContext.createMediaStreamSource(stream).connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    const canvas = $("waveform"), ctx = canvas.getContext("2d");
    if (!ctx) return;
    const draw = () => {
      analyser.getByteTimeDomainData(samples);

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.strokeStyle = "#a3e635";
      ctx.lineWidth = 2;
      ctx.beginPath();
      samples.forEach((sample, i) => {
        const x = i * canvas.width / (samples.length - 1), y = sample * canvas.height / 256;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();
      waveFrame = requestAnimationFrame(draw);
    };
    draw();
  } catch { /* Waveform is optional; do not close recognition context. */ }
}
function recordLabel(text) {
  $("recordLabel").textContent = text;
  $("recordButton").setAttribute("aria-label", text);
}
function commandSymbol(name) {
  const key = String(name).toUpperCase();
  if (key==="PALA_IZQUIERDA") return "↤";
  if (key==="PALA_DERECHA") return "↦";
  if (key==="DETENER"||key==="DETENER_TODO") return "■";
  if (/PALA|BRAZO/.test(key)) return /BAJAR|CERRAR|DERECHA/.test(key) ? "↘" : "↗";
  if (/AVANZAR/.test(key)) return "↑";
  if (/RETROCEDER/.test(key)) return "↓";
  if (/IZQUIERDA/.test(key)) return "←";
  if (/DERECHA/.test(key)) return "→";
  if (/LUZ|LUCES/.test(key)) return "☼";
  if (/MUTE|SONIDO/.test(key)) return "♪";
  if (/VELOCIDAD/.test(key)) return "◴";
  if (/ENCEND|APAG|POWER/.test(key)) return "⏻";
  return "◇";
}
idleWave();
logActivity("Sistema", "Preparado. Esperando conexión.");

function status(text, detail = "", ok = false) {
  $("statusText").textContent = text;
  $("detailText").textContent = detail;
  $("statusDot").classList.toggle("ready", ok);
  logActivity("Sesión", text);
}
async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const started = performance.now();
  let response;
  try {
    response = await fetch(API + path, {...options, headers, cache:"no-store", mode:"cors", credentials:"omit"});
  } catch (error) {
    serviceState("apiState", "Sin respuesta", "error");
    $("apiLatency").textContent = "— ms";
    logActivity("HTTP", "Sin respuesta: " + path);
    throw error;
  }
  serviceState("apiState", response.ok ? "Respuesta OK" : "HTTP " + response.status, response.ok ? "ok" : "error");
  $("apiLatency").textContent = Math.round(performance.now() - started) + " ms";
  logActivity("HTTP", (options.method || "GET") + " " + path + " · " + response.status);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data?.error?.mensaje || data?.detail || `HTTP ${response.status}`;
    const code = data?.error?.codigo;
    const error = new Error(path === "/voice/interpret" && typeof code === "string" && code.startsWith("GROQ_") ? `${message} [${code}]` : message);
    error.status = response.status;
    throw error;
  }
  return data;
}
function guestPath(path = "", sessionId = guestSessionId) {
  return "/invitado/v2/sesiones/" + encodeURIComponent(sessionId) + path;
}
async function releaseToken(accessToken, sessionId = guestSessionId) {
  if (customerMode || !accessToken) return;
  try {
    await fetch(API + (sessionId ? guestPath("", sessionId) : "/invitado/sesion-control"), {
      method:"DELETE", headers:{Authorization:`Bearer ${accessToken}`},
      cache:"no-store", mode:"cors", credentials:"omit", keepalive:true
    });
  } catch { /* El servidor libera el lease al cerrar WSS o al vencer el TTL. */ }
}
function voiceAvailable() {
  return voiceSession && !!token && (customerMode ? customerContext()?.token === token : socket?.readyState === WebSocket.OPEN);
}
function customerCanExecute(name, context = customerContext()) {
  if (!context) return false;
  if (name === "ENCENDIDO") return context.powerReady === true;
  if (name === "DETENER" || name === "DETENER_TODO") return context.stopReady === true;
  return context.ready === true;
}
function customerBlockReason(ctx) {
  if (!ctx) return "Sesión no disponible";
  if (!ctx.apiReady) return "API no disponible";
  if (!ctx.rdsReady) return "RDS no disponible según CONTROL";
  if (!ctx.vehicleActive) return "Vehículo no activo";
  if (!ctx.espReady) return "ESP8266 no lista para el vehículo";
  if (!ctx.stopAvailable) return "Falta DETENER en el catálogo";
  if (!ctx.powerAvailable && !ctx.powerEnabled) return "Falta ENCENDIDO en el catálogo";
  if (ctx.demoActive) return "DEMO activa";
  if (ctx.busy) return "Control ocupado";
  if (!ctx.powerEnabled) return "Control deshabilitado";
  return "";
}
function dispatchState(message) {
  if(nativeRoot && $("solDispatchState")) $("solDispatchState").textContent=message;
}
function refreshVoiceControls() {
  $("recordButton").disabled = !voiceAvailable();
  const canExecute = customerMode ? customerCanExecute(proposal?.comando) : ready;
  $("confirmButton").hidden = customerMode ? !proposal : !(proposalExecutable && ready);
  $("confirmButton").disabled = !voiceAvailable() || busy || !!pendingTest || !proposal || !proposalExecutable || !canExecute;
  $("confirmButton").textContent = "Confirmar y ejecutar";
  $("rejectButton").textContent = proposalExecutable && canExecute ? "Descartar" : "Cerrar propuesta";
  if(nativeRoot && directVoice && (!voiceAvailable() || solMode!=="active" || !customerContext()?.espReady || !customerContext()?.apiReady || !customerContext()?.rdsReady)) disarmDirectVoice();
  if(customerMode && $("controlPowerState")) {
    const ctx = customerContext();
    const reason=customerBlockReason(ctx);
    $("controlPowerState").textContent = reason || "Control habilitado";
    if(nativeRoot && $("solPowerButton")){
      $("solPowerButton").textContent=powerPending?"Procesando…":ctx?.powerEnabled?"Deshabilitar control vehicular":"Habilitar control vehicular";
      $("solPowerButton").disabled=powerPending || busy || !voiceAvailable() || !ctx?.powerReady || !ctx?.powerAvailable;
    }
  }
}
function revokeVoiceSession() {
  stopSol();
  demoCatalog=[]; finishDemoPreview("Sesión desconectada.");
  if (pendingTest) {
    clearTimeout(pendingTest.timer);
    pendingTest = null;
    $("recordStatus").textContent = "Sesión perdida; prueba WSS sin confirmar. No se reenviará.";
  }
  voiceSession = false;
  clearRdsHistory();
  proposal = null;
  proposalExecutable = false;
  showProposal(false);
  refreshVoiceControls();
}
function controlsEnabled(value) {
  ready = value;
  refreshStopControl();
  if (!value && !customerMode) { proposalExecutable = false; deviceEpoch++; }
  refreshVoiceControls();
}
function connectPersistentSol(session) {
  guestSessionId = session.id_sesion;
  token = session.access_token;
  const url = new URL(API + "/invitado/v2/ws/sesiones/" + encodeURIComponent(guestSessionId));
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  socket = new WebSocket(url, ["bearer", token]);
  const connection = socket;
  let heartbeat;
  let demosAllowed = false;
  connection.onopen = () => {
    serviceState("wsState", "Conectado", "ok");
    $("disconnectButton").hidden = false;
    $("connectButton").textContent = "Sesión conectada";
    heartbeat = setInterval(() => {
      if (connection.readyState === WebSocket.OPEN) connection.send("ping");
    }, 5000);
  };
  connection.onmessage = event => {
    let message;
    try { message = JSON.parse(event.data); } catch { connection.close(); return; }
    if (message.tipo !== "sesion" || message.simulacion !== true ||
        message.control_fisico_habilitado !== false || message.permisos?.sol !== true) {
      connection.close();
      return;
    }
    if (!voiceSession) {
      voiceSession = true;
      status("Asistente disponible", "Activa el micrófono para dar órdenes en simulación.");
      $("rdsHistoryStatus").textContent = "Historial persistente no disponible en esta sesión de simulación.";
      refreshVoiceControls();
    }
    if (message.permisos.demos === true && !demosAllowed) void loadDemos();
    if (message.permisos.demos !== true && demosAllowed) {
      demoCatalog = [];
      finishDemoPreview("Permiso de DEMOS retirado.");
    }
    demosAllowed = message.permisos.demos === true;
  };
  connection.onclose = async () => {
    clearInterval(heartbeat);
    revokeVoiceSession();
    serviceState("wsState", "Desconectado");
    $("disconnectButton").hidden = true;
    const accessToken = token, sessionId = guestSessionId;
    token = guestSessionId = null;
    status("Sesión cerrada");
    await releaseToken(accessToken, sessionId);
    $("connectButton").disabled = false;
    $("connectButton").textContent = "Conectar de nuevo";
  };
}
function disconnectCustomer(){
  if(nativeRoot && !token && !voiceSession)return;
  clearInterval(customerPoll); customerPoll=null; revokeVoiceSession(); controlsEnabled(false); token=null; resetCustomerLatest();
  $("disconnectButton").hidden=true; $("connectButton").disabled=false;
  $("connectButton").textContent="Conectar SOL"; serviceState("wsState","Desconectado");
}
async function startCustomerSession(){
  try{customerBridge=nativeRoot?window.__CONTROL_SOL__:window.parent!==window?window.parent.__CONTROL_SOL__:null;}catch{customerBridge=null;}
  const ctx=customerContext();
  if(!ctx?.token||!Number.isSafeInteger(ctx.vehicleId)){status("Sesión no disponible","Abre SOL desde CONTROL.");return;}
  if(voiceSession && token===ctx.token && VEHICLE_ID===ctx.vehicleId)return;
  resetCustomerLatest(); dispatchState("Sin órdenes enviadas en esta sesión.");
  VEHICLE_ID=ctx.vehicleId; token=ctx.token; $("vehicleName").textContent=ctx.name||"Vehículo "+VEHICLE_ID;
  $("connectButton").disabled=true;
  try{
    commands=(await api(customerPath("/comandos"))).filter(c=>c.activo);
    if(customerContext()?.token!==token || !token || customerContext()?.vehicleId!==VEHICLE_ID)throw Error("La sesión cambió.");
    stopCommand=commands.find(c=>["DETENER","DETENER_TODO"].includes(c.nombre));
    voiceSession=true; $("disconnectButton").hidden=false; $("connectButton").textContent="SOL conectado";
    serviceState("wsState","Compartido con CONTROL","ok"); controlsEnabled(ctx.ready); refreshVoiceControls();
    status("Asistente disponible","Di «Hola Sol» para activar el envío directo de movimientos autorizados.");
    void loadDemos(); void loadRdsHistory(); void refreshCustomerLatest();
    customerPoll=setInterval(()=>{
      const state=customerContext();
      if(!state||state.token!==token||state.vehicleId!==VEHICLE_ID){disconnectCustomer();return;}
      if(state.ready!==ready)controlsEnabled(state.ready);
      refreshVoiceControls(); refreshStopControl();
      if(demoPreview&&state.demoActive){demoNode("demoStatus").textContent="DEMO en ejecución";demoNode("demoProgress").textContent=state.demoOrder+" / "+state.demoTotal;}
    },250);
  }catch(error){disconnectCustomer();status("No se pudo conectar SOL",error.message);}
}
function receiveCustomerEvent(m){
  if(!voiceAvailable()||m?.id_vehiculo!==VEHICLE_ID)return;
  applyCustomerLatest(customerLatestRecord(m,VEHICLE_ID));
  if(m.tipo==="movimiento")void loadRdsHistory();
  if(["demo_fin","demo_cancelada","demo_error"].includes(m.tipo))void refreshCustomerLatest();
  if(m.tipo==="demo_movimiento"&&demoPreview)demoNode("demoCurrent").textContent=m.comando||"—";
  if(["demo_fin","demo_cancelada","demo_error"].includes(m.tipo)&&demoPreview)finishDemoPreview(m.tipo==="demo_fin"?"DEMO finalizada.":"DEMO detenida.");
}
if(customerMode){
  $("vehicleName").textContent="Vehículo asignado";
  (nativeRoot||document).querySelector(".intro .eyebrow").textContent="INTERFAZ DE CONTROL / USUARIO";
  (nativeRoot||document).querySelector(".privacy-note").textContent="Di «Sol» o «Hola Sol» para activar y «Gracias Sol» para volver a espera. Solo las instrucciones activas se envían a Groq. Las órdenes físicas requieren confirmación.";
  $("connectButton").textContent="Conectar SOL";
  $("detailText").textContent="Se utiliza la sesión de CONTROL y el vehículo seleccionado.";
  if(nativeRoot){
    $("solPowerButton").addEventListener("click",async()=>{
      const ctx=customerContext();
      if(powerPending||busy||!voiceAvailable()||!ctx?.powerReady||!ctx?.powerAvailable)return;
      if(!window.confirm(ctx.powerEnabled?"¿Deshabilitar el control y solicitar apagado?":"¿Enviar ENCENDIDO al vehículo? Comprueba que la zona esté despejada y que el estado físico permita alternar el encendido."))return;
      disarmDirectVoice(); clearSolProposal(); powerPending=true; refreshVoiceControls();
      dispatchState("Enviando ENCENDIDO por CONTROL…");
      try{
        const result=await customerBridge.togglePower(ctx.powerEnabled);
        dispatchState("API aceptó ENCENDIDO · RDS registrado · clientes WSS notificados: "+result.clientes_notificados+" · sin confirmación física.");
        void loadRdsHistory();void refreshCustomerLatest();
        $("recordStatus").textContent=ctx.powerEnabled?"Control deshabilitado.":"Control habilitado. Di «Hola Sol» para activar el control por voz.";
      }catch(error){dispatchState("No se confirmó ENCENDIDO: "+error.message);$("recordStatus").textContent=error.message;}
      finally{powerPending=false;refreshVoiceControls();refreshStopControl();}
    });
    (nativeRoot||document).querySelector(".privacy-note").textContent="Di «Hola Sol» para activar el control por voz. Los comandos válidos de movimiento, encendido, luces, sonido y velocidad se envían automáticamente cuando el control lo permite. Luces, sonido y velocidad alternan su estado; las DEMOS conservan la confirmación. «Gracias Sol» vuelve al modo de espera.";
  }
  (nativeRoot||document).querySelector(".monitor-panel .catalog-label").textContent="Vehículo asignado";
  const label=$("demoTitle").parentElement.parentElement.querySelector(".catalog-label");if(label)label.textContent="DEMOS asignadas";
  if(!nativeRoot) window.addEventListener("message",event=>{
    if(event.origin!==location.origin||event.source!==window.parent||event.data?.type!=="control-sol-event")return;
    receiveCustomerEvent(event.data.message);
  });
}
async function startSession() {
  if(customerMode){if(!token)await startCustomerSession();return;}
  if (token || socket?.readyState === WebSocket.CONNECTING || socket?.readyState === WebSocket.OPEN) return;
  const connectButton = $("connectButton");
  const disconnectButton = $("disconnectButton");
  connectButton.disabled = true;
  connectButton.textContent = "Conectando…";
  status("Solicitando sesión temporal", "No se activará el micrófono hasta que habilites Sol.");
  try {
    const availability = await api("/invitado/v2/disponibilidad").catch(error => {
      if (error.status !== 404) throw error;
      return {};
    });
    if (availability.simulacion === true) {
      if (!availability.habilitado || !availability.modulos?.includes("sol")) {
        throw new Error("SOL no está habilitado para invitados.");
      }
      const session = await api("/invitado/v2/sesiones", {
        method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({modulo:"sol"})
      });
      resetMovementHistory();
      resetVoiceDiagnostics();
      connectPersistentSol(session);
      return;
    }
    const session = await api("/invitado/sesion-control", {
      method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({id_vehiculo:VEHICLE_ID})
    });
    token = session.access_token;
    resetMovementHistory(); resetVoiceDiagnostics();
    socket = new WebSocket("wss://44.196.22.143:8000" + session.websocket, ["guest-control", token]);
    socket.onopen = async () => {
      serviceState("wsState", "Conectado", "ok");
      logActivity("WSS", "Conexión del navegador abierta");
      disconnectButton.hidden = false;
      status("Sesión conectada", "Consultando catálogo; la voz no requiere placa física.", false);
      connectButton.textContent = "Sesión conectada";
      const currentSocket = socket, currentToken = token;
      try {
        commands = (await api(`/invitado/vehiculos/${VEHICLE_ID}/comandos`)).filter(c => c.activo);
        stopCommand = commands.find(c => ["DETENER", "DETENER_TODO"].includes(c.nombre.trim().toUpperCase())) || null;
        refreshStopControl();
        if (socket === currentSocket && token === currentToken && socket?.readyState === WebSocket.OPEN && $("wsState").textContent === "Conectado") {
          voiceSession = true;
          void loadDemos();
          void loadRdsHistory();
          refreshVoiceControls();
          if (!ready) status("Asistente disponible", "Puedes grabar sin placa. Los movimientos físicos están bloqueados.");
        }
      } catch (e) { revokeVoiceSession(); status("No se pudo cargar el catálogo", e.message); }
    };
    socket.onmessage = (event) => {
      let message; try { message = JSON.parse(event.data); } catch { return; }
      if (!message || typeof message !== "object") return;
      if (message.id_vehiculo != null && message.id_vehiculo !== VEHICLE_ID) return;
      if (typeof message.tipo === "string" && message.tipo.startsWith("demo_prueba_")) {handleDemoEvent(message); return;}
      if (movementRecord(message)) renderMovementHistory();
      if(message.tipo==="movimiento" && message.id_vehiculo===VEHICLE_ID && message.simulacion!==true)void loadRdsHistory();
      logActivity("WSS", String(message.tipo || "Evento recibido"));
      if (message.tipo === "movimiento_prueba" || message.tipo === "error_prueba_voz") {
        logActivity("WSS", JSON.stringify(message));
        if (pendingTest && message.request_id === pendingTest.id) {
          clearTimeout(pendingTest.timer);
          pendingTest = null;
          $("recordStatus").textContent = message.tipo === "movimiento_prueba" && message.simulacion === true
            ? "Evento automático WSS recibido. Sin movimiento físico ni escritura en RDS." + (proposalExecutable && ready ? " La ejecución física requiere confirmación." : "")
            : "Prueba WSS rechazada.";
          refreshVoiceControls();
        }
        return;
      }
      if (message.tipo === "dispositivo_listo" && message.id_vehiculo === VEHICLE_ID) {
        status("Excavadora lista", "Control autorizado y conexión con la placa confirmada.", true);
        controlsEnabled(true);
      } else if (message.tipo === "dispositivo_offline" || message.tipo === "dispositivo_desvinculado") {
        status("Excavadora desconectada", "Puedes usar la voz si la sesión sigue activa. Movimientos físicos bloqueados.");
        controlsEnabled(false);
      } else if (message.tipo === "error") {
        status("Error del servidor", message.mensaje || "La sesión fue rechazada.");
        serviceState("wsState", "Error", "error");
        revokeVoiceSession();
        controlsEnabled(false);
      } else if (message.tipo === "estado_inicial") {
        if (!ready) status("Sesión abierta", "La voz no requiere placa; la placa solo es necesaria para mover.");
      }
    };
    socket.onclose = async () => {
      serviceState("wsState", "Desconectado");
      logActivity("WSS", "Conexión cerrada");
      revokeVoiceSession();
      controlsEnabled(false);
      const oldToken = token;
      token = null;
      await releaseToken(oldToken);
      disconnectButton.hidden = true;
      connectButton.disabled = false;
      connectButton.textContent = "Conectar de nuevo";
      status("Sesión cerrada", "Puedes volver a conectar cuando la placa esté disponible.");
    };
    socket.onerror = () => {
      serviceState("wsState", "Error", "error");
      revokeVoiceSession();
      controlsEnabled(false);
      status("Error de WebSocket", "Comprueba la conexión segura con el servidor.");
    };
  } catch (e) {
    const oldToken = token;
    token = null;
    await releaseToken(oldToken);
    guestSessionId = null;
    connectButton.disabled = false;
    connectButton.textContent = "Intentar de nuevo";
    revokeVoiceSession();
    status("No fue posible iniciar", e.message);
  }
}
$("connectButton").addEventListener("click", startSession);
$("disconnectButton").addEventListener("click", () => {
  if(customerMode){disconnectCustomer();return;}
  revokeVoiceSession();
  controlsEnabled(false);
  if (socket && socket.readyState < WebSocket.CLOSING) socket.close(1000, "Sesión cerrada por el usuario");
});
function refreshStopControl() {
  $("stopButton").disabled = !(customerMode ? customerCanExecute("DETENER") : ready) || !stopCommand;
}
async function sendCommand(command, isStop = false) {
  if (guestSessionId || !token || !(customerMode ? customerCanExecute(command.nombre) : ready) || (!isStop && (busy || powerPending))) {
    if(customerMode){const reason=customerBlockReason(customerContext())||"Orden pendiente o sesión no disponible";dispatchState("Bloqueada antes de enviar: "+reason);status("Orden bloqueada",reason);}
    return;
  }
  if (!isStop) { busy = true; refreshVoiceControls(); }
  try {
    if(customerMode){
      dispatchState("Enviando "+command.nombre+" mediante API de CONTROL…");
      const result=await customerBridge.command(command);
      if(result?.ignored || result?.duplicate) throw Error("Orden no enviada; existe otra operación pendiente.");
      void loadRdsHistory();void refreshCustomerLatest();
      if(Number.isInteger(result?.clientes_notificados)){
        dispatchState("API aceptó "+command.nombre+" · RDS registrado · clientes WSS notificados: "+result.clientes_notificados+" · sin confirmación física.");
        status("Orden aceptada por API", "Clientes WSS notificados: "+result.clientes_notificados+". Sin confirmación física.");
        $("recordStatus").textContent="API aceptó "+command.nombre+" · clientes WSS: "+result.clientes_notificados;
      }else{
        dispatchState("CONTROL procesó la solicitud; sin confirmación de registro o envío individual.");
        status("Solicitud procesada por CONTROL","Sin confirmación de envío individual a la ESP.");
        $("recordStatus").textContent="Solicitud procesada; consulta el estado del vehículo.";
      }
      return;
    }
    const result = await api(`/invitado/vehiculos/${VEHICLE_ID}/movimientos`, {
      method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({id_comando:command.id_comando})
    });
    void loadRdsHistory();
    if (isStop) {
      const persistence = result.estado_persistido === false ? " No se pudo guardar el estado en RDS." : "";
      status("Evento DETENER enviado a la placa", `Sin confirmación física individual.${persistence}`);
    } else {
      status("Orden registrada por API", `${command.nombre}. La confirmación de la API no prueba movimiento físico.`);
    }
  } catch (e) {
    status("No se pudo enviar la orden", e.message);
    if(customerMode){dispatchState("Orden sin confirmación: "+e.message);disarmDirectVoice();$("recordStatus").textContent=e.message+" · Control directo desactivado; no se reintentará automáticamente.";}
  } finally {
    if (!isStop) { busy = false; controlsEnabled(ready); refreshStopControl(); }
  }
}
$("stopButton").addEventListener("click", () => {
  if (!stopCommand) return status("STOP no disponible", "El catálogo no contiene DETENER.");
  // STOP usa la API directamente; no pasa por reconocimiento ni confirmación de voz.
  sendCommand(stopCommand, true);
});
$("refreshHistory").addEventListener("click",()=>{ if (!guestSessionId) void loadRdsHistory(); });
$("demoCancel")?.addEventListener("click",cancelDemoPreview);
$("diagConsent").addEventListener("change", clearLocalText);
$("diagClear").addEventListener("click", clearLocalText);
$("recordButton").addEventListener("click", () => {
  if (solMode !== "off" || requestingMic) stopSol();
  else void enableSol();
});
async function submitAudio(blob, duration, recordingToken, clipEpoch) {
  if (solMode !== "active" || clipEpoch !== captureEpoch || !voiceAvailable() || recordingToken !== token || document.hidden || interpreting || pendingTest) return;
  const abort = new AbortController(); requestAbort = abort;
  interpreting = true;
  proposal = null;
  showProposal(false);
  const physicallyReadyAtSubmission = ready;
  const customerAtSubmission = customerMode ? customerContext() : null;
  const epochAtSubmission = deviceEpoch;
  const directAtSubmission = directVoice, directEpochAtSubmission=directEpoch;
  refreshVoiceControls();
  $("recordStatus").textContent = "Interpretando audio…";
  $("heardText").textContent = "Interpretando…";
  serviceState("aiState", "Interpretando");
  try {
    const mime = blob.type || "audio/webm";
    if (blob.size > 2_000_000) throw new Error("El audio supera 2 MB.");
    const extension = mime.includes("wav") ? "wav" : mime.includes("mp4") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm";
    const form = new FormData();
    form.append("audio", blob, `orden.${extension}`);
    form.append("provider", "groq");
    form.append("duration_ms", String(Math.max(1,duration)));
    groqRequests++; diag("diagGroq",groqRequests);
    if (guestSessionId) form.append("simular", "true");
    const headers = guestSessionId ? {"X-Guest-Session": guestSessionId} : undefined;
    const result = await api(customerMode ? customerPath("/voice/interpret") : "/voice/interpret", {method:"POST", body:form, headers, signal:abort.signal});
    if (abort.signal.aborted || clipEpoch !== captureEpoch || solMode !== "active" || !recordingToken || recordingToken !== token || !voiceAvailable()) {
      serviceState("aiState", "Sin verificar");
      return;
    }
    $("heardText").textContent = result.transcripcion || "No se detectó transcripción.";
    serviceState("aiState", result.valido ? "Propuesta válida" : "Orden rechazada", result.valido ? "ok" : "");
    logActivity("IA", result.valido ? "Propuesta válida; sin ejecutar" : "Propuesta rechazada");
    if (!result.valido) {
      const heard = result.transcripcion ? ` Escuché: «${result.transcripcion}».` : "";
      throw new Error((result.mensaje || "No se reconoció una orden válida.") + heard);
    }
    if (guestSessionId && result.tipo === "comando_simulado") {
      $("recordStatus").textContent = "Comando simulado: " + result.comando;
      return;
    }
    if(result.tipo==="demo_lista"){const loaded=await loadDemos();if(abort.signal.aborted||clipEpoch!==captureEpoch||recordingToken!==token)return;if(customerMode&&!loaded){$("recordStatus").textContent="No se pudo consultar el catálogo autorizado.";return;}$("recordStatus").textContent=demoCatalog.length?"Catálogo: "+demoCatalog.map(d=>"ID "+d.id_demo+" · "+d.nombre).join("; "):"No hay DEMOS disponibles.";return;}
    if(result.tipo==="demo_cancelar"){if(customerMode){await cancelDemoPreview(true);$("recordStatus").textContent="Cancelación solicitada a CONTROL.";return;}cancelDemoPreview();$("recordStatus").textContent=demoPreview?"Cancelación solicitada.":"No hay simulación activa.";return;}
    if (result.tipo === "demo_prueba") {
      if (customerMode || (guestSessionId && !demoCatalog.some(demo => demo.id_demo === result.id_demo))) {const loaded=await loadDemos();if(customerMode&&!loaded){$("recordStatus").textContent="No se pudo actualizar el catálogo de DEMOS.";return;}}
      if (!abort.signal.aborted && clipEpoch === captureEpoch && recordingToken === token) {
        startDemoPreview(result.id_demo);
      }
      return;
    }
    if(customerMode && ["control_habilitar","control_deshabilitar"].includes(result.tipo)){
      const desired=result.tipo==="control_habilitar", ctx=customerContext();
      if(ctx && ctx.powerEnabled===desired){$("recordStatus").textContent=desired?"El control ya está habilitado.":"El control ya está deshabilitado.";return;}
    }
    proposal = result;
    proposalExecutable = customerMode
      ? customerCanExecute(result.comando, customerAtSubmission) && customerCanExecute(result.comando) && deviceEpoch === epochAtSubmission
      : physicallyReadyAtSubmission && ready && deviceEpoch === epochAtSubmission;
    $("transcript").textContent = result.transcripcion;
    $("proposalCommand").textContent = result.tipo==="control_habilitar"?"Habilitar control":result.tipo==="control_deshabilitar"?"Deshabilitar control":result.comando;
    $("proposalCode").textContent = result.codigo ?? "No disponible";
    $("proposalJson").textContent = JSON.stringify(result, null, 2);
    const isToggle = ["LUCES", "MUTE", "VELOCIDAD", "ENCENDIDO"].includes(String(result.comando).trim().toUpperCase());
    $("toggleWarning").hidden = !isToggle;
    showProposal(true);
    // Cada interpretación válida emite exactamente una prueba; nunca llama a sendCommand.
    // La propuesta física sigue separada y solo se habilita con placa y confirmación.
    if(customerMode){
      const command=directCommand(result,commands,!!nativeRoot);
      if(nativeRoot && (directNames.has(result.comando)||directFunctions.has(result.comando)) && (!command || !proposalExecutable || !directAtSubmission || !directVoice || directEpoch!==directEpochAtSubmission || busy || powerPending || document.hidden || !voiceAvailable())){
        proposal=null;proposalExecutable=false;showProposal(false);
        const reason=customerBlockReason(customerContext()) || (!command?"El catálogo no coincide con la instrucción.":"Control por voz no disponible; di «Gracias Sol» y después «Hola Sol» para reactivar.");
        dispatchState("Bloqueada antes de enviar: "+reason);$("recordStatus").textContent=reason;return;
      }
      if(nativeRoot && directAtSubmission && directVoice && directEpoch===directEpochAtSubmission && proposalExecutable && command && !busy && !powerPending && !document.hidden && voiceAvailable()){
        proposal=null; proposalExecutable=false; showProposal(false);
        $("recordStatus").textContent="Enviando "+command.nombre+" a CONTROL…";
        if(command.nombre==="ENCENDIDO"){
          const before=customerAtSubmission?.powerEnabled, now=customerContext();
          const desired=result.tipo==="control_habilitar"?true:result.tipo==="control_deshabilitar"?false:!before;
          if(typeof before!=="boolean" || !now || now.powerEnabled!==before || !now.powerReady || !now.powerAvailable || powerPending){
            $("recordStatus").textContent="Estado del control cambió o no disponible; repite la instrucción.";return;
          }
          if(now.powerEnabled===desired){$("recordStatus").textContent="El control ya está en el estado solicitado.";return;}
          powerPending=true;refreshVoiceControls();
          try{
            const response=await customerBridge.togglePower(before,command);
            if(!response || !Number.isInteger(response.clientes_notificados))throw Error("El servidor no confirmó ENCENDIDO.");
            void loadRdsHistory();void refreshCustomerLatest();
            dispatchState("API aceptó ENCENDIDO · RDS registrado · clientes WSS: "+response.clientes_notificados+" · sin confirmación física.");
            $("recordStatus").textContent=desired?"Control habilitado. Puedes continuar dando instrucciones.":"Control deshabilitado.";
          }catch(error){disarmDirectVoice();dispatchState("Orden sin confirmación: "+error.message);$("recordStatus").textContent=error.message+" · No se reintentará automáticamente.";}
          finally{powerPending=false;refreshVoiceControls();}
        }else await sendCommand(command);
        return;
      }
      $("recordStatus").textContent=proposalExecutable?"Propuesta lista; confirma para ejecutar.":"Orden bloqueada: verifica el encendido y la conexión, después repite la instrucción.";
    }
    else sendAutomaticPreview(result, recordingToken);
    refreshVoiceControls();
  } catch (e) {
    if (abort.signal.aborted || clipEpoch !== captureEpoch) return;
    $("recordStatus").textContent = e.message;
    if ($("aiState").textContent === "Interpretando") {
      serviceState("aiState", "Error", "error");
      $("heardText").textContent = "Sin transcripción disponible.";
      logActivity("IA", "Interpretación no disponible");
    }
    showProposal(false);
  } finally {
    if (requestAbort === abort) requestAbort = null;
    interpreting = false;
    refreshVoiceControls();
  }
}
function sendAutomaticPreview(result, expectedToken) {
  if (guestSessionId || result?.valido !== true || !expectedToken || expectedToken !== token || !voiceAvailable() || pendingTest || document.hidden) {
    $("recordStatus").textContent = "Prueba automática no enviada: sesión no disponible.";
    return;
  }
  const command = commands.find(c => c.id_comando === result.id_comando && c.nombre === result.comando && c.codigo === result.codigo && c.activo);
  if (!command) {
    proposalExecutable = false;
    $("recordStatus").textContent = "Catálogo no coincide con la propuesta; vuelve a conectar.";
    return;
  }
  try {
    const id = crypto.randomUUID();
    const message = {tipo:"confirmar_prueba_voz", id_comando:command.id_comando, request_id:id};
    pendingTest = {id, timer:setTimeout(() => {
      pendingTest = null;
      $("recordStatus").textContent = "Sin respuesta WSS; no se reenviará la prueba.";
      refreshVoiceControls();
    }, 8000)};
    socket.send(JSON.stringify(message));
    logActivity("WSS automático enviado", JSON.stringify(message));
    $("recordStatus").textContent = "Prueba automática WSS enviada; esperando respuesta.";
  } catch {
    if (pendingTest) clearTimeout(pendingTest.timer);
    pendingTest = null;
    $("recordStatus").textContent = "No se pudo enviar la prueba WSS.";
  }
}
$("confirmButton").addEventListener("click", async () => {
  if (!proposal || !voiceAvailable() || !proposalExecutable || !(customerMode?customerCanExecute(proposal.comando):ready) || busy || pendingTest || document.hidden) {
    if(customerMode)status("Orden bloqueada","Repite la instrucción cuando el control esté disponible.");
    return;
  }
  const requested=proposal;
  const command = commands.find(c => c.id_comando === proposal.id_comando && c.nombre===proposal.comando && c.codigo===proposal.codigo && c.activo);
  if (!command) return status("Comando vencido", "Actualiza la sesión y el catálogo.");
  showProposal(false);
  proposal = null;
  proposalExecutable = false;
  refreshVoiceControls();
  if(customerMode && ["control_habilitar","control_deshabilitar"].includes(requested.tipo)){
    const desired=requested.tipo==="control_habilitar";
    const ctx=customerContext();
    if(ctx?.powerEnabled===desired){$("recordStatus").textContent="El control ya está en el estado solicitado.";return;}
    if(!ctx?.powerReady || powerPending)return;
    powerPending=true;disarmDirectVoice();refreshVoiceControls();
    try{await customerBridge.togglePower(!desired);void loadRdsHistory();void refreshCustomerLatest();$("recordStatus").textContent=desired?"Control habilitado. Di «Gracias Sol» y «Hola Sol» para reactivar movimientos.":"Control deshabilitado.";}
    catch(error){dispatchState("Orden sin confirmación: "+error.message);$("recordStatus").textContent=error.message;}
    finally{powerPending=false;refreshVoiceControls();}
    return;
  }
  await sendCommand(command);
});
$("rejectButton").addEventListener("click", () => { proposal = null; proposalExecutable = false; showProposal(false); refreshVoiceControls(); $("recordStatus").textContent = "Propuesta cerrada. No se ejecutó una orden física desde esta acción."; });
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    proposalExecutable = false;
    deviceEpoch++;
    stopSol("Micrófono apagado al ocultar la página.");
    refreshVoiceControls();
  }
});
window.addEventListener("pagehide", () => {
  clearInterval(customerPoll);
  revokeVoiceSession();
  stopWave();
  mediaStream?.getTracks().forEach(track => track.stop());
  if (token) void releaseToken(token);
  if (socket?.readyState === WebSocket.OPEN) socket.close();
});
if(nativeRoot) window.__SOL_NATIVE_API__=Object.freeze({connect:startCustomerSession,disconnect:disconnectCustomer,event:receiveCustomerEvent});
