// Textures, shaders and builders for everything that floats in the universe.
// Colours are handled display-referred (no colour management), so what a shader writes is what you see.
THREE.ColorManagement.enabled = false;

const LOW_POWER = /Android TV|GoogleTV|AFT[A-Z]|BRAVIA|SmartTV|SMART-TV|Tizen|Web0S|WebOS|HbbTV|CrKey|\bTV\b/i.test(navigator.userAgent)
  || (navigator.deviceMemory && navigator.deviceMemory <= 2);
const TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const mix = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Small seeded generator, so the universe looks the same on every visit.
function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const gauss = r => Math.sqrt(-2 * Math.log(1 - r() * 0.9999)) * Math.cos(TAU * r());

// ---------- textures ----------
const Tex = {
  cache: new Map(), images: new Map(), bytes: 0, max: LOW_POWER ? 2048 : 4096,
  blank: (() => { const t = new THREE.DataTexture(new Uint8Array([40, 40, 44, 255]), 1, 1); t.needsUpdate = true; return t; })(),
  load(name) {
    if (this.cache.has(name)) return this.cache.get(name);
    const job = (async () => {
      const res = await fetch(`tex/${name}.webp`);
      if (!res.ok) throw new Error(`texture ${name}: ${res.status}`);
      const blob = await res.blob(); this.bytes += blob.size;
      const img = new Image(); const url = URL.createObjectURL(blob);
      await new Promise((ok, bad) => { img.onload = ok; img.onerror = bad; img.src = url; });
      let src = img;
      if (img.width > this.max) {
        src = document.createElement('canvas'); src.width = this.max; src.height = Math.round(img.height * this.max / img.width);
        src.getContext('2d').drawImage(img, 0, 0, src.width, src.height);
      }
      this.images.set(name, src);
      const t = new THREE.Texture(src);
      t.wrapS = THREE.RepeatWrapping; t.wrapT = name.startsWith('sun') ? THREE.MirroredRepeatWrapping : THREE.ClampToEdgeWrapping;
      t.anisotropy = LOW_POWER ? 1 : 4; t.needsUpdate = true;
      return t;
    })();
    this.cache.set(name, job);
    job.catch(() => this.cache.delete(name));
    return job;
  },
  // Put the light version in a uniform now; the sharp one comes when the child gets close.
  into(uniform, name) { this.load(name).then(t => { if (!uniform.sharp || !name.endsWith('_lo')) { uniform.value = t; if (!name.endsWith('_lo')) uniform.sharp = true; } }).catch(() => {}); },
};

// ---------- shared GLSL ----------
const NOISE = `
float hash(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.x+p.y)*p.z); }
float vnoise(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }
`;
const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
const screenBlend = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcColorFactor };

const SPHERE = new THREE.SphereGeometry(1, LOW_POWER ? 56 : 96, LOW_POWER ? 32 : 64);
const PLANE = new THREE.PlaneGeometry(2, 2);

// ---------- planets ----------
const PLANET_VERT = `
varying vec3 vN,vP,vT; varying vec2 vUv;
void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; mat3 m=mat3(modelMatrix);
  vN=normalize(m*normal); vT=normalize(m*vec3(normal.z+1e-5,0.,-normal.x)); gl_Position=projectionMatrix*viewMatrix*w; }`;
