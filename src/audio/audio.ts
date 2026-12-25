// Tiny procedural WebAudio layer. All sounds are synthesized at runtime so the
// game ships without audio assets. Audio failures are always non-fatal.

export type SoundName =
  | 'ui'
  | 'place'
  | 'sell'
  | 'upgrade'
  | 'deny'
  | 'shot_kinetic'
  | 'shot_laser'
  | 'shot_plasma'
  | 'explosion'
  | 'hit'
  | 'wall'
  | 'alarm'
  | 'wave'
  | 'victory'
  | 'defeat'
  | 'aircraft'
  | 'select';

const THROTTLE_MS: Partial<Record<SoundName, number>> = {
  shot_kinetic: 60,
  shot_laser: 75,
  shot_plasma: 90,
  hit: 85,
  explosion: 95,
  wall: 110,
  alarm: 420,
  select: 40,
  ui: 35,
};

export class AudioFx {
  private ctx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private lastPlayed: Partial<Record<SoundName, number>> = {};
  enabled = true;

  unlock(): void {
    if (!this.enabled) return;
    try {
      if (!this.ctx) {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.noiseBuf = this.makeNoise(this.ctx);
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
    } catch {
      this.ctx = null;
    }
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    try {
      localStorage.setItem('frontier-muted', on ? '0' : '1');
    } catch {
      // storage unavailable; preference simply won't persist
    }
    if (on) this.unlock();
  }

  private makeNoise(ctx: AudioContext): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * 0.5);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  play(name: SoundName): void {
    if (!this.enabled || !this.ctx) return;
    const now = performance.now();
    const throttle = THROTTLE_MS[name] ?? 0;
    const last = this.lastPlayed[name] ?? -Infinity;
    if (now - last < throttle) return;
    this.lastPlayed[name] = now;
    try {
      switch (name) {
        case 'ui':
          this.tone(620, 860, 0.06, 'sine', 0.035);
          break;
        case 'select':
          this.tone(920, 1150, 0.04, 'sine', 0.025);
          break;
        case 'place':
          this.tone(300, 520, 0.11, 'triangle', 0.05);
          this.noise(0.08, 0.035, 1400, 'highpass');
          break;
        case 'sell':
          this.tone(440, 200, 0.16, 'triangle', 0.045);
          break;
        case 'upgrade':
          this.tone(520, 660, 0.08, 'sine', 0.04);
          this.tone(660, 880, 0.12, 'sine', 0.04, 0.07);
          break;
        case 'deny':
          this.tone(190, 130, 0.15, 'square', 0.035);
          break;
        case 'shot_kinetic':
          this.noise(0.07, 0.045, 1800, 'bandpass');
          this.tone(240, 90, 0.07, 'triangle', 0.03);
          break;
        case 'shot_laser':
          this.tone(1650, 620, 0.075, 'sawtooth', 0.022);
          break;
        case 'shot_plasma':
          this.tone(180, 55, 0.24, 'sine', 0.06);
          this.noise(0.2, 0.035, 520, 'lowpass');
          break;
        case 'explosion':
          this.noise(0.38, 0.11, 650, 'lowpass');
          this.tone(110, 38, 0.36, 'sine', 0.09);
          break;
        case 'hit':
          this.noise(0.045, 0.03, 1500, 'bandpass');
          break;
        case 'wall':
          this.tone(260, 120, 0.12, 'square', 0.03);
          this.noise(0.12, 0.05, 1300, 'bandpass');
          break;
        case 'alarm':
          this.tone(540, 520, 0.16, 'sawtooth', 0.035);
          this.tone(410, 390, 0.18, 'sawtooth', 0.035, 0.2);
          break;
        case 'wave':
          this.tone(140, 190, 0.5, 'sawtooth', 0.045);
          this.tone(190, 240, 0.45, 'sawtooth', 0.035, 0.34);
          break;
        case 'victory':
          [392, 494, 587, 784].forEach((f, i) => this.tone(f, f, 0.35, 'triangle', 0.055, i * 0.13));
          break;
        case 'defeat':
          [330, 262, 196, 131].forEach((f, i) => this.tone(f, f * 0.94, 0.4, 'sawtooth', 0.045, i * 0.18));
          this.noise(0.7, 0.06, 320, 'lowpass');
          break;
        case 'aircraft':
          this.noise(0.34, 0.045, 700, 'bandpass');
          this.tone(300, 460, 0.3, 'sine', 0.025);
          break;
      }
    } catch {
      // ignore audio failures
    }
  }

  private tone(freqStart: number, freqEnd: number, dur: number, type: OscillatorType, gainPeak: number, delay = 0): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + dur);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, gainPeak), t0 + Math.min(0.012, dur * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  private noise(dur: number, gainPeak: number, freq: number, type: BiquadFilterType, delay = 0): void {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuf) return;
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, t0);
    filter.Q.setValueAtTime(0.8, t0);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, gainPeak), t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }
}
