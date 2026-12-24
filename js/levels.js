// The five places of the universe. Each one is its own scene with its own scale:
// real distances would leave the screen almost empty, so they are shortened on purpose.

class Level {
  constructor(id, { home, min, max, phi, theta, tall = false }) {
    this.id = id; this.info = LEVELS.find(l => l.id === id); this.index = LADDER.findIndex(l => l.id === id); this.center = new THREE.Vector3(); this.sun = ORIGIN; this.scene = new THREE.Scene();
    Object.assign(this, { home, min, max, phi, theta, tall }); this.items = []; this.byId = {}; this.ticks = [];
  }
  // r: visual radius used for framing, picking and labels.
  add(id, body, r, pos, opts = {}) {
    const it = { id, level: this, body, node: body.node, r, pos: new THREE.Vector3(...(pos || [0, 0, 0])), boost: 1, fill: .62, minPx: 0, gate: null, ...opts };
    it.label = opts.label || (OBJECTS[id] && OBJECTS[id].name);
    if (body.node && !opts.attached) { body.node.position.copy(it.pos); this.scene.add(body.node); }
    this.items.push(it); this.byId[id] = it; return it;
  }
  tick(fn) { this.ticks.push(fn); }
  update(t, dt, cam) { for (const f of this.ticks) f(t, dt, cam); for (const it of this.items) if (it.body.update) it.body.update(t, this.sun, cam); }
}
const ORIGIN = new THREE.Vector3(0, 0, 0);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