const PLANET_FRAG = `
uniform sampler2D map,nightMap,cloudMap,ringMap; uniform float isEarth,bump,ambient,ringOn,shift,sat; uniform vec3 sunPos,center,atm,ringN; uniform vec2 ringR;
varying vec3 vN,vP,vT; varying vec2 vUv;
float lum(vec3 c){ return dot(c,vec3(.34,.5,.16)); }
void main(){
  vec3 N0=normalize(vN),N=N0,V=normalize(cameraPosition-vP),L=normalize(sunPos-vP);
  vec3 c=texture2D(map,vUv).rgb;
  if(bump>0.){ vec3 T=normalize(vT),B=cross(N0,T); float e=1./1400.,h=lum(c);
    float hx=lum(texture2D(map,vUv+vec2(e,0.)).rgb)-h, hy=lum(texture2D(map,vUv+vec2(0.,e)).rgb)-h; N=normalize(N0-bump*(T*hx+B*hy)); }
  c=mix(vec3(lum(c)),c,sat);
  float n0=dot(N0,L), nl=max(dot(N,L),0.), lit=sqrt(nl)*smoothstep(-.02,.06,n0);
  float cl=0.;
  if(isEarth>.5){ cl=texture2D(cloudMap,vUv+vec2(shift,0.)).r; float water=smoothstep(.03,.14,c.b-c.r)*(1.-cl);
    c=mix(c*1.12,vec3(1.),smoothstep(.08,.95,cl)*.92);
    c+=vec3(1.,.93,.8)*pow(max(dot(reflect(-L,N0),V),0.),38.)*.55*water; }
  float sh=1.;
  if(ringOn>.5){ float d=dot(L,ringN); float t=-dot(vP-center,ringN)/d; if(t>0.){ float r=length(vP+L*t-center); float u=(r-ringR.x)/(ringR.y-ringR.x);
    if(u>0.&&u<1.) sh=1.-.72*texture2D(ringMap,vec2(u,.5)).a; } }
  vec3 o=c*(ambient+lit*sh*(1.06-ambient*.85));
  if(isEarth>.5) o+=texture2D(nightMap,vUv).rgb*vec3(1.35,1.15,.85)*(1.-smoothstep(-.16,.06,n0))*(1.-cl*.75);
  float fr=pow(1.-max(dot(N0,V),0.),3.2);
  o+=atm*fr*smoothstep(-.15,.45,n0)*.85;
  gl_FragColor=vec4(o,1.);
}`;
const AIR_VERT = `varying vec3 vP,vC; varying float vR; void main(){ vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vC=modelMatrix[3].xyz; vR=length(modelMatrix[0].xyz); gl_Position=projectionMatrix*viewMatrix*w; }`;
const AIR_FRAG = `uniform vec3 atm,sunPos; uniform float thick; varying vec3 vP,vC; varying float vR;
void main(){ vec3 ro=cameraPosition-vC, rd=normalize(vP-cameraPosition); float b=length(cross(ro,rd)); float R=vR/(1.+thick);
  float x=(b/R-1.)/thick; vec3 q=normalize(ro+rd*(-dot(ro,rd))); float s=smoothstep(-.35,.55,dot(q,normalize(sunPos-vC)));
  float a=x<0.?0.:pow(1.-min(x,1.),3.6); gl_FragColor=vec4(atm*a*s,1.); }`;

const WORLDS = {
  mercury: { bump: 7, sat: .7 }, venus: { atm: [.95, .78, .45], thick: .05 }, earth: { atm: [.32, .6, 1], thick: .09, tilt: .41, day: .05, front: -80 },
  moon: { bump: 8, sat: .5, front: 0, day: .012 }, mars: { bump: 3.2, atm: [.85, .5, .32], thick: .035, tilt: .44, day: .05, front: -115 }, jupiter: { tilt: .055, day: .07, front: -47, atm: [.5, .38, .28], thick: .02 },
  saturn: { tilt: .466, day: .15, atm: [.55, .48, .33], thick: .02, ring: [1.24, 2.27] }, uranus: { tilt: 1.706, day: .09, atm: [.45, .8, .85], thick: .04 },
  neptune: { tilt: .494, day: .1, atm: [.35, .55, 1], thick: .045 }, io: { bump: 2.5, day: .03, front: 100 }, europa: { bump: 3, day: .03 }, ganymede: { bump: 4, day: .03 }, titan: { atm: [.95, .6, .22], thick: .1, day: .03 },
  pluto: { bump: 4, tilt: .3, day: .03, sat: .85, front: 8 },
};

