// Camera, navigation, missions, album and controls (touch, mouse and TV remote).
{
const $ = id => document.getElementById(id);
const FOV = 45, HALF = Math.tan(FOV * Math.PI / 360);
const ORDER = Object.keys(OBJECTS).filter(id => !OBJECTS[id].minor), infoOf = id => LEVELS.find(l => l.id === id), SHEETS = ['album', 'credits', 'hub', 'quiz'];
const icon = n => `<svg class="i"><use href="#i-${n}"/></svg>`;

// ---------- saved progress ----------
const STORE = 'ema-universe-v1';
const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch (e) { return {}; } })();
const found = new Set((saved.found || []).filter(id => OBJECTS[id])); let score = saved.score | 0; const solved = new Set(saved.solved || []), badges = new Set(saved.badges || []);
const save = () => { try { localStorage.setItem(STORE, JSON.stringify({ found: [...found], score, solved: [...solved], badges: [...badges] })); } catch (e) { /* private mode: play without saving */ } };

// ---------- renderer ----------
const canvas = $('view');
if (!document.createElement('canvas').getContext('webgl2')) { $('go').textContent = 'Este aparato no puede mostrar el universo en 3D'; throw new Error('WebGL2 is not available'); }
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !LOW_POWER, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.setClearColor(0x000000, 1); renderer.shadowMap.enabled = true; renderer.shadowMap.autoUpdate = false; renderer.shadowMap.type = LOW_POWER ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
let W = 1, H = 1, aspect = 1, quality = LOW_POWER ? .75 : Math.min(devicePixelRatio || 1, 2);
let targetA = null, targetB = null;
const blend = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
  uniforms: { a: { value: null }, b: { value: null }, f: { value: 0 } }, depthTest: false, depthWrite: false,
  vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }',
  fragmentShader: 'uniform sampler2D a,b; uniform float f; varying vec2 v; void main(){ gl_FragColor=vec4(texture2D(a,v).rgb*(1.-f)+texture2D(b,v).rgb*f,1.); }',
}));
blend.frustumCulled = false; const blendScene = new THREE.Scene(); blendScene.add(blend); const blendCam = new THREE.Camera();
function resize() {
  W = innerWidth || 1; H = innerHeight || 1; aspect = W / H; renderer.setPixelRatio(quality); renderer.setSize(W, H, false);
  POINT_SCALE.value = H * quality / 2 / HALF; if (targetA) { targetA.dispose(); targetB.dispose(); targetA = targetB = null; }
}
addEventListener('resize', resize);

