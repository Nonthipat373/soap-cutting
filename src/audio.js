// All sound is synthesised: short filtered-noise grains for the crunch, a soft
// knock for landings, and a looping scrape that follows the hand's speed.
export class SoapAudio {
  constructor(ctx) {
    this.ctx = ctx;
    const len = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 5;
    comp.attack.value = 0.002;
    comp.release.value = 0.09;
    this.master.connect(comp).connect(ctx.destination);

    const loop = ctx.createBufferSource();
    loop.buffer = this.noise;
    loop.loop = true;
    this.scrapeTone = ctx.createBiquadFilter();
    this.scrapeTone.type = 'bandpass';
    this.scrapeTone.frequency.value = 2400;
    this.scrapeTone.Q.value = 0.8;
    this.scrapeGain = ctx.createGain();
    this.scrapeGain.gain.value = 0;
    loop.connect(this.scrapeTone).connect(this.scrapeGain).connect(this.master);
    loop.start();
    this.lastLand = 0;
  }

  setMuted(m) {
    this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.02);
  }

  scrape(speed) {
    const t = this.ctx.currentTime;
    const s = Math.min(1, speed / 45);
    this.scrapeGain.gain.setTargetAtTime(s * 0.11, t, 0.03);
    this.scrapeTone.frequency.setTargetAtTime(1700 + s * 2200, t, 0.05);
  }

  grain(t, freq, q, gain, decay, pan) {
    const { ctx } = this;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.0012);
    g.gain.exponentialRampToValueAtTime(0.0004, t + decay);
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-0.7, Math.min(0.7, pan));
    src.connect(f).connect(g).connect(p).connect(this.master);
    src.start(t, Math.random() * 0.9, decay + 0.02);
  }

  knock(t, freq, gain, decay, pan) {
    const { ctx } = this;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(freq * 1.5, t);
    o.frequency.exponentialRampToValueAtTime(freq, t + 0.012);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.0015);
    g.gain.exponentialRampToValueAtTime(0.0004, t + decay);
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-0.7, Math.min(0.7, pan));
    o.connect(g).connect(p).connect(this.master);
    o.start(t);
    o.stop(t + decay + 0.02);
  }

  // n cubes snapped off this frame. Spread over ~a frame so they crackle, not click.
  crunch(n, pan) {
    const t = this.ctx.currentTime + 0.002;
    const grains = Math.min(7, 1 + Math.ceil(n * 0.7));
    const level = 0.62 / Math.sqrt(grains);
    for (let k = 0; k < grains; k++) {
      const at = t + Math.random() * 0.024;
      const f = 2100 + Math.random() ** 1.5 * 4600;
      this.grain(at, f, 1.6 + Math.random() * 3, level * (0.6 + Math.random() * 0.8), 0.014 + Math.random() * 0.03, pan);
    }
    this.knock(t, 210 + Math.random() * 130, Math.min(0.2, 0.07 + n * 0.012), 0.045, pan);
  }

  // A piece breaking free: one dry crack.
  snap(size, pan) {
    const t = this.ctx.currentTime + 0.002;
    this.grain(t, 1500, 0.9, 0.5, 0.03, pan);
    this.grain(t + 0.009, 3400, 1.6, 0.35, 0.05, pan);
    this.knock(t, 380 / Math.max(0.7, Math.min(2.2, size)), 0.3, 0.06, pan);
  }

  // Bigger pieces land lower and longer.
  land(impact, pan, size = 1) {
    const t = this.ctx.currentTime + Math.random() * 0.01;
    if (impact < 2 || t - this.lastLand < 0.014) return;
    this.lastLand = t;
    const g = Math.min(1, impact / 24);
    const s = Math.max(0.6, Math.min(2.6, size));
    this.knock(t, (560 + Math.random() * 380) / s, (0.03 + g * 0.14) * Math.sqrt(s), 0.025 + 0.02 * s, pan);
    this.grain(t, (1500 + Math.random() * 1500) / Math.sqrt(s), 1.4, 0.03 + g * 0.14, 0.018, pan);
  }

  // The blade reaching the wooden board.
  board(pan) {
    const t = this.ctx.currentTime;
    this.knock(t, 235, 0.5, 0.07, pan);
    this.knock(t, 610, 0.16, 0.03, pan);
    this.grain(t, 1900, 0.8, 0.3, 0.014, pan);
  }

  thud() {
    const t = this.ctx.currentTime;
    this.knock(t, 82, 0.55, 0.16, 0);
    this.grain(t, 420, 0.8, 0.3, 0.07, 0);
  }
}
