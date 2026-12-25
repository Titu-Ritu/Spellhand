import { ESSENCES, SPELLS, type Element, type SpellId } from './game/spells';

/** All sound is synthesised, so there are no audio files to load. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  muted = false;

  unlock() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const c = (this.ctx = new AudioContext());
    const comp = c.createDynamicsCompressor();
    this.master = c.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5;
    this.master.connect(comp).connect(c.destination);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // A slow, open fifth underneath everything.
    for (const [f, v] of [[73.4, 0.05], [110, 0.035], [146.8, 0.02], [174.6, 0.012]]) {
      const o = c.createOscillator(), g = c.createGain(), lfo = c.createOscillator(), depth = c.createGain();
      o.type = 'triangle'; o.frequency.value = f; g.gain.value = v; lfo.frequency.value = 0.05 + f / 2500; depth.gain.value = v * 0.6;
      lfo.connect(depth).connect(g.gain); o.connect(g).connect(this.master); o.start(); lfo.start();
    }
  }
  setMuted(m: boolean) { this.muted = m; if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.5, this.ctx.currentTime, 0.05); }

  private tone(f0: number, f1: number, dur: number, vol: number, type: OscillatorType = 'sine', delay = 0) {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + delay, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.05);
  }
  private hiss(f0: number, f1: number, dur: number, vol: number, type: BiquadFilterType = 'bandpass', delay = 0) {
    if (!this.ctx || !this.master || !this.noise) return;
    const t = this.ctx.currentTime + delay, s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    s.buffer = this.noise; s.loop = true; f.type = type; f.Q.value = 1.2; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.15); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }

  /** Each letter of a word climbs the scale. */
  letter(i: number) { const f = 440 * 2 ** ([0, 3, 7, 12][Math.min(i, 3)] / 12); this.tone(f, f, 0.5, 0.16, 'triangle'); this.tone(f * 2, f * 2, 0.3, 0.05); }
  fizzle() { this.tone(200, 90, 0.25, 0.1, 'triangle'); }
  /** A spell sounds like its elements, plus its shape. */
  cast(id: SpellId, charge = 0) {
    const { essence, shape } = SPELLS[id];
    if (shape === 'Wall') { this.tone(70, 48, 0.9, 0.35, 'triangle'); this.hiss(300, 120, 0.9, 0.3, 'lowpass'); }
    if (shape === 'Wave') { this.hiss(200, 1800, 1, 0.4); this.tone(60, 110, 0.9, 0.3); }
    if (shape === 'Trap') [0, 0.12].forEach((d, i) => this.tone(330 * (i ? 1.5 : 1), 330 * (i ? 1.5 : 1), 0.4, 0.09, 'triangle', d));
    if (charge > 0.3) this.tone(55, 28, 1.1, 0.5 * charge, 'sine');
    ESSENCES[essence].parts.forEach((p, i) => this.element(p, i * 0.08));
  }
  private element(e: Element, at: number) {
    switch (e) {
      case 'Fire': this.hiss(700, 2400, 0.5, 0.4, 'bandpass', at); this.tone(220, 70, 0.4, 0.2, 'triangle', at); break;
      case 'Water': this.hiss(2400, 500, 0.8, 0.45, 'lowpass', at); this.tone(500, 260, 0.4, 0.07, 'sine', at); break;
      case 'Earth': this.tone(95, 34, 0.7, 0.5, 'sine', at); this.hiss(500, 90, 0.5, 0.4, 'lowpass', at + 0.4); break;
      case 'Air': this.hiss(500, 3200, 0.8, 0.35, 'bandpass', at); break;
      case 'Thunder': this.hiss(5000, 300, 0.35, 0.5, 'lowpass', at); this.tone(70, 30, 0.8, 0.4, 'triangle', at + 0.05); break;
      case 'Ice': [1760, 2349, 2794].forEach((f, i) => this.tone(f, f * 0.98, 0.35, 0.05, 'triangle', at + i * 0.045)); this.hiss(6000, 3000, 0.3, 0.2, 'highpass', at); break;
    }
  }
  arrow() { this.hiss(3000, 900, 0.35, 0.25); }
  thud() { this.tone(140, 60, 0.25, 0.25, 'triangle'); }
  pick() { [440, 659, 880].forEach((f, i) => this.tone(f, f, 0.6, 0.1, 'triangle', i * 0.07)); }
  reaction() { this.tone(130, 38, 0.6, 0.5); this.hiss(3000, 200, 0.6, 0.35, 'lowpass'); [659, 988, 1319].forEach((f, i) => this.tone(f, f, 0.7, 0.07, 'triangle', i * 0.05)); }
  death() { this.hiss(1400, 150, 0.4, 0.25, 'lowpass'); this.tone(160, 50, 0.3, 0.2, 'triangle'); }
  breach() { this.tone(90, 30, 0.9, 0.6, 'sawtooth'); this.hiss(700, 80, 0.8, 0.4, 'lowpass'); }
  fanfare(won: boolean) { (won ? [294, 440, 587, 740, 880] : [294, 262, 220, 147]).forEach((f, i) => this.tone(f, f, 1.3, 0.13, 'triangle', i * 0.15)); }
}