// ---------- state ----------
const levels = {};
const S = { mode: 'start', level: null, focus: null, sel: null, travel: null, mission: null, time: 0, touched: 0 };
class Rig {
  constructor(level) { this.level = level; this.camera = new THREE.PerspectiveCamera(FOV, 1, .1, 4000); this.th = level.theta; this.ph = level.phi; this.ld = Math.log(this.home()); this.goal = null; this.vth = 0; this.vph = 0; this.tgt = new THREE.Vector3(); this.pivot = null; this.fly = null; this.shift = 0; this.end = new THREE.Vector3(); }
  spread() { return Math.max(clamp(1 / aspect, 1, 1.9), this.level.tall ? 1.24 : 1); }
  home() { return this.level.home * this.spread(); }
  max() { return this.level.max * this.spread(); }
  fit(it) { if (it.whole) return this.home(); if (it.eye) return this.eyeOf(it).length(); const t = HALF * Math.min(aspect, .84) * it.fill; return it.r / Math.sin(Math.atan(t)); }
  // Things in the sky of a surface are looked at from the ground, not flown to.
  eyeOf(it) { return new THREE.Vector3(...it.eye).setY(this.level.ground(it.eye[0], it.eye[2]) + it.eye[1]).sub(it.pos); }
  floor(it) { return it ? (it.eye ? this.fit(it) : it.minD ? it.r * it.minD : it.photo ? this.fit(it) * .34 : it.whole ? this.level.min : it.r * 1.35) : this.level.min; }
  aim(it, out) { out.copy(it.pos); if (it.aim) out.add(it.aim); return out; }
  // While zooming away from an object the view slides back to the centre of the place.
  free(ld, out) { const C = this.level.center; if (!this.pivot || this.pivot.whole) return out.copy(C); if (this.pivot.eye) return this.aim(this.pivot, out); this.aim(this.pivot, out); const a = Math.log(this.fit(this.pivot) * 2.6), b = Math.log(this.home() * .9); return out.lerp(C, b > a ? smooth(a, b, ld) : +(ld >= b)); }
  go({ ld, th = this.th, ph = this.ph, T = 1.8, pivot = this.pivot, exact = false }) {
    const turn = ((th - this.th) % TAU + TAU + Math.PI) % TAU - Math.PI, from = this.pivot; this.pivot = pivot; this.goal = null; this.vth = this.vph = 0;
    const dest = new THREE.Vector3(); if (exact && pivot) this.aim(pivot, dest); else this.free(ld, dest);
    const sky = (from && from.eye) || (pivot && pivot.eye); const gap = dest.distanceTo(this.tgt), bump = Math.max(0, Math.log(gap * .9 / Math.exp(Math.max(this.ld, ld))));
    this.fly = { p: 0, T: calm ? .5 : T, ld0: this.ld, ld1: ld, th0: this.th, th1: this.th + turn, ph0: this.ph, ph1: ph, from: this.tgt.clone(), bump, exact, closer: ld < this.ld - .3 };
    // To and from the sky the camera walks on the ground and turns its head.
    if (sky) { const cam1 = this.orbit(th, ph, Math.exp(ld)).add(dest); this.fly.walk = [this.camera.position.clone(), cam1, this.tgt.clone().sub(this.camera.position).normalize(), dest.clone().sub(cam1).normalize()]; }
  }
  orbit(th, ph, d) { const q = Math.sin(ph); return new THREE.Vector3(Math.sin(th) * q, Math.cos(ph), Math.cos(th) * q).multiplyScalar(d); }
  step(dt) {
    const f = this.fly;
    if (f) {
      f.p = Math.min(1, f.p + dt / f.T); const e = f.p ** 3 * (f.p * (f.p * 6 - 15) + 10), m = f.bump > .1 ? smooth(.1, .85, f.p) : f.closer ? smooth(0, .62, f.p) : smooth(.1, 1, f.p);
      this.ld = mix(f.ld0, f.ld1, e) + f.bump * Math.sin(Math.PI * e); this.th = mix(f.th0, f.th1, e); this.ph = mix(f.ph0, f.ph1, e);
      if (f.exact && this.pivot) this.aim(this.pivot, this.end); else this.free(f.ld1, this.end); this.tgt.lerpVectors(f.from, this.end, m); if (f.p >= 1) this.fly = null;
    } else {
      if (this.goal !== null) { this.ld += (this.goal - this.ld) * (1 - Math.exp(-dt * 8)); if (Math.abs(this.goal - this.ld) < .002) this.goal = null; }
      this.th += this.vth * dt; this.ph += this.vph * dt; const k = Math.exp(-dt * 3.4); this.vth *= k; this.vph *= k;
      this.free(this.ld, this.end); this.tgt.lerp(this.end, 1 - Math.exp(-dt * 9));
      const near = this.pivot && S.focus === this.pivot && !this.pivot.whole; if (near) this.tgt.copy(this.free(this.ld, this.end));
    }
    const sky = this.pivot && this.pivot.eye; this.ph = clamp(this.ph, .16, sky || this.fly ? 2.75 : this.level.phMax || 2.75); if (sky && !this.fly && this.pivot.th0 !== undefined) { this.th = clamp(this.th, this.pivot.th0 - .05, this.pivot.th0 + .05); this.ph = clamp(this.ph, this.pivot.ph0 - .04, this.pivot.ph0 + .02); }
    const d = Math.exp(this.ld), c = this.camera, q = Math.sin(this.ph); c.position.set(Math.sin(this.th) * q, Math.cos(this.ph), Math.cos(this.th) * q).multiplyScalar(d).add(this.tgt); if (this.level.ground) c.position.y = Math.max(c.position.y, this.level.ground(c.position.x, c.position.z) + .45); if (f && f.walk) { const [a, b, u, v] = f.walk, e = smooth(0, 1, f.p); c.position.lerpVectors(a, b, e); c.lookAt(u.clone().lerp(v, e).add(c.position)); } else c.lookAt(this.tgt);
    this.lens(dt, Math.max(.008, d * .012), 4000);
  }
  // Shared by every camera: leaves room for the card and the zoom buttons.
  lens(dt, near, far) {
    const c = this.camera; c.near = near; c.far = far; c.aspect = aspect; c.pxPerUnit = H / 2 / HALF;
    const want = S.mode === 'start' ? (aspect < 1 ? -.2 : -.3) : S.focus && this.level === S.level ? (aspect < 1 ? .085 : .03) : (aspect < 1 ? .02 : 0); this.shift += (want - this.shift) * (1 - Math.exp(-dt * 3.2));
    const side = aspect < 1 && S.mode === 'explore' ? .045 : 0; this.side = (this.side || 0) + (side - (this.side || 0)) * (1 - Math.exp(-dt * 3.2)); c.setViewOffset(W, H, this.side * W, this.shift * H, W, H); c.updateMatrixWorld(); c.matrixWorldInverse.copy(c.matrixWorld).invert();
  }
}
// Looking down from the sky: the camera slides over the ground and leans forward as it gets lower.
class DiveRig extends Rig {
  constructor(level) { super(level); this.vx = this.vz = 0; this.rest = 0; this.reset(); }
  reset() { this.tgt.set(0, 0, 0); this.ld = Math.log(this.level.top); this.th = 0; this.ph = .02; this.fly = null; this.goal = null; this.pivot = null; this.vx = this.vz = 0; }
  home() { return this.level.top; }
  max() { return this.level.top * 1.12; }
  fit(it) { return it.view / (HALF * Math.min(1, aspect * 1.05)); }
  // As near as the sharpest photo under the camera allows.
  floor() { const L = this.level; let fine = 1e9; for (const p of L.photos) if (Math.max(Math.abs(p.x - this.tgt.x), Math.abs(p.z - this.tgt.z)) < p.h * .98) fine = Math.min(fine, p.h * 2 / p.px); return (L.low || Math.max(fine * H / 2 / 3.2, 1e-6)) / HALF; }
  lean(ld) { const P = this.level.dive, a = Math.log(this.fit(this.level.main)); const far = mix(.02, P.tilt, P.move === 'turn' ? 1 - smooth(a + .1, a + 2.3, ld) : 1 - smooth(a - 1.1, a + 2.1, ld)); return P.steep ? mix(P.steep, far, smooth(a - 1.9, a - .3, ld)) : far; }
  go({ ld, th = this.th, T = null, pivot = this.pivot }) {
    this.pivot = pivot; this.goal = null; this.vx = this.vz = this.vth = 0; const to = pivot ? pivot.pos.clone() : new THREE.Vector3(), gap = Math.hypot(to.x - this.tgt.x, to.z - this.tgt.z), bump = Math.max(0, Math.log(gap * .8 / Math.exp(Math.max(this.ld, ld)))), turn = ((th - this.th) % TAU + TAU + Math.PI) % TAU - Math.PI;
    this.fly = { p: 0, T: calm ? .5 : T || clamp(1.1 + (Math.abs(ld - this.ld) + bump) * .52, 1.4, 6.5), ld0: this.ld, ld1: ld, th0: this.th, th1: this.th + turn, from: this.tgt.clone(), to, bump, closer: ld < this.ld - .3 };
  }
  slide(dx, dy, dt) {
    if (this.fly && this.fly.p < .5) return; this.fly = null; this.rest = 0; const L = this.level, k = 2 * Math.exp(this.ld) * HALF / H, turn = L.dive.move === 'turn' && this.ld < Math.log(this.fit(L.main) * 2.4);
    if (turn) { const a = -dx / Math.min(W, H) * 3; this.th += a; this.vth = mix(this.vth, a / dt, .35); return; }
    const s = Math.sin(this.th), c = Math.cos(this.th), a = -dx * k, b = -dy * k / Math.max(.35, Math.cos(this.ph)), x = a * c + b * s, z = -a * s + b * c; this.tgt.x += x; this.tgt.z += z; this.vx = mix(this.vx, x / dt, .35); this.vz = mix(this.vz, z / dt, .35);
  }
  zoom(f, x, y) {
    if (this.fly) { if (this.fly.p < .35) return; this.fly = null; } this.rest = 0; const at = this.goal ?? this.ld;
    if (f < 1) { const k = 2 * Math.exp(this.ld) * HALF / H, s = Math.sin(this.th), c = Math.cos(this.th), a = (x - W / 2) * k, b = (y - H * .46) * k; if (at > Math.log(this.floor()) + .02) { this.tgt.x += (a * c + b * s) * (1 - f) * .8; this.tgt.z += (-a * s + b * c) * (1 - f) * .8; } }
    this.goal = at + Math.log(f); if (this.goal > Math.log(this.max())) return stepBack(true); this.goal = Math.max(this.goal, Math.log(this.floor()));
  }
  near() { const v = Math.exp(this.ld) * HALF, L = this.level; let best = null; for (const it of L.items) { if (it.gate || this.ld > Math.log(this.fit(it) * 1.7)) continue; if (Math.hypot(it.pos.x - this.tgt.x, it.pos.z - this.tgt.z) < it.view * (it.main ? 1.6 : .75) && (!best || it.view < best.view)) best = it; } return best; }
  step(dt) {
    const f = this.fly, L = this.level;
    if (f) { f.p = Math.min(1, f.p + dt / f.T); const e = f.p ** 3 * (f.p * (f.p * 6 - 15) + 10), m = f.bump > .1 ? smooth(.12, .82, f.p) : f.closer ? smooth(0, .55, f.p) : smooth(.1, 1, f.p); this.ld = mix(f.ld0, f.ld1, e) + f.bump * Math.sin(Math.PI * e); this.th = mix(f.th0, f.th1, e); this.tgt.lerpVectors(f.from, f.to, m); if (f.p >= 1) { this.fly = null; this.rest = 0; } }
    else {
      const k = Math.exp(-dt * 3.4); this.tgt.x += this.vx * dt; this.tgt.z += this.vz * dt; this.th += this.vth * dt; this.vx *= k; this.vz *= k; this.vth *= k; this.rest += dt;
      if (this.goal !== null) { const nearer = this.goal < this.ld - .01; this.ld += (this.goal - this.ld) * (1 - Math.exp(-dt * 8)); if (Math.abs(this.goal - this.ld) < .002) this.goal = null;
        // While coming down, the view is drawn gently to the closest interesting thing.
        if (nearer) { const v = Math.exp(this.ld) * HALF; let to = null, d0 = v * .9; for (const it of L.items) { const d = Math.hypot(it.pos.x - this.tgt.x, it.pos.z - this.tgt.z); if (it.view < v * 1.2 && d < d0) { d0 = d; to = it; } } if (to) { const q = 1 - Math.exp(-dt * 1.6); this.tgt.x += (to.pos.x - this.tgt.x) * q; this.tgt.z += (to.pos.z - this.tgt.z) * q; } } }
      // Mountains and the town turn slowly by themselves when nobody touches them.
      if (!calm && this.rest > 3 && (L.dive.move === 'turn' || L.low) && this.ld < Math.log(this.fit(L.main) * 1.3)) this.th += dt * .045 * smooth(3, 6, this.rest);
      const v = Math.exp(this.ld) * HALF; let room = 0; for (const p of L.photos) if (!p.x && !p.z && p.h > v * 1.05 && (!room || p.h < room)) room = p.h; const far = Math.max(room * 3 - v, v, L.reach), r = Math.hypot(this.tgt.x, this.tgt.z), edge = Math.min(far, L.photos[0].h * .4 * smooth(Math.log(L.top * 1.05), Math.log(L.top * .3), this.ld)); if (r > edge) { const q = Math.max(0, edge) / r; this.tgt.x *= q; this.tgt.z *= q; }
    }
    this.ph = this.lean(this.ld); const d = Math.exp(this.ld), c = this.camera, aim = S.focus && S.focus.aim && this.pivot === S.focus ? S.focus.aim : null; this.lift = (this.lift || 0) + ((L.ground(this.tgt.x, this.tgt.z) + (aim ? aim.y : 0)) - (this.lift || 0)) * (f ? 1 : 1 - Math.exp(-dt * 6)); this.tgt.y = this.lift;
    c.position.copy(this.orbit(this.th, this.ph, d)).add(this.tgt); c.position.y = Math.max(c.position.y, L.ground(c.position.x, c.position.z) + d * .06); c.lookAt(this.tgt); this.lens(dt, d * .03, d * 90);
  }
}
// Towards the very small the camera stays still and the world grows around it.
class MicroRig extends Rig {
  home() { return .16; } max() { return .3; } floor() { return 6e-16; } fit(it) { return it.size * (aspect < 1 ? 1.5 : 1); } reach() { return 3.1; }
  go({ ld, th = this.th, ph = this.ph, T = null, pivot = this.pivot }) { this.pivot = pivot; this.goal = null; this.vth = this.vph = 0; this.fly = { p: 0, T: calm ? .5 : T || clamp(1.5 + Math.abs(ld - this.ld) * .3, 1.6, 6), ld0: this.ld, ld1: ld, th0: this.th, th1: th, ph0: this.ph, ph1: ph }; }
  near() { let best = null, d0 = .8; for (const it of this.level.items) { const d = Math.abs(this.ld - Math.log(this.fit(it))); if (d < d0) { d0 = d; best = it; } } return best; }
  step(dt) {
    const f = this.fly; if (f) { f.p = Math.min(1, f.p + dt / f.T); const e = f.p * f.p * (3 - 2 * f.p); this.ld = mix(f.ld0, f.ld1, e); this.th = mix(f.th0, f.th1, e); this.ph = mix(f.ph0, f.ph1, e); if (f.p >= 1) this.fly = null; }
    else { if (this.goal !== null) { this.ld += (this.goal - this.ld) * (1 - Math.exp(-dt * 8)); if (Math.abs(this.goal - this.ld) < .002) this.goal = null; } this.th += this.vth * dt; this.ph += this.vph * dt; const k = Math.exp(-dt * 3.4); this.vth *= k; this.vph *= k; }
    this.ph = clamp(this.ph, .3, 2.6); const c = this.camera; c.position.copy(this.orbit(this.th, this.ph, 3.1)); c.lookAt(0, 0, 0); this.lens(dt, .02, 60);
  }
}
function getLevel(id) { if (!levels[id]) { const L = levels[id] = BUILDERS[id](); L.rig = L.dive ? new DiveRig(L) : L.micro ? new MicroRig(L) : new Rig(L); L.tags = null; shadowsDirty = true; } return levels[id]; }
const rig = () => S.level.rig;

