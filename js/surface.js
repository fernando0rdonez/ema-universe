// Places you can land on: the Apollo 11 site on the Moon and a robot base on Mars.
// One unit is about one metre. Models are NASA's own, merged into light GLB files.

// ---------- minimal GLB reader (one mesh, no node transforms) ----------
const Models = {
  cache: new Map(),
  load(name) {
    if (!this.cache.has(name)) {
      const job = fetch(`models/${name}.glb`).then(r => { if (!r.ok) throw new Error(`model ${name}: ${r.status}`); return r.arrayBuffer(); }).then(buf => this.parse(buf));
      this.cache.set(name, job); job.catch(() => this.cache.delete(name));
    }
    return this.cache.get(name);
  },
  async parse(buf) {
    const view = new DataView(buf), size = view.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, size))), base = 28 + size;
    const TYPES = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }, N = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
    const read = i => {
      const a = json.accessors[i], v = json.bufferViews[a.bufferView], T = TYPES[a.componentType], n = N[a.type], from = base + (v.byteOffset || 0) + (a.byteOffset || 0), stride = v.byteStride || n * T.BYTES_PER_ELEMENT, out = new T(a.count * n);
      if (stride === n * T.BYTES_PER_ELEMENT) out.set(new T(buf.slice(from, from + out.byteLength))); else { const d = new T(buf.slice(from, from + stride * a.count)), step = stride / T.BYTES_PER_ELEMENT; for (let k = 0; k < a.count; k++) for (let j = 0; j < n; j++) out[k * n + j] = d[k * step + j]; }
      return new THREE.BufferAttribute(out, n, !!a.normalized);
    };
    const texture = async i => {
      const im = json.images[json.textures[i].extensions ? json.textures[i].extensions.EXT_texture_webp.source : json.textures[i].source], v = json.bufferViews[im.bufferView], url = URL.createObjectURL(new Blob([new Uint8Array(buf, base + (v.byteOffset || 0), v.byteLength)], { type: im.mimeType }));
      const img = new Image(); await new Promise((ok, bad) => { img.onload = ok; img.onerror = bad; img.src = url; }); const t = new THREE.Texture(img); t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = LOW_POWER ? 1 : 4; t.needsUpdate = true; return t;
    };
    return Promise.all(json.meshes[0].primitives.map(async p => {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', read(p.attributes.POSITION)); g.setAttribute('normal', read(p.attributes.NORMAL)); g.setAttribute('color', read(p.attributes.COLOR_0)); if (p.attributes.TEXCOORD_0 !== undefined) g.setAttribute('uv', read(p.attributes.TEXCOORD_0)); g.setIndex(read(p.indices));
      const m = json.materials[p.material], ref = m.pbrMetallicRoughness && m.pbrMetallicRoughness.baseColorTexture;
      return { geometry: g, name: m.name, map: ref ? await texture(ref.index) : null };
    }));
  },
};
let shadowsDirty = true;
// size: length of the longest side. The model appears as soon as it has arrived.
function makeModel(name, size, { shine = 26, spec = 0x555555, lift = 0, rotate = 0, later = false } = {}) {
  const g = new THREE.Group(), inner = new THREE.Group(), spin = []; inner.scale.setScalar(size); inner.rotation.y = rotate; inner.position.y = lift; g.add(inner); let asked = false;
  const load = () => { if (asked) return; asked = true; Models.load(name).then(parts => { for (const p of parts) { const mesh = new THREE.Mesh(p.geometry, new THREE.MeshPhongMaterial({ map: p.map, vertexColors: true, shininess: shine, specular: spec, side: THREE.DoubleSide })); mesh.castShadow = mesh.receiveShadow = true; inner.add(mesh); if (p.name.endsWith('_spin')) spin.push(mesh); } shadowsDirty = true; }).catch(() => { asked = false; }); };
  if (!later) load();
  return { node: g, inner, spin, sharpen: load };
}

