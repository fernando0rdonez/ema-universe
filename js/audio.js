// Voice clips, sound effects and a quiet background pad. Everything starts after the first tap.
const Sound = {
  ctx: null, muted: false, clips: new Map(), token: 0, current: null, busy: false,
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = this.ctx = new AC(); this.master = c.createGain(); this.master.connect(c.destination); this.master.gain.value = this.muted ? 0 : 1;
    this.voice = c.createGain(); this.voice.gain.value = 1.15; this.voice.connect(this.master);
    this.fx = c.createGain(); this.fx.gain.value = .5; this.fx.connect(this.master);
    this.pad = c.createGain(); this.pad.gain.value = 0; this.pad.connect(this.master); this.pad.gain.linearRampToValueAtTime(.05, c.currentTime + 6);
    const low = c.createBiquadFilter(); low.type = 'lowpass'; low.frequency.value = 520; low.connect(this.pad);
    [65.4, 98, 130.8, 164.8, 196.2].forEach((f, i) => {
      const o = c.createOscillator(), g = c.createGain(), l = c.createOscillator(), lg = c.createGain();
      o.type = i % 2 ? 'triangle' : 'sine'; o.frequency.value = f; o.detune.value = (i - 2) * 4; g.gain.value = .5; l.frequency.value = .03 + i * .017; lg.gain.value = .4; l.connect(lg); lg.connect(g.gain); o.connect(g); g.connect(low); o.start(); l.start();
    });
    c.resume();
  },
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : 1; if (m) { this.hush(); } },
  // Clips travel in two packs, so each name sounds the moment it is touched.
  packs: [],
  pack(n) { if (!this.packs[n]) { this.packs[n] = fetch(PACKS[n]).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }); this.packs[n].catch(() => { this.packs[n] = null; }); } return this.packs[n]; },
  clip(id) {
    if (!this.clips.has(id)) {
      const c = CLIPS[id], p = (c ? this.pack(c[0]) : Promise.reject(new Error(`no clip ${id}`))).then(all => all.slice(c[1], c[1] + c[2])).then(b => new Promise((ok, bad) => { const q = this.ctx.decodeAudioData(b, ok, bad); if (q && q.catch) q.catch(bad); }));
      this.clips.set(id, p); p.catch(() => this.clips.delete(id));
    }
    return this.clips.get(id);
  },
  text(id) {
    if (id.endsWith('_name')) { const o = id.slice(0, -5); return SPOKEN[o] || OBJECTS[o].name; }
    if (id.endsWith('_fact')) return OBJECTS[id.slice(0, -5)].fact;
    return LINES[id] || '';
  },
  hush() { this.token++; this.busy = false; if (this.current) { try { this.current.stop(); } catch (e) { /* already stopped */ } this.current = null; } if (window.speechSynthesis) speechSynthesis.cancel(); if (this.pad) this.duck(false); },
  duck(on) { const g = this.pad.gain, n = this.ctx.currentTime; g.cancelScheduledValues(n); g.setTargetAtTime(on ? .018 : .05, n, .4); },
  // Say one or more clips in order. A new call interrupts the previous one.
  async say(...ids) {
    this.hush(); if (!this.ctx || this.muted) return; const mine = this.token; if (this.ctx.state === 'suspended') this.ctx.resume();
    this.busy = true; this.duck(true); ids.forEach(id => this.clip(id).catch(() => {}));
    for (const id of ids) {
      let buf = null; try { buf = await this.clip(id); } catch (e) { buf = null; }
      if (mine !== this.token) return;
      if (buf) await new Promise(done => { const s = this.ctx.createBufferSource(); s.buffer = buf; s.connect(this.voice); s.onended = done; this.current = s; s.start(); });
      else await this.device(this.text(id));
      if (mine !== this.token) return;
      await new Promise(r => setTimeout(r, 120));
    }
    if (mine === this.token) { this.busy = false; this.current = null; this.duck(false); }
  },
  device(text) { return new Promise(done => { if (!window.speechSynthesis || !text) return done(); const u = new SpeechSynthesisUtterance(text); u.lang = 'es-MX'; u.rate = .95; u.onend = u.onerror = done; setTimeout(done, 9000); speechSynthesis.speak(u); }); },
  tone(f, at, len, gain = .3, type = 'sine') { if (!this.ctx || this.muted) return; const c = this.ctx, o = c.createOscillator(), g = c.createGain(), n = c.currentTime + at; o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0, n); g.gain.linearRampToValueAtTime(gain, n + .012); g.gain.exponentialRampToValueAtTime(.0008, n + len); o.connect(g); g.connect(this.fx); o.start(n); o.stop(n + len + .05); },
  tick() { this.tone(660, 0, .12, .16); },
  found() { [523, 659, 784, 1047].forEach((f, i) => { this.tone(f, i * .09, .7, .24); this.tone(f * 2, i * .09, .4, .06); }); },
  sparkle() { [1047, 1319, 1568].forEach((f, i) => this.tone(f, i * .07, .5, .13)); },
  whoosh(up = true, len = 1.5) {
    if (!this.ctx || this.muted) return; const c = this.ctx, n = c.currentTime; if (!this.noise) { this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; s.loop = true; f.type = 'bandpass'; f.Q.value = .9; f.frequency.setValueAtTime(up ? 180 : 900, n); f.frequency.exponentialRampToValueAtTime(up ? 900 : 160, n + len * .8);
    g.gain.setValueAtTime(0, n); g.gain.linearRampToValueAtTime(.2, n + len * .4); g.gain.linearRampToValueAtTime(0, n + len); s.connect(f); f.connect(g); g.connect(this.fx); s.start(n); s.stop(n + len + .05);
  },
};
document.addEventListener('visibilitychange', () => { if (!Sound.ctx) return; if (document.hidden) { Sound.hush(); Sound.ctx.suspend(); } else Sound.ctx.resume(); });
Sound.pack(0).then(() => Sound.pack(1)).catch(() => {});