const Y_AXIS = new THREE.Vector3(0, 1, 0), Z_AXIS = new THREE.Vector3(0, 0, 1);
function makePlanet(id, radius) {
  const w = WORLDS[id], g = new THREE.Group(), axis = new THREE.Group();
  const u = {
    map: { value: Tex.blank }, nightMap: { value: Tex.blank }, cloudMap: { value: Tex.blank }, ringMap: { value: Tex.blank },
    isEarth: { value: id === 'earth' ? 1 : 0 }, bump: { value: w.bump || 0 }, ambient: { value: .045 }, ringOn: { value: 0 }, shift: { value: 0 }, sat: { value: w.sat ?? 1 },
    sunPos: { value: new THREE.Vector3() }, center: { value: new THREE.Vector3() }, atm: { value: new THREE.Vector3(...(w.atm || [0, 0, 0])) }, ringN: { value: new THREE.Vector3(0, 1, 0) }, ringR: { value: new THREE.Vector2(1, 2) },
  };
  const ball = new THREE.Mesh(SPHERE, new THREE.ShaderMaterial({ uniforms: u, vertexShader: PLANET_VERT, fragmentShader: PLANET_FRAG }));
  axis.rotation.z = w.tilt || 0; axis.add(ball); g.add(axis); g.scale.setScalar(radius);
  if (w.atm) {
    const air = new THREE.Mesh(SPHERE, new THREE.ShaderMaterial({ uniforms: { atm: u.atm, sunPos: u.sunPos, thick: { value: w.thick } }, vertexShader: AIR_VERT, fragmentShader: AIR_FRAG, side: THREE.BackSide, ...additive }));
    air.scale.setScalar(1 + w.thick); g.add(air);
  }
  let ring = null;
  if (w.ring) {
    const geo = new THREE.RingGeometry(w.ring[0], w.ring[1], 180, 1); geo.rotateX(-Math.PI / 2);
    ring = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: { map: u.ringMap, sunPos: u.sunPos, center: u.center, ringR: u.ringR, radius: { value: 1 } }, side: THREE.DoubleSide, transparent: true, depthWrite: false,
      vertexShader: `varying vec3 vP; void main(){ vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 sunPos,center; uniform vec2 ringR; uniform float radius; varying vec3 vP;
        void main(){ vec3 d=vP-center; float r=length(d); vec4 c=texture2D(map,vec2((r-ringR.x)/(ringR.y-ringR.x),.5)); vec3 L=normalize(sunPos-center); float al=dot(d,L);
          float s=al<0.?mix(.07,1.,smoothstep(radius*.97,radius*1.03,length(d-L*al))):1.; gl_FragColor=vec4(c.rgb*1.12*s,c.a*.96); }`,
    }));
    axis.add(ring); u.ringOn.value = 1; Tex.into(u.ringMap, 'ring');
  }
  Tex.into(u.map, id + '_lo');
  if (id === 'earth') { Tex.into(u.nightMap, 'earth_night_lo'); Tex.into(u.cloudMap, 'earth_clouds_lo'); }
  const up = new THREE.Vector3(); let spin = 0, clock = 0, want = null; const turn = v => ((v + Math.PI) % TAU + TAU) % TAU - Math.PI;
  return {
    node: g, ball, u,
    // Turn the best known side (Ecuador, the Red Spot, Pluto's heart...) towards the arriving camera.
    face(theta, delay = 1.9) { want = null; if (w.front !== undefined) spin = theta - (90 + w.front) * Math.PI / 180 - (clock + delay) * (w.day ?? .05); },
    // Stop turning, or bring a longitude to the camera like a finger on a globe. Returns where a point of the ground ends up.
    hold(on) { if (on && want === null) want = ball.rotation.y; if (!on) want = null; },
    aim(lat, lon, theta, now = false) { want = theta - (90 + lon) * Math.PI / 180; if (now) { ball.rotation.y = want; spin = want - clock * (w.day ?? .05); } const a = lat * Math.PI / 180, b = (90 + lon) * Math.PI / 180, spun = v => v.applyAxisAngle(Y_AXIS, want).applyAxisAngle(Z_AXIS, axis.rotation.z); return { at: spun(new THREE.Vector3(Math.cos(a) * Math.sin(b), Math.sin(a), Math.cos(a) * Math.cos(b))), north: new THREE.Vector3(0, 1, 0).applyAxisAngle(Z_AXIS, axis.rotation.z) }; },
    sharpen() { Tex.into(u.map, id); if (id === 'earth') { Tex.into(u.nightMap, 'earth_night'); Tex.into(u.cloudMap, 'earth_clouds'); } },
    update(t, sunPos) {
      const day = w.day ?? .05; if (want !== null) { const dt = clamp(t - clock, 0, .1); ball.rotation.y += turn(want - ball.rotation.y) * (1 - Math.exp(-dt * 3.4)); spin = ball.rotation.y - t * day; } else ball.rotation.y = t * day + spin; clock = t; u.shift.value = -t * .0012;
      g.getWorldPosition(u.center.value); u.sunPos.value.copy(sunPos);
      if (ring) { const s = g.scale.x; ring.material.uniforms.radius.value = s; u.ringR.value.set(w.ring[0] * s, w.ring[1] * s); up.set(0, 1, 0).transformDirection(axis.matrixWorld); u.ringN.value.copy(up); }
    },
  };
}