// ---------- ground ----------
function makeGround({ seed, size, color, dark, craters, dunes = 0, flat = 15, tile = 5 }) {
  const r = seeded(seed), pits = Array.from({ length: craters }, () => { const a = r() * TAU, d = flat + 5 + r() ** .7 * size * .46, w = 1.2 + 11 * r() ** 4; return [Math.cos(a) * d, Math.sin(a) * d, w]; }), o = [r() * 9, r() * 9];
  const height = (x, z) => {
    const d = Math.hypot(x, z), out = smooth(flat * .7, flat * 2.4, d);
    let h = .05 * Math.sin(x * .9 + o[0]) * Math.cos(z * .8) + .025 * Math.sin(x * 2.3 + z * 1.7) + out * (1.1 * Math.sin(x * .061 + o[0]) * Math.cos(z * .053 + o[1]) + .4 * Math.sin(x * .17 + z * .13)) + dunes * out * (1 - Math.abs(Math.sin(x * .11 + .5 * Math.sin(z * .07) + z * .03))) * 1.6 + smooth(size * .2, size * .5, d) * 5 * (.5 + .5 * Math.sin(Math.atan2(z, x) * 5 + o[1]) * Math.sin(Math.atan2(z, x) * 3)) - d * d * .00035;
    for (const [cx, cz, w] of pits) { const e = Math.hypot(x - cx, z - cz) / w; if (e < 1.6) h += w * (e < 1 ? .2 * (e * e - 1) + .05 : .05 * (1.6 - e) / .6); } return h;
  };
  const seg = LOW_POWER ? 130 : 230, geo = new THREE.PlaneGeometry(2, 2, seg, seg); geo.rotateX(-Math.PI / 2); const p = geo.attributes.position, c = new Float32Array(p.count * 3), uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) { const sx = p.getX(i), sz = p.getZ(i), x = Math.sign(sx) * Math.abs(sx) ** 1.7 * size / 2, z = Math.sign(sz) * Math.abs(sz) ** 1.7 * size / 2, k = .5 + .5 * Math.sin(x * .09 + o[1]) * Math.cos(z * .11 + o[0]) * .7; p.setXYZ(i, x, height(x, z), z); uv.setXY(i, x / tile, z / tile); for (let j = 0; j < 3; j++) c[i * 3 + j] = mix(dark[j], color[j], k); }
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3)); geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  // The real regolith photo is sampled at two sizes, which hides that it repeats.
  mat.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', '#ifdef USE_MAP\n vec3 ga=texture2D(map,vMapUv).rgb, gb=texture2D(map,vMapUv.yx*.23+.37).rgb; diffuseColor.rgb*=ga*gb*4.;\n#endif'); };
  Tex.load('regolith').then(t => { const q = t.clone(); q.wrapS = q.wrapT = THREE.RepeatWrapping; q.needsUpdate = true; mat.map = q; mat.needsUpdate = true; }).catch(() => {});
  const mesh = new THREE.Mesh(geo, mat); mesh.receiveShadow = true;
  return { mesh, height };
}
function scatterRocks(L, count, color, seed, flat) {
  const r = seeded(seed), geo = new THREE.SphereGeometry(1, 14, 10), p = geo.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); v.multiplyScalar(.82 + .2 * Math.sin(v.x * 3.1 + 1) * Math.cos(v.y * 2.7) + .13 * Math.sin(v.z * 5.3 + v.x * 4)); p.setXYZ(i, v.x * 1.2, v.y * .7, v.z); } geo.computeVertexNormals();
  const im = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color }), count), m = new THREE.Matrix4(), q = new THREE.Quaternion();
  for (let i = 0; i < count; i++) { const a = r() * TAU, d = flat + r() ** 1.4 * 75, s = .08 + .75 * r() ** 5, x = Math.cos(a) * d, z = Math.sin(a) * d; q.setFromEuler(new THREE.Euler(r() - .5, r() * 6, r() - .5)); m.compose(new THREE.Vector3(x, L.ground(x, z) + s * .2, z), q, new THREE.Vector3(s, s, s)); im.setMatrixAt(i, m); }
  im.castShadow = im.receiveShadow = true; im.frustumCulled = false; L.scene.add(im);
}
function surfaceLight(L, dir, power, ambient, span) {
  L.sun = new THREE.Vector3(...dir).multiplyScalar(1000); const s = new THREE.DirectionalLight(0xfff6e8, power); s.position.set(...dir).normalize().multiplyScalar(60); s.castShadow = true;
  const c = s.shadow.camera; c.left = c.bottom = -span; c.right = c.top = span; c.near = 5; c.far = 130; s.shadow.mapSize.setScalar(LOW_POWER ? 1024 : 2048); s.shadow.bias = -.0012; s.shadow.normalBias = .03; L.scene.add(s, s.target, ambient);
}
const canvasTexture = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t; };