function buildSolar() {
  const L = new Level('solar', { home: 150, min: 1.2, max: 330, phi: 1.02, theta: -.67 });
  L.scene.add(makeSky(.85));
  L.add('sun', makeStar('sun', 7), 7, [0, 0, 0], { fill: .6, minPx: 9, cap: 11 });
  const plan = [['mercury', .5, 14, 4.16], ['venus', .95, 20, .15], ['earth', 1, 27, .55], ['mars', .62, 35, 3.29], ['jupiter', 3.6, 56, 2.68], ['saturn', 3, 72, 5.03], ['uranus', 1.75, 87, 1.98], ['neptune', 1.7, 99, 5.73], ['pluto', .36, 109, 2.42]];
  const lineMat = new THREE.LineBasicMaterial({ color: 0x8fa3c8, transparent: true, opacity: .26, depthWrite: false });
  L.lineMat = lineMat;
  const ringLine = (R, x = 1, incl = 0, shift = 0) => { const p = []; for (let i = 0; i < 260; i++) { const a = i / 260 * TAU; p.push(new THREE.Vector3(Math.cos(a) * R + shift, 0, Math.sin(a) * R * x)); } const l = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(p), lineMat); l.rotation.z = incl; L.scene.add(l); };
  for (const [id, r, R, a0] of plan) {
    const it = L.add(id, makePlanet(id, r), id === 'saturn' ? r * 1.75 : r, null, { minPx: id === 'jupiter' || id === 'saturn' ? 8 : 6, cap: Math.max(r * 1.6, 2.3), core: r, sunSide: true, focusPhi: id === 'saturn' ? 1.2 : 1.42, fill: id === 'saturn' ? .8 : .6 });
    const w = calm ? 0 : .5 / R ** 1.5; ringLine(R);
    it.place = t => { const a = a0 - t * w; it.pos.set(Math.cos(a) * R, 0, Math.sin(a) * R); };
  }
  const moon = L.add('moon', makePlanet('moon', .27), .27, null, { minPx: 3.4, cap: .9, core: .27, sunSide: true, focusPhi: 1.45 });
  moon.place = t => { const a = 2.2 - (calm ? 0 : t * .03), d = 2.6 * L.byId.earth.boost; moon.pos.copy(L.byId.earth.pos).add(new THREE.Vector3(Math.cos(a) * d, .22 * d * Math.sin(a), Math.sin(a) * d)); };

  // Moons of Jupiter and Saturn. Their paths grow with the planet, which is drawn larger from far away.
  for (const [id, r, host, d, a0, w, up] of [['io', .3, 'jupiter', 5.3, 1.2, .02, .1], ['europa', .27, 'jupiter', 6.9, 3.4, .013, -.08], ['ganymede', .42, 'jupiter', 8.9, 5.3, .009, .12], ['titan', .42, 'saturn', 9.4, 2.4, .008, .3]]) {
    const it = L.add(id, makePlanet(id, r), r, null, { minPx: 2.6, cap: .7, core: r, sunSide: true, focusPhi: 1.42, nearTo: 40 });
    it.place = t => { const h = L.byId[host], a = a0 - (calm ? 0 : t * w), k = d * h.boost; it.pos.set(h.pos.x + Math.cos(a) * k, k * up * Math.sin(a), h.pos.z + Math.sin(a) * k); };
  }
  const craft = (id, size, opts, place, tall) => { const m = makeModel(id, size, { lift: -size * tall / 2, later: true, shine: 45, spec: 0x777777, ...opts }), glint = makeGlow(size * .5, [.75, .85, 1], .8, 5), g = new THREE.Group(); let turn0 = 0, now = 0; g.add(m.node, glint); const it = L.add(id, { node: g, sharpen: m.sharpen, face(a) { turn0 = a + (opts.pose || 0) - now; }, update(t, _s, cam) { glint.quaternion.copy(cam.quaternion).premultiply(g.quaternion.clone().invert()); glint.visible = cam.position.distanceTo(it.pos) > size * 9; if (!glint.visible) m.sharpen(); now = t * .04; g.rotation.y = turn0 + now; } }, size * .5, null, { sunSide: true, side: .6, focusPhi: 1.2, fill: .86, nearTo: opts.nearTo }); it.place = t => place(it, t); return it; };
  craft('iss', .3, { nearTo: 14, pose: 1.05 }, (it, t) => { const e = L.byId.earth, a = 4.2 + (calm ? 0 : t * .045), d = 1.5 * e.boost; it.pos.set(e.pos.x + Math.cos(a) * d, .5 * d * Math.sin(a + 1), e.pos.z + Math.sin(a) * d); }, 1);
  craft('webbscope', .55, { nearTo: 26, pose: .35, spec: 0xffd890, shine: 70 }, it => { const e = L.byId.earth, d = 5.4 * e.boost, l = e.pos.length(); it.pos.set(e.pos.x * (1 + d / l), .9 * e.boost, e.pos.z * (1 + d / l)); }, .54);
  craft('voyager', 1.5, { pose: 2.2 }, it => it.pos.set(Math.cos(2.95) * 122, 14, Math.sin(2.95) * 122), .62);
  // Landing sites sit at their true latitude and longitude and only show when the child is close.
  for (const [id, host, lat, lon, label, hidden] of [['apollo', 'moon', .67, 23.5, '', true], ['marsbase', 'mars', 18.4, 77.5, '', true], ...Object.entries(PLACES).map(([id, p]) => [id, p.host, p.lat, p.lon, OBJECTS[id].name])]) {
    const h = L.byId[host], dot = makeGlow(1, [1, .55, .42], 2.2, 3.2), th = (90 + lon) * Math.PI / 180, la = lat * Math.PI / 180, dir = new THREE.Vector3(Math.cos(la) * Math.sin(th), Math.sin(la), Math.cos(la) * Math.cos(th)).multiplyScalar(1.01);
    const it = L.add('gate_' + id, { node: dot, update(t, _s, cam) { dot.quaternion.copy(cam.quaternion); dot.scale.setScalar(h.core * (hidden ? 0 : it.hint || L.pin === it ? .17 + .04 * Math.sin(t * 5) : .08) * h.boost * Math.min(1, cam.position.distanceTo(it.pos) / h.core)); } }, .05, null, { gate: id, label, hostItem: h, hidden, lat, lon });
    it.place = () => { h.body.ball.updateWorldMatrix(true, false); it.pos.copy(dir).applyMatrix4(h.body.ball.matrixWorld); it.facing = L.eye ? it.pos.clone().sub(h.pos).dot(L.eye.clone().sub(it.pos)) > 0 : true; dot.visible = it.facing && !hidden && h.boost < 1.6; };
    if (!hidden) (h.pins = h.pins || []).push(it);
  }

  // Asteroid belt: distant dust plus real rocks where the child lands.
  const r = seeded(21), n = LOW_POWER ? 1300 : 3200, P = new Float32Array(n * 3), C = new Float32Array(n * 3), S = new Float32Array(n);
  for (let i = 0; i < n; i++) { const a = r() * TAU, R = 44.5 + gauss(r) * 1.7; P.set([Math.cos(a) * R, gauss(r) * .7, Math.sin(a) * R], i * 3); const b = .3 + .4 * r(); C.set([b, b * .9, b * .78], i * 3); S[i] = .1 + .2 * r() ** 3; }
  const dust = makePoints(P, C, S, { min: 1, max: 5 }); L.scene.add(dust);
  const rocks = new THREE.Group(), sunLight = new THREE.PointLight(0xfff2dd, 3.4, 0, 0); L.scene.add(sunLight, new THREE.AmbientLight(0x404858, .5));
  const rockMat = new THREE.MeshLambertMaterial({ color: 0xc9b8a4 }); Tex.load('moon_lo').then(t => { rockMat.map = t; rockMat.needsUpdate = true; }).catch(() => {});
  for (let k = 0; k < 3; k++) {
    const geo = new THREE.SphereGeometry(1, 48, 32), pa = geo.attributes.position, v = new THREE.Vector3(), o = [r() * 9, r() * 9, r() * 9];
    const pits = Array.from({ length: 16 }, () => { const z = r() * 2 - 1, a = r() * TAU, q = Math.sqrt(1 - z * z); return [new THREE.Vector3(q * Math.cos(a), z, q * Math.sin(a)), .12 + .34 * r() ** 2]; });
    for (let i = 0; i < pa.count; i++) {
      v.fromBufferAttribute(pa, i); let f = .8 + .17 * Math.sin(v.x * 2.1 + o[0]) * Math.cos(v.y * 2.6 + o[1]) + .1 * Math.sin(v.z * 3.7 + o[2] + v.x * 2.8) + .035 * Math.sin(v.y * 9 + v.z * 8 + o[0]) + .02 * Math.sin(v.x * 17 + v.y * 13);
      for (const [c, w] of pits) { const d = v.distanceTo(c) / w; if (d < 1.4) f += w * (d < 1 ? .34 * (d * d - 1) + .06 : .06 * (1.4 - d) / .4); }
      v.multiply(new THREE.Vector3(1.2, .78, .95)).multiplyScalar(f); pa.setXYZ(i, v.x, v.y, v.z);
    }
    geo.computeVertexNormals();
    const count = LOW_POWER ? 26 : 60, im = new THREE.InstancedMesh(geo, rockMat, count), m = new THREE.Matrix4(), q = new THREE.Quaternion();
    for (let i = 0; i < count; i++) { const s = i === 0 ? [.72, .4, .5][k] : .05 + .3 * r() ** 3; q.setFromEuler(new THREE.Euler(r() * 6, r() * 6, r() * 6)); m.compose(i === 0 ? new THREE.Vector3([0, 1.5, -1.3][k], [0, .6, -.5][k], [0, -.9, .9][k]) : new THREE.Vector3(gauss(r) * 3.2, gauss(r) * 1.1, gauss(r) * 3.2), q, new THREE.Vector3(s, s, s)); im.setMatrixAt(i, m); }
    im.frustumCulled = false; rocks.add(im);
  }
  const belt = L.add('belt', { node: rocks, update(t) { rocks.children.forEach((c, i) => { c.rotation.y = t * .02 * (i + 1); }); } }, 2.1, null, { sunSide: true, fill: .75, focusPhi: 1.25, faint: true });
  belt.place = () => belt.pos.set(Math.cos(4.42) * 44.5, 0, Math.sin(4.42) * 44.5);

  // Halley: tilted, stretched orbit; both tails always point away from the Sun.
  const A = 56, e = .74, B = Math.sqrt(1 - e * e), tilt = .38; ringLine(A, B, tilt, 0); L.scene.children[L.scene.children.length - 1].position.set(A * e * Math.cos(tilt), A * e * Math.sin(tilt), 0);
  const turn = -.68, upAxis = new THREE.Vector3(0, 1, 0), oval = L.scene.children[L.scene.children.length - 1], pivot = new THREE.Group(); pivot.rotation.y = turn; pivot.add(oval); L.scene.add(pivot);
  const comet = new THREE.Group(), tn = LOW_POWER ? 500 : 1300, TP = new Float32Array(tn * 3), TC = new Float32Array(tn * 3), TS = new Float32Array(tn);
  for (let i = 0; i < tn; i++) { const ion = i % 5 < 2, u = r() ** 1.5, w = (ion ? .05 : .1) + u * (ion ? .35 : 1.9); TP.set([gauss(r) * w + (ion ? 0 : u * u * 5), gauss(r) * w * .7, u * 17], i * 3); const b = (1 - u) ** 1.3 * (.35 + .6 * r()); TC.set(ion ? [b * .4, b * .68, b] : [b, b * .9, b * .72], i * 3); TS[i] = .16 + .8 * r() * (.4 + u); }
  const tail = makePoints(TP, TC, TS, { gain: .2, min: 1, max: 40 }); const ice = new THREE.Mesh(rocks.children[0].geometry, new THREE.MeshLambertMaterial({ color: 0xeef4fa })); ice.scale.setScalar(.34);
  const coma = makeGlow(3.4, [.62, .88, 1], 1.5, 5.4), ion = makeJet(21, 1.3, [.3, .55, 1], false, { mouth: .12, power: .62 }), veil = makeJet(17, 4.2, [1, .9, .74], false, { mouth: .05, power: .3 }); ion.node.rotation.x = veil.node.rotation.x = Math.PI / 2; veil.node.rotation.z = -.16; comet.add(ice, tail, ion.node, veil.node, coma);
  const halley = L.add('halley', { node: comet, update(t, _s, cam) { comet.lookAt(halley.pos.x * 2, halley.pos.y * 2, halley.pos.z * 2); ice.rotation.y = t * .2; ion.update(t); veil.update(t * .4); coma.quaternion.copy(comet.quaternion).invert().multiply(cam.quaternion); } }, 1.5, null, { sunSide: true, side: 1.25, fill: .34, focusPhi: 1.25, minPx: 5, cap: 2 });
  halley.place = t => { const E = 1.55 + (calm ? 0 : t * .0016), along = A * (e + Math.cos(E)); halley.pos.set(along * Math.cos(tilt), along * Math.sin(tilt), A * B * Math.sin(E)).applyAxisAngle(upAxis, turn); };

  L.tick((t, dt, cam) => {
    L.eye = cam.position;
    for (const it of L.items) {
      if (it.place) { it.place(t); it.node.position.copy(it.pos); }
      if (it.minPx && it.id !== 'halley') { const need = it.minPx * cam.position.distanceTo(it.pos) / cam.pxPerUnit / (it.core || it.r); it.boost = clamp(need, 1, (it.cap || it.r) / (it.core || it.r)); it.node.scale.setScalar((it.core || it.r) * it.boost); if (it.body.u && it.body.u.ambient) it.body.u.ambient.value = mix(.05, .85, smooth(10, 28, cam.position.distanceTo(it.pos) / it.r)); }
    }
    rocks.visible = cam.position.distanceTo(belt.pos) < 60;
  });
  L.exitAt = 'sun';
  return L;
}

