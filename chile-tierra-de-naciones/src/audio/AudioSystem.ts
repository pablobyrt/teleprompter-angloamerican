/**
 * Procedural audio with the Web Audio API: ambient beds (river, wind, rain, birds,
 * night insects, fire), positional-ish sound effects (axe, stone, building, harvest)
 * and generative original music that changes with the season and time of day.
 * No external audio files: every sound is synthesised (see docs on replacing them).
 */
export class AudioSystem {
  ctx: AudioContext | null = null;
  private master!: GainNode; private musicBus!: GainNode; private sfxBus!: GainNode; private ambBus!: GainNode;
  private noise!: AudioBuffer;
  private beds: Record<string, { gain: GainNode; filter: BiquadFilterNode }> = {};
  private nextNote = 0; private nextBird = 0; private nextCricket = 0; private nextDrum = 0;
  volume = { master: 0.8, music: 0.5, sfx: 0.8, ambient: 0.7 };
  muted = false;

  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain(); this.master.connect(ctx.destination);
    this.musicBus = ctx.createGain(); this.musicBus.connect(this.master);
    this.sfxBus = ctx.createGain(); this.sfxBus.connect(this.master);
    this.ambBus = ctx.createGain(); this.ambBus.connect(this.master);
    // shared noise buffer (pink-ish)
    const len = ctx.sampleRate * 3;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; b2 = 0.57 * b2 + w * 1.0526;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
    }
    const bed = (name: string, type: BiquadFilterType, freq: number, q = 0.7) => {
      const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
      src.playbackRate.value = 0.8 + Math.random() * 0.4;
      const filter = ctx.createBiquadFilter(); filter.type = type; filter.frequency.value = freq; filter.Q.value = q;
      const gain = ctx.createGain(); gain.gain.value = 0;
      src.connect(filter); filter.connect(gain); gain.connect(this.ambBus);
      src.start(ctx.currentTime + Math.random());
      this.beds[name] = { gain, filter };
    };
    bed('river', 'lowpass', 900, 0.4);
    bed('wind', 'bandpass', 500, 0.8);
    bed('rain', 'highpass', 2500, 0.5);
    bed('fire', 'bandpass', 1500, 2);
    this.applyVolumes();
  }

  applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume.master, t, 0.1);
    this.musicBus.gain.setTargetAtTime(this.volume.music * 0.5, t, 0.1);
    this.sfxBus.gain.setTargetAtTime(this.volume.sfx, t, 0.1);
    this.ambBus.gain.setTargetAtTime(this.volume.ambient, t, 0.1);
  }

  /** Called each frame with listener context. */
  update(p: { riverDist: number; zoom: number; wind: number; weather: string; intensity: number; daylight: number; season: number; fireDist: number; paused: boolean }) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime;
    const zf = Math.max(0.25, 1 - p.zoom / 140);
    const set = (k: string, v: number) => this.beds[k]?.gain.gain.setTargetAtTime(v, t, 0.6);
    set('river', Math.max(0, 1 - p.riverDist / 22) * 0.55 * zf);
    set('wind', (0.05 + p.wind * 0.35) * (0.6 + p.zoom / 200));
    this.beds.wind?.filter.frequency.setTargetAtTime(300 + p.wind * 500 + Math.sin(t * 0.3) * 120, t, 0.8);
    const rain = p.weather === 'rain' || p.weather === 'storm' ? p.intensity * (p.weather === 'storm' ? 0.7 : 0.45) : 0;
    set('rain', rain);
    set('fire', Math.max(0, 1 - p.fireDist / 12) * 0.18 * zf * (0.7 + Math.random() * 0.6));
    if (p.paused) return;
    // birds by day (not in heavy rain/winter storms)
    if (t > this.nextBird) {
      this.nextBird = t + 1.5 + Math.random() * (p.season === 3 ? 9 : 4);
      if (p.daylight > 0.4 && rain < 0.4) this.bird(zf);
    }
    // insects at summer nights
    if (t > this.nextCricket) {
      this.nextCricket = t + 0.6 + Math.random() * 1.2;
      if (p.daylight < 0.25 && p.season !== 3) this.cricket(zf);
    }
    this.music(p.season, p.daylight);
  }

  private env(g: GainNode, t: number, a: number, peak: number, d: number) {
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  private bird(vol: number) {
    const ctx = this.ctx!; const t = ctx.currentTime;
    const notes = 2 + Math.floor(Math.random() * 4);
    const base = 2200 + Math.random() * 1800;
    for (let i = 0; i < notes; i++) {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = 'sine';
      const st = t + i * (0.09 + Math.random() * 0.05);
      o.frequency.setValueAtTime(base * (1 + Math.random() * 0.3), st);
      o.frequency.exponentialRampToValueAtTime(base * (0.7 + Math.random() * 0.6), st + 0.08);
      this.env(g, st, 0.01, 0.04 * vol, 0.09);
      o.connect(g); g.connect(this.ambBus); o.start(st); o.stop(st + 0.15);
    }
  }

  private cricket(vol: number) {
    const ctx = this.ctx!; const t = ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = 'triangle'; o.frequency.value = 4200 + Math.random() * 300;
      const st = t + i * 0.06;
      this.env(g, st, 0.005, 0.012 * vol, 0.04);
      o.connect(g); g.connect(this.ambBus); o.start(st); o.stop(st + 0.06);
    }
  }

  /** Short synthesized effects. `vol` already includes distance attenuation. */
  sfx(kind: string, vol = 1) {
    const ctx = this.ctx; if (!ctx || vol < 0.03) return;
    const t = ctx.currentTime;
    const noiseHit = (freq: number, q: number, dur: number, peak: number, type: BiquadFilterType = 'bandpass') => {
      const s = ctx.createBufferSource(); s.buffer = this.noise; s.playbackRate.value = 1 + Math.random() * 0.3;
      const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); this.env(g, t, 0.003, peak * vol, dur);
      s.connect(f); f.connect(g); g.connect(this.sfxBus); s.start(t, Math.random() * 2); s.stop(t + dur + 0.05);
    };
    const tone = (freq: number, dur: number, peak: number, type: OscillatorType = 'sine', delay = 0) => {
      const o = ctx.createOscillator(); const g = ctx.createGain(); o.type = type; o.frequency.value = freq;
      this.env(g, t + delay, 0.01, peak * vol, dur); o.connect(g); g.connect(this.sfxBus); o.start(t + delay); o.stop(t + delay + dur + 0.05);
    };
    switch (kind) {
      case 'chop': noiseHit(700 + Math.random() * 300, 3, 0.12, 0.5); tone(120, 0.08, 0.25, 'triangle'); break;
      case 'mine': noiseHit(2500, 6, 0.07, 0.35); tone(900 + Math.random() * 300, 0.05, 0.08, 'square'); break;
      case 'build': noiseHit(400, 4, 0.09, 0.45); tone(180 + Math.random() * 40, 0.07, 0.2, 'triangle'); break;
      case 'harvest': noiseHit(3000, 1, 0.15, 0.15, 'highpass'); break;
      case 'deliver': tone(330, 0.1, 0.05, 'triangle'); break;
      case 'complete': [392, 494, 587].forEach((f, i) => tone(f, 0.6, 0.08, 'sine', i * 0.12)); break;
      case 'birth': [523, 659].forEach((f, i) => tone(f, 0.5, 0.06, 'sine', i * 0.15)); break;
      case 'death': [220, 196].forEach((f, i) => tone(f, 1.0, 0.07, 'sine', i * 0.4)); break;
      case 'trade': [440, 554, 659, 880].forEach((f, i) => tone(f, 0.4, 0.06, 'triangle', i * 0.1)); break;
      case 'quake': noiseHit(60, 0.5, 2.5, 0.9, 'lowpass'); break;
      case 'ui': tone(660, 0.05, 0.05, 'triangle'); break;
      case 'select': tone(520 + Math.random() * 60, 0.06, 0.05, 'sine'); break;
      case 'command': tone(400, 0.06, 0.05, 'triangle'); tone(600, 0.06, 0.04, 'triangle', 0.05); break;
      case 'error': tone(180, 0.15, 0.08, 'square'); break;
      case 'event': [330, 392, 330].forEach((f, i) => tone(f, 0.4, 0.06, 'triangle', i * 0.18)); break;
    }
  }

  /**
   * Generative original music: a soft drone with sparse melodic phrases on a breathy
   * flute-like voice and a muted pulse. The scale shifts with season and night.
   * (It does not imitate traditional or ceremonial Mapuche music.)
   */
  private music(season: number, daylight: number) {
    const ctx = this.ctx!; const t = ctx.currentTime;
    if (t < this.nextNote) return;
    const night = daylight < 0.3;
    const roots = [196, 220, 174.6, 164.8];
    const root = roots[season];
    const scale = night ? [0, 3, 5, 7, 10, 12] : season === 3 ? [0, 2, 3, 7, 8, 12] : [0, 2, 4, 7, 9, 12];
    const phrase = 2 + Math.floor(Math.random() * 4);
    let st = t + 0.1;
    for (let i = 0; i < phrase; i++) {
      const deg = scale[Math.floor(Math.random() * scale.length)];
      const f = root * 2 * Math.pow(2, deg / 12);
      const dur = 0.5 + Math.random() * 1.2;
      this.flute(f, st, dur, night ? 0.05 : 0.07);
      st += dur * (0.8 + Math.random() * 0.4);
    }
    // drone
    const o = ctx.createOscillator(); const g = ctx.createGain(); const lp = ctx.createBiquadFilter();
    o.type = 'sawtooth'; o.frequency.value = root / 2; lp.type = 'lowpass'; lp.frequency.value = 280;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.03, t + 2); g.gain.exponentialRampToValueAtTime(0.0001, st + 3);
    o.connect(lp); lp.connect(g); g.connect(this.musicBus); o.start(t); o.stop(st + 3.2);
    // soft pulse
    if (t > this.nextDrum && !night) {
      this.nextDrum = t + 20 + Math.random() * 20;
      for (let i = 0; i < 6; i++) {
        const k = ctx.createOscillator(); const kg = ctx.createGain();
        const s0 = t + 0.5 + i * 0.75;
        k.frequency.setValueAtTime(110, s0); k.frequency.exponentialRampToValueAtTime(55, s0 + 0.2);
        this.env(kg, s0, 0.005, 0.06, 0.3); k.connect(kg); kg.connect(this.musicBus); k.start(s0); k.stop(s0 + 0.4);
      }
    }
    this.nextNote = st + 4 + Math.random() * 8;
  }

  private flute(f: number, st: number, dur: number, peak: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = f;
    const vib = ctx.createOscillator(); const vg = ctx.createGain(); vib.frequency.value = 5; vg.gain.value = f * 0.006;
    vib.connect(vg); vg.connect(o.frequency);
    g.gain.setValueAtTime(0.0001, st); g.gain.exponentialRampToValueAtTime(peak, st + 0.12); g.gain.setValueAtTime(peak, st + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, st + dur);
    const breath = ctx.createBufferSource(); breath.buffer = this.noise;
    const bf = ctx.createBiquadFilter(); bf.type = 'bandpass'; bf.frequency.value = f * 2; bf.Q.value = 8;
    const bg = ctx.createGain(); bg.gain.setValueAtTime(0.0001, st); bg.gain.exponentialRampToValueAtTime(peak * 0.5, st + 0.05); bg.gain.exponentialRampToValueAtTime(0.0001, st + dur);
    breath.connect(bf); bf.connect(bg); bg.connect(this.musicBus);
    o.connect(g); g.connect(this.musicBus);
    o.start(st); vib.start(st); breath.start(st, Math.random()); o.stop(st + dur + 0.05); vib.stop(st + dur + 0.05); breath.stop(st + dur + 0.05);
  }
}

export const audio = new AudioSystem();
