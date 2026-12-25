import {
  BoxGeometry, CapsuleGeometry, Color, CylinderGeometry, DirectionalLight, DynamicDrawUsage, Group,
  HemisphereLight, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PCFShadowMap,
  PerspectiveCamera, Plane, PlaneGeometry, PMREMGenerator, Quaternion, Raycaster, Scene,
  ShadowMaterial, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { K, Soap } from './soap.js';
import { Knife } from './knife.js';
import { FORMS, form as named } from './forms.js';
import { shaper } from './shape.js';
import { Pieces, TABLE, BOARD } from './pieces.js';
import { soapLook, woodTexture } from './look.js';
import { SoapAudio } from './audio.js';

const SOAPS = [
  { name: 'มะกรูด', base: '#93bf80', vein: '#dcebc0', table: '#e6c7ae', ink: '#2c2a20' },
  { name: 'อัญชัน', base: '#7486d2', vein: '#cdd3f5', table: '#efc85a', ink: '#2a2540' },
  { name: 'กระเจี๊ยบ', base: '#e0808f', vein: '#f8d5d1', table: '#bcd6cc', ink: '#33181e' },
  { name: 'ขมิ้น', base: '#efb63d', vein: '#fbe7a8', table: '#3d6a66', ink: '#fbf1d6' },
];
const CRUMBS = 420;
const coarse = matchMedia('(pointer: coarse)').matches;
const MAX_PIECES = coarse ? 110 : 240;

const $ = (id) => document.getElementById(id);
const canvas = $('stage');
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const rnd = (a = 1) => (Math.random() - 0.5) * 2 * a;

function sorry(e) {
  $('error').hidden = false;
  for (const id of ['hint', 'bar', 'stage']) $(id).hidden = true;
  throw e;
}

let renderer;
try {
  renderer = new WebGLRenderer({ canvas, antialias: true });
} catch (e) {
  sorry(e);
}
let ratio = Math.min(devicePixelRatio, 2);
renderer.setPixelRatio(ratio);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFShadowMap;

// ---- scene --------------------------------------------------------------
const scene = new Scene();
scene.background = new Color();
const pmrem = new PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.4;
pmrem.dispose();
const camera = new PerspectiveCamera(30, 1, 1, 400);
scene.add(new HemisphereLight('#ffffff', '#d8c8b8', 0.7));
const sun = new DirectionalLight('#fff4e4', 2.1);
sun.position.set(-13, 24, 17);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(coarse ? 1024 : 2048);
sun.shadow.radius = 4;
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.04;
Object.assign(sun.shadow.camera, { left: -19, right: 19, top: 19, bottom: -19, near: 1, far: 70 });
scene.add(sun);
const table = new Mesh(new PlaneGeometry(600, 600), new ShadowMaterial({ opacity: 0.2 }));
table.rotation.x = -Math.PI / 2;
table.position.y = TABLE;
table.receiveShadow = true;
const board = new Mesh(
  new RoundedBoxGeometry(BOARD.x * 2, -TABLE, BOARD.z * 2, 3, 0.18),
  new MeshStandardMaterial({ map: woodTexture(), roughness: 0.72 }));
board.position.y = TABLE / 2;
board.receiveShadow = board.castShadow = true;
scene.add(table, board);

// ---- soap ---------------------------------------------------------------
// Every new bar has another shape: all of them once, in a shuffled order, then again.
// ?shape=star in the address keeps to that one.
const only = named(new URLSearchParams(location.search).get('shape'));
const deck = [];
function deal(last) {
  if (only) return only;
  if (!deck.length) {
    deck.push(...FORMS);
    for (let k = deck.length - 1; k > 0; k--) {
      const j = Math.floor(Math.random() * (k + 1));
      [deck[k], deck[j]] = [deck[j], deck[k]];
    }
    if (deck.at(-1) === last) deck.unshift(deck.pop()); // never the same twice running
  }
  return deck.pop();
}
let form = deal();
const look = soapLook();
let build = shaper(form);
let soap = new Soap(form);
let knife = new Knife(soap);
let pieces;
const standing = new Group();
const loose = new Group();
scene.add(standing, loose);
const shown = new Map(); // standing part → its mesh

function solid(part, o, material) {
  const mesh = new Mesh(build(part, o), material);
  mesh.position.set(...o);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
// Redraw only the parts a cut has changed.
function refresh() {
  for (const [part, mesh] of shown)
    if (!soap.parts.includes(part)) {
      standing.remove(mesh);
      mesh.geometry.dispose();
      shown.delete(part);
    }
  for (const part of soap.parts)
    if (!shown.has(part)) {
      const mesh = solid(part, [0, 0, 0], look.standing);
      standing.add(mesh);
      shown.set(part, mesh);
    }
}

function free(part, kind, speed) {
  const [a, b, c, d] = part.box;
  const o = [(a + c) / 2, (b + d) / 2, 0];
  const mesh = solid(part, o, look.loose);
  const out = Math.random() < 0.7 ? 1 : -1; // mostly toward the viewer
  const slice = kind === 'slice';
  const dir = slice ? (knife.edge.x < o[0] ? -1 : 1) : Math.sign(o[0] - knife.edge.x) || 1;
  const push = slice ? 0.8 + Math.min(speed, 40) * 0.07 : 2;
  const piece = pieces.add(part, mesh, o,
    [dir * push + rnd(0.6), (slice ? 3.2 : 1.5) + Math.random() * 1.6, out * (3 + Math.random() * 2.2)],
    [out * (1.5 + Math.random() * 2.5), rnd(1.2), -dir * (0.5 + Math.random() * 1.5)], out);
  if (!piece) {
    mesh.geometry.dispose();
    return;
  }
  loose.add(mesh);
  audio?.snap(piece.size, pan(o[0]));
  for (let k = 0; k < 5; k++) spill(a + Math.random() * (c - a), b, 1, dir * 2);
  const old = pieces.list.length > MAX_PIECES && pieces.list.find((p) => p.body.isSleeping());
  if (old) drop(old);
}

function drop(piece) {
  loose.remove(piece.mesh);
  piece.mesh.geometry.dispose();
  pieces.remove(piece);
}

// ---- crumbs -------------------------------------------------------------
const crumbs = new InstancedMesh(new BoxGeometry(0.15, 0.07, 0.11), new MeshStandardMaterial({ roughness: 0.75 }), CRUMBS);
crumbs.instanceMatrix.setUsage(DynamicDrawUsage);
crumbs.frustumCulled = false;
crumbs.castShadow = true;
scene.add(crumbs);
const crumb = Array.from({ length: CRUMBS }, () => ({ life: 0, still: false, s: 1, a: 0, p: new Vector3(), v: new Vector3() }));
let crumbNext = 0;
const m4 = new Matrix4();
const quat = new Quaternion();
const tmp = new Vector3();
const scl = new Vector3();
const HIDDEN = new Matrix4().makeScale(0, 0, 0);
const crumbTint = new Color();

function crumble(x, y, z, vx = 0) {
  const c = crumb[crumbNext];
  c.life = 5 + Math.random() * 5;
  c.still = false;
  c.s = 0.5 + Math.random() ** 2 * 1.5;
  c.a = Math.random() * 6;
  c.p.set(x, y, z);
  c.v.set(vx + rnd(2), 1 + Math.random() * 3, (z < 0 ? -1 : 1) * (0.5 + Math.random() * 3.5));
  crumbs.setColorAt(crumbNext, crumbTint);
  crumbs.instanceColor.needsUpdate = true;
  crumbNext = (crumbNext + 1) % CRUMBS;
}

// ... from the front (1) or back (-1) of the soap at x, y.
const spill = (x, y, side, vx) => crumble(x, y, side * (form.depth(x, y) < 99 ? form.thick(x, y) : form.D / 2), vx);

function stepCrumbs(dt) {
  let live = false;
  crumb.forEach((c, k) => {
    if (c.life <= 0) return;
    live = true;
    c.life -= dt;
    if (c.still && c.life > 0.3) return;
    if (!c.still) {
      c.v.y -= 40 * dt;
      c.p.addScaledVector(c.v, dt);
      c.a += dt * 12;
      const onBoard = Math.abs(c.p.x) < BOARD.x && Math.abs(c.p.z) < BOARD.z;
      const floor = (Math.abs(c.p.z) < form.front ? soap.topAt(c.p.x) : 0) || (onBoard ? 0 : TABLE);
      if (c.p.y < floor + 0.04 && c.v.y < 0) {
        c.p.y = floor + 0.04;
        c.still = floor <= 0; // on the bar it may be cut loose again
        c.v.set(0, 0, 0);
        c.a = Math.round(c.a / Math.PI) * Math.PI;
      }
    }
    if (c.life <= 0) crumbs.setMatrixAt(k, HIDDEN);
    else crumbs.setMatrixAt(k, m4.compose(c.p, quat.setFromAxisAngle(tmp.set(0.52, 0.79, 0.325), c.a), scl.setScalar(c.s * Math.min(1, c.life * 3.3))));
  });
  if (live) crumbs.instanceMatrix.needsUpdate = true;
  return live;
}
function clearCrumbs() {
  crumb.forEach((c, k) => {
    c.life = 0;
    crumbs.setMatrixAt(k, HIDDEN);
  });
  crumbs.instanceMatrix.needsUpdate = true;
}

// ---- knife --------------------------------------------------------------
// Origin on the cutting edge; the blade rises along +y and its length runs along z,
// handle toward the viewer. Rolled about z to slice sideways.
const blade = new Group();
const BLADE = { height: 3.5, back: -3, front: 3.1, thick: 0.17 };
let sizeBlade; // long enough to reach through the soap
{
  const steel = new MeshStandardMaterial({ color: '#dfe4e7', metalness: 0.8, roughness: 0.26 });
  const wood = new MeshStandardMaterial({ color: '#6b4128', roughness: 0.55 });
  const len = BLADE.front - BLADE.back;
  const geo = new BoxGeometry(BLADE.thick, BLADE.height, len, 1, 4, 1).translate(0, BLADE.height / 2, (BLADE.front + BLADE.back) / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * clamp(p.getY(i) / 1.1, 0.03, 1)); // grind it to an edge
  geo.computeVertexNormals();
  const plate = new Mesh(geo, steel);
  const collar = new Mesh(new CylinderGeometry(0.27, 0.33, 0.7, 20), steel);
  collar.rotation.x = Math.PI / 2;
  const grip = new Mesh(new CapsuleGeometry(0.4, 3.1, 6, 20), wood);
  grip.rotation.x = Math.PI / 2;
  grip.scale.x = 0.8;
  sizeBlade = () => {
    const front = form.D / 2 + 1.1;
    plate.scale.z = front / BLADE.front;
    collar.position.set(0, BLADE.height - 0.75, front + 0.3);
    grip.position.set(0, BLADE.height - 0.75, front + 2.4);
  };
  sizeBlade();
  blade.add(plate, collar, grip);
  for (const m of blade.children) m.castShadow = true;
}
blade.visible = false;
scene.add(blade);

// ---- camera and pointer -------------------------------------------------
let awake = true;
const [PITCH, YAW] = [0.4, 0.24];
const toward = new Vector3(Math.sin(YAW) * Math.cos(PITCH), Math.sin(PITCH), Math.cos(YAW) * Math.cos(PITCH)); // from the soap to the camera
const eye = () => (camera.aspect < 0.85 ? 2.6 : 3.9); // the height it looks at: leaves room above for the raised knife
let far; // how far back the camera stands
// How far back it has to be for this soap: on a narrow screen, far enough to leave
// room for a finger beside it, clear of the edge, where a swipe means "back".
function wanted() {
  const wide = Math.tan((camera.fov * Math.PI) / 360) * camera.aspect; // half the view's width, one unit away
  const room = clamp(innerWidth * 0.22, 82, 110); // pixels on each side
  const share = wide * Math.max(0.3, 1 - (2 * room) / innerWidth);
  let least = Math.max(37, 8.6 / wide);
  form.rings.forEach((ring, k) => {
    for (const q of ring.flat())
      for (const z of [-form.depths[k], form.depths[k]]) {
        const [x, y] = [q.X / K, Math.max(0, q.Y / K) - eye()];
        const across = x * Math.cos(YAW) - z * Math.sin(YAW);
        least = Math.max(least, Math.abs(across) / share + tmp.set(x, y, z).dot(toward));
      }
  });
  return least;
}
function stand(dist) {
  far = dist;
  camera.position.copy(toward).multiplyScalar(dist);
  camera.position.y += eye();
  camera.lookAt(0, eye(), 0);
  camera.updateMatrixWorld();
  awake = true;
}
function fit() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  glide = null;
  stand(wanted());
}
addEventListener('resize', fit);

const pointer = { x: 0, y: 0, seen: false, down: false, id: -1, touch: false };
const ray = new Raycaster();
const ndc = new Vector2();
const plane = new Plane(new Vector3(0, 0, 1), 0);
const hand = new Vector3();
let depth = form.front; // the upright plane the hand moves in
let pressed = false; // a press waiting for the next frame
let phase = 'drop'; // drop → play → sweep → drop

function cast() {
  ndc.set((pointer.x / innerWidth) * 2 - 1, 1 - (pointer.y / innerHeight) * 2);
  ray.setFromCamera(ndc, camera);
}
// Where the pointer is in the hand's plane.
function track() {
  cast();
  plane.constant = -depth;
  if (ray.ray.intersectPlane(plane, tmp)) hand.set(clamp(tmp.x, -14, 14), clamp(tmp.y, -3, 14), depth);
}
// Choose that plane: where the pointer meets the soap, so the cut starts exactly
// under it, or level with the front when it is off the soap. While only hovering
// (dt given) it moves over gradually, or the knife would skip at the soap's edges.
function reach(dt) {
  cast();
  const { origin: o, direction: d } = ray.ray;
  const hits = (z) => {
    const t = (z - o.z) / d.z;
    const [x, y] = [o.x + d.x * t, o.y + d.y * t];
    return soap.inside(x, y) && Math.abs(z) <= form.thick(x, y) + 0.02;
  };
  let to = form.front;
  const step = form.D / 24;
  for (let z = form.D / 2; z >= -form.D / 2; z -= step)
    if (hits(z)) {
      let clear = z + step;
      for (let k = 0; k < 5; k++) {
        const mid = (z + clear) / 2;
        if (hits(mid)) z = mid;
        else clear = mid;
      }
      to = z;
      break;
    }
  depth = dt ? to + (depth - to) * Math.exp(-dt * 14) : to;
  track();
}

canvas.addEventListener('pointerdown', (e) => {
  if (pointer.down || e.button || phase !== 'play') return;
  wakeAudio();
  Object.assign(pointer, { x: e.clientX, y: e.clientY, seen: true, down: true, id: e.pointerId, touch: e.pointerType === 'touch' });
  canvas.setPointerCapture(e.pointerId);
  // complete the last cut if it was still catching up
  if (knife.stroke) apply(knife.finish(), 8);
  reach();
  knife.press(hand.x, hand.y);
  if (pointer.touch) knife.appear();
  pressed = true;
  awake = true;
});
canvas.addEventListener('pointermove', (e) => {
  if (pointer.down && e.pointerId !== pointer.id) return;
  Object.assign(pointer, { x: e.clientX, y: e.clientY, seen: true, touch: e.pointerType === 'touch' });
  awake = true;
});
const lift = (e) => {
  if (e.pointerId !== pointer.id) return;
  if (pressed && phase === 'play') moveKnife(1 / 120); // a tap can start and end between two frames
  Object.assign(pointer, { down: false, id: -1 });
  knife.release();
  wakeAudio(); // iOS only unlocks sound on release
  awake = true;
};
canvas.addEventListener('pointerup', lift);
canvas.addEventListener('pointercancel', lift);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// ---- sound --------------------------------------------------------------
let audio;
let muted = false;
function wakeAudio() {
  if (!audio) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audio = new SoapAudio(new AC({ latencyHint: 'interactive' }));
    audio.setMuted(muted);
  }
  if (audio.ctx.state !== 'running') audio.ctx.resume();
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) audio?.ctx.suspend();
  else audio?.ctx.resume();
});
const pan = (x) => clamp(x / 14, -0.7, 0.7);

