// Size line-up with real proportions: from Pluto to the largest black holes.
const Compare = {
  ids: Object.keys(OBJECTS).filter(i => OBJECTS[i].km).sort((a, b) => OBJECTS[a].km - OBJECTS[b].km),
  at: 0, u: 0, from: 0, p: 1, bodies: new Map(), scene: null, camera: null, light: new THREE.Vector3(-7000, 6500, 9000),
  open(id) {
    if (!this.scene) { this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(30, 1, .01, 4000); this.scene.add(makeSky(.3)); }
    this.at = Math.max(1, this.ids.indexOf(id)); this.u = this.from = this.at; this.p = 1;
  },
  body(i) {
    if (!this.bodies.has(i)) {
      const id = this.ids[i], b = WORLDS[id] ? makePlanet(id, 1) : STARS[id] ? makeStar(id, 1, 1.7) : makeHorizon(1);
      if (b.glowPower) b.glowPower.value = .8; if (id === 'saturn') b.node.rotation.x = .32; if (b.face) b.face(0, 0); b.sharpen(); this.scene.add(b.node); this.bodies.set(i, b);
    }
    return this.bodies.get(i);
  },
  step(d) { const n = clamp(this.at + d, 0, this.ids.length - 1); if (n === this.at) return false; this.from = this.u; this.at = n; this.p = 0; return true; },
  // Layout in units where the ball at position k has radius 1.
  frame(k) { const i = Math.floor(k), f = k - i, km = j => OBJECTS[this.ids[clamp(j, 0, this.ids.length - 1)]].km, S = Math.exp(mix(Math.log(km(i)), Math.log(km(i + 1)), f)), R = j => km(j) / S; return { i, f, R }; },
  update(t, dt, aspect) {
    if (this.p < 1) { this.p = Math.min(1, this.p + dt / 1.5); const e = smooth(0, 1, this.p); this.u = mix(this.from, this.at, e); }
    const { i, f, R } = this.frame(this.u), E = j => R(j) * (this.ids[j] === 'saturn' ? 2.15 : 1), gap = (a, b) => E(a) + E(b) + .16 * Math.min(1, R(Math.max(a, b))), x = { [i]: 0 };
    x[i + 1] = gap(i, i + 1); for (let j = i - 1; j >= 0; j--) x[j] = x[j + 1] - gap(j, j + 1);
    if (i + 2 < this.ids.length) x[i + 2] = x[i + 1] + gap(i + 1, i + 2);
    const view = j => { const a = j > 0 ? x[j - 1] - E(j - 1) : x[j] - E(j), b = x[j] + E(j), w = Math.max((b - a) * 1.12, R(j) * 2.7); return { c: (a + b) / 2, w: Math.max(w, 2 * R(j) / .56 * aspect) }; };
    const A = view(i), B = i + 1 < this.ids.length ? view(i + 1) : A, W = mix(A.w, B.w, f), cx = mix(A.c, B.c, f), cy = mix(R(i), i + 1 < this.ids.length ? R(i + 1) : R(i), f);
    const cam = this.camera; cam.aspect = aspect; cam.updateProjectionMatrix(); const D = W / 2 / (Math.tan(cam.fov * Math.PI / 360) * aspect);
    cam.position.set(cx, cy, D); cam.rotation.set(0, 0, 0); cam.near = D * .02; cam.far = D * 60; cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    for (const [j, b] of this.bodies) b.node.visible = false;
    for (let j = Math.max(0, i - 6); j <= Math.min(this.ids.length - 1, i + 2); j++) {
      const r = R(j); if (r < .002 || (j > this.at + 1 && r > 30) || x[j] === undefined) continue;
      const b = this.body(j); b.node.visible = true; b.node.scale.setScalar(r); b.node.position.set(x[j], r, 0); b.node.updateMatrixWorld(true); b.update(t, this.light, cam);
    }
    this.where = j => new THREE.Vector3(x[j], 0, 0);
  },
  text(i) {
    const id = this.ids[i], km = OBJECTS[id].km, round = n => { const m = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 2); return (n < 10 ? Math.round(n * 10) / 10 : Math.round(n / m) * m).toLocaleString('es-EC'); };
    const hole = OBJECTS[id].kind === 'Agujero negro' ? ' Medimos su esfera negra.' : '';
    if (id === 'earth') return 'Aquí vivimos nosotros.';
    if (id === 'sun') return 'Unas 109 Tierras en fila.';
    if (km < 6371) return id === 'moon' ? 'Más pequeña que la Tierra.' : 'Más pequeño que la Tierra.';
    return (km < 695700 ? `Unas ${round(km / 6371)} Tierras en fila.` : `Unos ${round(km / 695700)} Soles en fila.`) + hole;
  },
};
