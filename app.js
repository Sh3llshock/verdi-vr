// Verdi herb box: interactive viewer for the desktop + VR user test (MODEL_SPEC_INTERACTIVE.md).
// Loads verdi_interactive.glb and adds the slide / push-push / snap / pour / NFC logic from section 3.
// URL params: ?variant=A|B  (A = front drawer, B = top-fill hole), ?facilitator=1 (show panel), ?tester=ID
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { XRControllerModelFactory } from 'three/addons/webxr/XRControllerModelFactory.js';
import { XRHandModelFactory } from 'three/addons/webxr/XRHandModelFactory.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const params = new URLSearchParams(location.search);
const VARIANT = (params.get('variant') || 'A').toUpperCase() === 'B' ? 'B' : 'A';
const CM = 0.01;
const START_LEVEL = 0.1;
const MODEL_VERSION = 'v4-5';
const ROOT_H = 6.5 * CM;   // root ball height (plants sit on their root ball, pivot = bottom centre)  // bump when the GLB changes so browsers don't use a cached copy

// ---------------------------------------------------------------- renderer / scene
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.72;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.xr.enabled = true;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf4efe6);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.35;

const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.02, 30);
// world: counter top at 90 cm, device 75 cm in front of the VR start point (local-floor origin)
const world = new THREE.Group();
world.position.set(0, 0.9, -0.75);
scene.add(world);
const DEVICE_FOCUS = new THREE.Vector3(0, 0.9 + 0.13, -0.75);
const HOME_CAM = new THREE.Vector3(0.16, 1.33, 0.02);
camera.position.copy(HOME_CAM);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.copy(DEVICE_FOCUS);
controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
controls.enableDamping = true;
controls.minDistance = 0.25;
controls.maxDistance = 2.2;
controls.maxPolarAngle = Math.PI * 0.62;
controls.update();

// lights: warm sun from the left window (behind-left), soft fill, LED bar spot
scene.add(new THREE.HemisphereLight(0xfff6ea, 0xb9ab98, 0.55));
const sun = new THREE.DirectionalLight(0xffe2bf, 2.4);
sun.position.set(-1.6, 2.6, -1.4);
sun.target.position.copy(DEVICE_FOCUS);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.radius = 3;
sun.shadow.normalBias = 0.002;
Object.assign(sun.shadow.camera, { left: -0.8, right: 0.8, top: 0.8, bottom: -0.8, near: 0.5, far: 6 });
sun.shadow.bias = -0.0004;
scene.add(sun, sun.target);
const fill = new THREE.DirectionalLight(0xfff1e0, 0.6);
fill.position.set(-0.5, 1.6, 1.2);
scene.add(fill);

// ---------------------------------------------------------------- helpers
const $ = (id) => document.getElementById(id);
const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), tmpQ = new THREE.Quaternion();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
function toast(msg) { const t = $('toast'); t.textContent = msg; t.style.opacity = 1; clearTimeout(toast.h); toast.h = setTimeout(() => (t.style.opacity = 0), 1600); }
function wpos(obj) { return obj.getWorldPosition(new THREE.Vector3()); }
function localOf(v) { return world.worldToLocal(v.clone()); }
function loadImage(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; }); }

// ---------------------------------------------------------------- event log (for timing the test)
const T0 = performance.now();
const log = [];
function logEvent(type, detail = '') {
  log.push({ t_s: +((performance.now() - T0) / 1000).toFixed(2), variant: VARIANT, tester: $('tester').value || params.get('tester') || '', type, detail });
  $('logCount').textContent = log.length + ' events';
  checkTasks(type, detail);
}

// ---------------------------------------------------------------- sound (tiny WebAudio synth)
let actx = null;
function audio() { if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)(); return actx; }
function tone(freq, dur = 0.08, type = 'sine', gain = 0.12, when = 0) {
  try {
    const a = audio(), o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(gain, a.currentTime + when);
    g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + when + dur);
    o.connect(g).connect(a.destination); o.start(a.currentTime + when); o.stop(a.currentTime + when + dur + 0.02);
  } catch (e) { /* audio blocked until first gesture */ }
}
const sfx = {
  click: () => { tone(1800, 0.03, 'square', 0.05); tone(900, 0.04, 'sine', 0.06, 0.02); },
  blip: () => { tone(880, 0.07); tone(1320, 0.09, 'sine', 0.1, 0.08); },
  full: () => { tone(660, 0.25, 'sine', 0.1); tone(990, 0.35, 'sine', 0.08, 0.12); },
  slide: () => tone(220, 0.12, 'triangle', 0.05),
};
let pourNoise = null;
function setPourSound(on) {
  try {
    if (on && !pourNoise) {
      const a = audio(), len = a.sampleRate;
      const buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      const src = a.createBufferSource(); src.buffer = buf; src.loop = true;
      const f = a.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.8;
      const g = a.createGain(); g.gain.value = 0.05;
      src.connect(f).connect(g).connect(a.destination); src.start();
      pourNoise = { src, g };
    } else if (!on && pourNoise) { pourNoise.src.stop(); pourNoise = null; }
  } catch (e) { /* ignore */ }
}
function haptic(source, strength = 0.6, ms = 80) {
  const h = source?.gamepad?.hapticActuators?.[0];
  if (h?.pulse) h.pulse(strength, ms);
}

// ---------------------------------------------------------------- state
const S = {
  level: START_LEVEL, lightIdx: 0, drawer: 0, drawerTarget: null, lidOpen: false, lidT: 0,
  slots: [], blocks: {}, harvested: 0, harvestMode: false, blink: 0, full: false,
  page: null, pouring: false, carafeTilt: 0, poured: 0,
};
const N = {};            // named nodes
let gltfRoot = null;
const staticMeshes = []; // raycast targets
const screens = { hot: {} };
const texCache = {};
let ledSpot, ghost;

// ---------------------------------------------------------------- load
const [gltf, logoImg, screensJson] = await Promise.all([
  new GLTFLoader().loadAsync('verdi_interactive.glb?v=' + (params.get('nocache') ? Date.now() : MODEL_VERSION)),
  loadImage('assets/logo_verdi.png'),
  fetch('screens/screens.json').then((r) => r.json()),
]);
screens.hot = screensJson.hotspots;
gltfRoot = gltf.scene;
world.add(gltfRoot);
gltfRoot.traverse((o) => { if (o.name) N[o.name] = o; });

// materials: real refractive glass on desktop; cheap alpha glass in VR (see setGlass)
const glassMats = new Set();
gltfRoot.traverse((o) => {
  if (!o.isMesh) return;
  o.castShadow = o.receiveShadow = true;
  const m = o.material;
  if (m.transmission > 0) { glassMats.add(m); m.userData.op = m.opacity; o.castShadow = false; }
  if (m.transparent) { m.depthWrite = false; o.castShadow = false; }
  if (m.name === 'trigger_zone') o.visible = false;
});
function setGlass(real) {
  for (const m of glassMats) {
    if (real && /^water$/.test(m.name)) {   // refractive water, tinted by depth
      Object.assign(m, { transmission: 1, transparent: false, opacity: 1, depthWrite: true, roughness: 0.02, ior: 1.33, thickness: 0.06 });
      m.color.setRGB(0.9, 0.97, 0.98); m.attenuationColor.setRGB(0.55, 0.75, 0.78); m.attenuationDistance = 0.12; m.needsUpdate = true; continue;
    }
    if (real && /carafe_glass/.test(m.name)) {   // thin glass: alpha + reflections, so the water behind it still refracts
      Object.assign(m, { transmission: 0, transparent: true, opacity: 0.16, depthWrite: false, roughness: 0.03, specularIntensity: 1 }); m.needsUpdate = true; continue;
    }
    if (real && /acrylic/.test(m.name)) { m.transmission = 1; m.transparent = false; m.opacity = 1; m.thickness = 0.004; m.roughness = Math.min(m.roughness, 0.08); m.depthWrite = true; }
    else { m.transmission = 0; m.transparent = true; m.opacity = Math.min(m.userData.op ?? 0.3, 0.35); m.depthWrite = false; }
    m.needsUpdate = true;
  }
}
setGlass(true);
for (const n of ['window_glow', 'floor', 'wall_back', 'wall_left', 'cabinets']) N[n]?.traverse((o) => { if (o.isMesh) o.castShadow = false; });
// window glow: unlit
N.window_glow?.traverse((o) => { if (o.isMesh) o.material = new THREE.MeshBasicMaterial({ color: 0xfff6e6 }); });