function buildStars() {
  const L = new Level('stars', { tall: true, home: 118, min: 2, max: 260, phi: 1.25, theta: .2 });
  L.scene.add(makeSky(.62), starShell(LOW_POWER ? 700 : 1800, 14, 210, 9, .55, .9));
  L.add('gate_solar', makeStar('sun', 1.25, 5), 1.25, [0, 0, 0], { gate: 'solar', label: 'Nuestro Sol', minPx: 7 });
  L.add('proxima', makeStar('proxima', .7, 4), .7, [9, -3, 6], { minPx: 5 });
  L.add('sirius', makeStar('sirius', 1.6, 5), 1.6, [-13, 5, 9]);
  L.add('rigel', makeStar('rigel', 4.4, 3.6), 4.4, [27, 24, -20]);
  L.add('betelgeuse', makeStar('betelgeuse', 7.5, 2.8), 7.5, [-31, 36, -20]);
  L.add('stephenson', makeStar('stephenson', 11, 2.5), 11, [44, -10, 6]);
  L.add('orion', makePhoto('orion', 15, { count: 7000, depth: .3, seed: 2 }), 13, [12, 50, -34], { photo: true, fill: .95 });
  L.add('pillars', makePhoto('pillars', 12, { count: 5000, depth: .2, seed: 3 }), 11, [-46, 2, 10], { photo: true, fill: .95 });
  L.add('helix', makePhoto('helix', 9, { count: 4500, depth: .3, seed: 6 }), 7, [22, -40, 18], { photo: true, fill: .92 });

  L.add('horsehead', makePhoto('horsehead', 11, { count: 4500, depth: .3, seed: 41 }), 9, [-58, 22, 2], { photo: true, fill: .95 });
  L.add('cliffs', makePhoto('cliffs', 16, { count: 7000, depth: .22, seed: 42 }), 13, [36, -36, -22], { photo: true, fill: 1.05 });
  L.add('butterfly', makePhoto('butterfly', 9, { count: 4500, depth: .3, seed: 43 }), 8, [-10, 40, 14], { photo: true, fill: .92 });
  L.add('catseye', makePhoto('catseye', 8, { count: 4000, depth: .35, seed: 44 }), 6, [50, 30, 10], { photo: true, fill: .92 });
  L.add('ring', makePhoto('ringneb', 8, { count: 4000, depth: .3, seed: 45 }), 6, [-50, -24, 4], { photo: true, fill: .92 });
  L.add('bubble', makePhoto('bubble', 11, { count: 4500, depth: .32, seed: 46 }), 9, [38, 52, -14], { photo: true, fill: .92 });
  L.add('etacar', makePhoto('etacar', 9, { count: 5000, depth: .34, seed: 47 }), 7.6, [2, -56, -10], { photo: true, fill: .92 });

  // Crab nebula with its pulsar: a tiny star whose two beams sweep like a lighthouse.
  const crab = makePhoto('crab', 9, { count: 6500, depth: .42, seed: 7 }), pulsar = new THREE.Group(), core = makeStar('sirius', .16, 7);
  const beams = makeJet(6, .55, [.55, .78, 1], true); beams.node.rotation.z = .9; const spin = new THREE.Group(); spin.add(beams.node); pulsar.add(core.node, spin);
  const crabBoth = new THREE.Group(); crabBoth.add(crab.node, pulsar);
  L.add('crab', { node: crabBoth, swing: crab.swing, fade: crab.fade, sharpen() { crab.sharpen(); }, update(t, s, cam) { crab.update(t, s, cam); core.update(t, s, cam); beams.update(t); spin.rotation.y = t * (calm ? .3 : 3.2); } }, 8.4, [-26, -42, -14], { photo: true, fill: .92 });

  // Cygnus X-1: a black hole pulling gas from its blue companion.
  const cyg = new THREE.Group(), hole = makeBlackHole('cygnus', .8), donor = makeStar('donor', 3.1, 3); donor.node.position.set(-11.5, .9, 1.5); cyg.add(hole.node, donor.node);
  const r = seeded(33), n = LOW_POWER ? 500 : 1500, P = new Float32Array(n * 3), C = new Float32Array(n * 3), S = new Float32Array(n), U = [];
  for (let i = 0; i < n; i++) { U.push([r(), gauss(r), gauss(r)]); const b = .3 + .5 * r(); C.set([b * .55, b * .78, b], i * 3); S[i] = .06 + .2 * r() ** 2; }
  const stream = makePoints(P, C, S, { gain: .55, min: 1, max: 14 }); cyg.add(stream);
  const a = new THREE.Vector3(-8.7, .7, 1.1), b1 = new THREE.Vector3(-5.6, .3, 4.6), c1 = new THREE.Vector3(-1.2, 0, 4.4);
  L.add('cygnus', { node: cyg, sharpen() { donor.sharpen(); }, update(t, s, cam) {
    hole.update(t, s, cam); donor.update(t, s, cam); if (cam.position.distanceTo(cyg.position) > 70) return;
    for (let i = 0; i < n; i++) { const u = (U[i][0] + t * .05) % 1, v = 1 - u, w = mix(.75, .22, u); P[i * 3] = a.x * v * v + 2 * b1.x * u * v + c1.x * u * u + U[i][1] * w * .5; P[i * 3 + 1] = a.y * v * v + 2 * b1.y * u * v + U[i][2] * w * .5; P[i * 3 + 2] = a.z * v * v + 2 * b1.z * u * v + c1.z * u * u + U[i][1] * w * .4; }
    stream.geometry.attributes.position.needsUpdate = true;
  } }, 7, [-14, -18, 38], { fill: .84, minD: 1.9, hole: true, aim: new THREE.Vector3(-1.1, 0, 0), focusPhi: 1.36, focusTheta: .5 });
  L.tick((t, dt, cam) => { for (const it of L.items) if (it.minPx) { const need = it.minPx * cam.position.distanceTo(it.pos) / cam.pxPerUnit / it.r; it.node.scale.setScalar(it.r * clamp(need, 1, 2)); } });
  L.exitAt = 'gate_solar';
  return L;
}