// ---------- going to an object ----------
function sunTurn(it) { const a = Math.atan2(-it.pos.x, -it.pos.z), s = it.side || .86, near = x => Math.abs(((x - rig().th) % TAU + TAU + Math.PI) % TAU - Math.PI); return near(a + s) < near(a - s) ? a + s : a - s; }
function visit(id) {
  if (S.travel) return; const o = OBJECTS[id], it = S.level.byId[id];
  if (it && it.gate) return enter(it.gate); if (!it) { if (o) enter(o.level, { then: id }); return; }
  globe(null); Sound.whoosh(true, 1.4); const R = rig(), turn = it.sunSide ? sunTurn(it) : it.focusTheta ?? R.th; if (it.body.face) it.body.face(turn);
  let th = turn, ph = it.focusPhi ?? clamp(R.ph, 1.05, S.level.phMax || 1.7); if (it.eye) { const e = R.eyeOf(it); th = Math.atan2(e.x, e.z); ph = Math.acos(e.y / e.length()); }
  R.go({ ld: Math.log(R.fit(it)), th, ph, T: it.eye ? 2.4 : 1.9, pivot: it, exact: !it.whole }); it.th0 = R.fly.th1; it.ph0 = ph;
  arrive(it);
}
function arrive(it) {
  if (it.th0 === undefined || !rig().fly) { it.th0 = rig().th; it.ph0 = rig().ph; }
  S.focus = S.sel = it; if (it.body.sharpen) it.body.sharpen(); if (!it.gate) { showCard(it.id); announce(it.id); if (OBJECTS[it.id].site) setTimeout(prepare, 2600, OBJECTS[it.id].site); }
}
// Builds a landing place ahead of time, while the child looks at the Moon or Mars.
function prepare(id) { if (levels[id]) return; if (S.travel || rig().fly) return void setTimeout(prepare, 600, id); const L = getLevel(id); L.update(S.time, .016, L.rig.camera); try { renderer.compile(L.scene, L.rig.camera); } catch (e) { /* compiled on first draw instead */ } }
function leave() { if (S.focus && S.focus.body.hold) S.focus.body.hold(false); S.focus = null; $('card').hidden = true; document.body.classList.remove('three'); }
function announce(id) {
  const small = OBJECTS[id].minor, fresh = !small && !found.has(id), say = [`${id}_name`], m = S.mission;
  if (fresh) { found.add(id); save(); refreshCount(); }
  if (m && !m.done) {
    if (m.ok.includes(id)) return win(id);
    if (!small) say.push('keep_looking');
  } else if (!fresh && pinsOf(id) && !S.askedDown) { S.askedDown = true; say.push('zoom_more'); }
  else if (OBJECTS[id].site && !fresh && !S.level.dive) say.push('land');
  else if (fresh) { Sound.sparkle(); toast('Nuevo en tu álbum'); if (found.size === ORDER.length) say.push('complete'); else if (OBJECTS[id].site) say.push('land'); else if (pinsOf(id)) say.push('zoom_more'); else if (S.level.dive || S.level.micro) say.push(`${id}_fact`); else if (found.size <= 3) say.push('discovery'); }
  if (say.includes(`${id}_fact`)) S.told = id; Sound.say(...say);
}
function showCard(id) { const o = OBJECTS[id]; $('name').textContent = o.name; $('kind').textContent = o.kind; $('fact').textContent = o.fact; $('fact').hidden = true; $('sayFact').hidden = !o.fact; $('land').hidden = !o.site; $('dive').hidden = !pinsOf(id); { const three = !!o.site || !!pinsOf(id); $('card').classList.toggle('three', three); document.body.classList.toggle('three', three); } $('card').hidden = false; }
function pinsOf(id) { const it = S.level && S.level.byId[id]; return it && it.pins; }
function tellFact() { if (!S.focus || !OBJECTS[S.focus.id]) return; if (!OBJECTS[S.focus.id].fact) return Sound.say(`${S.focus.id}_name`); $('fact').hidden = false; Sound.say(`${S.focus.id}_fact`); }

// ---------- moving between places ----------
function enter(id, { then = null, quiet = false } = {}) {
  if (S.travel || id === S.level.id) { if (then) visit(then); return; }
  globe(null); const kind = infoOf(id); if (kind.dive && S.level.id === 'solar') return descend(id, then || id); if (S.level.dive && id === 'solar') return ascend(then); if (kind.dive && !then && S.level.id !== 'micro') then = id;
  const from = S.level, to = getLevel(id), up = to.index > from.index, near = from.index < 0 || to.index < 0 ? !!(up ? to.byId['gate_' + from.id] : from.byId['gate_' + to.id]) : Math.abs(to.index - from.index) === 1, A = from.rig, B = to.rig;
  leave(); S.sel = null; Sound.whoosh(!up, 2);
  if (up) {
    A.go({ ld: A.ld + Math.log(5), T: 2, pivot: A.pivot }); const door = near ? to.byId['gate_' + from.id] || to.byId[to.exitAt] : null;
    B.pivot = door; B.th = to.theta - .45; B.ph = A.ph; B.ld = Math.log(door ? Math.max(B.fit(door) * .5, door.hostItem ? 1.1 : 0) : B.home() * .12); B.free(B.ld, B.tgt);
  } else {
    const door = near ? from.byId['gate_' + to.id] || from.byId[from.exitAt] : A.pivot; if (door) A.go({ ld: Math.log(Math.max(A.fit(door) * .3, door.hostItem ? .16 : .4)), T: 2, pivot: door, exact: true }); else A.go({ ld: A.ld - 1.6, T: 2 });
    B.pivot = null; B.th = to.theta - .45; B.ph = A.ph; B.ld = Math.log(B.home() * 4.5); B.tgt.copy(to.center); if (to.surface) { B.ld = Math.log(B.home() * 2.6); B.ph = .5; for (const it of to.items) if (it.body.sharpen) it.body.sharpen(); }
  }
  if (to.dive) { to.wake(); B.reset(); const g = from.id === 'micro' && to.byId.gate_micro; if (g) { B.tgt.copy(g.pos); B.ld = Math.log(B.fit(g) * .5); B.go({ ld: Math.log(B.fit(g) * 3.4), pivot: g, T: 2.3 }); } else if (from.dive) A.go({ ld: Math.log(A.home()), pivot: null, T: 1.9 }); }
  else if (to.micro) { B.fly = null; B.pivot = null; B.th = to.theta - .6; B.ph = .7; B.ld = Math.log(.5); B.go({ ld: Math.log(B.home()), th: to.theta, ph: to.phi, T: 2.3, pivot: null }); if (from.dive) { const g = from.byId.gate_micro; if (g) A.go({ ld: Math.log(A.fit(g) * .3), pivot: g, T: 1.9 }); } }
  else { B.fly = null; B.go({ ld: Math.log(B.home()), ph: to.phi, th: to.theta, T: 2.3, pivot: B.pivot }); } B.shift = 0;
  S.travel = { from, to, up, p: 0, T: calm ? .6 : 2, then, quiet }; setPlace(to); hideTags(from);
  if (from.dive && to.dive) Object.assign(S.travel, { T: calm ? .6 : 2.6, blend: [.55, .92] });
  if (!then && !quiet && id !== 'milky' && to.info.line) { const m = S.mission; if (!m || m.done) Sound.say(to.info.line); }
}
// ---------- from a planet down to its ground, and back ----------
// How the north of a point on a globe is turned on the screen, for a camera right above it.
function rollOf(n, north) { const y = new THREE.Vector3(0, 1, 0), right = y.clone().cross(n).normalize(), up = n.clone().cross(right), t = north.clone().addScaledVector(n, -north.dot(n)); return Math.atan2(t.dot(right), t.dot(up)); }
function above(g, R, now = false) { const h = g.hostItem, sun = Math.atan2(-h.pos.x, -h.pos.z), off = Math.abs(((R.th - sun) % TAU + TAU + Math.PI) % TAU - Math.PI), th = off < 1.05 && !now ? R.th : sun + (h.side || .86) * (((R.th - sun) % TAU + TAU) % TAU < Math.PI ? 1 : -1) * .8, { at, north } = h.body.aim(g.lat, g.lon, th, now); return { th: Math.atan2(at.x, at.z), ph: Math.acos(clamp(at.y, -1, 1)), roll: rollOf(at, north) }; }
function descend(id, then) {
  const from = S.level, A = from.rig, to = getLevel(id), B = to.rig, g = from.byId['gate_' + id], h = g.hostItem, close = S.focus === h; leave(); S.sel = null; from.pin = null; to.wake(); if (h.body.sharpen) h.body.sharpen(); Sound.whoosh(true, 3);
  const T = calm ? .8 : close ? 3.4 : 4.6, a = above(g, A); A.go({ ld: Math.log(h.core * 1.42), th: a.th, ph: a.ph, T: T * .62, pivot: h, exact: true }); B.reset(); B.th = a.roll; B.shift = A.shift;
  S.travel = { from, to, up: false, p: 0, T, then, quiet: false, blend: [.64, .93], dive: 1, host: h }; setPlace(to); hideTags(from);
}
function ascend(then) {
  const from = S.level, A = from.rig, to = getLevel('solar'), B = to.rig, g = to.byId['gate_' + from.id], h = g.hostItem; for (const it of to.items) if (it.place) it.place(S.time); leave(); S.sel = null; Sound.whoosh(false, 2.4);
  const a = above(g, B, true); B.fly = null; B.goal = null; B.pivot = h; B.th = a.th; B.ph = a.ph; B.tgt.copy(h.pos); B.ld = Math.log(h.core * 1.42); const far = Math.abs(Math.log(from.top) - A.ld), T = calm ? .8 : clamp(1.8 + far * .16, 2, 3.6); A.go({ ld: Math.log(from.top), th: a.roll, pivot: null, T: T * .8 }); B.shift = A.shift;
  S.travel = { from, to, up: true, p: 0, T, then, quiet: true, blend: [.6, .92], dive: -1, host: h, pin: g }; setPlace(to); hideTags(from);
}
// The globe of a planet, with a pin for each place: arrows choose one, OK goes down.
function globe(h, first = null) {
  const L = getLevel('solar'); if (!h) { if (S.globe) { S.globe.body.hold(false); S.globe = null; L.pin = null; } return; }
  S.globe = h; const R = rig(), P = h.pins; pin(first || P.find(g => g.hint) || P[0], true); Sound.whoosh(true, .9);
}
function pin(g, ask = false) { const h = g.hostItem, R = rig(), a = above(g, R); S.sel = g; S.level.pin = g; h.th0 = a.th; R.go({ ld: Math.log(h.core * 2.75 * (aspect < 1 ? 1.35 : 1)), th: a.th, ph: a.ph, T: 1.15, pivot: h, exact: true }); Sound.say(...(ask ? ['where_to'] : []), `${g.gate}_name`); }
function endTravel() { const { from, to, then, dive, host, pin: g } = S.travel; S.travel = null; S.level = to; for (const L of Object.values(levels)) if (L.sleep && L !== to && L.id !== to.info.parent) L.sleep(); if (dive < 0) { S.focus = host; host.th0 = to.rig.th; showCard(host.id); if (!then) { if (document.body.classList.contains('keys')) { S.globe = host; S.sel = g; to.pin = g; } else S.sel = host; to.rig.go({ ld: Math.log(host.core * 2.75 * (aspect < 1 ? 1.35 : 1)), T: 1.4, pivot: host, exact: true }); return; } } if (from.info.host && from.info.parent === to.id) S.sel = to.byId[from.info.host]; to.rig.pivot = to.rig.pivot && to.rig.pivot.gate ? null : to.rig.pivot; if (then) visit(then); else if (to.id === 'milky') { to.rig.pivot = to.byId.milkyway; arrive(to.byId.milkyway); } }
function setPlace(L) { $('place').textContent = L.info.name; [...$('dots').children].forEach((b, i) => b.classList.toggle('on', i === L.index)); }
const upOf = L => L.info.parent || (LADDER[L.index + 1] || {}).id;
function levelUp() { const n = upOf(S.level); if (n) enter(n, { quiet: !!S.level.dive || !!S.level.micro }); }