// variant visibility
gltfRoot.traverse((o) => { const v = o.userData?.variant; if (v && v !== VARIANT) o.visible = false; });
N.pour_stream.visible = false;

// unique materials for things we animate
function ownMaterial(node) { let mat = null; node.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); mat = o.material; } }); return mat; }
const ledMat = ownMaterial(N.light_led);
const statusMat = ownMaterial(N.status_led);
const waterMats = ['drawer_water', 'level_window_water', 'level_window_water_B', 'fill_hole_water'].map((n) => N[n] && ownMaterial(N[n])).filter(Boolean);
const carafeWaterBaseScale = N.carafe_water.scale.y;

// LED bar spot light (gets dimmer with the bar)
ledSpot = new THREE.SpotLight(0xffe2b8, 3.0, 0.7, Math.PI / 2.6, 0.6, 1.2);
const barPos = localOf(wpos(N.light_led));
ledSpot.position.copy(barPos).add(new THREE.Vector3(0, -0.01, 0.02));
ledSpot.target.position.copy(barPos).add(new THREE.Vector3(0, -0.3, 0.06));
world.add(ledSpot, ledSpot.target);

// labels + phone screen: swap the placeholder boxes for textured planes
function planeFromBox(mesh, material) {
  mesh.geometry.computeBoundingBox();
  const bb = mesh.geometry.boundingBox, size = bb.getSize(new THREE.Vector3()), c = bb.getCenter(new THREE.Vector3());
  let geo;
  if (size.y < size.x && size.y < size.z) { geo = new THREE.PlaneGeometry(size.x, size.z); geo.rotateX(-Math.PI / 2); geo.translate(c.x, c.y + size.y / 2 + 0.0004, c.z); }
  else { geo = new THREE.PlaneGeometry(size.x, size.y); geo.translate(c.x, c.y, c.z + size.z / 2 + 0.0004); }
  mesh.geometry = geo; mesh.material = material;
}
function labelTexture(lines, bg = '#CDB79A', nfc = true) {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 560;
  const g = cv.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, cv.width, cv.height);
  const lw = 300, lh = lw * logoImg.height / logoImg.width;
  g.globalCompositeOperation = 'multiply';
  g.drawImage(logoImg, (512 - lw) / 2, 70, lw, lh);
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = '#4A3F35'; g.textAlign = 'center';
  g.font = '500 58px "Segoe UI", system-ui, sans-serif';
  g.fillText(lines[0], 256, 290);
  if (lines[1]) { g.font = '36px "Segoe UI", system-ui, sans-serif'; g.fillText(lines[1], 256, 345); }
  if (nfc) {
    g.strokeStyle = '#4A3F35'; g.lineWidth = 7; g.lineCap = 'round';
    for (const r of [16, 32, 48]) { g.beginPath(); g.arc(230, 445, r, -0.75, 0.75); g.stroke(); }
    g.beginPath(); g.arc(230, 445, 5, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
const HERB_NAME = { basil: 'Basil', mint: 'Mint', sage: 'Sage' };
gltfRoot.traverse((o) => {
  if (!o.isMesh || !/__label/.test(o.name)) return;
  const blockName = o.name.split('__')[0];
  planeFromBox(o, new THREE.MeshStandardMaterial({ map: labelTexture([HERB_NAME[N[blockName].userData.herb] || ''], blockName.startsWith('pot_') ? '#F4EFE6' : '#CDB79A'), roughness: 0.85 }));
});
const screenMat = new THREE.MeshBasicMaterial({ toneMapped: false });
N.phone_screen.traverse((o) => { if (o.isMesh) planeFromBox(o, screenMat); });

// plants (S.blocks), pots, slots with split lids
S.pots = {};
for (const name of Object.keys(N)) {
  const o = N[name];
  if (o.userData?.interact === 'grab' && name.startsWith('plant_')) S.blocks[name] = { node: o, stage: o.userData.stage, slot: null, pot: null };
  if (o.userData?.container && name.startsWith('pot_')) S.pots[name] = { node: o, plant: null, snap: N['snap_' + name] };
}
for (const k of [1, 2, 3]) {
  S.slots[k] = { k, lidL: N[`slot_${k}_lid_l`], lidR: N[`slot_${k}_lid_r`], snap: N['snap_slot_' + k], open: false, t: 0, block: null };
}
S.slots[1].block = 'plant_basil'; S.slots[2].block = 'plant_mint'; S.slots[3].block = 'plant_sage';
S.blocks.plant_basil.slot = 1; S.blocks.plant_mint.slot = 2; S.blocks.plant_sage.slot = 3;
S.pots.pot_new_basil.plant = 'plant_new_basil'; S.blocks.plant_new_basil.pot = 'pot_new_basil';
// roots only show when a plant is out of its pot / slot (inside, they'd poke through the walls)
function updateRoots(name) {
  const b = S.blocks[name]; if (!b) return;
  b.node.traverse((o) => { if (/__roots/.test(o.name)) o.visible = !b.slot && !b.pot; });
}
for (const n of Object.keys(S.blocks)) updateRoots(n);
$('timelapse').style.display = 'none';   // v4: every plant arrives grown
// Performance: every leaf was its own draw call (~150 visible). Merge each plant's leaves, stems and seedlings
// into one mesh per part; per-leaf vertex ranges are kept so single leaves can still be harvested.
function mergePlantParts(b) {
  for (const part of ['__grown_leaves', '__grown_stems', '__seedling']) {
    const meshes = b.node.children.filter((o) => o.isMesh && o.name.includes(part));
    if (meshes.length < 2) continue;
    const geos = [], ranges = [];
    let start = 0;
    for (const m of meshes) {
      m.updateMatrix();
      let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      g.applyMatrix4(m.matrix);
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      geos.push(g);
      ranges.push({ start, count: g.attributes.position.count, harvested: false });
      start += g.attributes.position.count;
    }
    const merged = new THREE.Mesh(mergeGeometries(geos, false), meshes[0].material);
    merged.name = b.node.name + part + '_merged';
    merged.castShadow = merged.receiveShadow = true;
    merged.userData.ranges = ranges;
    merged.visible = meshes[0].visible;
    for (const m of meshes) b.node.remove(m);
    b.node.add(merged);
  }
}
for (const b of Object.values(S.blocks)) mergePlantParts(b);
for (const b of Object.values(S.blocks)) applyStage(b, b.stage, 1);

function applyStage(b, stage, grow = 1) {
  b.stage = stage;
  b.node.traverse((o) => {
    if (/__seedling/.test(o.name)) o.visible = stage === 'seedling';
    if (/__grown/.test(o.name) && o.isMesh) { o.visible = stage === 'grown' && !o.userData.harvested; }
  });
}

// ghost outline for snapping
ghost = new THREE.Mesh(new THREE.CylinderGeometry(3.45 * CM, 2.6 * CM, 6.5 * CM, 32).translate(0, 3.25 * CM, 0),
  new THREE.MeshBasicMaterial({ color: 0x8fa58a, transparent: true, opacity: 0.35, depthWrite: false }));
ghost.add(new THREE.LineSegments(new THREE.EdgesGeometry(ghost.geometry), new THREE.LineBasicMaterial({ color: 0x5f7d5a })));
ghost.visible = false; world.add(ghost);

// raycast targets: every visible mesh
function refreshStatic() {
  staticMeshes.length = 0;
  gltfRoot.traverse((o) => { if (o.isMesh && o !== N.pour_stream) staticMeshes.push(o); });
}
refreshStatic();
function isShown(o) { while (o) { if (!o.visible) return false; o = o.parent; } return true; }

// ---------------------------------------------------------------- what did we hit?
const TARGETS = ['drawer', 'carafe', 'phone_screen', 'phone', 'light_bar', 'nfc_zone_device'];
function classify(obj) {
  let o = obj;
  let leaf = null;
  while (o && o !== gltfRoot) {
    if (/__grown_leaves/.test(o.name) && o.isMesh) leaf = o;
    if (S.blocks[o.name]) return { kind: 'block', name: o.name, leaf, mesh: obj };
    if (/^slot_\d_lid_[lr]$/.test(o.name)) return { kind: 'lid', name: o.name, slot: +o.name[5], mesh: obj };
    if (S.pots[o.name]) return { kind: 'pot', name: o.name, mesh: obj };
    if (TARGETS.includes(o.name)) return { kind: o.name, name: o.name, mesh: obj };
    o = o.parent;
  }
  return { kind: 'none', name: obj?.name || '', mesh: obj };
}
function partLabel(hit) { const n = hit.mesh?.name || ''; return n.replace(/_mesh$/, '').replace(/_\d+$/, ''); }

// ---------------------------------------------------------------- actions
function slotOfBlock(name) { return S.blocks[name]?.slot ? S.slots[S.blocks[name].slot] : null; }
function toggleSlotLid(k, source) {
  const s = S.slots[k];
  s.open = !s.open; sfx.click(); haptic(source, 0.4, 40);
  logEvent(s.open ? 'slot_lid_open' : 'slot_lid_close', `slot ${k} (${s.block || 'empty'})`);
  if (!s.open && s.block) S.blink = performance.now();   // status light blinks twice: plant is in
}
function pressBlock(name, source) {   // a click / short press on a plant
  const slot = slotOfBlock(name);
  if (slot && slot.open) { toggleSlotLid(slot.k, source); return; }   // plant is in: close the lid around it
  logEvent('click_plant', `${name}${slot ? ` in slot ${slot.k} (lid ${slot.open ? 'open' : 'closed'})` : ''}`);
}
function setDrawerTarget(open) { S.drawerTarget = open ? 10 : 0; sfx.slide(); logEvent(open ? 'drawer_open' : 'drawer_close', 'click'); }
function cycleLight() {
  S.lightIdx = (S.lightIdx + 1) % 3; sfx.click();
  logEvent('light', ['on', 'dim', 'off'][S.lightIdx]);
}
function harvestLeaf(hit) {
  const b = S.blocks[hit.name];
  if (!b || b.stage !== 'grown' || !hit.leaf) return false;
  const leaf = hit.leaf, ranges = leaf.userData.ranges;
  if (!ranges || hit.faceIndex == null) return false;
  const v = hit.faceIndex * 3;
  const r = ranges.find((q) => v >= q.start && v < q.start + q.count);
  if (!r || r.harvested) return false;
  if (ranges.filter((q) => !q.harvested).length <= 3) { toast('Leave a few leaves so it keeps growing'); return true; }
  r.harvested = true;
  const pos = leaf.geometry.attributes.position;
  const x = pos.getX(r.start), y = pos.getY(r.start), z = pos.getZ(r.start);
  for (let i = r.start; i < r.start + r.count; i++) pos.setXYZ(i, x, y, z);   // collapse the leaf
  pos.needsUpdate = true; leaf.geometry.computeBoundingSphere();
  S.harvested++; $('facHarvest').textContent = S.harvested;
  sfx.blip(); logEvent('harvest_leaf', hit.name);
  return true;
}
const fallers = [];

// phone pages
function devicePage() {
  const inDevice = !!S.blocks.plant_new_basil?.slot;
  if (S.level < 0.2) return inDevice ? 'device_low_new_basil' : 'device_low';
  return inDevice ? 'device_new_basil' : 'device_ok';
}
function pageForBlock(name) {
  if (S.pots[name]) return S.pots[name].node.userData.page;
  const b = S.blocks[name];
  if (!b) return 'idle';
  return b.node.userData.page;
}
function showPage(page, how) {
  if (S.page === page) return;
  S.page = page;
  const src = 'screens/' + page + '.png';
  if (!texCache[page]) { texCache[page] = new THREE.TextureLoader().load(src); texCache[page].colorSpace = THREE.SRGBColorSpace; texCache[page].anisotropy = 8; }
  screenMat.map = texCache[page]; screenMat.needsUpdate = true;
  if (page !== 'idle') logEvent('phone_page', `${page} (${how})`);
  if (!renderer.xr.isPresenting && page !== 'idle') openPhonePanel();
}
function openPhonePanel() {
  $('phoneImg').src = 'screens/' + S.page + '.png';
  const hots = $('phoneHots'); hots.innerHTML = '';
  for (const [key, r] of Object.entries(screens.hot[S.page] || {})) {
    const d = document.createElement('div'); d.className = 'hot';
    d.style.left = `${r[0] * 100}%`; d.style.top = `${r[1] * 100}%`; d.style.width = `${(r[2] - r[0]) * 100}%`; d.style.height = `${(r[3] - r[1]) * 100}%`;
    d.onclick = (e) => { e.stopPropagation(); phoneButton(key, 'panel'); };
    hots.appendChild(d);
  }
  $('phonePanel').style.display = 'block';
}
function phoneButton(key, how) {
  logEvent('phone_button', `${S.page}:${key} (${how})`);
  sfx.click();
  const back = S.lastContentPage;
  if (key === 'reorder') { S.lastContentPage = S.page; showPage('reorder_done', 'button'); }
  else if (key === 'skip') { S.lastContentPage = S.page; showPage('skip_done', 'button'); }
  else if (key === 'back') { showPage(back || 'idle', 'button'); }
  if (!renderer.xr.isPresenting) openPhonePanel();
}
function tapScreenUV(uv, how) {
  const hot = screens.hot[S.page] || {};
  const x = uv.x, y = 1 - uv.y;
  for (const [key, r] of Object.entries(hot)) if (x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3]) { phoneButton(key, how); return true; }
  return false;
}

// NFC: phone near a zone
function checkNfc(source) {
  const p = wpos(N.phone);
  let page = null, label = '';
  const dz = wpos(N.nfc_zone_device);
  if (p.distanceTo(dz) < 0.03 + 0.012) { page = devicePage(); label = 'device'; }
  if (!page) {
    for (const [name, b] of Object.entries(S.blocks)) {
      if (!isShown(b.node)) continue;
      const zone = N['nfc_zone_' + name];
      const near = zone && p.distanceTo(wpos(zone)) < 0.03;
      const top = wpos(b.node).add(new THREE.Vector3(0, ROOT_H, 0));
      const hd = Math.hypot(p.x - top.x, p.z - top.z);
      const above = p.y > top.y - 0.02 && p.y < top.y + 0.2;
      if (near || (hd < 0.035 && above)) { page = pageForBlock(name); label = name; break; }
    }
  }
  if (!page) for (const name of Object.keys(S.pots)) {
    const zone = N['nfc_zone_' + name];
    if (zone && isShown(zone.parent) && p.distanceTo(wpos(zone)) < 0.03) { page = pageForBlock(name); label = name; break; }
  }
  if (page && S.nfcLast !== label) { S.nfcLast = label; S.lastContentPage = page; showPage(page, 'nfc ' + label); sfx.blip(); haptic(source, 0.8, 120); }
  if (!page) S.nfcLast = null;
}

// ---------------------------------------------------------------- dragging (shared by mouse and VR)
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let press = null;   // {hit, x, y, dragging, source}
let drag = null;    // {kind, name, node, ...}

function hitsFromRay(ray, exclude) {
  raycaster.ray.copy(ray);
  raycaster.far = 4;
  const list = staticMeshes.filter((m) => isShown(m) && !(exclude && isDesc(m, exclude)));
  return raycaster.intersectObjects(list, false);
}
function isDesc(o, root) { while (o) { if (o === root) return true; o = o.parent; } return false; }

function beginDrag(hit, source) {
  if (hit.kind === 'drawer' && VARIANT === 'A') { drag = { kind: 'drawer', start: S.drawer, source }; S.drawerTarget = null; return true; }
  if (hit.kind === 'block') {
    const b = S.blocks[hit.name], slot = slotOfBlock(hit.name);
    if (slot && !slot.open) { logEvent('pull_closed_slot', hit.name); toast('The lid is closed'); return false; }
    if (slot) { slot.block = null; b.slot = null; logEvent('plant_removed', `${hit.name} from slot ${slot.k}`); }
    else if (b.pot) { S.pots[b.pot].plant = null; logEvent('plant_out_of_pot', `${hit.name} from ${b.pot}`); b.pot = null; }
    else logEvent('plant_grabbed', hit.name);
    world.attach(b.node); updateRoots(hit.name);
    drag = { kind: 'free', name: hit.name, node: b.node, lift: 0.004, source };
    return true;
  }
  if (hit.kind === 'pot') {
    const pt = S.pots[hit.name];
    world.attach(pt.node);
    drag = { kind: 'free', name: hit.name, node: pt.node, lift: 0.002, source };
    logEvent('pot_grabbed', `${hit.name} (${pt.plant || 'empty'})`);
    return true;
  }
  if (hit.kind === 'phone' || hit.kind === 'phone_screen') { world.attach(N.phone); drag = { kind: 'free', name: 'phone', node: N.phone, lift: 0.4 * CM + 0.006, source }; logEvent('phone_grabbed'); return true; }
  if (hit.kind === 'carafe') { world.attach(N.carafe); drag = { kind: 'free', name: 'carafe', node: N.carafe, lift: 11 * CM + 0.015, source }; logEvent('carafe_grabbed'); return true; }
  return false;
}

// leaves and the light bar don't hold things up: dragged objects pass through them
const PASS_THROUGH = /__grown|__seedling|pour_stream|light_bar|light_post|light_led/;
function surfaceUnder(x, z, exclude) {
  const r = new THREE.Ray(world.localToWorld(new THREE.Vector3(x, 1.5, z)), new THREE.Vector3(0, -1, 0));
  const hits = hitsFromRay(r, exclude).filter((h) => !PASS_THROUGH.test(h.object.name) && !h.object.material.transparent);
  return hits.length ? localOf(hits[0].point).y : 0;
}

function closedSlotNear(p) {
  for (const s of S.slots.slice(1)) {
    if (s.block || s.open) continue;
    const q = localOf(wpos(s.snap));
    if (Math.hypot(p.x - q.x, p.z - q.z) < 0.04) return s;
  }
  return null;
}
function freePotNear(p) {
  for (const [name, pt] of Object.entries(S.pots)) {
    if (pt.plant) continue;
    const q = localOf(wpos(pt.snap));
    if (Math.hypot(p.x - q.x, p.z - q.z) < 0.03) return name;
  }
  return null;
}
function snapTargetNear(p) {   // where a dragged plant would go: an open empty slot, or an empty pot
  const s = freeSlotNear(p);
  if (s) return { slot: s, pos: localOf(wpos(s.snap)) };
  const pot = freePotNear(p);
  if (pot) return { pot, pos: localOf(wpos(S.pots[pot].snap)) };
  return null;
}
function freeSlotNear(p) {
  let best = null, bd = 0.03;
  for (const s of S.slots.slice(1)) {
    if (s.block || !s.open) continue;
    const q = localOf(wpos(s.snap));
    const d = Math.hypot(p.x - q.x, p.z - q.z);
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}

function updateDragFromPointer(ray) {
  if (!drag) return;
  if (drag.kind === 'drawer') {
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(0.9 + 0.02));
    const hit = ray.intersectPlane(plane, new THREE.Vector3());
    if (!hit) return;
    const lp = localOf(hit);
    if (drag.z0 === undefined) drag.z0 = lp.z;
    S.drawer = clamp(drag.start + (lp.z - drag.z0) / CM, 0, 10);
    return;
  }
  // free objects follow the surface under the pointer
  const hits = hitsFromRay(ray, drag.node).filter((h) => !h.object.material.transparent && !PASS_THROUGH.test(h.object.name));
  let p;
  if (hits.length) p = localOf(hits[0].point);
  else { const hit = ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.9), new THREE.Vector3()); if (!hit) return; p = localOf(hit); }
  // plants: aim at the slot opening / pot rim (where you look), not at what the ray hits deep inside the hole
  if (S.blocks[drag.name]) {
    for (const h of [0.154, 0.07]) {
      const hp = ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -(0.9 + h)), new THREE.Vector3());
      if (!hp) continue;
      const lp = localOf(hp);
      const t = snapTargetNear(lp);
      if (t) { drag.node.position.set(t.pos.x, t.pos.y + 0.03, t.pos.z); drag.node.quaternion.identity(); ghost.visible = true; ghost.position.copy(t.pos); return; }
    }
  }
  p.y = surfaceUnder(p.x, p.z, drag.node);
  const node = drag.node;
  node.position.set(p.x, p.y + drag.lift, p.z);
  if (drag.name === 'carafe') drag.baseY = node.position.y;
  if (drag.name !== 'carafe') node.quaternion.identity();
  if (S.blocks[drag.name]) {
    const t = snapTargetNear(p);
    ghost.visible = !!t;
    if (t) ghost.position.copy(t.pos);
  }
}

