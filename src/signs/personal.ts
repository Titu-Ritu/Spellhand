import base from './weights.json';
import { SIGNS } from './hand';
import { evaluate, seeded, train, type Sample, type Weights } from './model';
import { syntheticSamples } from './synthetic';

const KEY = 'spellhand2.samples.v2';
export const BASE_WEIGHTS = base as Weights;

export function loadSamples(): Sample[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter((s): s is Sample => Array.isArray(s?.x) && s.x.length === base.inputs && s.x.every(Number.isFinite) && Number.isInteger(s.y) && s.y >= 0 && s.y <= SIGNS.length);
  } catch { return []; }
}
export function saveSamples(samples: Sample[]) {
  try { localStorage.setItem(KEY, JSON.stringify(samples.map((s) => ({ x: s.x.map((v) => +v.toFixed(4)), y: s.y })))); } catch { /* storage unavailable: training lasts for this visit */ }
}

/** Fine-tune the shipped model on the player's own hand, keeping synthetic data in the mix so it doesn't forget. */
export function personalize(samples: Sample[]): Weights {
  if (!samples.length) return BASE_WEIGHTS;
  const synthetic = syntheticSamples(70, seeded(11));
  const repeat = Math.max(1, Math.round((synthetic.length * 1.5) / samples.length));
  const mixed = [...synthetic];
  for (let i = 0; i < repeat; i++) mixed.push(...samples);
  return train(BASE_WEIGHTS, mixed, { epochs: 12, lr: 0.002 }, seeded(12));
}

/**
 * Honest score on real recordings: the last quarter of each recording is held out,
 * and never trained on. Neighbouring frames look alike, so a middle gap is dropped too.
 */
export function assess(samples: Sample[]) {
  const learn: Sample[] = [], check: Sample[] = [];
  for (let y = 0; y <= SIGNS.length; y++) {
    const own = samples.filter((s) => s.y === y);
    learn.push(...own.slice(0, Math.floor(own.length * 0.65)));
    check.push(...own.slice(Math.floor(own.length * 0.75)));
  }
  return { before: evaluate(BASE_WEIGHTS, check).accuracy, after: evaluate(personalize(learn), check).accuracy, count: check.length };
}