// ---- hint: teaches the two strokes, one after the other -------------------
let lesson = 'chop';
function learn(did) {
  if (did !== lesson) return;
  lesson = did === 'chop' ? 'slice' : '';
  if (lesson) $('hint').textContent = 'ทีนี้เริ่มจากข้างก้อน แล้วลากผ่านเพื่อปาด';
  else $('hint').classList.add('done');
}

// ---- one frame of cutting -------------------------------------------------
let grit = 0;
let dirty = false; // the soap changed since the physics last saw it
let stale = false; // ... since it was last drawn
let drawn = 0;
let drawCost = 0;
function apply(m, speed, kind = 'chop') {
  const { x, y } = knife.edge;
  if (m.length) {
    // Dry soap gives way in little cracks rather than smoothly.
    grit += m.length * 5.5;
    if (grit > 1) {
      audio?.crunch(Math.min(8, Math.floor(grit)), pan(x));
      for (let k = 0; k < Math.min(4, grit); k++)
        spill(x + rnd(0.15), y + rnd(0.15), Math.random() < 0.75 ? 1 : -1, kind === 'slice' ? rnd(2) : 0);
      grit %= 1;
    }
  }
  if (m.board) audio?.board(pan(x));
  for (const [a, b] of m.dust) for (let k = 0; k < 4; k++) crumble(a, b, rnd(form.D / 2));
  if (m.changed) stale = dirty = true;
  // Redrawing the cut is the costly part: a slow machine does it less often while
  // the blade, which hides the difference, is still moving.
  const now = performance.now();
  if (stale && (m.freed.length || !knife.stroke || now - drawn > drawCost * 2)) {
    refresh();
    stale = false;
    drawn = performance.now();
    drawCost = drawn - now;
  }
  for (const part of m.freed) free(part, kind, speed);
  // Rebuilding the bar's physical shape is slow, so only when it can matter.
  if (dirty && (m.freed.length || !knife.stroke)) {
    pieces.setBar(soap.parts);
    dirty = false;
  }
}