function endDrag() {
  if (!drag) return;
  ghost.visible = false;
  if (drag.kind === 'drawer') {
    if (S.drawer < 2) { S.drawerTarget = 0; sfx.click(); }
    logEvent('drawer_drag', `to ${S.drawer.toFixed(1)} cm`);
  } else {
    const node = drag.node;
    node.quaternion.identity();
    if (S.blocks[drag.name]) {
      const b = S.blocks[drag.name];
      const t = snapTargetNear(node.position);
      if (t?.slot) {
        node.position.copy(t.pos); node.quaternion.identity();
        t.slot.block = drag.name; b.slot = t.slot.k; sfx.click();
        logEvent('plant_inserted', `${drag.name} into slot ${t.slot.k}`);
      } else if (t?.pot) {
        const pt = S.pots[t.pot];
        pt.node.attach(node); node.position.copy(pt.node.worldToLocal(wpos(pt.snap))); node.quaternion.identity();
        pt.plant = drag.name; b.pot = t.pot; sfx.click();
        logEvent('plant_into_pot', `${drag.name} into ${t.pot}`);
      } else {
        const cs = closedSlotNear(node.position);
        if (cs) { logEvent('drop_on_closed_slot', `${drag.name} on slot ${cs.k}`); toast('The lid is closed'); }
        node.position.y = surfaceUnder(node.position.x, node.position.z, node) + 0.0005;
        logEvent('plant_dropped', drag.name);
      }
      updateRoots(drag.name);
    } else if (S.pots[drag.name]) {
      node.position.y = surfaceUnder(node.position.x, node.position.z, node) + 0.0005;
      logEvent('pot_dropped', drag.name);
    } else if (drag.name === 'phone') {
      node.position.y = surfaceUnder(node.position.x, node.position.z, node) + 0.4 * CM;
    } else if (drag.name === 'carafe') {
      node.position.y = surfaceUnder(node.position.x, node.position.z, node) + 11 * CM;
      logEvent('carafe_put_down');
    }
  }
  drag = null;
}

