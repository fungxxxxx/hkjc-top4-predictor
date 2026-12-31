// Synthesized Web Audio API Racing Game Sound Engine (Zero external audio files)
export class RaceAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.crowdNode = null;
    this.crowdGain = null;
    this.hoofTimer = 0;
  }

  ensureCtx() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setMuted(muted) {
    this.muted = muted;
    if (muted) this.stopAmbience();
  }

  // Starting gate bell ("Clang! Clang!")
  playGateBell() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    [0, 0.16, 0.32].forEach((offset, idx) => {
      const osc = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc2.type = "sine";
      osc.frequency.setValueAtTime(1180, now + offset);
      osc2.frequency.setValueAtTime(2380, now + offset);
      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.exponentialRampToValueAtTime(idx === 2 ? 0.22 : 0.16, now + offset + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.45);
      osc.connect(gain);
      osc2.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc2.start(now + offset);
      osc.stop(now + offset + 0.48);
      osc2.stop(now + offset + 0.48);
    });
  }

  // Soft rhythmic turf hoofbeat thud
  playHoofTick(intensity = 1) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    const baseFreq = 95 + Math.random() * 35;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.055);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.055 * intensity, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  // Stadium crowd ambience that swells during the final straight
  startAmbience() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    this.stopAmbience();
    const bufferSize = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.04 * white) / 1.04;
      lastOut = data[i];
      data[i] *= 2.5;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 650;
    filter.Q.value = 0.8;

    const gain = ctx.createGain();
    gain.gain.value = 0.02;

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start();

    this.crowdNode = noise;
    this.crowdGain = gain;
  }

  updateRaceAmbience(dt, progress, speedScale) {
    if (this.muted || !this.ctx) return;
    if (this.crowdGain) {
      // Crowd swells dramatically after 65% into the home straight
      const target = progress > 0.65 ? 0.03 + (progress - 0.65) * 0.22 : 0.025;
      this.crowdGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.15);
    }
    this.hoofTimer -= dt * speedScale;
    if (this.hoofTimer <= 0) {
      this.playHoofTick(progress > 0.72 ? 1.2 : 0.85);
      this.hoofTimer = 0.13 + Math.random() * 0.06;
    }
  }

  stopAmbience() {
    if (this.crowdNode) {
      try { this.crowdNode.stop(); } catch (_) {}
      this.crowdNode.disconnect();
      this.crowdNode = null;
    }
    this.crowdGain = null;
  }

  playWinFanfare() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + i * 0.1);
      gain.gain.setValueAtTime(0.001, now + i * 0.1);
      gain.gain.exponentialRampToValueAtTime(0.14, now + i * 0.1 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.1 + 0.42);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.1);
      osc.stop(now + i * 0.1 + 0.45);
    });
  }

  playFinishChime() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.exponentialRampToValueAtTime(660, now + 0.25);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.12, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.32);
  }

  // Cartoon trash throw whoosh + soft bonk
  playThrowTrash() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.14);
    osc.frequency.exponentialRampToValueAtTime(180, now + 0.24);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.11, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.28);

    // Cute soft bonk
    const bonk = ctx.createOscillator();
    const bGain = ctx.createGain();
    bonk.type = "sine";
    bonk.frequency.setValueAtTime(280, now + 0.22);
    bonk.frequency.exponentialRampToValueAtTime(110, now + 0.34);
    bGain.gain.setValueAtTime(0.001, now + 0.22);
    bGain.gain.exponentialRampToValueAtTime(0.16, now + 0.23);
    bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    bonk.connect(bGain);
    bGain.connect(ctx.destination);
    bonk.start(now + 0.22);
    bonk.stop(now + 0.38);
  }

  // Electric lightning crack + rolling thunder rumble
  playThunder() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Zap crack
    const zap = ctx.createOscillator();
    const zGain = ctx.createGain();
    zap.type = "sawtooth";
    zap.frequency.setValueAtTime(1400, now);
    zap.frequency.exponentialRampToValueAtTime(95, now + 0.18);
    zGain.gain.setValueAtTime(0.001, now);
    zGain.gain.exponentialRampToValueAtTime(0.18, now + 0.01);
    zGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    zap.connect(zGain);
    zGain.connect(ctx.destination);
    zap.start(now);
    zap.stop(now + 0.22);

    // Low thunder noise rumble
    const len = Math.floor(ctx.sampleRate * 0.9);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      last = (last + 0.08 * (Math.random() * 2 - 1)) / 1.08;
      d[i] = last * 3.5;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(220, now + 0.05);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.001, now + 0.03);
    nGain.gain.exponentialRampToValueAtTime(0.28, now + 0.09);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.88);
    noise.connect(lp);
    lp.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(now + 0.03);
  }

  // Spring pad BOING!
  playBoing() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(170, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.14);
    osc.frequency.exponentialRampToValueAtTime(290, now + 0.26);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.36);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.45);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.2, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.5);
  }

  // Banana peel cartoon slide whistle
  playBananaSlip() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(1550, now + 0.12);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.28);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.38);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.14, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.44);
  }

  // Mud splash splat
  playMudSplash() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(55, now + 0.16);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 340;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.13, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(lp);
    lp.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  // Cute truck reverse beep-beep! for moonwalking backwards horse
  playBackwardsBeep() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    [0, 0.24, 0.48].forEach(offset => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "square";
      osc.frequency.setValueAtTime(920, now + offset);
      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.06, now + offset + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.15);
    });
  }

  // Falling jockey cartoon whistle drop + soft thud
  playJockeyFall() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(1250, now);
    osc.frequency.exponentialRampToValueAtTime(190, now + 0.42);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.15, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.47);

    const thud = ctx.createOscillator();
    const tGain = ctx.createGain();
    thud.type = "sine";
    thud.frequency.setValueAtTime(135, now + 0.42);
    thud.frequency.exponentialRampToValueAtTime(42, now + 0.56);
    tGain.gain.setValueAtTime(0.001, now + 0.42);
    tGain.gain.exponentialRampToValueAtTime(0.22, now + 0.43);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
    thud.connect(tGain);
    tGain.connect(ctx.destination);
    thud.start(now + 0.42);
    thud.stop(now + 0.6);
  }
}