// Where the knife would go in, for the faint mark on the soap.
function mark() {
  look.aim.set(0, 0, 0);
  if (pointer.touch || knife.stroke) return;
  const { x, y } = hand;
  if (knife.zone === 'top') {
    const top = soap.topAt(x);
    if (top) look.aim.set(x, top, 1);
    return;
  }
  const way = x > 0 ? -1 : 1;
  for (let k = 0, at = x; k < 120; k++, at += way * 0.1)
    if (soap.inside(at, y)) return void look.aim.set(at, y, 2);
}

function moveKnife(dt) {
  if (!pointer.seen) return false;
  if (!pointer.down && !knife.stroke) reach(dt);
  else if (pointer.down) track(); // once released, the hand stays where it let go
  pressed = false;
  const was = { ...knife.edge, shown: knife.shown, roll: knife.roll };
  const before = knife.stroke;
  const m = knife.move(dt, hand.x, hand.y);
  const { x, y } = knife.edge;
  const speed = Math.hypot(x - was.x, y - was.y) / Math.max(dt, 1e-3);
  apply(m, speed, m.kind);
  if (before ? before !== knife.stroke && before.cut > 0.8 : !knife.stroke && m.length > 0.8) learn(m.kind ?? before.kind);
  audio?.scrape(m.length ? speed * (m.kind === 'chop' ? 0.7 : 1.2) : 0);
  mark();
  // Rolled flat, the blade rests on the cut instead of sinking half into it.
  const { shown } = knife;
  blade.position.set(shown.x, shown.y + Math.abs(Math.sin(knife.roll)) * BLADE.thick * 0.5, 0);
  blade.rotation.z = knife.roll;
  blade.visible = !pointer.touch || pointer.down || !!knife.stroke;
  return !!knife.stroke || pointer.down || Math.hypot(shown.x - was.shown.x, shown.y - was.shown.y) + Math.abs(knife.roll - was.roll) > 0.002;
}