// ---------------------------------------------------------------- mouse input
function rayFromEvent(e) {
  const r = renderer.domElement.getBoundingClientRect();
  pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  return raycaster.ray.clone();
}
renderer.domElement.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  audio();
  const ray = rayFromEvent(e);
  const hits = hitsFromRay(ray);
  const h = hits[0];
  const hit = h ? classify(h.object) : { kind: 'none', name: '' };
  hit.uv = h?.uv; hit.faceIndex = h?.faceIndex; hit.point = h?.point;
  press = { hit, x: e.clientX, y: e.clientY, dragging: false };
  renderer.domElement.setPointerCapture(e.pointerId);
});
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!press) { hoverCursor(e); return; }
  if (!press.dragging && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 5) {
    press.dragging = true;
    if (!S.harvestMode) beginDrag(press.hit, null);
  }
  if (drag) updateDragFromPointer(rayFromEvent(e));
});
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!press) return;
  if (!press.dragging) clickAction(press.hit, null);
  endDrag();
  press = null;
});
function hoverCursor(e) {
  const h = hitsFromRay(rayFromEvent(e))[0];
  const k = h ? classify(h.object).kind : 'none';
  renderer.domElement.style.cursor = k === 'none' || k === 'nfc_zone_device' ? 'default' : (k === 'drawer' && VARIANT === 'B' ? 'default' : 'pointer');
}