function buildApollo() {
  const L = new Level('apollo', { home: 24, min: 2, max: 46, phi: 1.3, theta: -.35 }); L.surface = true; L.center.set(0, 2.4, 0); L.phMax = 1.5;
  const G = makeGround({ seed: 11, size: 320, color: [.70, .69, .67], dark: [.52, .51, .5], craters: 70 }); L.ground = G.height; L.scene.add(G.mesh);
  surfaceLight(L, [-.72, .42, .62], 4.6, new THREE.HemisphereLight(0x59606e, 0x4a4743, 1.15), 17); scatterRocks(L, LOW_POWER ? 90 : 240, 0x8b8884, 3, 11);
  const y = (x, z) => G.height(x, z), P = (x, z, up = 0) => [x, y(x, z) + up, z];
  const lm = makeModel('eagle', 9.2, { shine: 60, spec: 0x8a7a4a }); L.add('eagle', { node: lm.node, sharpen: lm.sharpen }, 4.6, P(0, 0, 0), { aim: new THREE.Vector3(0, 3.4, 0), fill: .92, focusTheta: -.15, focusPhi: 1.32 });
  const man = makeModel('astronaut', 2.1, { shine: 12, rotate: -.35 }); L.add('astronaut', { node: man.node, sharpen: man.sharpen }, 1.15, P(6.1, 5.2, -.02), { aim: new THREE.Vector3(0, 1.05, 0), fill: .78, focusTheta: -.2, focusPhi: 1.4 });

  // The boot print is the real photograph, laid on the ground.
  const decal = (s, x, z, a, up = .02) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(s, s), printMat); m.rotation.set(-Math.PI / 2, 0, a); m.position.set(x, y(x, z) + up, z); m.receiveShadow = false; return m; };
  const printMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: 0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }); Tex.load('bootprint').then(t => { printMat.map = t; printMat.opacity = 1; printMat.needsUpdate = true; }).catch(() => {});
  const print = new THREE.Group(), big = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.7), printMat); big.rotation.set(-Math.PI / 2, 0, .4); print.add(big); L.add('bootprint', { node: print }, .72, P(1.4, 8.2, .09), { fill: .8, focusPhi: .5, focusTheta: .1 });
  const steps = [[[2.2, 5.2], [5.4, 5.6]], [[-1.4, 5.4], [-6.2, 5.6]], [[-4.4, 1.6], [-7.1, -2.2]], [[5.6, 6.4], [2.6, 8.4]]];
  for (const [[ax, az], [bx, bz]] of steps) { const d = Math.hypot(bx - ax, bz - az), n = Math.round(d / .62), dir = Math.atan2(bx - ax, bz - az); for (let i = 0; i <= n; i++) { const u = i / n, side = i % 2 ? .17 : -.17; L.scene.add(decal(.62, mix(ax, bx, u) + Math.cos(dir) * side, mix(az, bz, u) - Math.sin(dir) * side, dir + Math.PI + .1 * side)); } }

  const flag = new THREE.Group(), metal = new THREE.MeshPhongMaterial({ color: 0xd8d8d8, shininess: 80 }), pole = new THREE.Mesh(new THREE.CylinderGeometry(.028, .028, 2.5, 10), metal), rod = new THREE.Mesh(new THREE.CylinderGeometry(.018, .018, 1.55, 8), metal); pole.position.y = 1.25; rod.rotation.z = Math.PI / 2; rod.position.set(.77, 2.44, 0);
  const cloth = new THREE.PlaneGeometry(1.5, .95, 40, 12), cp = cloth.attributes.position; for (let i = 0; i < cp.count; i++) { const u = cp.getX(i) / 1.5 + .5, v = cp.getY(i) / .95 + .5; cp.setZ(i, (.055 * Math.sin(u * 17 + v) + .03 * Math.sin(u * 31)) * (1.1 - v * .45)); } cloth.computeVertexNormals();
  const stripes = canvasTexture(760, 400, (g, w, h) => { for (let i = 0; i < 13; i++) { g.fillStyle = i % 2 ? '#f4f1ea' : '#b22a38'; g.fillRect(0, i * h / 13, w, h / 13 + 1); } g.fillStyle = '#2f3a6b'; g.fillRect(0, 0, w * .4, h * 7 / 13); g.fillStyle = '#fff'; for (let r = 0; r < 9; r++) for (let c = 0; c < (r % 2 ? 5 : 6); c++) { const X = w * .4 * ((r % 2 ? 2 : 1) + c * 2) / 12, Y = h * 7 / 13 * (r + 1) / 10; g.beginPath(); for (let k = 0; k < 10; k++) { const q = k % 2 ? 4 : 9.5, a = k * Math.PI / 5 - Math.PI / 2; g.lineTo(X + Math.cos(a) * q, Y + Math.sin(a) * q); } g.fill(); } });
  const sheet = new THREE.Mesh(cloth, new THREE.MeshLambertMaterial({ map: stripes, side: THREE.DoubleSide })); sheet.position.set(.78, 1.95, 0); flag.add(pole, rod, sheet); flag.rotation.y = .1; flag.traverse(o => { o.castShadow = true; }); L.add('flag', { node: flag }, 1.35, P(-6.6, 4.6), { aim: new THREE.Vector3(.5, 1.35, 0), fill: .82, focusTheta: -.1, focusPhi: 1.42 });

  // Laser mirror: a hundred small corner reflectors that send light straight back to Earth.
  const mirror = new THREE.Group(), face = canvasTexture(512, 512, (g, w) => { g.fillStyle = '#b9bdc4'; g.fillRect(0, 0, w, w); for (let i = 0; i < 100; i++) { const X = (i % 10 + .5) * w / 10, Y = ((i / 10 | 0) + .5) * w / 10, q = g.createRadialGradient(X - 5, Y - 6, 2, X, Y, 20); q.addColorStop(0, '#f4fbff'); q.addColorStop(.5, '#7f97b8'); q.addColorStop(1, '#2a3346'); g.fillStyle = q; g.beginPath(); g.arc(X, Y, 19, 0, 7); g.fill(); } });
  const panel = new THREE.Mesh(new THREE.BoxGeometry(1.1, .12, 1.1), [metal, metal, new THREE.MeshPhongMaterial({ map: face, shininess: 120, specular: 0x99aacc }), metal, metal, metal]); panel.position.y = .55; panel.rotation.x = .5; const foot = new THREE.Mesh(new THREE.BoxGeometry(1.2, .06, 1), metal), leg = new THREE.Mesh(new THREE.BoxGeometry(.9, .5, .08), metal); foot.position.y = .06; leg.position.set(0, .3, -.3); mirror.add(panel, foot, leg); mirror.traverse(o => { o.castShadow = o.receiveShadow = true; });
  L.add('mirror', { node: mirror }, .85, P(-7.4, -3.4), { aim: new THREE.Vector3(0, .45, 0), fill: .72, focusTheta: -.3, focusPhi: 1.08 });

  const earth = makePlanet('earth', 13); L.add('earthrise', { node: earth.node, sharpen: earth.sharpen, update: t => earth.update(t, L.sun) }, 13, [-52, 36, -165], { eye: [-7, 1.9, 17], fill: 1 });
  return L;
}

