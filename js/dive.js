// Diving from orbit down to the ground. Every place is a chain of real photographs, each one
// sharper and smaller than the last, laid on top of each other so the zoom never stops.
// One unit is one kilometre; x points east and z points south.
const KM = .001;
const RADIUS = { earth: 6371, moon: 1737.4, mars: 3389.5, jupiter: 69911, pluto: 1188.3 };
// Mountains are stretched a little so their shape reads on a small screen; Olympus Mons is so wide that it needs more.
const STRETCH = { galapagos: 1.35, canyon: 1.25, fuji: 1.2, erebus: 1.25, olympus: 3 };

async function openPhoto(url, max) {
  const res = await fetch(url); if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const img = new Image(), src = URL.createObjectURL(await res.blob()); await new Promise((ok, bad) => { img.onload = ok; img.onerror = bad; img.src = src; }); URL.revokeObjectURL(src);
  let from = img; if (img.width > max) { from = document.createElement('canvas'); from.width = from.height = max; from.getContext('2d').drawImage(img, 0, 0, max, max); }
  const t = new THREE.Texture(from); t.anisotropy = LOW_POWER ? 2 : 8; t.needsUpdate = true; t.size = from.width; return t;
}
const PATCH_VERT = 'varying vec2 vUv,vP; void main(){ vUv=uv; vP=position.xz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }';
const PATCH_FRAG = `uniform sampler2D map; uniform float a,soft; uniform vec3 hole; varying vec2 vUv,vP;
  void main(){ vec2 q=abs(vUv*2.-1.),h=abs(vP-hole.xy); if(max(h.x,h.y)<hole.z) discard; float k=a*(soft>0.?smoothstep(0.,soft,1.-max(q.x,q.y)):1.); gl_FragColor=vec4(texture2D(map,vUv).rgb,k); }`;