function clickAction(hit, source) {
  if (S.harvestMode && hit.kind === 'block') { if (!harvestLeaf(hit)) toast('Click a leaf to pick it'); return; }
  switch (hit.kind) {
    case 'block':
      if (/__label/.test(hit.mesh?.name || '') && hit.uv && hit.uv.y < 0.32) { const page = pageForBlock(hit.name); S.lastContentPage = page; showPage(page, 'click nfc mark'); sfx.blip(); return; }
      pressBlock(hit.name, source); return;
    case 'lid': toggleSlotLid(hit.slot, source); return;
    case 'pot':
      if (/__label/.test(hit.mesh?.name || '') && hit.uv && hit.uv.y < 0.32) { const page = pageForBlock(hit.name); S.lastContentPage = page; showPage(page, 'click nfc mark'); sfx.blip(); return; }
      logEvent('click_pot', hit.name); return;
    case 'drawer': if (VARIANT === 'A') setDrawerTarget(S.drawer < 5); return;
    case 'light_bar': cycleLight(); return;
    case 'phone_screen': if (hit.uv && tapScreenUV(hit.uv, 'click 3d')) return; openPhonePanel(); return;
    case 'phone': openPhonePanel(); return;
    case 'nfc_zone_device': { const page = devicePage(); S.lastContentPage = page; showPage(page, 'click nfc mark'); sfx.blip(); return; }
    case 'carafe': toast('Drag the carafe to pour'); logEvent('click_carafe'); return;
    default: {
      if (hit.point && /^(rims|oak_top)/.test(partLabel(hit))) {
        const lp = localOf(hit.point);
        const s = S.slots.slice(1).find((q) => { const c = localOf(wpos(q.snap)); return Math.hypot(lp.x - c.x, lp.z - c.z) < 0.044; });
        if (s) { toggleSlotLid(s.k, source); return; }
      }
      logEvent('miss', partLabel(hit) || 'background');
    }
  }
}

// ---------------------------------------------------------------- VR controllers
const controllerFactory = new XRControllerModelFactory();
const hands = [];
for (let i = 0; i < 2; i++) {
  const ctrl = renderer.xr.getController(i);
  const grip = renderer.xr.getControllerGrip(i);
  grip.add(controllerFactory.createControllerModel(grip));
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 }));
  line.scale.z = 1.2; ctrl.add(line);
  scene.add(ctrl, grip);
  const hand = { i, ctrl, grip, source: null, held: null, press: null, lastY: null, cool: 0 };
  ctrl.addEventListener('connected', (e) => { hand.source = e.data.hand ? null : e.data; line.visible = !e.data.hand; });
  ctrl.addEventListener('disconnected', () => (hand.source = null));
  const start = () => { if (hand.source) vrStart(hand); }, end = () => { if (hand.source) vrEnd(hand); };
  ctrl.addEventListener('selectstart', start); ctrl.addEventListener('selectend', end);
  ctrl.addEventListener('squeezestart', start); ctrl.addEventListener('squeezeend', end);
  hands.push(hand);
}
// ---------------------------------------------------------------- VR hand tracking (v3)
// Put the controllers down and the Quest switches to hands: you see them, pinch to grab (the object follows and
// rotates with your hand), press blocks / the light bar / phone buttons with your index fingertip.
const handFactory = new XRHandModelFactory();
const trackedHands = [];
for (let i = 0; i < 2; i++) {
  const xrHand = renderer.xr.getHand(i);
  xrHand.add(handFactory.createHandModel(xrHand, 'mesh'));
  scene.add(xrHand);
  const anchor = new THREE.Object3D(); scene.add(anchor);           // pinch point, oriented like the wrist
  const tip = new THREE.Object3D(); scene.add(tip);                 // index fingertip
  const th = { i, isHand: true, xrHand, grip: anchor, ctrl: anchor, tip, source: null, held: null, press: null,
    lastY: null, cool: 0, pinching: false, tapCool: 0 };
  xrHand.addEventListener('connected', (e) => (th.source = e.data));
  xrHand.addEventListener('disconnected', () => { if (th.held || th.press) vrEnd(th); th.source = null; });
  trackedHands.push(th);
}
const _wq = new THREE.Quaternion();
function handFrame(th, dt) {
  const j = th.xrHand.joints;
  const it = j?.['index-finger-tip'], tt = j?.['thumb-tip'], wr = j?.['wrist'];
  if (!it || !tt || !wr || !it.visible) return;
  const ip = wpos(it), tp = wpos(tt);
  th.grip.position.copy(ip).add(tp).multiplyScalar(0.5);
  th.grip.quaternion.copy(wr.getWorldQuaternion(_wq));
  th.tip.position.copy(ip);
  th.grip.updateMatrixWorld(true); th.tip.updateMatrixWorld(true);
  const gap = ip.distanceTo(tp);
  if (!th.pinching && gap < 0.018) { th.pinching = true; vrStart(th); if (th.press) sfx.click(); }
  else if (th.pinching && gap > 0.035) { th.pinching = false; vrEnd(th); }
  vrFrame(th, dt);
  // fingertip taps: phone screen buttons and the light bar
  th.tapCool -= dt;
  if (th.tapCool <= 0 && !th.held) {
    const scr = N.phone_screen.getObjectByProperty('isMesh', true);
    if (scr && isShown(scr)) {
      const lp = scr.worldToLocal(ip.clone());
      const bb = scr.geometry.boundingBox || (scr.geometry.computeBoundingBox(), scr.geometry.boundingBox);
      if (lp.y > bb.min.y - 0.002 && lp.y < bb.max.y + 0.008 && lp.x > bb.min.x && lp.x < bb.max.x && lp.z > bb.min.z && lp.z < bb.max.z) {
        const uv = { x: (lp.x - bb.min.x) / (bb.max.x - bb.min.x), y: (bb.max.z - lp.z) / (bb.max.z - bb.min.z) };
        if (tapScreenUV(uv, 'fingertip')) th.tapCool = 0.8;
      }
    }
    const bar = N.light_bar.getObjectByProperty('isMesh', true);
    const box = new THREE.Box3().setFromObject(bar).expandByScalar(0.008);
    if (box.containsPoint(ip)) { cycleLight(); th.tapCool = 1.0; }
  }
}