// ---- new bar ------------------------------------------------------------
let clock = 0;
let emptyFor = 0;
let glide = null; // the camera's distance before and after a change of soap
function fresh() {
  if (phase !== 'play') return;
  phase = 'sweep';
  clock = 0;
  pointer.down = pressed = false;
  look.aim.set(0, 0, 0);
  audio?.scrape(26);
}

function changeover(dt) {
  clock += dt;
  if (phase === 'sweep') {
    const x = -55 * (clock / 0.55) ** 2;
    standing.position.x = loose.position.x = crumbs.position.x = x;
    if (clock < 0.55) return;
    for (const p of [...pieces.list]) drop(p);
    clearCrumbs();
    form = pieces.form = deal(form);
    build = shaper(form);
    soap = new Soap(form);
    knife = new Knife(soap);
    look.set(SOAPS[colour], form);
    sizeBlade();
    glide = [far, wanted()];
    refresh();
    pieces.setBar(soap.parts);
    standing.position.x = loose.position.x = crumbs.position.x = 0;
    audio?.scrape(0);
    phase = 'drop';
    clock = emptyFor = 0;
  }
  const t = Math.min(1, clock / 0.32);
  standing.position.y = 15 * (1 - t * t);
  if (glide) stand(glide[0] + (glide[1] - glide[0]) * t * t * (3 - 2 * t));
  if (t === 1) {
    glide = null;
    phase = 'play';
    audio?.thud();
  }
}