function buildDive(id) {
  const P = PLACES[id]; if (id === 'canyon') P.steep = .38; // between its walls the river only shows from above
  const L = new Level(id, { home: 1, min: .01, max: 1, phi: .02, theta: 0 }), R = RADIUS[P.host], tall = STRETCH[id] || 1;
  L.dive = P; L.radius = R; L.top = R * .42; L.low = id === 'yantzaza' ? .02 : 0; let relief = null, awake = false;
  // Height of the ground in kilometres; it melts into the flat photos at the edge of the known area.
  L.ground = (x, z) => {
    if (!relief) return 0; const [half, n, lo, hi, flat] = P.rise, h = half * KM, u = (x / h + 1) / 2 * (n - 1), v = (z / h + 1) / 2 * (n - 1); if (u < 0 || v < 0 || u >= n - 1 || v >= n - 1) return 0;
    const i = u | 0, j = v | 0, a = u - i, b = v - j, g = (r, c) => relief[r * n + c], y = (g(j, i) * (1 - a) + g(j, i + 1) * a) * (1 - b) + (g(j + 1, i) * (1 - a) + g(j + 1, i + 1) * a) * b;
    return (lo + y / 65535 * (hi - lo) - flat) * KM * tall * smooth(1, .72, Math.max(Math.abs(x), Math.abs(z)) / h);
  };
  const bumpy = !!P.rise;
  const photos = L.photos = P.patches.map(([x, y, h], i) => {
    const p = { i, x: x * KM, z: -y * KM, h: h * KM, a: 0, px: 1024, asked: false, tex: null };
    const u = p.u = { map: { value: Tex.blank }, a: { value: 0 }, soft: { value: i ? .07 : 0 }, hole: { value: new THREE.Vector3(0, 0, -1) } };
    p.mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ uniforms: u, vertexShader: PATCH_VERT, fragmentShader: PATCH_FRAG, transparent: true, depthTest: bumpy, depthWrite: bumpy, polygonOffset: true, polygonOffsetFactor: -i * 2, polygonOffsetUnits: -i * 8 }));
    p.mesh.frustumCulled = false; p.mesh.renderOrder = i; p.mesh.visible = false; L.scene.add(p.mesh); return p;
  });
  const shape = p => {
    const inside = relief && p.h < P.rise[0] * KM * 2.5, seg = inside ? (LOW_POWER ? 96 : 160) : 1, g = new THREE.PlaneGeometry(2 * p.h, 2 * p.h, seg, seg); g.rotateX(-Math.PI / 2); g.translate(p.x, 0, p.z);
    if (inside) { const q = g.attributes.position; for (let i = 0; i < q.count; i++) q.setY(i, L.ground(q.getX(i), q.getZ(i))); } p.mesh.geometry.dispose(); p.mesh.geometry = g;
  };
  photos.forEach(shape);
  const main = L.add(id, { node: new THREE.Group() }, P.view * KM * .3, [0, 0, 0], { view: P.view * KM, main: true, fill: 1 });
  for (const [k, [x, y, v]] of Object.entries(P.spots)) L.add(k, { node: new THREE.Group() }, v * KM * .34, [x * KM, 0, -y * KM], { view: v * KM, nearTo: v * KM * 60, fill: 1 });
  L.main = main; L.reach = Math.max(P.view * KM * 1.3, ...Object.values(P.spots).map(([x, y, v]) => (Math.hypot(x, y) + v * 1.5) * KM)); const extras = []; if (EXTRAS[id]) EXTRAS[id](L, extras); L.scene.traverse(o => { if (o.renderOrder >= 50) o.material.transparent = true; }); // so they are drawn after the photos
  const settle = () => { for (const it of L.items) if (!it.fixed) it.pos.y = L.ground(it.pos.x, it.pos.z); };
  const ask = p => { if (p.asked) return Promise.resolve(); p.asked = true; return openPhoto(`places/${id}_${p.i}.webp`, LOW_POWER && !(L.low && p.i === photos.length - 1) ? 1024 : 2048).then(t => { if (!awake) { t.dispose(); return; } p.tex = t; p.px = t.size; p.u.map.value = t; }).catch(() => { p.asked = false; }); };
  L.wake = () => {
    if (awake) return; awake = true; const centred = photos.filter(p => !p.x && !p.z), next = () => { const p = centred.find(q => !q.asked); if (p && awake) ask(p).then(next); }; next(); next(); next();
    if (P.rise && !relief) fetch(`places/${id}_rise.bin`).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).then(b => { relief = new Uint16Array(b); photos.forEach(shape); settle(); }).catch(() => {});
    for (const e of extras) if (e.wake) e.wake();
  };
  // Photos are heavy: a place forgets them as soon as the child leaves.
  L.sleep = () => { awake = false; for (const p of photos) { if (p.tex) p.tex.dispose(); p.tex = null; p.u.map.value = Tex.blank; p.asked = false; p.a = 0; p.mesh.visible = false; } };
  L.tick((t, dt, cam) => {
    const G = L.rig, v = Math.exp(G.ld) * .414, k = 1 - Math.exp(-dt * 4);
    for (const p of photos) {
      const r = p.h / v, far = Math.hypot(p.x - G.tgt.x, p.z - G.tgt.z) > p.h * 2.2 + v * 3; if (awake && !p.asked && r > .035 && !far) ask(p);
      const want = p.tex && !far ? (p.i ? smooth(.045, .13, r) : 1) : 0; p.a += (want - p.a) * k; if (p.a > .995) p.a = 1; p.u.a.value = p.a; p.mesh.visible = p.a > .004; p.u.hole.value.z = -1;
    }
    // On relief, the wide photo is cut away under the sharp one, so the two never fight for the same spot.
    if (bumpy) for (const p of photos) { const q = photos.filter(o => o.i > p.i && !o.x && !o.z && o.a === 1)[0]; if (q) p.u.hole.value.set(q.x, q.z, q.h * .9); }
    for (const e of extras) if (e.update) e.update(t, dt, v, cam);
  });
  return L;
}