function nearestGrabbable(p) {
  // closest interactive thing within 7 cm of the grip
  let best = null, bd = 0.07;
  const consider = (kind, name, node, pt) => { const d = p.distanceTo(pt); if (d < bd) { bd = d; best = { kind, name, node }; } };
  for (const [name, b] of Object.entries(S.blocks)) if (isShown(b.node)) consider('block', name, b.node, wpos(b.node).add(new THREE.Vector3(0, ROOT_H + 3 * CM, 0)));
  for (const [name, pt] of Object.entries(S.pots)) consider('pot', name, pt.node, wpos(pt.node).add(new THREE.Vector3(0, 3.5 * CM, 0)));
  consider('phone', 'phone', N.phone, wpos(N.phone));
  consider('carafe', 'carafe', N.carafe, wpos(N.carafe));
  if (VARIANT === 'A') consider('drawer', 'drawer', N.drawer, wpos(N.drawer));
  // a pinch / trigger right on a closed lid opens it (open lids are up in the air: use the slot centre)
  for (const s of S.slots.slice(1)) {
    const c = wpos(s.snap).add(new THREE.Vector3(0, 7.2 * CM, 0));
    const d = p.distanceTo(c);
    if (d < Math.min(bd, 0.045)) { bd = d; best = { kind: 'lid', name: `slot_${s.k}_lid_l`, slot: s.k, node: s.lidL }; }
  }
  return best;
}
function vrStart(hand) {
  if (hand.press || hand.held) return;
  const gp = wpos(hand.grip);
  let hit = nearestGrabbable(gp);
  let uv = null;
  if (!hit && !hand.isHand) {
    const ray = new THREE.Ray(wpos(hand.ctrl), new THREE.Vector3(0, 0, -1).applyQuaternion(hand.ctrl.getWorldQuaternion(tmpQ)));
    const h = hitsFromRay(ray)[0];
    if (h && h.distance < 2) { hit = classify(h.object); uv = h.uv; hit.faceIndex = h.faceIndex; }
  }
  if (!hit) return;
  hit.uv = uv;
  hand.press = { hit, p0: gp.clone(), t0: performance.now() };
}
function vrUpdate(hand) {
  if (!hand.press || hand.held) return;
  const gp = wpos(hand.grip);
  if (gp.distanceTo(hand.press.p0) > 0.02) {
    const hit = hand.press.hit;
    if (hit.kind === 'drawer' && VARIANT === 'A') { hand.held = { kind: 'drawer', start: S.drawer, z0: localOf(gp).z }; logEvent('drawer_grab', 'vr'); return; }
    if (beginDrag(hit, hand.source) && drag?.kind === 'free') {
      hand.held = drag; drag = null;
      hand.grip.attach(hand.held.node);
    }
  }
}
function vrEnd(hand) {
  if (hand.held) {
    const h = hand.held; hand.held = null;
    if (h.kind === 'drawer') { if (S.drawer < 2) { S.drawerTarget = 0; sfx.click(); } logEvent('drawer_drag', `to ${S.drawer.toFixed(1)} cm (vr)`); }
    else { world.attach(h.node); drag = h; endDrag(); }
  } else if (hand.press) {
    const hit = hand.press.hit;
    if (hit.kind === 'phone_screen' && hit.uv) tapScreenUV(hit.uv, 'vr');
    else clickAction(hit, hand.source);
  }
  hand.press = null;
}
function vrFrame(hand, dt) {
  vrUpdate(hand);
  const gp = wpos(hand.grip);
  if (hand.held?.kind === 'drawer') S.drawer = clamp(hand.held.start + (localOf(gp).z - hand.held.z0) / CM, 0, 10);
  if (hand.held?.kind === 'free') {
    const n = hand.held.name;
    if (S.blocks[n]) { const p = localOf(wpos(hand.held.node)); const t = snapTargetNear(p); ghost.visible = !!t; if (t) ghost.position.copy(t.pos); }
  }
  // tap a lid with the hand / index fingertip (moving down onto it) to open or close it
  hand.cool -= dt;
  if (!hand.held && hand.cool <= 0) {
    const lp = localOf(hand.tip ? wpos(hand.tip) : gp);
    for (const s of S.slots.slice(1)) {
      const q = localOf(wpos(s.snap));
      const top = q.y + 7.4 * CM;
      if (Math.hypot(lp.x - q.x, lp.z - q.z) < 0.04 && hand.lastY !== null && hand.lastY > top + 0.01 && lp.y <= top + 0.01) {
        toggleSlotLid(s.k, hand.source); hand.cool = 0.8; break;
      }
    }
    hand.lastY = lp.y;
  }
}

renderer.xr.addEventListener('sessionstart', () => { setGlass(false); setVRPerformance(true); logEvent('vr_start'); $('phonePanel').style.display = 'none'; });
renderer.xr.addEventListener('sessionend', () => { setGlass(true); setVRPerformance(false); logEvent('vr_end'); });
// Quest 2 budget: no shadow pass, no clearcoat/sheen shaders, 2 lights instead of 4, foveated rendering, 72 Hz.
const physSaved = new Map();
function setVRPerformance(on) {
  sun.castShadow = !on; fill.visible = !on; ledSpot.visible = !on;
  gltfRoot.traverse((o) => {
    if (!o.isMesh || !o.material.isMeshPhysicalMaterial) return;
    const m = o.material;
    if (on) { if (!physSaved.has(m)) physSaved.set(m, { clearcoat: m.clearcoat, sheen: m.sheen }); m.clearcoat = 0; m.sheen = 0; }
    else if (physSaved.has(m)) Object.assign(m, physSaved.get(m));
    m.needsUpdate = true;
  });
  if (on) {
    renderer.xr.setFoveation(1);
    const session = renderer.xr.getSession();
    if (session?.updateTargetFrameRate && session.supportedFrameRates?.includes?.(72)) session.updateTargetFrameRate(72).catch(() => {});
  }
}
$('vrSlot').appendChild(VRButton.createButton(renderer, { optionalFeatures: ['local-floor', 'hand-tracking'] }));
const vrb = $('vrSlot').querySelector('button'); if (vrb) { vrb.style.position = 'static'; vrb.style.transform = 'none'; vrb.style.left = 'auto'; vrb.style.bottom = 'auto'; vrb.className = 'primary'; vrb.style.width = 'auto'; vrb.style.padding = '7px 14px'; vrb.style.font = 'inherit'; vrb.style.borderRadius = '999px'; }