function buildMilky() {
  const L = new Level('milky', { home: 122, min: 3, max: 270, phi: .92, theta: .5 });
  L.scene.add(starShell(LOW_POWER ? 300 : 700, 330, 700, 13, 1.6, .55));
  const disc = makeSpiral(52, LOW_POWER ? 9000 : 30000, true);
  L.add('milkyway', disc, 50, [0, 0, 0], { whole: true, quiet: true });
  // The hole has its own cluster of fast stars, as seen around the real one.
  const g = new THREE.Group(), hole = makeBlackHole('sgra', .42); g.add(hole.node); const near = starShell(LOW_POWER ? 60 : 160, 4.2, 9, 8, .1, .9); g.add(near);
  L.add('sgra', { node: g, sharpen() {}, update(t, s, cam) { hole.update(t, s, cam); near.rotation.y = t * .05; near.rotation.x = t * .02; } }, 3, [0, 0, 0], { hole: true, fill: .84, minD: 1.62, focusPhi: 1.36 });
  L.add('gate_stars', { node: makeGlow(1.6, [1, .85, .5], 1.6, 3.4), update(t, _s, cam) { this.node.quaternion.copy(cam.quaternion); this.node.scale.setScalar(1.6 + .35 * Math.sin(t * 2.4)); } }, 1.5, [6, .4, 26], { gate: 'stars', label: 'Nuestro Sol' });
  L.add('omega', makePhoto('omega', 7, { count: 6000, depth: .32, seed: 12 }), 4.4, [-27, 19, 14], { photo: true, fill: .9 });
  let veil = 1; L.focusDim = 1;
  L.tick((t, dt, cam) => { const d = cam.position.length(); veil += (L.focusDim - veil) * (1 - Math.exp(-dt * 3)); disc.soften(veil * clamp((d - 4) / 34, .2, 1)); hole.node.visible = near.visible = d < 60; const a = -t * .004, p = L.byId.gate_stars.pos; p.set(6 * Math.cos(a) - 26 * Math.sin(a), .4, 6 * Math.sin(a) + 26 * Math.cos(a)); L.byId.gate_stars.node.position.copy(p); });
  L.exitAt = 'gate_stars';
  return L;
}