// ---------- stars ----------
const STARS = {
  sun: { a: [.72, .2, .02], b: [1, .62, .16], c: [1, .95, .68], glow: [1, .62, .25], cell: 1 },
  proxima: { a: [.32, .03, .01], b: [.85, .22, .08], c: [1, .6, .36], glow: [1, .28, .12], cell: .8 },
  sirius: { a: [.5, .68, 1], b: [.82, .9, 1], c: [1, 1, 1], glow: [.6, .76, 1], cell: 1.4 },
  rigel: { a: [.28, .48, 1], b: [.6, .77, 1], c: [.97, 1, 1], glow: [.42, .62, 1], cell: 1.1 },
  betelgeuse: { a: [.45, .05, .01], b: [.97, .33, .08], c: [1, .8, .45], glow: [1, .36, .12], cell: .45 },
  stephenson: { a: [.33, .015, .01], b: [.85, .14, .04], c: [1, .55, .26], glow: [1, .2, .07], cell: .4 },
  donor: { a: [.3, .5, 1], b: [.62, .8, 1], c: [1, 1, 1], glow: [.4, .62, 1], cell: 1 },
};
function makeStar(id, radius, reach = 3.4) {
  const s = STARS[id], g = new THREE.Group(), v = a => new THREE.Vector3(...a);
  const u = { map: { value: Tex.blank }, cA: { value: v(s.a) }, cB: { value: v(s.b) }, cC: { value: v(s.c) }, t: { value: 0 }, cell: { value: s.cell }, lo: { value: s.lo ?? .3 }, hi: { value: s.hi ?? .8 } };
  const ball = new THREE.Mesh(SPHERE, new THREE.ShaderMaterial({
    uniforms: u, vertexShader: PLANET_VERT,
    fragmentShader: `uniform sampler2D map; uniform vec3 cA,cB,cC; uniform float t,cell,lo,hi; varying vec3 vN,vP; varying vec2 vUv;
      float g(vec2 p){ return texture2D(map,p).r*.35+texture2D(map,p).g*.65; }
      float field(vec2 q){ vec2 p=q*vec2(2.,1.)*cell; vec2 w=vec2(g(p*1.7+t*.0035),g(p*1.3-t*.003))-.5; return g(p+w*.05+vec2(t*.002,0.))*.6+g(p*2.3-w*.06-vec2(t*.0026,t*.001))*.4; }
      void main(){ float k=smoothstep(lo,hi,mix(field(vUv),field(vUv-vec2(1.,0.)),smoothstep(.86,1.,vUv.x))); // blended so the map has no visible edge
        float mu=max(dot(normalize(vN),normalize(cameraPosition-vP)),0.); vec3 c=k<.5?mix(cA,cB,k*2.):mix(cB,cC,k*2.-1.);
        c=mix(c,cC,.22*mu)*mix(.5,1.08,pow(mu,.55)); c+=cB*pow(1.-mu,5.)*.55; gl_FragColor=vec4(c,1.); }`,
  }));
  const cu = { col: { value: v(s.glow) }, r0: { value: 1 / reach }, t: u.t, power: { value: 1 } };
  const glow = new THREE.Mesh(PLANE, new THREE.ShaderMaterial({
    uniforms: cu, ...additive, vertexShader: `varying vec2 p; void main(){ p=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: NOISE + `uniform vec3 col; uniform float r0,t,power; varying vec2 p;
      void main(){ float r=length(p); if(r>1.) discard; float e=max(r-r0*.98,0.)/(1.-r0); vec2 d=p/max(r,1e-4);
        float n=vnoise(vec3(d*3.2,t*.07))*.6+vnoise(vec3(d*9.,t*.11+7.))*.4; float f=exp(-e*(5.2+4.5*n))*(1.-smoothstep(.55,1.,r));
        vec3 c=mix(col,vec3(1.,.96,.88),exp(-e*22.)*.65); gl_FragColor=vec4(c*f*1.05*power,1.); }`,
  }));
  glow.scale.setScalar(reach); g.add(ball, glow); g.scale.setScalar(radius); Tex.into(u.map, 'sun_lo');
  return { node: g, u, glowPower: cu.power, sharpen() { Tex.into(u.map, 'sun'); }, update(t, _s, cam) { u.t.value = t; ball.rotation.y = t * .015; glow.quaternion.copy(cam.quaternion); } };
}

// ---------- points ----------
const POINT_SCALE = { value: 600 };
function makePoints(pos, col, size, opts = {}) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setAttribute('size', new THREE.BufferAttribute(size, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: { scale: POINT_SCALE, gain: { value: opts.gain ?? 1 }, minPx: { value: opts.min ?? 1.2 }, maxPx: { value: opts.max ?? 26 } }, ...additive,
    vertexShader: `attribute vec3 color; attribute float size; uniform float scale,gain,minPx,maxPx; varying vec3 c;
      void main(){ vec4 m=modelViewMatrix*vec4(position,1.); float s=size*length(modelMatrix[0].xyz)*scale/max(-m.z,.001); float k=min(s/minPx,1.); c=color*gain*mix(.35,1.,k); gl_PointSize=clamp(s,minPx,maxPx); gl_Position=projectionMatrix*m; }`,
    fragmentShader: `varying vec3 c; void main(){ vec2 q=gl_PointCoord*2.-1.; float d=dot(q,q); if(d>1.) discard; float a=(1.-d); gl_FragColor=vec4(c*a*a,1.); }`,
  });
  const p = new THREE.Points(geo, m); p.frustumCulled = false; p.renderOrder = opts.order ?? -2; return p;
}
const STAR_TINTS = [[.65, .77, 1], [.85, .9, 1], [1, 1, .97], [1, .9, .7], [1, .72, .48]];
function starShell(n, r0, r1, seed, size, gain) {
  const r = seeded(seed), P = new Float32Array(n * 3), C = new Float32Array(n * 3), S = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const R = mix(r0, r1, Math.cbrt(r())), z = r() * 2 - 1, a = r() * TAU, q = Math.sqrt(1 - z * z), t = STAR_TINTS[r() * 5 | 0], b = .35 + .65 * r();
    P.set([R * q * Math.cos(a), R * z, R * q * Math.sin(a)], i * 3); C.set(t.map(x => x * b), i * 3); S[i] = size * (.4 + 1.6 * r() ** 4);
  }
  return makePoints(P, C, S, { gain });
}

// ---------- real photos given depth ----------
// The photo is one glowing sheet; its brightest pixels also become particles in front of and behind it.
async function photoParticles(name, count, depth, seed) {
  await Tex.load(name + '_lo'); const img = Tex.images.get(name + '_lo'), W = 220, H = Math.round(W * img.height / img.width);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(img, 0, 0, W, H);
  const d = cx.getImageData(0, 0, W, H).data, r = seeded(seed), P = [], C = [], S = [], m = Math.max(W, H);
  for (let tries = 0; P.length < count * 3 && tries < count * 60; tries++) {
    const x = r() * W, y = r() * H, i = ((y | 0) * W + (x | 0)) * 4, l = (d[i] + d[i + 1] + d[i + 2]) / 765;
    if (l < .06 || r() > l * 1.5) continue;
    P.push((x * 2 - W) / m, (H - y * 2) / m, gauss(r) * depth * (.25 + .75 * l)); const k = .75 + .5 * r(); C.push(d[i] / 255 * k, d[i + 1] / 255 * k, d[i + 2] / 255 * k); S.push(.006 + .012 * r() ** 3);
  }
  return [new Float32Array(P), new Float32Array(C), new Float32Array(S)];
}
function makePhoto(name, radius, { count = 5000, depth = .16, follow = true, gain = .55, seed = 5 } = {}) {
  const g = new THREE.Group(), u = { map: { value: Tex.blank }, k: { value: 0 } };
  const sheet = new THREE.Mesh(PLANE, new THREE.ShaderMaterial({
    uniforms: u, side: THREE.DoubleSide, ...screenBlend, vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform sampler2D map; uniform float k; varying vec2 vUv; void main(){ gl_FragColor=vec4(texture2D(map,vUv).rgb*k,1.); }`,
  }));
  g.add(sheet); g.scale.setScalar(radius);
  Tex.load(name + '_lo').then(t => { const im = t.image, m = Math.max(im.width, im.height); sheet.scale.set(im.width / m, im.height / m, 1); if (!u.map.sharp) u.map.value = t; u.k.value = 1; ready = true; }).catch(() => {});
  let cloud = null, ready = false;
  photoParticles(name, LOW_POWER ? count * .4 : count, depth, seed).then(a => { cloud = makePoints(...a, { gain, min: 1, max: 9 }); g.add(cloud); }).catch(() => {});
  const e = new THREE.Euler(0, 0, 0, 'YXZ'), q = new THREE.Quaternion();
  return {
    node: g, swing: { yaw: 0, pitch: 0 }, fade(k) { if (ready) u.k.value = k; g.visible = k > .02; if (cloud) cloud.material.uniforms.gain.value = gain * k; }, sharpen() { Tex.into(u.map, name); },
    update(t, _s, cam) { if (!follow) return; e.set(this.swing.pitch, this.swing.yaw + Math.sin(t * .22) * .05, 0); g.quaternion.copy(cam.quaternion).multiply(q.setFromEuler(e)); },
  };
}

