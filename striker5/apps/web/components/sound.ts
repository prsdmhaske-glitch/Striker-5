// Fully generated WebAudio sound for Striker 5 — no external audio assets.
// Everything starts only after a user gesture calls unlock().

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private crowdGain: GainNode | null = null;
  private crowdStarted = false;
  muted = false;
  volume = 0.9;

  unlock() {
    try { this.unlockInner(); } catch { /* audio must never break input */ }
  }

  private unlockInner() {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
    this.startCrowd();
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.03);
    }
  }

  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.ctx && this.master && !this.muted) {
      this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.03);
    }
  }

  private noiseBuffer(seconds: number): AudioBuffer | null {
    if (!this.ctx) return null;
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      // Pinkish noise: softens the hiss into a crowd-like wash.
      const white = Math.random() * 2 - 1;
      last = last * 0.92 + white * 0.08;
      data[i] = last * 3.2;
    }
    return buf;
  }

  private startCrowd() {
    if (!this.ctx || !this.master || this.crowdStarted) return;
    const buf = this.noiseBuffer(4);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 520;
    filter.Q.value = 0.45;
    this.crowdGain = this.ctx.createGain();
    this.crowdGain.gain.value = 0.055;
    src.connect(filter).connect(this.crowdGain).connect(this.master);
    src.start();
    // Slow swell so the crowd breathes.
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 0.02;
    lfo.connect(lfoGain).connect(this.crowdGain.gain);
    lfo.start();
    this.crowdStarted = true;
  }

  crowdSwell(amount = 0.22, seconds = 2.4) {
    if (!this.ctx || !this.crowdGain) return;
    const t = this.ctx.currentTime;
    this.crowdGain.gain.cancelScheduledValues(t);
    this.crowdGain.gain.setValueAtTime(this.crowdGain.gain.value, t);
    this.crowdGain.gain.linearRampToValueAtTime(amount, t + 0.25);
    this.crowdGain.gain.exponentialRampToValueAtTime(0.055, t + seconds);
  }

  private tone(freqA: number, freqB: number, dur: number, type: OscillatorType, vol: number, delay = 0) {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqA, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, freqB), t + dur);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private burst(dur: number, filterFreq: number, vol: number, type: BiquadFilterType = 'lowpass') {
    if (!this.ctx || !this.master) return;
    const buf = this.noiseBuffer(dur);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = filterFreq;
    const gain = this.ctx.createGain();
    const t = this.ctx.currentTime;
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter).connect(gain).connect(this.master);
    src.start(t);
  }

  click() { this.tone(880, 660, 0.07, 'triangle', 0.08); }
  kick(power = 0.5) { this.tone(150 + power * 60, 48, 0.16, 'sine', 0.25 + power * 0.3); this.burst(0.08, 900, 0.12); }
  pass() { this.tone(130, 60, 0.11, 'sine', 0.16); }
  tackle() { this.burst(0.18, 420, 0.3); this.tone(90, 40, 0.18, 'sine', 0.22); }
  skill() { this.burst(0.22, 2400, 0.1, 'bandpass'); this.tone(520, 1040, 0.18, 'sawtooth', 0.04); }
  post() { this.tone(1180, 1160, 0.5, 'square', 0.05); }
  save() { this.burst(0.14, 700, 0.2); this.crowdSwell(0.14, 1.4); }

  whistle(times = 1) {
    if (!this.ctx || !this.master) return;
    for (let i = 0; i < times; i++) {
      const t = this.ctx.currentTime + i * 0.32;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const vibrato = this.ctx.createOscillator();
      const vibGain = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.value = 2350;
      vibrato.frequency.value = 38;
      vibGain.gain.value = 260;
      vibrato.connect(vibGain).connect(osc.frequency);
      const dur = times > 1 && i === times - 1 ? 0.55 : 0.22;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.06, t + 0.02);
      gain.gain.setValueAtTime(0.06, t + dur - 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(gain).connect(this.master);
      osc.start(t); vibrato.start(t);
      osc.stop(t + dur + 0.02); vibrato.stop(t + dur + 0.02);
    }
  }

  perfect() { this.tone(1319, 1319, 0.16, 'triangle', 0.1); this.tone(1760, 1760, 0.24, 'triangle', 0.09, 0.09); }
  beast() {
    this.tone(98, 392, 0.7, 'sawtooth', 0.14);
    this.tone(147, 587, 0.7, 'square', 0.06, 0.05);
    this.crowdSwell(0.3, 2.6);
  }
  rain(on: boolean) { if (on) this.crowdSwell(0.09, 6); }

  goal(homeTeam: boolean) {
    this.crowdSwell(homeTeam ? 0.34 : 0.18, 3.4);
    if (homeTeam) {
      [523, 659, 784, 1047].forEach((f, i) => this.tone(f, f, 0.34, 'triangle', 0.12, i * 0.11));
    } else {
      [392, 330, 262].forEach((f, i) => this.tone(f, f, 0.36, 'triangle', 0.09, i * 0.14));
    }
  }
}