function zoomBy(f, x = W / 2, y = H / 2) {
  if (S.travel || S.mode !== 'explore') return; const R = rig(); if (R.zoom) return R.zoom(f, x, y); if (R.fly && R.fly.walk) return; if (S.focus && S.focus.eye) return f > 1 ? zoomOutStep() : undefined; if (R.fly) R.fly = null;
  if (f < 1 && !S.focus && !(R.pivot && R.ld < Math.log(R.home() * .8))) R.pivot = labelAt(x, y) || nearest(x, y, true) || R.pivot;
  if (f < 1 && S.focus && S.focus.whole) { const n = nearest(x, y, true); if (n) { leave(); R.pivot = n; } }
  R.goal = (R.goal ?? R.ld) + Math.log(f); const h = S.focus && S.focus.pins ? S.focus : null;
  // Zooming into a planet that has places does not stop at the clouds: it goes on down to the closest one.
  if (f < 1 && h && R.goal < Math.log(h.core * 1.62)) { const g = closestPin(h, x, y); if (g) return enter(g.gate); }
  if (f > 1 && R.goal > Math.log(R.max()) + .05) { if (upOf(S.level)) return levelUp(); R.goal = Math.log(R.max()); }
  if (f < 1 && R.pivot && R.pivot.gate && R.goal < Math.log(R.fit(R.pivot) * 1.6)) return enter(R.pivot.gate);
  R.goal = Math.max(R.goal, Math.log(R.floor(R.pivot)));
}
function closestPin(h, x, y) { let best = null, d0 = 1e9; for (const g of h.pins) { const s = onScreen(g, rig().camera), d = Math.hypot(s.x - x, s.y - y) + (g.facing ? 0 : 1e5); if (d < d0) { d0 = d; best = g; } } return best; }
// One step back: first to the whole object, then to the map.
function stepBack(out = false) {
  if (S.travel) return; const R = rig(), it = S.focus;
  if (S.globe) { const h = S.globe; globe(null); S.sel = h; Sound.whoosh(false, .9); R.go({ ld: Math.log(R.fit(h)), ph: h.focusPhi, T: 1.1, pivot: h, exact: true }); return; }
  if (S.level.dive) { const m = S.level.main; if (!out && ((it && !it.main) || (!it && R.ld < Math.log(R.fit(m) * .8)))) return visit(m.id); return levelUp(); }
  if (S.level.micro) { const list = S.level.items, i = list.indexOf(it); return i > 0 && !out ? visit(list[i - 1].id) : levelUp(); }
  if (it && !it.whole && !it.eye && R.ld < Math.log(R.fit(it)) - .2) { Sound.whoosh(false, .7); R.fly = null; R.goal = Math.log(R.fit(it)); return; }
  zoomOutStep();
}
// One step nearer, for the OK button of the remote. The first one also tells the story.
function stepIn() {
  if (S.travel) return; const R = rig(), it = S.focus, L = S.level; if (S.globe) return enter(S.sel.gate); if (it && it.pins) return globe(it);
  if (L.micro) { const i = L.items.indexOf(it); if (it && S.told !== it.id && i > 0) { S.told = it.id; return tellFact(); } return i < L.items.length - 1 ? visit(L.items[i + 1].id) : tellFact(); }
  if (S.sel && S.sel.gate && S.sel !== it) return enter(S.sel.gate); if (!it) return zoomInStep();
  const low = Math.log(R.floor(it)), at = R.goal ?? R.ld, more = !it.whole && !it.eye && at - low > .18; if (S.told !== it.id) { S.told = it.id; tellFact(); } else if (!more) {
    // At the very bottom, OK goes on: into the leaf, onto the surface, or to the next find.
    const site = OBJECTS[it.id].site || (L.dive && OBJECTS[L.id].site), door = L.dive && L.items.find(g => g.gate && Math.hypot(g.pos.x - it.pos.x, g.pos.z - it.pos.z) < it.view); if (door) return enter(door.gate); if (site) return enter(site); return L.dive && L.items.length > 1 ? pickNext(1) : tellFact();
  }
  if (more) { Sound.whoosh(true, .7); R.fly = null; R.goal = Math.max(at - .6, low); }
}
function zoomOutStep() {
  if (S.travel) return; if (S.globe || S.level.dive || S.level.micro) return stepBack(); const R = rig();
  if (S.focus && !S.focus.whole) { Sound.whoosh(false, 1.2); const it = S.focus; leave(); S.sel = it; R.go({ ld: Math.log(R.home()), ph: S.level.phi, th: it.eye ? S.level.theta : R.th, T: 1.7, pivot: it.eye ? null : it }); if (S.level.id === 'milky') setTimeout(() => { if (S.level.id === 'milky' && !S.focus && !S.travel) { S.focus = S.level.byId.milkyway; showCard('milkyway'); } }, 1700); }
  else if (R.ld > Math.log(R.home() * .75)) levelUp(); else R.go({ ld: Math.log(R.home()), ph: S.level.phi, T: 1.2 });
}
function zoomInStep() {
  if (S.travel) return; const R = rig();
  if (S.focus && S.focus.pins && R.ld < Math.log(S.focus.core * 3.2)) { const g = S.globe ? S.sel : closestPin(S.focus, W / 2, H / 2); if (g) return enter(g.gate); }
  if (S.focus && !S.focus.whole && !S.level.dive && !S.level.micro) { R.fly = null; R.goal = Math.max((R.goal ?? R.ld) - .45, Math.log(R.floor(S.focus))); return; }
  if (S.level.dive || S.level.micro) { zoomBy(.55); return; }
  const it = S.sel && !S.sel.whole ? S.sel : nearest(W / 2, H / 2, true); if (it) visit(it.id);
}