// The Milky Way is a true disc that you can fly around.
function makeSpiral(radius, count, detail) {
  const g = new THREE.Group(), p = makePhoto('milkyway', 1, { count, depth: .022, follow: false, gain: .8, seed: 11 }); p.node.rotation.x = -Math.PI / 2; g.add(p.node);
  const r = seeded(4), n = detail ? 2600 : 500, P = new Float32Array(n * 3), C = new Float32Array(n * 3), S = new Float32Array(n);
  for (let i = 0; i < n; i++) { const a = .75; const x = gauss(r) * .11, z = gauss(r) * .055; P.set([x * Math.cos(a) + z * Math.sin(a), gauss(r) * .042, -x * Math.sin(a) + z * Math.cos(a)], i * 3); const b = .3 + .5 * r(); C.set([b, b * .84, b * .58], i * 3); S[i] = .006 + .014 * r() ** 3; }
  const bulge = makePoints(P, C, S, { gain: .7, min: 1, max: 8 }); g.add(bulge); g.scale.setScalar(radius);
  return { node: g, sharpen: p.sharpen, soften(k) { p.fade(k); bulge.material.uniforms.gain.value = .7 * k; }, update(t) { g.rotation.y = t * .004; } };
}

// ---------- black holes: light really bends around them ----------
const BH_REACH = 9;
const BH_FRAG = NOISE + `
uniform vec3 camL,c1,c2,c3; uniform mat3 toWorld; uniform sampler2D sky; uniform float t,bright,skyK,outer,blob; varying vec3 vL;
#define R0 9.0
vec3 stars(vec3 d){ d=toWorld*d; vec2 p=vec2(atan(d.z,-d.x)/6.2831853+.5+.5,asin(clamp(d.y,-1.,1.))/3.1415927+.5); return textureLod(sky,vec2(fract(p.x),p.y),0.).rgb*skyK; }
void main(){
  vec3 rd=normalize(vL-camL); float b=dot(camL,rd), q=b*b-dot(camL,camL)+R0*R0; if(q<0.) discard;
  vec3 p=camL+rd*max(-b-sqrt(q),0.), v=rd; float h2=dot(cross(p,v),cross(p,v)); vec3 col=vec3(0.); float tr=1.; bool fell=false;
  for(int i=0;i<STEPS;i++){
    float r=length(p); if(r<1.02){ fell=true; break; } if(r>R0*1.01&&dot(p,v)>0.) break;
    float dt=clamp((r-.7)*STEPK,.05,1.3); v-=1.5*h2*p/(r*r*r*r*r)*dt; vec3 n=p+v*dt;
    if(p.y*n.y<0.){ vec3 h=mix(p,n,p.y/(p.y-n.y)); float rr=length(h);
      if(rr>2.3&&rr<outer){ float x=(rr-2.3)/(outer-2.3), a=atan(h.z,h.x)-t*.32+5./rr; vec3 s=vec3(cos(a),sin(a),0.);
        float w=vnoise(vec3(s.xy*3.2,rr*4.5))*.5+vnoise(vec3(s.xy*7.,rr*11.))*.32+vnoise(vec3(s.xy*15.,rr*26.))*.18;
        float d=smoothstep(0.,.07,x)*pow(1.-x,1.25)*mix(.35,1.55,w);
        vec3 vel=normalize(cross(vec3(0.,1.,0.),h)); float beta=.6/sqrt(rr-1.); float g=1./(1.-beta*dot(vel,normalize(-v)));
        vec3 c=x<.28?mix(c1,c2,x/.28):mix(c2,c3,(x-.28)/.72); col+=tr*c*d*pow(g,2.6)*bright; tr*=1.-clamp(d*1.15,0.,.94); } }
    p=n; if(tr<.03) break;
  }
  col=1.-exp(-col*1.25);
  if(!fell) col+=tr*stars(normalize(v));
  float e=1.-smoothstep(.66,.97,length(cross(camL,rd))/R0);
  gl_FragColor=vec4(col*e,e);
}`;
const BH_LOOKS = {
  cygnus: { c: [[.86, .94, 1], [.5, .72, 1], [.16, .3, .8]], bright: 1.15, incl: .24, outer: 7.4 },
  sgra: { c: [[1, .95, .84], [1, .64, .26], [.66, .17, .03]], bright: 1.2, incl: .15, outer: 7.8 },
  m87: { c: [[1, .92, .7], [1, .55, .16], [.72, .15, .02]], bright: 1.25, incl: .3, outer: 7.8 },
  ton618: { c: [[1, 1, 1], [1, .84, .62], [.95, .4, .2]], bright: 1.9, incl: .2, outer: 8.4 },
};
function makeBlackHole(id, horizon, skyOn = 1) {
  const L = BH_LOOKS[id], g = new THREE.Group(), frame = new THREE.Group(); frame.rotation.set(L.incl, 0, L.incl * .8); g.add(frame);
  const u = { camL: { value: new THREE.Vector3() }, c1: { value: new THREE.Vector3(...L.c[0]) }, c2: { value: new THREE.Vector3(...L.c[1]) }, c3: { value: new THREE.Vector3(...L.c[2]) }, toWorld: { value: new THREE.Matrix3() }, sky: { value: Tex.blank }, t: { value: 0 }, bright: { value: L.bright }, skyK: { value: skyOn }, outer: { value: L.outer }, blob: { value: 0 }, inv: { value: new THREE.Matrix4() } };
  const quad = new THREE.Mesh(PLANE, new THREE.ShaderMaterial({
    uniforms: u, defines: { STEPS: LOW_POWER ? 64 : 120, STEPK: LOW_POWER ? '.2' : '.12' }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: `uniform mat4 inv; varying vec3 vL; void main(){ vec4 w=modelMatrix*vec4(position,1.); vL=(inv*w).xyz; gl_Position=projectionMatrix*viewMatrix*w; }`, fragmentShader: BH_FRAG,
  }));
  quad.frustumCulled = false; quad.renderOrder = 2; const holder = new THREE.Group(); holder.add(quad); g.add(holder); g.scale.setScalar(horizon); Tex.into(u.sky, 'sky');
  const c = new THREE.Vector3(), q = new THREE.Quaternion();
  return {
    node: g, frame, quad, sharpen() {},
    update(t, _s, cam) {
      u.t.value = t; g.updateWorldMatrix(true, false); frame.updateWorldMatrix(false, false); u.inv.value.copy(frame.matrixWorld).invert(); u.camL.value.copy(cam.position).applyMatrix4(u.inv.value);
      u.toWorld.value.setFromMatrix4(new THREE.Matrix4().extractRotation(frame.matrixWorld));
      const D = Math.max(u.camL.value.length(), BH_REACH * 1.03), h = BH_REACH * D / Math.sqrt(D * D - BH_REACH * BH_REACH + .01);
      holder.quaternion.copy(g.getWorldQuaternion(q)).invert().multiply(cam.quaternion); quad.scale.setScalar(Math.min(h, BH_REACH * 3.2)); g.getWorldPosition(c);
    },
  };
}
// In the size line-up a black hole is only its dark sphere, because that is what is being measured.
function makeHorizon(radius) {
  const g = new THREE.Group(), glow = new THREE.Mesh(PLANE, new THREE.ShaderMaterial({
    uniforms: { t: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: `varying vec2 p; void main(){ p=position.xy*1.5; gl_Position=projectionMatrix*modelViewMatrix*vec4(position*1.5,1.); }`,
    fragmentShader: NOISE + `uniform float t; varying vec2 p; void main(){ float r=length(p); float a=atan(p.y,p.x); float n=.7+.5*vnoise(vec3(cos(a)*2.,sin(a)*2.,t*.3));
      float ring=exp(-abs(r-1.03)*42.)*1.3+exp(-max(r-1.02,0.)*9.)*step(1.,r)*.7; ring*=n*(1.-smoothstep(1.2,1.5,r))*(1.-.45*p.y); float hole=1.-smoothstep(.985,1.,r);
      gl_FragColor=vec4(mix(vec3(1.,.42,.1),vec3(1.,.86,.6),exp(-abs(r-1.03)*30.))*ring,hole); }`,
  }));
  g.add(glow); g.scale.setScalar(radius);
  return { node: g, sharpen() {}, update(t, _s, cam) { glow.material.uniforms.t.value = t; glow.quaternion.copy(cam.quaternion); } };
}
function makeJet(length, width, color, both, { mouth = .16, power = .6, from = 0 } = {}) {
  const g = new THREE.Group(), geo = new THREE.CylinderGeometry(width, width * mouth, length, 28, 24, true); geo.translate(0, length / 2, 0);
  const u = { col: { value: new THREE.Vector3(...color) }, t: { value: 0 }, len: { value: length }, power: { value: power } };
  const m = new THREE.ShaderMaterial({
    uniforms: u, side: THREE.DoubleSide, ...additive,
    vertexShader: `varying vec3 vN,vP; varying float y; uniform float len; void main(){ y=position.y/len; vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: NOISE + `uniform vec3 col; uniform float t,power; varying vec3 vN,vP; varying float y; void main(){ float f=pow(abs(dot(normalize(vN),normalize(cameraPosition-vP))),2.2);
      float k=.45+.9*vnoise(vec3(0.,0.,y*13.-t*.8)); gl_FragColor=vec4(mix(vec3(1.),col,smoothstep(0.,.25,y))*f*pow(1.-y,1.5)*k*power*smoothstep(0.,.05,y),1.); }`,
  });
  const cones = [new THREE.Mesh(geo, m)]; cones[0].position.y = from; if (both) { cones[1] = new THREE.Mesh(geo, m); cones[1].rotation.x = Math.PI; cones[1].position.y = -from; } g.add(...cones);
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  // The cone behind the hole is drawn first, so the hole hides it.
  return { node: g, update(t, cam) { u.t.value = t; if (!cam) return; g.updateWorldMatrix(true, false); a.setFromMatrixColumn(g.matrixWorld, 1); b.setFromMatrixPosition(g.matrixWorld).sub(cam.position); const front = a.dot(b) < 0; cones[0].renderOrder = front ? 3 : 0; if (cones[1]) cones[1].renderOrder = front ? 0 : 3; } };
}

function makeGlow(radius, color, power = 1, falloff = 4) {
  const m = new THREE.Mesh(PLANE, new THREE.ShaderMaterial({
    uniforms: { col: { value: new THREE.Vector3(...color) }, k: { value: power }, f: { value: falloff } }, ...screenBlend,
    vertexShader: `varying vec2 p; void main(){ p=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform vec3 col; uniform float k,f; varying vec2 p; void main(){ float r=length(p); if(r>1.) discard; gl_FragColor=vec4(col*k*exp(-r*f)*(1.-r)*(1.-r),1.); }`,
  }));
  m.scale.setScalar(radius); m.renderOrder = -1; return m;
}

// ---------- sky behind everything ----------
function makeSky(dim) {
  const u = { map: { value: Tex.blank }, k: { value: 0 } };
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), new THREE.ShaderMaterial({
    uniforms: u, side: THREE.BackSide, depthTest: false, depthWrite: false, vertexShader: `varying vec2 vUv; void main(){ vUv=uv; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position=p.xyww; }`,
    fragmentShader: `uniform sampler2D map; uniform float k; varying vec2 vUv; void main(){ gl_FragColor=vec4(texture2D(map,vUv).rgb*k,1.); }`,
  }));
  m.frustumCulled = false; m.renderOrder = -10; Tex.load('sky').then(t => { u.map.value = t; u.k.value = dim; }).catch(() => {}); return m;
}