// ---- controls -----------------------------------------------------------
const swatches = SOAPS.map((s, i) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.setAttribute('role', 'radio');
  b.setAttribute('aria-label', s.name);
  b.title = s.name;
  b.innerHTML = `<span class="swatch" style="background:${s.base};border-color:${s.vein}"></span>`;
  b.onclick = () => setSoap(i);
  b.onkeydown = (e) => {
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    const n = (i + d + SOAPS.length) % SOAPS.length;
    setSoap(n);
    swatches[n].focus();
  };
  $('soaps').append(b);
  return b;
});
let colour = 0;
function setSoap(i) {
  const s = SOAPS[(colour = i)];
  swatches.forEach((b, k) => {
    b.setAttribute('aria-checked', k === i);
    b.tabIndex = k === i ? 0 : -1;
  });
  look.set(s, form);
  crumbTint.set(s.base).lerp(new Color(s.vein), 0.4);
  scene.background.set(s.table);
  document.documentElement.style.setProperty('--table', s.table);
  document.documentElement.style.setProperty('--ink', s.ink);
  awake = true;
}
$('mute').onclick = () => {
  muted = !muted;
  audio?.setMuted(muted);
  $('mute').textContent = muted ? 'เปิดเสียง' : 'ปิดเสียง';
};
$('fresh').onclick = () => {
  wakeAudio();
  fresh();
  awake = true;
};