// ---------- picking ----------
const V = new THREE.Vector3();
function onScreen(it, cam) { V.copy(it.pos); if (it.aim) V.add(it.aim); const d = V.distanceTo(cam.position); V.project(cam); return { x: (V.x + 1) / 2 * W, y: (1 - V.y) / 2 * H, ok: V.z < 1 && V.z > -1, d, r: it.r * (it.boost || 1) * cam.pxPerUnit / d }; }
const live = it => it.main && S.focus && S.focus !== it ? false : it.size ? it.size < Math.exp(rig().ld) * .55 && it === S.level.items.find(q => q.size < Math.exp(rig().ld) * .55) : it.hidden ? false : !it.hostItem || (it.facing && rig().camera.position.distanceTo(it.hostItem.pos) < it.hostItem.core * (S.globe ? 16 : 9) && it.hostItem.boost < 1.6);
function nearest(x, y, any = false) {
  let best = null, score = 1e9; for (const it of S.level.items) { if (it.whole || !live(it) || (any && it.eye)) continue; const s = onScreen(it, rig().camera); if (it.nearTo && s.d > it.nearTo * 1.5) continue; if (!s.ok) continue; const dist = Math.hypot(s.x - x, s.y - y), reach = Math.max(s.r, 26) + 10; if (!any && dist > reach) continue; const v = any ? dist - s.r * .5 : dist / reach + s.r * .0015; if (v < score) { score = v; best = it; } }
  return best;
}
// Labels let every finger through to the canvas, so a pinch or drag can start on top of one; taps on them are matched here.
function labelAt(x, y) { return S.level.items.find(it => it.tagOn && it.box && x >= it.box[0] - 5 && x <= it.box[0] + it.box[2] + 5 && y >= it.box[1] - 5 && y <= it.box[1] + it.box[3] + 5); }
function tap(x, y) { if (S.mode !== 'explore' || S.travel) return; const it = labelAt(x, y) || (S.level.micro ? S.focus : nearest(x, y)); if (it) { if (it === S.focus) tellFact(); else visit(it.id); } else if (S.focus && S.focus.whole) tellFact(); }

// ---------- labels ----------
function makeTags(L) { L.tags = L.items.filter(it => !it.whole).map(it => { const b = document.createElement('button'); b.className = 'tag' + (it.gate ? ' gate' : ''); b.textContent = it.label; b.tabIndex = -1; b.addEventListener('click', () => { S.touched = S.time; if (S.focus === it) tellFact(); else visit(it.id); b.blur(); }); $('tags').append(b); it.tag = b; it.tagW = 0; it.tagOn = true; return b; }); }
function hideTags(L) { if (L.tags) for (const it of L.items) if (it.tag && it.tagOn) { it.tag.style.display = 'none'; it.tagOn = false; } }
let footAt = -1, footY = 0, barBox = null;
function footTop() { if (S.time - footAt > .4 || S.time < footAt) { footAt = S.time; footY = (S.focus ? $('card') : $('bar')).getBoundingClientRect().top || H - 80; const b = $('bar').getBoundingClientRect(); barBox = b.width ? [b.left, b.top - 14, b.width, b.height + 14] : null; } return aspect > 1 && !S.focus ? H - 60 : footY; }
function placeTags() {
  const L = S.level; if (!L.tags) makeTags(L); if (S.travel || S.mode !== 'explore') return hideTags(L);
  const R = L.rig, cam = R.camera, d0 = R.reach ? R.reach() : Math.exp(R.ld), inside = L.dive || L.micro, boxes = [], floorY = footTop(), busy = S.focus && !S.focus.whole, clear = Math.min(W, H) * .3, own = busy && !inside ? Math.min(clear, onScreen(S.focus, cam).r + 6) : 0;
  if (barBox && aspect > 1) boxes.push(barBox); const rows = L.items.filter(it => it.tag).map(it => [it, onScreen(it, cam)]);
  rows.sort((a, b) => ((b[0] === S.sel) - (a[0] === S.sel)) || ((b[0].hint ? 1 : 0) - (a[0].hint ? 1 : 0)) || ((b[0].gate ? 1 : 0) - (a[0].gate ? 1 : 0)) || ((b[0].tagW && b[0].tagOn ? 1 : 0) - (a[0].tagW && a[0].tagOn ? 1 : 0)) || a[1].d - b[1].d);
  for (const [it, s] of rows) {
    let show = s.ok && live(it) && !(it.nearTo && s.d > it.nearTo && it !== S.sel && !it.hint) && it !== S.focus && s.x > 8 && s.x < W - 8 && s.y > 50 && s.y < floorY - 30;
    if (busy && !it.hostItem && (it.faint || (it.dim ?? 1) < .5 || s.d > d0 * 9 || Math.hypot(s.x - W / 2, s.y - H * .42) < (it.nearTo || inside ? own : clear))) show = false;
    if (show) {
      if (!it.tagW) { it.tag.style.display = ''; it.tagOn = true; it.tagW = it.tag.offsetWidth; it.tagH = it.tag.offsetHeight; }
      const w = it.tagW, h = it.tagH; let x = clamp(s.x - w / 2, 6, W - w - 6), y = s.y + Math.min(s.r, H * .3) + 7; if (y + h > floorY) y = s.y - Math.min(s.r, H * .3) - h - 7;
      const hit = (X, Y) => boxes.some(b => X < b[0] + b[2] && X + w > b[0] && Y < b[1] + b[3] && Y + h > b[1]); if (hit(x, y)) { const y0 = y; y = s.y - s.r - h - 7; if (hit(x, y)) { show = false; if (it.hostItem) for (const X of [s.x + 12, s.x - w - 12]) for (const Y of [s.y - h * .5, s.y - h - 2, y0]) if (!show && X > 6 && X + w < W - 78 && !hit(X, Y)) { x = X; y = Y; show = true; } } }
      if (x + w > W - 78 && Math.abs(y + h / 2 - H * .46) < 190) x = W - 78 - w; if (Math.abs(x + w / 2 - s.x) > w / 2 + 14) show = false; if (show) { boxes.push(it.box = [x, y, w, h]); it.tag.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; }
    }
    if (show !== it.tagOn) { it.tag.style.display = show ? '' : 'none'; it.tagOn = show; }
    it.tag.classList.toggle('sel', it === S.sel && document.body.classList.contains('keys')); it.tag.classList.toggle('pulse', !!it.hint || (!!it.gate && S.level.dive)); it.tag.classList.toggle('pin', !!it.hostItem); it.tag.classList.toggle('seen', found.has(it.gate || it.id));
  }
}

// ---------- missions ----------
// Three kinds: riddles, expeditions with several stops, and the "which is bigger" quiz.
let bag = [];
function setMission(m) { clearHints(); S.mission = { done: false, at: S.time, hinted: false, helps: 0, ...m }; $('missionText').textContent = m.text; $('score').textContent = score; $('mission').hidden = false; document.body.classList.add('onmission'); $('toast').hidden = true; Sound.say(...(m.intro || []), ...m.lines); }
function nextRiddle() {
  if (!bag.length) { let left = RIDDLES.filter(r => !solved.has(r.line)); if (!left.length) { solved.clear(); left = RIDDLES; } bag = left.slice().sort(() => Math.random() - .5); }
  const here = bag.findIndex(r => r.ok.some(id => OBJECTS[id].level === S.level.id)), r = bag.splice(!S.mission && here >= 0 ? here : 0, 1)[0];
  if (S.focus && r.ok.includes(S.focus.id) && bag.length) return nextRiddle();
  setMission({ lines: [r.line], text: LINES[r.line], ok: r.ok, key: r.line });
}
function startTrip(id) { const t = TRIPS.find(x => x.id === id); tripStop(t, 0, [`trip_${id}`]); }
function tripStop(t, i, intro) {
  const id = t.stops[i]; setMission({ trip: t, i, intro, lines: ['next_stop', `${id}_name`], ok: [id], text: `${i + 1} de ${t.stops.length}: ${OBJECTS[id].name}` });
  if (S.focus && S.focus.id === id) { const m = S.mission; setTimeout(() => { if (S.mission === m && !m.done && S.focus && S.focus.id === id) win(id); }, 5200); }
}
function win(id) {
  const m = S.mission; m.done = true; score++; if (m.key) solved.add(m.key); save(); $('score').textContent = score; clearHints();
  setTimeout(() => { burst(); Sound.found(); }, 900); Sound.say(`${id}_name`, `good${1 + score % 3}`);
  const last = m.trip && m.i === m.trip.stops.length - 1, began = S.time;
  // Wait for the voice: the child may be listening to the fact of what was just found.
  const go = () => { if (S.mission !== m) return; if (S.time - began < 5 || Sound.busy || S.travel || S.mode !== 'explore') return void setTimeout(go, 500); if (last) finishTrip(m.trip); else if (m.trip) tripStop(m.trip, m.i + 1); else nextRiddle(); }; setTimeout(go, 1500);
}
function finishTrip(t) { endMission(); badges.add(t.id); save(); burst(); Sound.found(); setTimeout(burst, 900); toast(`Insignia: ${t.name}`); Sound.say('badge', ...(badges.size === TRIPS.length ? ['all_badges'] : [])); }
function endMission() { S.mission = null; $('mission').hidden = true; document.body.classList.remove('onmission'); clearHints(); }
function clearHints() { for (const L of Object.values(levels)) for (const it of L.items) it.hint = false; for (const b of $('dots').children) b.classList.remove('pulse'); $('zoomOut').classList.remove('pulse'); $('land').classList.remove('pulse'); }
// First press shows where to look; the second one takes the child there.
function hint(speak = true) {
  const m = S.mission; if (!m || m.done || S.travel) return; clearHints(); const here = m.ok.find(id => OBJECTS[id].level === S.level.id);
  if (speak && ++m.helps > 1) return visit(here || m.ok[0]);
  if (here) { const it = S.level.byId[here]; it.hint = true; if (S.focus && !S.focus.whole) zoomOutStep(); S.sel = it; return; }
  const chain = [], top = infoOf(OBJECTS[m.ok[0]].level); for (let l = top; l; l = infoOf(l.parent)) chain.push(l); const goal = chain[chain.length - 1], at = chain.findIndex(l => l.id === S.level.id);
  if (at > 0) { const next = chain[at - 1], door = S.level.byId['gate_' + next.id], host = S.level.byId[next.host];
    if (door && !door.hidden) { door.hint = true; S.sel = door; if (door.hostItem && S.focus !== door.hostItem) { if (S.focus) zoomOutStep(); door.hostItem.hint = true; S.sel = door.hostItem; } if (speak) Sound.say('go_in'); return; } if (S.focus === host) $('land').classList.add('pulse'); else { host.hint = true; if (S.focus) zoomOutStep(); S.sel = host; } if (speak) Sound.say('go_in'); return; }
  const to = LADDER.findIndex(l => l.id === goal.id), up = to > S.level.index; $('dots').children[to].classList.add('pulse'); if (up) $('zoomOut').classList.add('pulse'); if (speak) Sound.say(up ? 'go_out' : 'go_in');
}