function buildGalaxies() {
  const L = new Level('galaxies', { tall: true, home: 150, min: 4, max: 340, phi: 1.25, theta: .15 });
  L.scene.add(farGalaxies(LOW_POWER ? 500 : 1500, 230, 620, 17));
  const mw = makeSpiral(11, LOW_POWER ? 2500 : 7000, false), wrap = new THREE.Group(); wrap.add(mw.node); wrap.rotation.set(.5, 0, .28);
  L.add('gate_milky', { node: wrap, sharpen() {}, update: t => mw.update(t) }, 10.5, [0, 0, 0], { gate: 'milky', label: 'Nuestra Vía Láctea' });
  L.add('lmc', makePhoto('lmc', 5, { count: 3000, depth: .2, seed: 14 }), 3.6, [13, -13, 10], { photo: true, fill: .9 });
  L.add('andromeda', makePhoto('andromeda', 17, { count: 9000, depth: .1, seed: 15 }), 14, [-25, 30, -14], { photo: true, fill: .95 });
  L.add('triangulum', makePhoto('triangulum', 9, { count: 5000, depth: .1, seed: 16 }), 7, [-22, -11, 12], { photo: true, fill: .95 });
  L.add('whirlpool', makePhoto('whirlpool', 13, { count: 8000, depth: .08, seed: 17 }), 12, [27, 34, -20], { photo: true, fill: 1 });
  L.add('sombrero', makePhoto('sombrero', 13, { count: 5000, depth: .14, seed: 18 }), 11, [30, 4, -8], { photo: true, fill: 1.05 });
  L.add('centaurus', makePhoto('centaurus', 12, { count: 5000, depth: .2, seed: 19 }), 7.5, [-23, -37, -8], { photo: true, fill: .95 });
  L.add('cartwheel', makePhoto('cartwheel', 13, { count: 7000, depth: .12, seed: 20 }), 11, [22, -39, -4], { photo: true, fill: .98 });
  L.add('pinwheel', makePhoto('pinwheel', 13, { count: 7000, depth: .08, seed: 51 }), 11, [-46, 6, -10], { photo: true, fill: 1 });
  L.add('barred', makePhoto('barred', 13, { count: 6000, depth: .09, seed: 52 }), 11.5, [52, 20, -4], { photo: true, fill: 1.02 });
  L.add('antennae', makePhoto('antennae', 11, { count: 6000, depth: .18, seed: 53 }), 10, [-2, -52, -12], { photo: true, fill: .95 });
  L.add('quintet', makePhoto('quintet', 13, { count: 5000, depth: .25, seed: 54 }), 11, [-34, 54, -18], { photo: true, fill: 1 });
  L.add('tadpole', makePhoto('tadpole', 13, { count: 5000, depth: .14, seed: 55 }), 11, [50, -20, 0], { photo: true, fill: 1 });
  const g = new THREE.Group(), hole = makeBlackHole('m87', .8, .6), halo = makeGlow(17, [1, .78, .46], .62, 4.2), jet = makeJet(15, 1.1, [.55, .68, 1], false, { from: 1.2 }); hole.frame.add(jet.node); g.add(halo, hole.node);
  L.add('m87', { node: g, sharpen() {}, update(t, s, cam) { hole.update(t, s, cam); jet.update(t, cam); halo.quaternion.copy(cam.quaternion); } }, 6.2, [-2, 56, -34], { hole: true, fill: .82, minD: 1.6, focusPhi: 1.36 });
  L.exitAt = 'gate_milky';
  return L;
}
function farGalaxies(n, r0, r1, seed) {
  const r = seeded(seed), P = new Float32Array(n * 3), C = new Float32Array(n * 3), S = new Float32Array(n), tint = [[1, .82, .62], [.75, .84, 1], [1, .95, .88], [1, .66, .5]];
  for (let i = 0; i < n; i++) { const z = r() * 2 - 1, a = r() * TAU, q = Math.sqrt(1 - z * z), R = mix(r0, r1, r()), b = .25 + .5 * r(); P.set([R * q * Math.cos(a), R * z, R * q * Math.sin(a)], i * 3); C.set(tint[r() * 4 | 0].map(x => x * b), i * 3); S[i] = 1.4 + 3.4 * r() ** 5; }
  return makePoints(P, C, S, { gain: .8, max: 14 });
}