// ---------------------------------------------------------------- pouring
const spoutLocal = N.carafe.worldToLocal(wpos(N.carafe_spout));
const POUR_LIFT = 0.10;
function pourTarget(spoutW) {
  const p = localOf(spoutW);
  if (VARIANT === 'A') {
    if (S.drawer < 6) return null;
    const box = new THREE.Box3().setFromObject(N.drawer.getObjectByName('drawer__tray') || N.drawer);
    const lb = new THREE.Box3(localOf(box.min), localOf(box.max));
    const front = Math.max(lb.min.z, lb.max.z), back = Math.min(lb.min.z, lb.max.z);
    // only the part that sticks out of the body can be reached
    const bodyFront = 8.5 * CM;
    if (p.x > Math.min(lb.min.x, lb.max.x) + 0.005 && p.x < Math.max(lb.min.x, lb.max.x) - 0.005 && p.z < front - 0.005 && p.z > Math.max(back, bodyFront))
      return { y: localOf(wpos(N.drawer_water)).y + S.level * 2.2 * CM, where: 'drawer' };
    return null;
  }
  const h = localOf(wpos(N.fill_hole_top));
  if (Math.hypot(p.x - h.x, p.z - h.z) < 1.6 * CM && p.y > h.y) return { y: localOf(wpos(N.fill_hole_water)).y + 0.001, where: 'fill_hole' };
  return null;
}
function updatePour(dt) {
  const holder = [...hands, ...trackedHands].find((h) => h.held?.name === 'carafe');
  const mouseHeld = drag?.name === 'carafe';
  let target = null, tilt = 0;
  if (holder) {
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(N.carafe.getWorldQuaternion(tmpQ));
    tilt = THREE.MathUtils.radToDeg(up.angleTo(new THREE.Vector3(0, 1, 0)));
    if (tilt > 60) target = pourTarget(N.carafe.localToWorld(spoutLocal.clone()));
  } else if (mouseHeld) {
    // desktop: tilt automatically when the spout would land over the target
    // lift the carafe as it tilts (like raising it to pour); the drag sets the un-tilted base height
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), THREE.MathUtils.degToRad(72));
    const base = drag.baseY ?? N.carafe.position.y;
    const tipLocal = spoutLocal.clone().applyQuaternion(q);
    const tipWorld = world.localToWorld(new THREE.Vector3(N.carafe.position.x, base + POUR_LIFT, N.carafe.position.z).add(tipLocal));
    const t = pourTarget(tipWorld);
    S.carafeTilt += ((t ? 72 : 0) - S.carafeTilt) * Math.min(1, dt * 8);
    N.carafe.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), THREE.MathUtils.degToRad(S.carafeTilt));
    N.carafe.position.y = base + POUR_LIFT * (S.carafeTilt / 72);
    tilt = S.carafeTilt;
    if (t && tilt > 60) target = pourTarget(N.carafe.localToWorld(spoutLocal.clone()));
  } else if (S.carafeTilt > 0.5) {
    S.carafeTilt *= Math.max(0, 1 - dt * 8);
    N.carafe.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), THREE.MathUtils.degToRad(S.carafeTilt));
  }
  const pouring = !!target && S.poured < 2.4;
  if (pouring !== S.pouring) { S.pouring = pouring; setPourSound(pouring); logEvent(pouring ? 'pour_start' : 'pour_stop', target?.where || ''); }
  N.pour_stream.visible = pouring;
  if (pouring) {
    const sp = localOf(N.carafe.localToWorld(spoutLocal.clone()));
    N.pour_stream.position.copy(sp);
    N.pour_stream.scale.set(1, Math.max(0.5, (sp.y - target.y) / CM), 1);
    if (S.level < 1) {
      const before = S.level;
      S.level = Math.min(1, S.level + 0.1 * dt);
      S.poured += 0.1 * dt;
      if (holder) haptic(holder.source, 0.15, 20);
      if (before < 0.2 && S.level >= 0.2) logEvent('level_above_20');
      if (S.level >= 1 && !S.full) { S.full = true; sfx.full(); logEvent('level_full'); toast('Full'); }
    }
  }
  N.carafe_water.scale.y = carafeWaterBaseScale * Math.max(0.12, 1 - S.poured / 2.6);
}

// ---------------------------------------------------------------- per-frame updates
function updateWater() {
  const s = Math.max(0.03, S.level);
  if (N.drawer_water) N.drawer_water.scale.y = s;
  if (N.level_window_water) N.level_window_water.scale.y = s;
  if (N.level_window_water_B) N.level_window_water_B.scale.y = s;
  if (N.fill_hole_water) { N.fill_hole_water.userData.y0 ??= N.fill_hole_water.position.y; N.fill_hole_water.position.y = N.fill_hole_water.userData.y0 + S.level * 9.5 * CM; }
  const glow = S.full ? Math.max(0, 1 - (performance.now() - (S.fullAt ??= performance.now())) / 1500) : 0;
  for (const m of waterMats) { m.emissive?.setRGB(0.4 * glow, 0.75 * glow, 0.8 * glow); }
}
function updateStatus(now) {
  let col = new THREE.Color(1, 0.97, 0.92), inten = 2.2;
  const blinkT = (now - S.blink) / 1000;
  if (S.blink && blinkT < 0.9) { inten = (Math.floor(blinkT / 0.225) % 2 === 0) ? 4 : 0; }
  else if (S.level < 0.2) { col = new THREE.Color(1, 0.6, 0.15); inten = 1.2 + 1.8 * (0.5 + 0.5 * Math.sin(now / 1000 * Math.PI * 0.9)); }
  statusMat.color.copy(col); statusMat.emissive.copy(col); statusMat.emissiveIntensity = inten;
}
function updateDrawer(dt) {
  if (S.drawerTarget !== null) {
    const d = S.drawerTarget - S.drawer;
    S.drawer += Math.sign(d) * Math.min(Math.abs(d), dt * 22 * Math.max(0.25, Math.min(1, Math.abs(d) / 3)));
    if (Math.abs(d) < 0.01) { S.drawer = S.drawerTarget; S.drawerTarget = null; }
  }
  N.drawer.userData.z0 ??= N.drawer.position.z;
  N.drawer.position.z = N.drawer.userData.z0 + S.drawer * CM;
}
function updateLids(dt) {
  for (const s of S.slots.slice(1)) {
    s.t = clamp(s.t + (s.open ? dt : -dt) / 0.45, 0, 1);
    const a = THREE.MathUtils.degToRad(100) * easeOut(s.t);
    s.lidL.rotation.z = a; s.lidR.rotation.z = -a;
  }
}
function updateLight() {
  const lv = [1, 0.3, 0][S.lightIdx];
  ledMat.emissiveIntensity = 10 * lv; ledMat.color.setScalar(0.4 + 0.6 * lv);
  ledSpot.intensity = 3.0 * lv;
}
const growing = [];
function updateGrowing(dt) {
  for (let i = growing.length - 1; i >= 0; i--) {
    const g = growing[i]; g.t += dt;
    const s = 0.1 + 0.9 * easeOut(Math.min(1, g.t / 5));
    for (const n of g.nodes) { n.scale.setScalar(n.userData.s0 * s); n.position.copy(g.base).add(n.userData.rel.clone().multiplyScalar(s)); }
    if (g.t >= 5) growing.splice(i, 1);
  }
}
function updateFallers(dt) {
  for (let i = fallers.length - 1; i >= 0; i--) {
    const f = fallers[i]; f.t += dt;
    f.obj.position.y -= dt * 0.25; f.obj.rotation.z += dt * 3;
    if (f.t > 0.5) { f.obj.visible = false; fallers.splice(i, 1); }
  }
}