// ---------- mission menu ----------
const thumb = id => { const n = ORDER.indexOf(id); return `style="background-position:${(n % 8) / 7 * 100}% ${(n / 8 | 0) / (Math.ceil(ORDER.length / 8) - 1) * 100}%"`; };
function openHub() {
  $('trips').innerHTML = TRIPS.map(t => `<button class="trip${badges.has(t.id) ? ' won' : ''}" data-id="${t.id}"><i ${thumb(t.stops[t.stops.length > 5 ? 2 : 0])}></i><span>${t.name}<small>${badges.has(t.id) ? 'Insignia ganada' : `${t.stops.length} paradas`}</small></span>${icon('star')}</button>`).join('');
  $('hubScore').textContent = score; openSheet('hub', $('playRiddles')); Sound.say('missions_hello');
}
$('trips').addEventListener('click', e => { const b = e.target.closest('.trip'); if (b) { closeSheets(); startTrip(b.dataset.id); } });

// ---------- which is bigger? ----------
const Quiz = { pair: null, streak: 0, open: false, lock: false };
function openQuiz() { endMission(); Quiz.streak = 0; Quiz.open = true; openSheet('quiz'); nextQuiz(); }
function nextQuiz() {
  const pool = ORDER.filter(id => OBJECTS[id].km); let a, b; do { a = pool[Math.random() * pool.length | 0]; b = pool[Math.random() * pool.length | 0]; } while (a === b || Math.max(OBJECTS[a].km, OBJECTS[b].km) / Math.min(OBJECTS[a].km, OBJECTS[b].km) < 1.4 || (Quiz.pair && Quiz.pair.includes(a) && Quiz.pair.includes(b)));
  Quiz.pair = [a, b]; Quiz.lock = false; $('streak').textContent = Quiz.streak;
  $('quizBody').innerHTML = [a, b].map(id => `<button class="pick" data-id="${id}"><i ${thumb(id)}></i>${OBJECTS[id].name}</button>`).join(''); Sound.say('quiz_ask', `${a}_name`, `${b}_name`); focusFirst($('quizBody'));
}
$('quizBody').addEventListener('click', e => {
  const b = e.target.closest('.pick'); if (!b || Quiz.lock) return; Quiz.lock = true; const [x, y] = Quiz.pair, big = OBJECTS[x].km > OBJECTS[y].km ? x : y, ok = b.dataset.id === big;
  for (const c of $('quizBody').children) c.classList.add(c.dataset.id === big ? 'yes' : 'no'); Quiz.streak = ok ? Quiz.streak + 1 : 0; $('streak').textContent = Quiz.streak;
  if (ok) { score++; save(); burst(); Sound.found(); Sound.say(...(Quiz.streak % 5 === 0 ? ['streak'] : [`good${1 + score % 3}`])); } else Sound.say('quiz_wrong', `${big}_name`);
  const go = () => { if (!Quiz.open || Quiz.pair[0] !== x || Quiz.pair[1] !== y || !Quiz.lock) return; if (Sound.busy) return void setTimeout(go, 300); nextQuiz(); }; setTimeout(go, 2200);
});
function burst() {
  if (calm) return; const c = ['#ff8d7a', '#f7f1e6', '#8fd0ff', '#ffd68a']; $('burst').innerHTML = Array.from({ length: 22 }, (_, i) => { const a = i / 22 * TAU, r = 120 + Math.random() * 190; return `<i style="--c:${c[i % 4]};--x:${(Math.cos(a) * r).toFixed()}px;--y:${(Math.sin(a) * r).toFixed()}px;--r:${(Math.random() * 500).toFixed()}deg">${icon('star')}</i>`; }).join('');
  setTimeout(() => { $('burst').innerHTML = ''; }, 1500);
}
let toastTimer = 0;
function toast(t) { const e = $('toast'); e.hidden = true; void e.offsetWidth; e.textContent = t; e.hidden = !$('mission').hidden; clearTimeout(toastTimer); toastTimer = setTimeout(() => { e.hidden = true; }, 2300); }
function refreshCount() { $('count').textContent = `${found.size}/${ORDER.length}`; }

// ---------- album, credits, sizes ----------
function openSheet(id, first) { for (const x of SHEETS) $(x).hidden = x !== id; $(id).scrollTop = 0; S.mode = 'album'; hideTags(S.level); focusFirst($(id), first); }
function openAlbum() {
  $('albumBody').innerHTML = (badges.size ? `<h3>Insignias</h3><div class="medals">${TRIPS.filter(t => badges.has(t.id)).map(t => `<span class="medal"><i ${thumb(t.stops[t.stops.length > 5 ? 2 : 0])}></i>${t.name}</span>`).join('')}</div>` : '') + [...LEVELS.filter(l => !l.dive).slice(0, 1), { name: 'La Tierra desde cerca', has: l => l.dive && l.host === 'earth' }, { name: 'Otros mundos desde cerca', has: l => l.dive && l.host !== 'earth' }, ...LEVELS.filter(l => !l.dive).slice(1)].map(l => `<h3>${l.name}</h3><div class="grid">${ORDER.filter(id => l.has ? l.has(infoOf(OBJECTS[id].level)) : OBJECTS[id].level === l.id).map(id => { const on = found.has(id); return `<button class="pic${on ? '' : ' off'}" data-id="${id}"><i ${on ? thumb(id) : ''}></i>${OBJECTS[id].name}</button>`; }).join('')}</div>`).join('');
  openSheet('album', $('albumBody').querySelector('.pic')); Sound.say('album');
}
function closeSheets() { for (const x of SHEETS) $(x).hidden = true; Quiz.open = false; S.mode = 'explore'; document.activeElement.blur(); Sound.hush(); }
$('albumBody').addEventListener('click', e => { const b = e.target.closest('.pic'); if (!b) return; const id = b.dataset.id; closeSheets(); if (S.focus && S.focus.id === id) return announce(id); if (OBJECTS[id].level !== S.level.id) enter(OBJECTS[id].level, { then: id }); else visit(id); });
$('creditList').innerHTML = CREDITS.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('');
function openCompare() {
  const id = S.focus && OBJECTS[S.focus.id].km ? S.focus.id : 'earth'; Compare.open(id); S.mode = 'compare'; $('toast').hidden = true; for (const e of ['top', 'rail', 'foot', 'mission']) $(e).hidden = true; hideTags(S.level); $('compare').hidden = false; showCompare(); Sound.say('compare'); focusFirst($('cmpNav'), $('cmpNext'));
}
function closeCompare() { S.mode = 'explore'; $('compare').hidden = true; $('top').hidden = $('rail').hidden = $('foot').hidden = false; $('mission').hidden = !S.mission; document.activeElement.blur(); Sound.hush(); }
function showCompare() { const id = Compare.ids[Compare.at]; $('cmpName').textContent = OBJECTS[id].name; $('cmpText').textContent = Compare.text(Compare.at); $('cmpPrev').disabled = Compare.at === 0; $('cmpNext').disabled = Compare.at === Compare.ids.length - 1; }
function stepCompare(d) { if (!Compare.step(d)) return; Sound.whoosh(d < 0, .9); showCompare(); const id = Compare.ids[Compare.at], last = Compare.at === Compare.ids.length - 1; if (!found.has(id)) { found.add(id); save(); refreshCount(); } Sound.say(...(last ? [`${id}_name`, 'biggest'] : [`${id}_name`])); if (last) $('cmpPrev').focus(); }
function placeCompareTags() {
  const set = (el, j) => { const show = j >= 0 && j < Compare.ids.length && Compare.p > .7; if (!show) { el.hidden = true; return; } el.hidden = false; const v = Compare.where(j).project(Compare.camera); el.textContent = OBJECTS[Compare.ids[j]].name; const w = el.offsetWidth; el.style.transform = `translate(${clamp((v.x + 1) / 2 * W - w / 2, 8, W - w - 8)}px,${(1 - v.y) / 2 * H + 20}px)`; el.style.opacity = 1; };
  set($('ctagB'), Compare.at); set($('ctagA'), Compare.at - 1); const a = $('ctagA').getBoundingClientRect(), b = $('ctagB').getBoundingClientRect(); if (!$('ctagA').hidden && a.right > b.left - 8) $('ctagA').style.transform = `translate(${Math.max(8, b.left - a.width - 12)}px,${b.top + (b.left - a.width - 12 < 8 ? 24 : 0)}px)`;
}