function buildUniverse() {
  const L = new Level('universe', { home: 165, min: 4, max: 250, phi: 1.25, theta: .3 });
  // Cosmic web: clusters joined by threads of galaxies, with empty bubbles between them.
  const r = seeded(77), knots = [], N = LOW_POWER ? 70 : 110, R = 66;
  for (let i = 0; i < 4000 && knots.length < N; i++) { const p = new THREE.Vector3(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1); if (p.length() > 1) continue; p.multiplyScalar(R); if (knots.every(k => k.distanceTo(p) > 11)) knots.push(p); }
  const P = [], C = [], S = [], put = (p, s, hot, z) => { P.push(p.x + gauss(r) * s, p.y + gauss(r) * s, p.z + gauss(r) * s); const b = .22 + .5 * r(); C.push(b * mix(.52, 1.1, hot), b * mix(.42, .8, hot), b * mix(1.05, .62, hot)); S.push(z * (.6 + r())); };
  const per = LOW_POWER ? 26 : 74;
  knots.forEach((k, i) => {
    const near = knots.map((o, j) => [k.distanceTo(o), j]).sort((x, y) => x[0] - y[0]).slice(1, 5);
    for (const [d, j] of near) { if (j < i && near.length > 3 && r() < .4) continue; const bend = new THREE.Vector3(gauss(r), gauss(r), gauss(r)).multiplyScalar(d * .09); for (let n = 0; n < per; n++) { const u = r(), p = k.clone().lerp(knots[j], u).addScaledVector(bend, 4 * u * (1 - u)); put(p, .35 + .5 * u * (1 - u) * 2, .1 + .5 * Math.pow(Math.abs(u * 2 - 1), 3), .42); } }
    const m = (LOW_POWER ? 30 : 90) * (.4 + 1.2 * r() ** 2); for (let n = 0; n < m; n++) put(k, .5 + 1.1 * r(), .75 + .25 * r(), .6);
  });
  for (let i = 0; i < (LOW_POWER ? 400 : 1400); i++) { const p = new THREE.Vector3(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1); if (p.length() < 1) put(p.multiplyScalar(R), 0, .2, .3); }
  const web = makePoints(new Float32Array(P), new Float32Array(C), new Float32Array(S), { gain: .85, min: 1, max: 12 }); L.scene.add(web);
  const here = knots.slice().sort((a, b) => a.length() - b.length())[0], pick = (x, y, z) => knots.slice().sort((a, b) => a.distanceTo(new THREE.Vector3(x, y, z)) - b.distanceTo(new THREE.Vector3(x, y, z)))[0].toArray();
  L.add('gate_galaxies', { node: makeGlow(3.4, [.6, .8, 1], 1.5, 3.6), update(t, _s, cam) { this.node.quaternion.copy(cam.quaternion); this.node.scale.setScalar(3.4 + .5 * Math.sin(t * 2.4)); } }, 3, here.toArray(), { gate: 'galaxies', label: 'Aquí estamos' });
  L.add('web', { node: new THREE.Group() }, 17, pick(-34, 18, 22), { fill: .95, loose: true });
  L.add('deepfield', makePhoto('deepfield', 13, { count: 5000, depth: .34, seed: 23 }), 11.5, [32, 36, 12], { photo: true, fill: 1 });
  L.add('einstein', makePhoto('einstein', 11, { count: 1500, depth: .3, seed: 24 }), 5.5, [-44, -14, 26], { photo: true, fill: .9 });
  const g = new THREE.Group(), hole = makeBlackHole('ton618', 1, .5), halo = makeGlow(26, [.8, .88, 1], .95, 5.2), jet = makeJet(22, 1.5, [.6, .75, 1], true, { from: 1.2 }); hole.frame.add(jet.node); g.add(halo, hole.node);
  L.add('ton618', { node: g, sharpen() {}, update(t, s, cam) { hole.update(t, s, cam); jet.update(t, cam); halo.quaternion.copy(cam.quaternion); } }, 8, [40, -30, -16], { hole: true, fill: .84, minD: 1.55, focusPhi: 1.34 });
  // MoM-z14 is only a small warm smudge in the Webb image, so it is drawn as one.
  const smudge = new THREE.Group(), s1 = makeGlow(4.2, [1, .8, .36], 1.35, 4), s2 = makeGlow(2.2, [1, .22, .12], .95, 4); s1.scale.set(4.6, 3.4, 1); s2.position.set(.35, .95, .1); smudge.add(s1, s2);
  L.add('momz14', { node: smudge, update(t, _s, cam) { smudge.quaternion.copy(cam.quaternion); } }, 2.6, [-30, -42, -34], { fill: .6 });
  L.exitAt = 'gate_galaxies';
  return L;
}
const BUILDERS = { solar: buildSolar, stars: buildStars, milky: buildMilky, galaxies: buildGalaxies, universe: buildUniverse };