function buildMars() {
  const L = new Level('marsbase', { home: 17, min: 1.6, max: 36, phi: 1.33, theta: .5 }); L.surface = true; L.center.set(0, 1.2, 0); L.phMax = 1.5;
  const G = makeGround({ seed: 29, size: 340, color: [.76, .49, .34], dark: [.55, .34, .24], craters: 26, dunes: .8, flat: 10, tile: 4 }); L.ground = G.height; L.scene.add(G.mesh); L.scene.fog = new THREE.Fog(0xc79a72, 45, 190);
  surfaceLight(L, [.62, .62, .5], 3.7, new THREE.HemisphereLight(0xe0b890, 0x7a4a34, 1.9), 13); scatterRocks(L, LOW_POWER ? 140 : 380, 0x8a5136, 5, 4.5);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), new THREE.ShaderMaterial({ side: THREE.BackSide, depthTest: false, depthWrite: false, uniforms: { sun: { value: L.sun.clone().normalize() } }, vertexShader: 'varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position=p.xyww; }', fragmentShader: 'uniform vec3 sun; varying vec3 d; void main(){ vec3 n=normalize(d); float h=clamp(n.y,0.,1.); vec3 c=mix(vec3(.80,.62,.46),vec3(.52,.36,.27),pow(h,.55)); float s=max(dot(n,sun),0.); c+=vec3(.42,.52,.66)*pow(s,18.)*.55+vec3(1.)*smoothstep(.9992,.9996,s); gl_FragColor=vec4(c,1.); }' })); sky.frustumCulled = false; sky.renderOrder = -10; L.scene.add(sky);
  const P = (x, z) => [x, G.height(x, z), z];
  const rover = makeModel('perseverance', 3.3, { rotate: .5 }); L.add('perseverance', { node: rover.node, sharpen: rover.sharpen }, 1.6, P(0, 0), { aim: new THREE.Vector3(0, 1, 0), fill: .92, focusTheta: .75, focusPhi: 1.25 });
  const heli = makeModel('ingenuity', 1.5, { rotate: -.5 }), at = P(4.6, 3.4); L.add('ingenuity', { node: heli.node, sharpen: heli.sharpen, update(t) {
    // Short hops: lift off, hover, land.
    const c = (t % 16) / 16, up = calm ? 0 : smooth(.12, .3, c) * (1 - smooth(.72, .92, c)); heli.node.position.y = at[1] + up * 1.5; heli.inner.rotation.z = Math.sin(t * 1.3) * .03 * up; heli.spin.forEach(m => { m.rotation.y = t * (up > .001 || (c > .05 && c < .95) ? 31 : 1.5); });
  } }, .75, at, { aim: new THREE.Vector3(0, 1.25, 0), fill: .54, focusTheta: .7, focusPhi: 1.36 });
  // Wheel tracks behind the rover.
  const track = new THREE.MeshBasicMaterial({ color: 0x5b3020, transparent: true, opacity: .3, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  for (let i = 0; i < 90; i++) for (const s of [-1.05, 1.05]) { const u = i * .24 + 1.4, a = .5 + u * .02, x = -Math.sin(a) * u + Math.cos(a) * s, z = -Math.cos(a) * u - Math.sin(a) * s, m = new THREE.Mesh(trackGeo, track); m.rotation.set(-Math.PI / 2, 0, a); m.position.set(x, G.height(x, z) + .015, z); L.scene.add(m); }
  return L;
}
const trackGeo = new THREE.PlaneGeometry(.38, .13);
BUILDERS.apollo = buildApollo; BUILDERS.marsbase = buildMars;