// ---------- touch and mouse ----------
const fingers = new Map(); let press = null, pinch = 0, twist = 0;
canvas.addEventListener('pointerdown', e => {
  fingers.set(e.pointerId, [e.clientX, e.clientY]); try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointer */ }
  document.body.classList.remove('keys'); if (document.activeElement !== document.body) document.activeElement.blur(); S.touched = S.time;
  if (fingers.size === 1) press = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false, lt: performance.now() }; else { if (press) press.moved = true; const [a, b] = [...fingers.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); twist = Math.atan2(b[1] - a[1], b[0] - a[0]); }
});
canvas.addEventListener('pointermove', e => {
  const f = fingers.get(e.pointerId); if (!f || S.mode !== 'explore') return; const dx = e.clientX - f[0], dy = e.clientY - f[1]; f[0] = e.clientX; f[1] = e.clientY;
  if (fingers.size >= 2) { const [a, b] = [...fingers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); w = Math.atan2(b[1] - a[1], b[0] - a[0]), turn = ((w - twist) % TAU + TAU + Math.PI) % TAU - Math.PI; twist = w; if (pinch > 0 && S.level && rig().slide && !S.travel && Math.abs(turn) < .5) { rig().th += turn; rig().rest = 0; } if (pinch > 0 && d > 0) zoomBy((pinch / d) ** 1.25, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); pinch = d; return; }
  if (!press) return; if (!press.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) < 9) return; press.moved = true; if (S.travel) return;
  const R = rig(), m = Math.min(W, H), n = performance.now(), dt = Math.max(8, n - press.lt) / 1000; press.lt = n; if (R.fly && R.fly.p > .55) R.fly = null; if (R.fly && !R.slide) return;
  if (R.slide) return R.slide(dx, dy, dt); if (S.globe) globe(null);
  const a = -dx / m * 3, b = -dy / m * 2.3; R.th += a; R.ph += b; R.vth = mix(R.vth, a / dt, .35); R.vph = mix(R.vph, b / dt, .35);
});
const lift = e => { const p = press; fingers.delete(e.pointerId); if (fingers.size) { pinch = 0; return; } press = null; if (p && !p.moved && e.type === 'pointerup' && performance.now() - p.t < 700) tap(p.x, p.y); else if (p && p.moved && performance.now() - p.lt > 90 && S.level) { const R = rig(); R.vth = R.vph = 0; if (R.slide) R.vx = R.vz = 0; } };
canvas.addEventListener('pointerup', lift); canvas.addEventListener('pointercancel', lift);
canvas.addEventListener('wheel', e => { e.preventDefault(); S.touched = S.time; zoomBy(Math.exp(clamp(e.deltaY, -160, 160) * .0016), e.clientX, e.clientY); }, { passive: false });
for (const t of ['gesturestart', 'contextmenu', 'dblclick']) document.addEventListener(t, e => e.preventDefault());

// ---------- TV remote and keyboard ----------
const shown = b => b.offsetParent !== null && !b.disabled && b.getClientRects().length;
function focusFirst(box, el) { if (!document.body.classList.contains('keys')) return; const b = el || [...box.querySelectorAll('button')].find(shown); if (b) b.focus(); }
function moveFocus(dir, scope) {
  const from = document.activeElement.getBoundingClientRect(), cx = from.left + from.width / 2, cy = from.top + from.height / 2; let best = null, score = 1e9;
  for (const b of scope.flatMap(s => [...s.querySelectorAll('button')])) { if (b === document.activeElement || !shown(b)) continue; const r = b.getBoundingClientRect(), dx = r.left + r.width / 2 - cx, dy = r.top + r.height / 2 - cy, a = dir === 'ArrowLeft' ? -dx : dir === 'ArrowRight' ? dx : dir === 'ArrowUp' ? -dy : dy, c = dir === 'ArrowLeft' || dir === 'ArrowRight' ? Math.abs(dy) : Math.abs(dx); if (a < 6) continue; const v = a + c * 2.4; if (v < score) { score = v; best = b; } }
  if (best) { best.focus(); best.scrollIntoView({ block: 'nearest' }); Sound.tick(); } return !!best;
}
function pickNext(d) {
  if (S.travel) return; const list = S.level.items.filter(it => !it.whole && !it.hostItem), i = list.indexOf(S.sel), it = list[(i + d + list.length) % list.length]; const n = i < 0 ? list[d > 0 ? 0 : list.length - 1] : it;
  if (S.globe) { const P = S.globe.pins, j = P.indexOf(S.sel); return pin(P[(j + d + P.length) % P.length]); }
  if (S.level.dive && n.gate) { leave(); S.sel = n; Sound.tick(); rig().go({ ld: Math.log(rig().fit(n) * 2.2), pivot: n }); return; } if (S.level.dive || S.level.micro) return visit(n.id);
  if (S.focus && !S.focus.whole && !n.gate) return visit(n.id); if (S.focus) { leave(); }
  if (S.level.surface) return visit(n.id); S.sel = n; Sound.tick(); const R = rig(), a = Math.atan2(n.pos.x, n.pos.z); R.go({ ld: Math.log(R.home() * .62), th: n.pos.length() > 4 ? a + .5 : R.th, ph: S.level.phi, T: 1, pivot: n }); if (OBJECTS[n.id]) Sound.say(`${n.id}_name`); else if (n.gate === 'solar') Sound.say('sun_name'); else if (n.gate === 'milky') Sound.say('milkyway_name');
}
const KEYS = { Escape: 'Back', Backspace: 'Back', GoBack: 'Back', BrowserBack: 'Back', XF86Back: 'Back', Select: 'Enter', ' ': 'Enter' };
addEventListener('keydown', e => {
  const k = KEYS[e.key] || e.key, arrow = k.startsWith('Arrow'); if (!arrow && !['Enter', 'Back', '+', '-', '='].includes(k)) return;
  if (arrow || k === 'Enter') document.body.classList.add('keys'); S.touched = S.time;
  const el = document.activeElement, inHud = el && el.closest && el.closest('.hud');
  if (S.mode === 'start') { if (k === 'Enter' || arrow) { e.preventDefault(); if (k === 'Enter') begin(); else $('go').focus(); } return; }
  if (k === 'Back') { e.preventDefault(); if (S.mode === 'compare') closeCompare(); else if (S.mode === 'album') { if (!$('credits').hidden) openSheet('album'); else if (!$('quiz').hidden) { Quiz.open = false; openHub(); } else closeSheets(); } else if (inHud) el.blur(); else stepBack(); return; }
  if (S.mode === 'compare') { if (k === 'ArrowRight' || k === 'ArrowLeft') { e.preventDefault(); if (el !== $('cmpClose')) stepCompare(k === 'ArrowRight' ? 1 : -1); return; } if (arrow) { e.preventDefault(); (k === 'ArrowUp' ? $('cmpClose') : $('cmpNext').disabled ? $('cmpPrev') : $('cmpNext')).focus(); } return; }
  if (S.mode === 'album') { if (arrow) { e.preventDefault(); const box = $(SHEETS.find(x => !$(x).hidden)); if (!inHud) focusFirst(box); else if (!moveFocus(k, [box])) box.scrollBy(0, k === 'ArrowDown' ? 160 : k === 'ArrowUp' ? -160 : 0); } return; }
  if (inHud) { if (arrow) { e.preventDefault(); if (!moveFocus(k, [$('top'), $('mission'), $('rail'), $('foot')]) && k === 'ArrowUp') el.blur(); } return; }
  e.preventDefault();
  if (k === 'ArrowLeft') pickNext(-1); else if (k === 'ArrowRight') pickNext(1); else if (k === 'ArrowUp' || k === '-') stepBack(); else if (k === '+' || k === '=') zoomInStep();
  else if (k === 'ArrowDown') $('goMission').focus(); else if (k === 'Enter') { if (S.globe || (S.focus && S.sel === S.focus)) stepIn(); else if (S.sel) visit(S.sel.id); else pickNext(1); }
});

