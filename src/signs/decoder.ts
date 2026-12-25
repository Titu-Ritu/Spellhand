import { SIGNS, type Sign } from './hand';

/**
 * Turns noisy per-frame probabilities into deliberate letters.
 *
 * Only a letter that continues a real spell can be accepted, and it must be held
 * steady for a moment. Those letters also get a mild boost, but the evidence has to
 * be there: a hand that looks like something else is ignored, never forced to fit.
 */
export class Decoder {
  holdMs = 260;
  threshold = 0.72;
  private readonly boost = 2.5;
  private candidate: Sign | null = null;
  private held = 0;
  private smooth: number[] | null = null;

  /** 0 to 1: how close the current letter is to being accepted. */
  get progress() { return Math.min(1, this.held / this.holdMs); }
  get current() { return this.candidate; }

  reset() { this.candidate = null; this.held = 0; this.smooth = null; }

  update(dtMs: number, probs: number[] | null, valid: ReadonlySet<Sign>, moving = false): Sign | null {
    if (!probs) { this.reset(); return null; }
    const k = 1 - Math.exp(-dtMs / 45);
    this.smooth = this.smooth ? this.smooth.map((v, i) => v + (probs[i] - v) * k) : [...probs];
    const weighted = this.smooth.map((v, i) => (i < SIGNS.length && valid.has(SIGNS[i]) ? v * this.boost : v));
    const sum = weighted.reduce((a, b) => a + b, 0);
    let best = 0;
    weighted.forEach((v, i) => { if (v > weighted[best]) best = i; });
    const letter = best < SIGNS.length ? SIGNS[best] : null;
    if (!letter || !valid.has(letter) || weighted[best] / sum < this.threshold) {
      this.candidate = null;
      this.held = 0;
      return null;
    }
    if (letter !== this.candidate) { this.candidate = letter; this.held = 0; return null; }
    // A hand passing through a shape on its way to another does not count.
    if (!moving) this.held += Math.min(dtMs, 100);
    if (this.held < this.holdMs) return null;
    this.candidate = null;
    this.held = 0;
    return letter;
  }
}
