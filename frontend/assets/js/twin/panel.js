import {createTwinEventFilter} from './event-sync.js?v=1';
import {matchesValidatedModel} from './turret.js';
import {createTrackMarkers} from './track-markers.js?v=1';
import {createLocalDemo} from './local-demo.js?v=3';
// Fase 2.2: visor y DEMO de traslación, sin API, WSS ni actuación física.
const $ = id => document.getElementById(id);
const stage = $('twin-stage');
const viewport = $('twin-canvas');
const status = $('twin-status');
const file = $('twin-file');
const hosted = $('twin-hosted');
const placeholder = $('twin-placeholder');
const modelName = $('twin-model');
const controls = ['twin-reset','twin-in','twin-out','twin-full'].map($);
const MAX_BYTES = 20 * 1024 * 1024;
let engine, enginePromise, currentModel, frame = 0, generation = 0;
let visible = false;
let autoAttempted = false;
let demo, basePosition, baseQuaternion, trackMarkers, turret, turretBase;
function tell(message) { status.textContent = message; }
function disposeObject(root) {
  const geometries = new Set(), materials = new Set(), textures = new Set();
  root?.traverse(obj => {
    if (obj.geometry) geometries.add(obj.geometry);
    for (const m of Array.isArray(obj.material) ? obj.material : [obj.material]) {
      if (!m) continue;
      materials.add(m);
      for (const value of Object.values(m)) if (value?.isTexture) textures.add(value);
    }
  });
  textures.forEach(t => t.dispose());
  materials.forEach(m => m.dispose());
  geometries.forEach(g => g.dispose());
}
function render() {
  if (!engine || !visible || frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    if (!visible || !engine) return;
    engine.orbit.update();
    engine.renderer.render(engine.scene, engine.camera);
  });
}
function resize() {
  if (!engine || !visible) return;
  const w = viewport.clientWidth, h = viewport.clientHeight;
  if (w < 1 || h < 1) return;
  engine.renderer.setSize(w,h,false);
  const previousAspect = engine.camera.aspect;
  const nextAspect = w/h;
  // Compensa el encuadre horizontal sin restablecer la órbita ni la pose.
  if (currentModel && previousAspect > 0 && nextAspect !== previousAspect) {
    const ratio = Math.min(1,previousAspect) / Math.min(1,nextAspect);
    const delta = engine.camera.position.clone().sub(engine.orbit.target);
    const distance = Math.min(engine.orbit.maxDistance,Math.max(engine.orbit.minDistance,delta.length()*ratio));
    if (delta.lengthSq() > 0) engine.camera.position.copy(engine.orbit.target).add(delta.setLength(distance));
  }
  engine.camera.aspect = nextAspect;
  engine.camera.updateProjectionMatrix();
  render();
}
async function initialize() {
  if (engine) return engine;
  if (enginePromise) return enginePromise;
  enginePromise = (async () => {
    const [THREE,{GLTFLoader},{OrbitControls}] = await Promise.all([
      import('three'),import('three/addons/loaders/GLTFLoader.js'),import('three/addons/controls/OrbitControls.js')
    ]);
    const renderer = new THREE.WebGLRenderer({antialias:true,alpha:false});
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1,1.75));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = .95;
    renderer.domElement.setAttribute('aria-hidden','true');
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x101827);
    const camera = new THREE.PerspectiveCamera(42,1,.001,100);
    camera.position.set(.3,.22,.35);
    const orbit = new OrbitControls(camera,renderer.domElement);
    orbit.enableDamping = false;
    orbit.maxPolarAngle = Math.PI * .49;
    orbit.addEventListener('change',render);
    scene.add(new THREE.HemisphereLight(0xffffff,0x8995a8,1.5));
    const key = new THREE.DirectionalLight(0xffffff,2.2);
    key.position.set(.4,.6,.35);
    key.castShadow = true;
    key.shadow.mapSize.set(1024,1024);
    key.shadow.camera.left = -.4; key.shadow.camera.right = .4;
    key.shadow.camera.top = .4; key.shadow.camera.bottom = -.4;
    key.shadow.camera.near = .01; key.shadow.camera.far = 3;
    key.shadow.bias = -.0001;
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xfff4dd,.85);
    fill.position.set(.2,.25,-.35);
    scene.add(fill);
    const rim = new THREE.DirectionalLight(0xdbeafe,.65);
    rim.position.set(-.35,.3,.15);
    scene.add(rim);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(.8,.8),new THREE.MeshStandardMaterial({color:0x243244,roughness:.9}));
    ground.rotation.x = -Math.PI/2;
    ground.position.y = -.0005;
    ground.receiveShadow = true;
    scene.add(ground);
    const grid = new THREE.GridHelper(.8,40,0x4b6078,0x34465a);
    grid.position.y = -.0004;
    scene.add(grid);
    renderer.domElement.addEventListener('webglcontextlost',event => {
      event.preventDefault();
      demo?.stop('DEMO detenida por pérdida del contexto gráfico');
      tell('Contexto gráfico perdido. Recarga la página para recuperar el visor.');
    });
    viewport.replaceChildren(renderer.domElement);
    engine = {THREE,renderer,scene,camera,orbit,loader:new GLTFLoader()};
    resize();
    return engine;
  })().catch(error => {enginePromise = null; throw error;});
  return enginePromise;
}
function frameModel(model) {
  const {THREE,camera,orbit} = engine;
  const bounds = new THREE.Box3().setFromObject(model);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const extent = Math.max(size.x,size.y,size.z);
  if (!Number.isFinite(extent) || extent <= 0 || bounds.isEmpty()) throw Error('Geometría vacía o inválida.');
  orbit.target.copy(center);
  const distance = extent * 1.75 / Math.min(1,Math.max(.1,camera.aspect));
  camera.position.copy(center).add(new THREE.Vector3(.65,.65,1.5).normalize().multiplyScalar(distance));
  camera.near = Math.max(extent/1000,.00001);
  camera.far = Math.max(extent*40,4);
  orbit.minDistance = extent*.5;
  orbit.maxDistance = extent*12;
  camera.updateProjectionMatrix();
  orbit.update();
  orbit.saveState();
}
async function load(bufferPromise,name) {
  const request = ++generation;
  demo?.stop('Cargando modelo');
  tell('Cargando modelo y visor…');
  let pending;
  try {
    const [e,buffer] = await Promise.all([initialize(),bufferPromise]);
    if (request !== generation) return;
    if (buffer.byteLength > MAX_BYTES || buffer.byteLength < 20 ||
        new DataView(buffer).getUint32(0,true) !== 0x46546c67) throw Error('Selecciona un archivo GLB válido de hasta 20 MB.');
    // Rechazar dependencias externas: solo GLB autocontenido.
    const header = new DataView(buffer);
    const jsonLength = header.getUint32(12,true);
    if (header.getUint32(4,true) !== 2 || header.getUint32(8,true) !== buffer.byteLength ||
        header.getUint32(16,true) !== 0x4e4f534a || jsonLength > buffer.byteLength-20) throw Error('Cabecera GLB inválida.');
    const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,20,jsonLength)));
    if ([...(json.buffers||[]),...(json.images||[])].some(x => x.uri && !x.uri.startsWith('data:'))) throw Error('El GLB debe ser autocontenido.');
    const validatedTurret=await matchesValidatedModel(buffer).catch(()=>false);
    const gltf = await e.loader.parseAsync(buffer,'');
    pending = gltf.scene;
    if (request !== generation) {disposeObject(pending); return;}
    pending.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true;
      // The V6 has vertex colors and no explicit glTF material. Default metallic
      // response without an environment map can make painted surfaces almost black.
      if (!json.materials?.length && o.geometry.getAttribute('color')) {
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          if (m?.isMeshStandardMaterial) {
            m.color.set(0xffffff); m.vertexColors = true;
            m.metalness = .03; m.roughness = .82; m.needsUpdate = true;
          }
        }
      }
    });
    frameModel(pending);
    if (currentModel) {e.scene.remove(currentModel);disposeObject(currentModel);}
    currentModel = pending; pending = null;
    e.scene.add(currentModel);
    basePosition=currentModel.position.clone();
    baseQuaternion=currentModel.quaternion.clone();
    const compatible=['ejes_scad','chasis','torreta','boom','stick','bucket','oruga_izquierda','oruga_derecha'].every(n=>currentModel.getObjectByName(n));
    trackMarkers=compatible?createTrackMarkers(e.THREE,currentModel):null;
    turret=currentModel.getObjectByName('torreta');
    turretBase=turret?.quaternion.clone();
    demo?.setReady(compatible,validatedTurret&&Boolean(turret));
    $('twin-turret-state').textContent=validatedTurret&&turret?'Plataforma DEMO habilitada · modelo V6 verificado':'Plataforma bloqueada · modelo no verificado';
    $('twin-track-visual').textContent=trackMarkers?'Bandas: marcadores móviles DEMO':'Bandas: sin animación para este modelo';
    placeholder.hidden = true;
    modelName.textContent = name;
    controls.forEach(b => b.disabled = false);
    $('twin-full').disabled = !stage.requestFullscreen;
    tell('Modelo cargado. Arrastra para orbitar y utiliza los controles de cámara. DEMO local si el modelo es compatible.');
    resize(); render();
  } catch(error) {
    if (pending) disposeObject(pending);
    if (request === generation) tell(currentModel ? 'Se conserva el modelo local. '+(error?.message || 'Error de carga.') : (error?.message || 'No se pudo cargar el modelo.'));
  }
}
async function getHosted() {
  const response = await fetch(new URL('../../models/excavadora-970-V6-materiales.glb',import.meta.url),{cache:'no-cache'});
  if (!response.ok) throw Error('Modelo publicado no disponible. Abre el GLB V6 local.');
  const size = Number(response.headers.get('content-length'));
  if (size > MAX_BYTES) throw Error('Modelo demasiado grande.');
  return response.arrayBuffer();
}
// Consultar el manifiesto publicado antes de solicitar el GLB. Evita 404 si el activo aún no existe.
async function checkPublished() {
  try {
    const response = await fetch(new URL('../../models/manifest.json',import.meta.url),{cache:'no-cache'});
    if (!response.ok) throw Error('Manifiesto no disponible.');
    const manifest = await response.json();
    if (generation || currentModel) return;
    if (manifest.v6 === true) await load(getHosted(),'Excavadora 970 V6');
    else tell('Modelo aún no publicado. Selecciona el GLB local una vez; se conserva al cambiar de panel.');
  } catch {
    if (!generation && !currentModel) tell('Modelo publicado no disponible. Selecciona el GLB local.');
  }
}
if (stage && viewport && file) {
  demo=createLocalDemo({
    root:$('digital-twin'),render,canRun:()=>visible&&Boolean(currentModel)&&Boolean(engine)&&!engine.renderer.getContext().isContextLost(),
    applyPose(pose){
      if(!currentModel||!engine)return;
      const {THREE,camera,orbit}=engine;
      const old=currentModel.position.clone();
      currentModel.position.copy(basePosition).add(new THREE.Vector3(pose.x,0,pose.z));
      currentModel.quaternion.copy(baseQuaternion).premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),pose.yaw));
      trackMarkers?.apply(pose.left,pose.right);
      if(turret&&turretBase)turret.quaternion.copy(turretBase).premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,0,1),pose.turret||0));
      const offset=currentModel.position.clone().sub(old);
      camera.position.add(offset);orbit.target.add(offset);orbit.update();
    }
  });
  const filter=createTwinEventFilter();
  const follow=$('twin-follow');
  const connection=$('twin-wss-state');
  const lastEvent=$('twin-wss-command');
  const source=$('twin-wss-source');
  let selected=null,online=false;
  function select(id){
    selected=Number(id)||null;online=false;filter.select(selected);
    follow.checked=false;follow.disabled=true;demo.setFollow(false);demo.resetPose();
    connection.textContent='Desconectado';lastEvent.textContent='—';source.textContent='—';
  }
  document.addEventListener('iot:twin-vehicle',e=>select(e.detail?.id));
  document.addEventListener('iot:twin-connection',e=>{
    const id=Number(e.detail?.vehicleId)||null;
    if(id!==selected)select(id);
    online=e.detail?.state==='online'&&selected!==null;
    filter.connection(online?'online':'offline');
    connection.textContent=online?'Conectado · vehículo '+selected:'Desconectado';
    follow.disabled=!online;
    if(!online){follow.checked=false;demo.setFollow(false);}
  });
  follow.addEventListener('change',()=>demo.setFollow(online&&follow.checked));
  document.addEventListener('iot:twin-event',e=>{
    const event=filter.accept(e.detail);
    if(!event)return;
    if(event.kind==='snapshot'){lastEvent.textContent=event.command;source.textContent='Estado inicial · no reproducido';return;}
    if(event.kind==='stop'){if(follow.checked)demo.stop('Seguimiento detenido por evento WSS');return;}
    lastEvent.textContent=event.command||'—';
    source.textContent=event.source+' · '+(event.demo?'evento DEMO':'registro recibido; ejecución física no confirmada');
    if(follow.checked){
      if(event.animated)demo.receive(event.command);
      else demo.stop('Comando recibido · animación no disponible');
    }
  });
  const observer = new IntersectionObserver(entries => {
    visible = entries.some(x=>x.isIntersecting);
    if (visible) {
      resize();
      if (!autoAttempted && !currentModel && !generation) {
        autoAttempted = true;
        void checkPublished();
      }
    }
    else {demo?.stop('DEMO detenida fuera de vista');if(frame){cancelAnimationFrame(frame);frame=0;}}
  });
  observer.observe(stage);
  new ResizeObserver(resize).observe(viewport);
  file.addEventListener('change',()=>{
    const selected=file.files?.[0];
    if (!selected) return;
    if (selected.size>MAX_BYTES) {tell('El archivo supera 20 MB.');return;}
    void load(selected.arrayBuffer(),selected.name);
  });
  hosted.addEventListener('click',async()=>{
    autoAttempted=true;
    try {
      const response=await fetch(new URL('../../models/manifest.json',import.meta.url),{cache:'no-cache'});
      const manifest=await response.json();
      if (!response.ok || manifest.v6 !== true) {tell('Modelo aún no publicado. Se conserva la vista actual.');return;}
      await load(getHosted(),'Excavadora 970 V6');
    } catch {tell('No se pudo verificar el modelo publicado. Se conserva la vista actual.');}
  });
  $('twin-reset').addEventListener('click',()=>{if(currentModel){frameModel(currentModel);render();}});
  function zoom(factor) {
    if(!engine || !currentModel)return;
    const {camera,orbit}=engine;
    const delta=camera.position.clone().sub(orbit.target);
    const distance=Math.min(orbit.maxDistance,Math.max(orbit.minDistance,delta.length()*factor));
    camera.position.copy(orbit.target).add(delta.setLength(distance));
    orbit.update();render();
  }
  $('twin-in').addEventListener('click',()=>zoom(.8));
  $('twin-out').addEventListener('click',()=>zoom(1.25));
  $('twin-full').addEventListener('click',async()=>{
    try {if(document.fullscreenElement===stage)await document.exitFullscreen();else await stage.requestFullscreen();}catch{tell('Pantalla completa no disponible en este navegador.');}
  });
  document.addEventListener('fullscreenchange',resize);
}