// ---------- things that stand on the photos ----------
const EXTRAS = {
  yantzaza(L, extras) {
    const town = new THREE.Group(); town.visible = false; L.scene.add(town, new THREE.HemisphereLight(0xe8f1ff, 0x6d7a55, 2.1)); const sun = new THREE.DirectionalLight(0xfff0d8, 2.2); sun.position.set(-.45, 1, -.32); L.scene.add(sun);
    const grow = { value: 0 }; let cars = null, asked = false, flies = null;
    const tree = L.add('gate_micro', { node: bigTree() }, .0045, [-.071, 0, .301], { gate: 'micro', label: 'Entrar en una hoja', view: .011, nearTo: 1.1, aim: new THREE.Vector3(0, .007, 0) }); tree.fixed = true; tree.node.visible = false;
    extras.push({
      wake() { if (asked) return; asked = true; fetch('places/yantzaza_town.bin').then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).then(b => { const T = buildTown(new Int16Array(b), grow); T.group.traverse(o => { if (o.material) o.material.transparent = true; }); town.add(T.group); cars = T.cars; flies = T.flies; }).catch(() => { asked = false; }); },
      update(t, dt, v) { const up = 1 - smooth(.75, 1.9, v); grow.value += (up - grow.value) * (1 - Math.exp(-dt * 3)); town.visible = grow.value > .01; tree.node.visible = town.visible; tree.node.scale.setScalar(Math.max(.01, grow.value)); if (town.visible && cars) { cars.mesh.visible = v < .55; if (cars.mesh.visible) cars.update(t); flies.visible = v < .3; flies.position.y = .0012 * Math.sin(t * .7); flies.rotation.y = Math.sin(t * .11) * .004; } },
    });
  },
  giza(L) {
    // True sizes and positions, in metres: base, height, east, north.
    const T = [[230.3, 138.8, 193, 295], [215.3, 136.4, -135, -55], [104.6, 61, -374, -443]], stone = cap => new THREE.ShaderMaterial({ uniforms: { cap: { value: cap } }, vertexShader: 'varying vec3 p,n; void main(){ p=position; n=normal; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `uniform float cap; varying vec3 p,n; float h(vec2 q){ return fract(sin(dot(q,vec2(41.3,289.1)))*43758.5); }
        void main(){ float y=p.y*1000.,row=floor(y/1.5),x=(abs(n.x)>abs(n.z)?p.z:p.x)*1000.; float w=fwidth(y/1.5); float b=mix(h(vec2(row,floor(x/2.4+h(vec2(row,3.))*2.)))*.24+.82,.94,smoothstep(.2,.9,w)); float seam=mix(smoothstep(0.,.18,fract(y/1.5)),.92,smoothstep(.2,.9,w)); vec3 c=vec3(.86,.72,.50)*b*(.72+.28*seam); if(p.y>cap) c=vec3(.93,.85,.70)*(.95+.05*b); c*=.56+.60*max(dot(normalize(n),normalize(vec3(-.55,.62,.56))),0.); gl_FragColor=vec4(c,1.); }` });
    for (const [b, h, x, y] of T) { const a = b / 2 * KM, H = h * KM, q = [[-a, a], [a, a], [a, -a], [-a, -a]], pos = [], nor = []; for (let i = 0; i < 4; i++) { const [x0, z0] = q[i], [x1, z1] = q[(i + 1) % 4], n = new THREE.Vector3((x0 + x1) / 2, 0, (z0 + z1) / 2).normalize().multiplyScalar(H).setY(a).normalize(); pos.push(x0, 0, z0, x1, 0, z1, 0, H, 0); for (let k = 0; k < 3; k++) nor.push(n.x, n.y, n.z); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); const m = new THREE.Mesh(g, stone(h > 130 && b < 220 ? H * .78 : 9)); m.position.set(x * KM, 0, -y * KM); m.renderOrder = 60; L.scene.add(m); }
    L.main.aim = new THREE.Vector3(-.03, .05, .02);
  },
};
function bigTree() {
  const g = new THREE.Group(), r = seeded(5), bark = new THREE.Mesh(new THREE.CylinderGeometry(.0004, .0008, .0062, 8), new THREE.MeshLambertMaterial({ color: 0x6b4a30 })), leaf = new THREE.IcosahedronGeometry(1, 2), p = leaf.attributes.position; bark.position.y = .0031; g.add(bark);
  for (let i = 0; i < p.count; i++) { const k = 1 + .12 * Math.sin(p.getX(i) * 7) * Math.cos(p.getZ(i) * 6 + p.getY(i) * 5); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); } leaf.setAttribute('normal', new THREE.BufferAttribute(p.array.slice(), 3)); leaf.normalizeNormals();
  for (let i = 0; i < 9; i++) { const a = r() * TAU, d = i ? .0027 : 0, m = new THREE.Mesh(leaf, new THREE.MeshLambertMaterial({ color: new THREE.Color().setHSL(.27 + r() * .05, .55, .3 + r() * .1) })); m.scale.setScalar(.0021 + r() * .0009); m.position.set(Math.cos(a) * d, .0072 + r() * .0024, Math.sin(a) * d); g.add(m); }
  g.traverse(o => { if (o.isMesh) o.renderOrder = 70; }); return g;
}

// Yantzaza: every block has the outline and position of a real building; heights are estimates.
function buildTown(D, grow) {
  const group = new THREE.Group(), r = seeded(77), pos = [], nor = [], col = [], uv = [], M = KM / 10; let k = 0;
  const rgb = c => [(c >> 10 & 31) / 31, (c >> 5 & 31) / 31, (c & 31) / 31], tri = (a, b, c, n, q, ua, ub, uc) => { for (const [p, u] of [[a, ua], [b, ub], [c, uc]]) { pos.push(p[0], p[1], p[2]); nor.push(n[0], n[1], n[2]); col.push(q[0], q[1], q[2]); uv.push(u[0], u[1]); } };
  const up = [0, 1, 0], none = [0, -1], flatN = (a, b, c) => { const n = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2])).normalize(); return n.y < 0 ? [-n.x, -n.y, -n.z] : [n.x, n.y, n.z]; }, roofTri = (a, b, c, q) => tri(a, b, c, flatN(a, b, c), q, none, none, none);
  for (let i = D[k++]; i > 0; i--) {
    const n = D[k++], h = D[k++] * M, roof = rgb(D[k++]), wall = rgb(D[k++]), kind = D[k++], g = []; for (let j = 0; j < n; j++) g.push([D[k++] * M, -D[k++] * M]);
    let along = 0; for (let j = 0; j < n; j++) { const [x0, z0] = g[j], [x1, z1] = g[(j + 1) % n], l = Math.hypot(x1 - x0, z1 - z0) || 1e-9, nn = [-(z1 - z0) / l, 0, (x1 - x0) / l], a = [x0, 0, z0], b = [x1, 0, z1], c = [x1, h, z1], d = [x0, h, z0], u0 = along / KM, u1 = (along + l) / KM, y = h / KM; tri(a, b, c, nn, wall, [u0, 0], [u1, 0], [u1, y]); tri(a, c, d, nn, wall, [u0, 0], [u1, y], [u0, y]); along += l; }
    const len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (n === 4 && (kind === 1 || kind === 3 || (kind === 2 && i % 2))) {
      const q = len(g[0], g[1]) >= len(g[1], g[2]) ? g : [g[1], g[2], g[3], g[0]], short = len(q[1], q[2]), S = kind === 2 ? 6 : 2, P = (e, f, u, y) => [mix(e[0], f[0], u), y, mix(e[1], f[1], u)], top = u => h + (kind === 2 ? .2 * short * Math.sin(Math.PI * u) : .27 * short * (1 - Math.abs(2 * u - 1)));
      for (let s = 0; s < S; s++) { const u = s / S, w = (s + 1) / S, a = P(q[1], q[2], u, top(u)), b = P(q[1], q[2], w, top(w)), c = P(q[0], q[3], w, top(w)), d = P(q[0], q[3], u, top(u)); roofTri(a, b, c, roof); roofTri(a, c, d, roof); const e = [-(q[2][1] - q[1][1]) / short, 0, (q[2][0] - q[1][0]) / short]; for (const [A, B, m] of [[a, b, 1], [d, c, -1]]) { const A0 = [A[0], h, A[2]], B0 = [B[0], h, B[2]]; tri(A0, B0, B, [e[0] * m, 0, e[2] * m], wall, none, none, none); tri(A0, B, A, [e[0] * m, 0, e[2] * m], wall, none, none, none); } }
    } else { const pts = g.map(p => new THREE.Vector2(p[0], p[1])); for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(pts, [])) tri([...[g[a][0], h, g[a][1]]], [g[b][0], h, g[b][1]], [g[c][0], h, g[c][1]], up, roof, none, none, none); }
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Int8BufferAttribute(nor.map(v => Math.round(v * 127)), 3, true)); geo.setAttribute('tone', new THREE.Uint8BufferAttribute(col.map(v => Math.round(v * 255)), 3, true)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const houses = new THREE.Mesh(geo, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { grow }, vertexShader: 'attribute vec3 tone; uniform float grow; varying vec3 vN,vC; varying vec2 vUv; void main(){ vN=normal; vC=tone; vUv=uv; vec3 p=position; p.y*=grow; gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.); }',
    fragmentShader: `varying vec3 vN,vC; varying vec2 vUv; void main(){ vec3 n=normalize(vN),c=vC; float l=.60+.50*max(dot(n,normalize(vec3(-.45,1.,-.32))),0.)-.10*step(.5,-n.x*.6-n.z*.8);
      if(vUv.y>=0.){ vec2 q=vec2(vUv.x/2.7,vUv.y/3.1),w=fwidth(q),f=fract(q); float a=smoothstep(.26-w.x,.26+w.x,f.x)*smoothstep(.74+w.x,.74-w.x,f.x)*smoothstep(.36-w.y,.36+w.y,f.y)*smoothstep(.76+w.y,.76-w.y,f.y)*(1.-smoothstep(.25,.7,max(w.x,w.y))); c=mix(c,vec3(.20,.27,.34),a*.85); c*=.93+.07*smoothstep(0.,.5,vUv.y); }
      gl_FragColor=vec4(c*l,1.); }` }));
  houses.renderOrder = 60; houses.frustumCulled = false; group.add(houses);

  // Streets, drawn as shapes so their edges stay crisp very close to the ground.
  const rp = [], rc = [], tones = [[.40, .40, .42], [.71, .635, .49], [.735, .705, .65]], lanes = [];
  for (let i = D[k++]; i > 0; i--) {
    const n = D[k++], w = D[k++] * M / 2, s = D[k++], bridge = D[k++], g = []; for (let j = 0; j < n; j++) g.push([D[k++] * M, -D[k++] * M]); const y = .00004 + s * .00001 + (bridge ? .0008 : 0); let total = 0;
    for (let j = 0; j < n - 1; j++) { const [x0, z0] = g[j], [x1, z1] = g[j + 1], l = Math.hypot(x1 - x0, z1 - z0) || 1e-9, a = -(z1 - z0) / l * w, b = (x1 - x0) / l * w, ex = (x1 - x0) / l * w * .5, ez = (z1 - z0) / l * w * .5; total += l; const q = [[x0 + a - ex, z0 + b - ez], [x0 - a - ex, z0 - b - ez], [x1 - a + ex, z1 - b + ez], [x1 + a + ex, z1 + b + ez]]; for (const v of [0, 1, 2, 0, 2, 3]) { rp.push(q[v][0], y, q[v][1]); rc.push(...tones[s]); } }
    if (w > .003 && total > .12 && s !== 1) lanes.push({ g, w, total, y });
  }
  const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); rg.setAttribute('color', new THREE.Float32BufferAttribute(rc, 3)); const roads = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, depthWrite: false })); roads.renderOrder = 55; roads.frustumCulled = false; group.add(roads);

  const count = D[k++], keep = LOW_POWER ? 2 : 1, tg = roundBush(), trees = new THREE.InstancedMesh(tg, new THREE.MeshLambertMaterial({ color: 0xffffff }), Math.ceil(count / keep)), m = new THREE.Matrix4(), c = new THREE.Color(), q = new THREE.Quaternion(); let at = 0; const spots = [];
  for (let i = 0; i < count; i++) { const x = D[k++] * M, z = -D[k++] * M, s = D[k++] * M; if (i % keep) continue; m.compose(new THREE.Vector3(x, s * .95, z), q.setFromEuler(new THREE.Euler(r() * 3, r() * 6, 0)), new THREE.Vector3(s, s * (.85 + r() * .4), s)); trees.setMatrixAt(at, m); trees.setColorAt(at++, c.setHSL(.24 + r() * .09, .42 + r() * .2, .22 + r() * .13)); spots.push([x, s, z]); }
  trees.renderOrder = 61; trees.frustumCulled = false; group.add(trees);

  // A few cars go up and down the real streets.
  const N = LOW_POWER ? 26 : 60, car = new THREE.InstancedMesh(carShape(), new THREE.MeshLambertMaterial({ vertexColors: true }), N), runs = Array.from({ length: N }, () => ({ lane: lanes[r() * lanes.length | 0], at: r() * 40, v: .006 + r() * .005 })), paint = [0xd8d8dc, 0xc23b34, 0x2f5fa8, 0xf2c230, 0x3b3f45, 0xffffff, 0x4a8c55]; runs.forEach((_, i) => car.setColorAt(i, c.setHex(paint[r() * paint.length | 0]))); car.renderOrder = 62; car.frustumCulled = false; group.add(car); const unit = new THREE.Vector3(1, 1, 1), spin = new THREE.Vector3(0, 1, 0);
  const cars = { mesh: car, update(t) { runs.forEach((o, i) => { const { g, w, total, y } = o.lane; let s = (o.at + t * o.v / total) % 2, back = s > 1; s = (back ? 2 - s : s) * total; let j = 0, l = 0; for (; j < g.length - 1; j++) { l = Math.hypot(g[j + 1][0] - g[j][0], g[j + 1][1] - g[j][1]); if (s <= l || j === g.length - 2) break; s -= l; } const f = Math.min(1, s / (l || 1)), dx = (g[j + 1][0] - g[j][0]) / (l || 1) * (back ? -1 : 1), dz = (g[j + 1][1] - g[j][1]) / (l || 1) * (back ? -1 : 1); m.compose(new THREE.Vector3(mix(g[j][0], g[j + 1][0], f) - dz * w * .45, y, mix(g[j][1], g[j + 1][1], f) + dx * w * .45), q.setFromAxisAngle(spin, Math.atan2(dx, dz)), unit); car.setMatrixAt(i, m); }); car.instanceMatrix.needsUpdate = true; } };

  // Yantzaza means valley of the fireflies, so a few of them float between the trees.
  const F = Math.min(spots.length, LOW_POWER ? 160 : 420), fp = new Float32Array(F * 3), fc = new Float32Array(F * 3), fs = new Float32Array(F); for (let i = 0; i < F; i++) { const [x, s, z] = spots[i * 3 % spots.length]; fp.set([x + (r() - .5) * .012, s + r() * .006, z + (r() - .5) * .012], i * 3); fc.set([1, .92, .35], i * 3); fs[i] = .0007; } const flies = makePoints(fp, fc, fs, { gain: .9, min: 1.5, max: 10 }); flies.renderOrder = 80; group.add(flies);
  return { group, cars, flies };
}
function roundBush() { const g = new THREE.IcosahedronGeometry(1, 1); g.setAttribute('normal', new THREE.BufferAttribute(g.attributes.position.array.slice(), 3)); g.normalizeNormals(); return g; }
function carShape() {
  const parts = [[[1.75, .75, 4.1], [0, .62, 0], 1], [[1.55, .62, 2.1], [0, 1.28, -.15], .28]], pos = [], nor = [], col = [];
  for (const [s, o, c] of parts) { const g = new THREE.BoxGeometry(...s).toNonIndexed(); g.translate(...o); for (let i = 0; i < g.attributes.position.count; i++) { pos.push(g.attributes.position.getX(i) * KM, g.attributes.position.getY(i) * KM, g.attributes.position.getZ(i) * KM); nor.push(g.attributes.normal.getX(i), g.attributes.normal.getY(i), g.attributes.normal.getZ(i)); col.push(c, c, c); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); return g;
}
for (const id of Object.keys(PLACES)) BUILDERS[id] = () => buildDive(id);