// ---------- buttons ----------
const on = (id, fn) => $(id).addEventListener('click', () => { S.touched = S.time; fn(); if (!document.body.classList.contains('keys')) document.activeElement.blur(); });
$('dots').innerHTML = LADDER.map(l => `<button data-id="${l.id}" aria-label="${l.name}"><i></i></button>`).join('');
$('dots').addEventListener('click', e => { const b = e.target.closest('button'); if (!b || S.travel) return; b.classList.remove('pulse'); if (b.dataset.id === S.level.id) { leave(); rig().go({ ld: Math.log(rig().home()), ph: S.level.phi, T: 1.5, pivot: null }); if (S.level.id === 'milky') arrive(S.level.byId.milkyway); } else enter(b.dataset.id); });
on('zoomIn', zoomInStep); on('dive', () => S.focus && S.focus.pins && (document.body.classList.contains('keys') ? document.activeElement.blur() : 0, S.globe === S.focus && S.sel && S.sel.hostItem === S.focus ? visit(S.sel.id) : globe(S.focus))); on('zoomOut', () => { $('zoomOut').classList.remove('pulse'); stepBack(); }); on('sayName', () => S.focus && Sound.say(`${S.focus.id}_name`)); on('sayFact', tellFact);
on('goMission', openHub); on('playRiddles', () => { closeSheets(); S.mission = null; nextRiddle(); }); on('playQuiz', openQuiz); on('hubClose', closeSheets); on('quizClose', () => { Quiz.open = false; openHub(); }); on('land', () => S.focus && OBJECTS[S.focus.id].site && enter(OBJECTS[S.focus.id].site)); on('missionSay', () => S.mission && Sound.say(...S.mission.lines)); on('missionHint', () => hint()); on('missionEnd', endMission);
on('goAlbum', openAlbum); on('albumClose', closeSheets); on('openCredits', () => openSheet('credits')); on('creditsClose', () => openSheet('album'));
on('goCompare', openCompare); on('cmpClose', closeCompare); on('cmpNext', () => stepCompare(1)); on('cmpPrev', () => stepCompare(-1));
on('mute', () => { Sound.setMuted(!Sound.muted); $('mute').querySelector('use').setAttribute('href', Sound.muted ? '#i-mute' : '#i-sound'); $('mute').setAttribute('aria-label', Sound.muted ? 'Activar sonido' : 'Silenciar'); });
const root = document.documentElement; if (!root.requestFullscreen && !root.webkitRequestFullscreen) $('full').hidden = true;
on('full', () => { const d = document; try { const p = d.fullscreenElement ? d.exitFullscreen() : (root.requestFullscreen || root.webkitRequestFullscreen).call(root); if (p && p.catch) p.catch(() => { $('full').hidden = true; }); } catch (e) { $('full').hidden = true; } });

function begin() {
  if ($('go').disabled || S.mode !== 'start') return; Sound.start(); S.mode = 'explore'; S.touched = S.time; $('start').hidden = true; $('top').hidden = $('rail').hidden = $('foot').hidden = false;
  document.activeElement.blur(); const R = rig(); S.focus = null; R.go({ ld: Math.log(R.home()), ph: S.level.phi, th: S.level.theta, T: 4.2, pivot: null });
  Sound.say('hello', ...(LOW_POWER || document.body.classList.contains('keys') ? ['tv_help'] : [])); warmUp();
}
$('go').addEventListener('click', begin);

// Build the other places while the child looks around, so that travelling never stalls.
function warmUp() { const queue = LADDER.map(l => l.id).filter(id => id !== 'solar'), next = () => { const id = queue.shift(); if (!id) return; if (S.travel) { queue.unshift(id); setTimeout(next, 900); return; } const L = getLevel(id); L.update(S.time, .016, L.rig.camera); try { renderer.compile(L.scene, L.rig.camera); } catch (e) { /* compiled on first draw instead */ } setTimeout(next, 700); }; setTimeout(next, 5200); }

// ---------- main loop ----------
let last = 0, slow = 0, quick = 0;
function draw() {
  if (shadowsDirty) { shadowsDirty = false; renderer.shadowMap.needsUpdate = true; }
  if (S.mode === 'compare') { renderer.setRenderTarget(null); renderer.render(Compare.scene, Compare.camera); return; }
  const tr = S.travel;
  if (!tr) { renderer.setRenderTarget(null); renderer.render(S.level.scene, rig().camera); return; }
  if (!targetA) { const q = quality * .85, o = { samples: LOW_POWER ? 0 : 4 }; targetA = new THREE.WebGLRenderTarget(Math.max(2, W * q | 0), Math.max(2, H * q | 0), o); targetB = targetA.clone(); }
  renderer.setRenderTarget(targetA); renderer.render(tr.from.scene, tr.from.rig.camera); renderer.setRenderTarget(targetB); renderer.render(tr.to.scene, tr.to.rig.camera); renderer.setRenderTarget(null);
  const u = blend.material.uniforms; u.a.value = targetA.texture; u.b.value = targetB.texture; u.f.value = tr.blend ? smooth(tr.blend[0], tr.blend[1], tr.p) : tr.up ? smooth(.28, .72, tr.p) : smooth(.36, .8, tr.p); renderer.render(blendScene, blendCam);
}
function step(dt) {
  S.time += dt; const t = S.time;
  if (S.mode === 'compare') { Compare.update(t, dt, aspect); placeCompareTags(); return; }
  if (S.mode === 'album') return;
  const list = S.travel ? [S.travel.from, S.travel.to] : [S.level];
  for (const L of list) { for (const it of L.items) if (it.body.swing) { const near = it === S.focus, sw = it.body.swing, k = 1 - Math.exp(-dt * 6); sw.yaw += ((near ? clamp((L.rig.th - it.th0) * -.5, -.62, .62) : 0) - sw.yaw) * k; sw.pitch += ((near ? clamp((L.rig.ph - it.ph0) * .5, -.5, .5) : 0) - sw.pitch) * k; } for (const it of L.items) if (it.body.fade) { const want = L === S.level && S.focus && S.focus !== it && !S.focus.whole ? 0 : 1; it.dim = it.dim ?? 1; if (Math.abs(it.dim - want) > .004) { it.dim += (want - it.dim) * (1 - Math.exp(-dt * 3)); it.body.fade(it.dim); } } if (L.focusDim !== undefined) L.focusDim = S.focus && L === S.level && !S.focus.whole ? .3 : 1; L.rig.step(dt); L.update(t, dt, L.rig.camera); }
  if (S.travel) {
    const tr = S.travel; tr.p += dt / tr.T;
    // Both cameras hang at the same height over the same point, so the planet turns into a map without a jump.
    if (tr.dive > 0) { const A = tr.from.rig, B = tr.to.rig; if (!A.fly) A.goal = Math.log(tr.host.core * 1.2); B.ld = Math.log(Math.max(.05, Math.exp(A.ld) / tr.host.core - 1) * tr.to.radius); }
    else if (tr.dive < 0) { const A = tr.from.rig, B = tr.to.rig; if (tr.p > .5) B.ld = Math.log(tr.host.core * (1 + Math.exp(A.ld) / tr.from.radius)); }
    if (tr.p >= 1) endTravel();
  }
  else if (S.mode === 'explore') {
    const R = rig(), p = R.pivot;
    if (S.focus && S.focus.pins && S.focus.body.hold) S.focus.body.hold(!!S.globe || R.ld < Math.log(S.focus.core * 4));
    if (R.near) { if (!R.fly) { const n = R.near(), nearer = R.goal !== null && R.goal < R.ld - .005; if (n && n !== S.focus && (nearer || (!n.main && R.rest !== undefined && R.rest < .6)) && !(n.main && S.focus)) { R.pivot = n; arrive(n); } else if (S.focus && !n) leave(); else if (S.focus && n && n !== S.focus && S.focus.view < n.view) { leave(); } } }
    else if (!R.fly && p && !p.gate && !p.whole && !S.focus && R.ld < Math.log(R.fit(p) * 1.9) && (R.goal === null || R.goal < R.ld)) arrive(p);
    else if (!R.fly && S.focus && !S.focus.whole && !S.focus.eye && R.ld > Math.log(R.fit(S.focus) * 3)) leave();
    const m = S.mission; if (m && !m.done && !m.hinted && t - m.at > 28) { m.hinted = true; hint(true); }
    if (S.level.lineMat) S.level.lineMat.opacity = .3 * smooth(Math.log(8), Math.log(60), R.ld);
  }
  placeTags();
}
function frame(now) {
  requestAnimationFrame(frame); const raw = (now - last) / 1000; last = now; if (document.hidden || window.__still) return;
  step(Math.min(.05, raw)); draw();
  // Keep it fluid: lower the resolution when frames take too long, raise it back when there is room.
  if (raw < .5 && !S.travel) { if (raw > 1 / 27) { slow++; quick = 0; } else if (raw < 1 / 50) { quick++; slow = Math.max(0, slow - .5); } const top = Math.min(devicePixelRatio || 1, 2); if (slow > 22 && quality > .42) { quality = Math.max(.42, quality * .8); slow = quick = 0; resize(); } else if (quick > 420 && quality < top && !(S.focus && S.focus.hole)) { quality = Math.min(top, quality * 1.18); quick = 0; resize(); } }
}

// ---------- start ----------
resize(); S.level = getLevel('solar'); setPlace(S.level); refreshCount();
{ const R = rig(), e = S.level.byId.earth; e.place(0); e.boost = 1; S.level.update(0, 0, R.camera); R.pivot = e; S.focus = e; e.th0 = 0; e.ph0 = 0; R.th = Math.atan2(-e.pos.x, -e.pos.z) + .95; R.ph = 1.35; R.ld = Math.log(aspect < 1 ? 2.9 : 3); R.shift = aspect < 1 ? -.2 : -.3; e.body.face(R.th, 4); e.body.sharpen(); }
const first = ['earth', 'sky', 'earth_clouds', 'earth_lo', 'sun_lo', 'jupiter_lo', 'saturn_lo'].map(n => Tex.load(n)); let ready = 0;
first.forEach(p => p.catch(() => {}).then(() => { ready++; $('go').textContent = ready < first.length ? `Cargando… ${Math.round(ready / first.length * 100)}%` : 'Empezar'; if (ready === first.length) { $('go').disabled = false; if (document.body.classList.contains('keys') || LOW_POWER) $('go').focus(); } }));
requestAnimationFrame(t => { last = t; frame(t); });
window.universe = { info: renderer.info, S, Cam: rig, visit, enter, levels, step, draw, resize, Compare, found };
}
