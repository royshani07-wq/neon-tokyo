// Procedural WebAudio SFX — no audio assets. Everything is synthesized:
// shots, explosions, rain ambience and a quiet synth pulse under the action.

const MUTE_KEY = "neon-tokyo-muted";

class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private musicTimer: number | null = null;
  private step = 0;
  muted = typeof localStorage !== "undefined" && localStorage.getItem(MUTE_KEY) === "1";

  /** Must be called from a user gesture at least once. */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.9;
      // Gentle limiter-ish compression so stacked explosions don't clip harshly.
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.ratio.value = 8;
      this.master.connect(comp).connect(this.ctx.destination);
      this.startRain();
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  setMuted(m: boolean) {
    this.muted = m;
    try {
      localStorage.setItem(MUTE_KEY, m ? "1" : "0");
    } catch {
      /* storage unavailable */
    }
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.03);
    }
  }

  private noiseBuffer(seconds: number): AudioBuffer | null {
    if (!this.ctx) return null;
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  private startRain() {
    if (!this.ctx || !this.master) return;
    const buf = this.noiseBuffer(2.5);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 1400;
    this.rainGain = this.ctx.createGain();
    this.rainGain.gain.value = 0.016;
    src.connect(filter).connect(this.rainGain).connect(this.master);
    src.start();
  }

  /** Quiet driving synth pulse while playing. */
  startMusic() {
    if (!this.ctx || this.musicTimer !== null) return;
    // A minor: A2 F2 C3 G2 roots, 8th-note pulse at ~132bpm.
    const roots = [110, 87.31, 130.81, 98];
    const tick = () => {
      if (!this.ctx || !this.master) return;
      const bar = Math.floor(this.step / 8) % 4;
      const root = roots[bar] ?? 110;
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.value = this.step % 2 === 0 ? root : root * 2;
      const filter = this.ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(620, t);
      filter.frequency.exponentialRampToValueAtTime(180, t + 0.2);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.045, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.21);
      osc.connect(filter).connect(gain).connect(this.master);
      osc.start(t);
      osc.stop(t + 0.23);
      this.step++;
    };
    tick();
    this.musicTimer = window.setInterval(tick, 227);
  }

  stopMusic() {
    if (this.musicTimer !== null) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  private blip(freqFrom: number, freqTo: number, dur: number, type: OscillatorType, vol: number) {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freqFrom, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqTo), t + dur);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private noiseBurst(dur: number, filterFreq: number, vol: number, type: BiquadFilterType = "lowpass") {
    if (!this.ctx || !this.master) return;
    const buf = this.noiseBuffer(dur);
    if (!buf) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(filterFreq, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, filterFreq * 0.25), t + dur);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(gain).connect(this.master);
    src.start(t);
  }

  shoot() {
    this.blip(920 + Math.random() * 240, 180, 0.09, "square", 0.055);
    this.noiseBurst(0.05, 5200, 0.05, "highpass");
  }

  enemyShoot() {
    this.blip(420, 140, 0.14, "sawtooth", 0.035);
  }

  hit() {
    this.noiseBurst(0.06, 2600, 0.09, "bandpass");
  }

  explosion(big = false) {
    this.noiseBurst(big ? 0.7 : 0.32, big ? 900 : 1500, big ? 0.5 : 0.24);
    this.blip(big ? 130 : 180, 34, big ? 0.65 : 0.3, "sine", big ? 0.5 : 0.28);
  }

  hurt() {
    this.blip(240, 70, 0.22, "sawtooth", 0.22);
    this.noiseBurst(0.16, 900, 0.18);
  }

  dash() {
    this.noiseBurst(0.18, 2400, 0.12, "bandpass");
  }

  reload() {
    this.blip(340, 520, 0.07, "square", 0.06);
    window.setTimeout(() => this.blip(620, 900, 0.06, "square", 0.07), 160);
  }

  pickup() {
    const notes = [660, 880, 1320];
    notes.forEach((f, i) => window.setTimeout(() => this.blip(f, f, 0.12, "sine", 0.12), i * 70));
  }

  upgrade() {
    const notes = [523, 659, 784, 1047];
    notes.forEach((f, i) => window.setTimeout(() => this.blip(f, f, 0.18, "triangle", 0.14), i * 85));
  }

  waveStart(boss = false) {
    if (boss) {
      this.blip(98, 98, 0.55, "sawtooth", 0.2);
      window.setTimeout(() => this.blip(98, 73, 0.7, "sawtooth", 0.22), 240);
    } else {
      this.blip(392, 392, 0.14, "triangle", 0.14);
      window.setTimeout(() => this.blip(587, 587, 0.2, "triangle", 0.14), 130);
    }
  }

  gameOver() {
    const notes = [440, 349, 262, 196];
    notes.forEach((f, i) => window.setTimeout(() => this.blip(f, f * 0.97, 0.42, "triangle", 0.16), i * 260));
  }
}

export const sound = new SoundEngine();