// ---- loop ---------------------------------------------------------------
const perf = { n: 0, sum: 0, avg: 0 };
// Judge speed only while things are falling: drop resolution first, then shadows.
function watchSpeed(ms) {
  if (ms > 100) return;
  perf.sum += ms;
  if (++perf.n < 90) return;
  perf.avg = perf.sum / perf.n;
  perf.n = perf.sum = 0;
  if (perf.avg < 24) return;
  if (ratio > 1) {
    ratio = Math.max(1, ratio * 0.7);
    renderer.setPixelRatio(ratio);
    renderer.setSize(innerWidth, innerHeight, false);
  } else sun.castShadow = false;
}

const onHit = (p, speed) => audio?.land(speed, pan(p.body.translation().x), p.size);
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const ms = now - last;
  last = now;
  if (!awake) return; // nothing is moving: leave the last picture up
  const dt = clamp(ms / 1000, 0.001, 0.05);
  let busy = false;
  if (phase !== 'play') {
    changeover(dt);
    blade.visible = false;
    busy = true;
  } else {
    busy = moveKnife(dt);
    if (pieces.awake) {
      pieces.step(dt, soap, onHit);
      watchSpeed(ms);
      busy = true;
    } else if (soap.left < 0.05 && !knife.stroke) {
      // nothing left worth cutting
      busy = true;
      emptyFor += dt;
      if (emptyFor > 1.2 && !pointer.down) fresh();
    }
  }
  if (stepCrumbs(dt)) busy = true;
  renderer.render(scene, camera);
  awake = busy;
}

clearCrumbs();
setSoap(0);
fit();
Pieces.load(form).then((p) => {
  pieces = p;
  refresh();
  pieces.setBar(soap.parts);
  // Prepare the loose pieces' and crumbs' surfaces now, so the first cut does not stutter.
  const trial = solid(soap.parts[0], [0, 0, 0], look.loose);
  crumbs.setColorAt(0, crumbTint);
  scene.add(trial);
  blade.visible = true;
  renderer.render(scene, camera);
  blade.visible = false;
  scene.remove(trial);
  trial.geometry.dispose();
  standing.position.y = 15;
  last = performance.now();
  requestAnimationFrame(frame);
}).catch(sorry);

// Read-only view for test/browser.mjs.
window.__soap = {
  state: () => ({
    phase, ratio, shape: form.id, size: [form.W, form.H], left: soap.left, high: soap.high, parts: soap.parts.length, pieces: pieces?.list.length ?? 0,
    zone: knife.zone, edge: [knife.edge.x, knife.edge.y], shown: [knife.shown.x, knife.shown.y], roll: knife.roll,
    lowest: pieces ? Math.min(99, ...pieces.list.map((p) => p.body.translation().y)) : 99,
    moving: pieces?.awake ?? false, stroke: knife.stroke?.kind ?? null, fps: perf.avg ? 1000 / perf.avg : 0,
    audio: audio?.ctx.state ?? 'none', idle: !awake,
  }),
  solidAt: (x, y) => soap.parts.some((p) => p.has(x, y)),
  topAt: (x) => soap.topAt(x),
  screen(x, y, z = form.front) {
    tmp.set(x, y, z).project(camera);
    return [((tmp.x + 1) / 2) * innerWidth, ((1 - tmp.y) / 2) * innerHeight];
  },
};