// ---------------------------------------------------------------- tasks (facilitator)
const TASKS = [
  { id: 1, title: '1. Refill', prompt: '“The box tells you it needs something. Fix it.”' },
  { id: 2, title: '2. Swap', prompt: '“Swap the mint for the new basil plant.”' },
  { id: 3, title: '3. Check', prompt: '“Find out when your basil is ready.”' },
];
const taskState = {};
function renderTasks() {
  const el = $('tasks'); el.innerHTML = '';
  for (const t of TASKS) {
    const st = taskState[t.id] ||= { start: null, end: null, help: false, wrong: 0, ease: '', auto: null };
    const div = document.createElement('div'); div.className = 'task';
    const dur = st.start ? (((st.end || performance.now()) - st.start) / 1000).toFixed(1) + ' s' : '–';
    div.innerHTML = `<b>${t.title}</b><div class="muted">${t.prompt}</div>
      <div class="row"><button data-a="start">Start</button><button data-a="done">Done</button><button data-a="help">${st.help ? 'Helped ✓' : 'Needed help'}</button><span class="t dur" data-id="${t.id}">${dur}</span></div>
      <div class="row">Wrong tries <b class="t">${st.wrong}</b> <button data-a="wrong">+1</button> Ease (1–7) <select data-a="ease"><option></option>${[1, 2, 3, 4, 5, 6, 7].map((v) => `<option ${st.ease == v ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="muted">${st.auto ? 'Auto-detected done at ' + st.auto.toFixed(1) + ' s after start' : ''}</div>`;
    div.querySelectorAll('button').forEach((b) => b.onclick = () => {
      const a = b.dataset.a;
      if (a === 'start') { st.start = performance.now(); st.end = null; st.wrong = 0; st.auto = null; logEvent('task_start', t.id); }
      if (a === 'done') { st.end = performance.now(); logEvent('task_done', `${t.id} ${((st.end - st.start) / 1000).toFixed(1)}s`); }
      if (a === 'help') { st.help = !st.help; logEvent('task_help', `${t.id} ${st.help}`); }
      if (a === 'wrong') { st.wrong++; logEvent('task_wrong_manual', t.id); }
      renderTasks();
    });
    div.querySelector('select').onchange = (e) => { st.ease = e.target.value; logEvent('task_ease', `${t.id} ${st.ease}`); };
    el.appendChild(div);
  }
}
function activeTask() { return TASKS.map((t) => taskState[t.id]).find((s) => s?.start && !s.end); }
function checkTasks(type, detail) {
  const act = activeTask();
  if (act && ['miss', 'pull_closed_slot', 'drop_on_closed_slot', 'click_carafe'].includes(type)) act.wrong++;
  const auto = (id) => { const st = taskState[id]; if (st?.start && !st.end && !st.auto) { st.auto = (performance.now() - st.start) / 1000; log.push({ t_s: +((performance.now() - T0) / 1000).toFixed(2), variant: VARIANT, type: 'task_auto_done', detail: `${id} ${st.auto.toFixed(1)}s` }); } };
  if (type === 'level_above_20' || (type === 'drawer_close' && S.level >= 0.2) || (type === 'drawer_drag' && S.drawer < 2 && S.level >= 0.2)) auto(1);
  if (type === 'slot_lid_close' && /plant_new_basil/.test(detail) && !S.blocks.plant_mint.slot) auto(2);
  if (type === 'phone_page' && /^block_(new_)?basil/.test(detail)) auto(3);
  if ($('fac').style.display === 'block') renderTasks();
}

function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); }
const stamp = () => `${$('tester').value || 'tester'}_${VARIANT}_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}`;
$('dlJson').onclick = () => download(`verdi_test_${stamp()}.json`, JSON.stringify({ variant: VARIANT, tester: $('tester').value, tasks: taskState, events: log }, null, 1), 'application/json');
$('dlCsv').onclick = () => {
  const rows = [['t_s', 'variant', 'tester', 'type', 'detail'], ...log.map((e) => [e.t_s, e.variant, e.tester || $('tester').value, e.type, String(e.detail).replace(/"/g, "'")])];
  const tasks = TASKS.map((t) => { const s = taskState[t.id] || {}; return ['', VARIANT, $('tester').value, 'task_summary', `task ${t.id}; time_s ${s.start && s.end ? ((s.end - s.start) / 1000).toFixed(1) : ''}; auto_s ${s.auto?.toFixed(1) ?? ''}; help ${!!s.help}; wrong ${s.wrong ?? ''}; ease ${s.ease ?? ''}`]; });
  download(`verdi_test_${stamp()}.csv`, [...rows, ...tasks].map((r) => r.map((c) => `"${c}"`).join(',')).join('\n'), 'text/csv');
};
$('swapVariant').onclick = () => { const p = new URLSearchParams(location.search); p.set('variant', VARIANT === 'A' ? 'B' : 'A'); p.set('facilitator', '1'); if ($('tester').value) p.set('tester', $('tester').value); location.search = p; };
$('resetScene').onclick = () => { const p = new URLSearchParams(location.search); p.set('facilitator', '1'); if ($('tester').value) p.set('tester', $('tester').value); location.search = p; };
$('harvestMode').onclick = () => { S.harvestMode = !S.harvestMode; $('harvestMode').textContent = 'Harvest mode: ' + (S.harvestMode ? 'on' : 'off'); toast(S.harvestMode ? 'Click a leaf to pick it' : 'Harvest mode off'); };
$('timelapse').onclick = () => {
  for (const [name, b] of Object.entries(S.blocks)) {
    if (b.stage !== 'seedling') continue;
    applyStage(b, 'grown');
    const nodes = []; const base = new THREE.Vector3();
    b.node.traverse((o) => { if (/__grown/.test(o.name) && o.isMesh) { o.userData.s0 ??= o.scale.x; o.userData.p0 ??= o.position.clone(); nodes.push(o); } });
    // grow around the top of the block
    const top = b.node.worldToLocal(wpos(b.node).add(new THREE.Vector3(0, 7.6 * CM, 0)));
    for (const n of nodes) n.userData.rel = n.userData.p0.clone().sub(top);
    growing.push({ nodes, base: top, t: 0 });
    logEvent('timelapse', name);
  }
};
$('tester').value = params.get('tester') || '';
$('facVariant').textContent = VARIANT === 'A' ? 'A (front drawer)' : 'B (top-fill hole)';
function toggleFac(show) { $('fac').style.display = show ? 'block' : 'none'; if (show) renderTasks(); }
toggleFac(params.get('facilitator') === '1');
addEventListener('keydown', (e) => { if (e.key === 'f' || e.key === 'F') { if (document.activeElement?.tagName === 'INPUT') return; toggleFac($('fac').style.display !== 'block'); } });
$('resetView').onclick = () => { camera.position.copy(HOME_CAM); controls.target.copy(DEVICE_FOCUS); controls.update(); logEvent('reset_view'); };
$('phoneClose').onclick = () => ($('phonePanel').style.display = 'none');
// desktop post-processing: ground-truth ambient occlusion (skipped in VR, where composers don't work)
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const gtao = new GTAOPass(scene, camera, innerWidth, innerHeight);
gtao.updateGtaoMaterial({ radius: 0.06, distanceExponent: 1.4, thickness: 0.6, scale: 1.1, samples: 16 });
gtao.blendIntensity = 0.85;
composer.addPass(gtao);
composer.addPass(new OutputPass());
const lowQ = params.get('quality') === 'low';
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); });

// ---------------------------------------------------------------- start state + loop
showPage('idle');
$('loading').style.display = 'none';
logEvent('session_start', `variant ${VARIANT}`);
let last = performance.now();
let facTick = 0;
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!renderer.xr.isPresenting) controls.update();
  for (const h of hands) if (h.source) vrFrame(h, dt);
  for (const th of trackedHands) if (th.source) handFrame(th, dt);
  updateDrawer(dt); updateLids(dt); updateLight(); updatePour(dt); updateWater(); updateStatus(now);
  updateGrowing(dt); updateFallers(dt);
  const phoneHolder = [...hands, ...trackedHands].find((h) => h.held?.name === 'phone');
  if (drag?.name === 'phone' || phoneHolder) checkNfc(phoneHolder?.isHand ? null : phoneHolder?.source);
  if ((facTick += dt) > 0.25 && $('fac').style.display === 'block') {
    facTick = 0;
    $('facLevel').textContent = Math.round(S.level * 100) + '%';
    $('facLight').textContent = ['on', 'dim', 'off'][S.lightIdx];
    document.querySelectorAll('#tasks .dur').forEach((el) => { const st = taskState[el.dataset.id]; if (st?.start) el.textContent = (((st.end || performance.now()) - st.start) / 1000).toFixed(1) + ' s'; });
  }
  if (renderer.xr.isPresenting || lowQ) renderer.render(scene, camera); else composer.render();
});
window.verdi = { S, N, log, world, camera, controls, trackedHands, handFrame, vrStart, vrEnd, setVRPerformance, renderer };  // for debugging in the console
