import { describe, expect, it } from 'vitest';
import { Decoder } from '../src/signs/decoder';
import { extractFeatures, FEATURE_COUNT } from '../src/signs/features';
import { SIGNS, OTHER_POSES, POSES, poseToLandmarks, type Sign, type Vec3 } from '../src/signs/hand';
import { evaluate, gaussian, predict, seeded } from '../src/signs/model';
import { assess, BASE_WEIGHTS, personalize } from '../src/signs/personal';
import { MotionMeter } from '../src/signs/tracker';
import { CLASS_COUNT, NONE, syntheticSamples } from '../src/signs/synthetic';

const guess = (lm: Vec3[]) => { const p = predict(BASE_WEIGHTS, extractFeatures(lm)); return p.indexOf(Math.max(...p)); };

describe('features', () => {
  it('ignore position, size, rotation and handedness', () => {
    const lm = poseToLandmarks(POSES.Shoot);
    const a = extractFeatures(lm);
    expect(a).toHaveLength(FEATURE_COUNT);
    const t = 0.7;
    const moved = lm.map(([x, y, z]): Vec3 => [-(x * Math.cos(t) - z * Math.sin(t)) * 0.09 + 3, y * 0.09 - 1, (x * Math.sin(t) + z * Math.cos(t)) * 0.09]);
    extractFeatures(moved).forEach((v, i) => expect(v).toBeCloseTo(a[i], 5));
  });
});

describe('recognizer', () => {
  it('reads every guide pose, and rejects other shapes', () => {
    for (const l of SIGNS) expect(SIGNS[guess(poseToLandmarks(POSES[l]))]).toBe(l);
    for (const p of OTHER_POSES) expect(guess(poseToLandmarks(p))).toBe(NONE);
  });
  it('handles unseen synthetic hands', () => {
    expect(evaluate(BASE_WEIGHTS, syntheticSamples(80, seeded(99))).accuracy).toBeGreaterThan(0.97);
  });
  it('adapts to a hand it gets wrong, without forgetting the rest', () => {
    // A player whose features are all shifted: a stand-in for camera and anatomy differences.
    const rng = seeded(5);
    const offset = BASE_WEIGHTS.std.map((s) => (rng() - 0.5) * 2.4 * s);
    const mine = syntheticSamples(30, rng).map((s) => ({ ...s, x: s.x.map((v, i) => v + offset[i]) }));
    const r = assess(mine);
    expect(r.after).toBeGreaterThan(r.before);
    expect(r.after).toBeGreaterThan(0.9);
    expect(evaluate(personalize(mine), syntheticSamples(50, seeded(8))).accuracy).toBeGreaterThan(0.95);
  });
});

describe('decoder', () => {
  const sure = (l: Sign, p = 0.95) => Array.from({ length: CLASS_COUNT }, (_, i) => (i === SIGNS.indexOf(l) ? p : (1 - p) / (CLASS_COUNT - 1)));
  const run = (d: Decoder, probs: number[] | null, ms: number, valid: Sign[], moving = false) => {
    const out: Sign[] = [];
    for (let t = 0; t < ms; t += 33) { const l = d.update(33, probs, new Set(valid), moving); if (l) out.push(l); }
    return out;
  };
  it('accepts a held letter but not a flicker', () => {
    expect(run(new Decoder(), sure('Wall'), 150, ['Wall'])).toEqual([]);
    expect(run(new Decoder(), sure('Wall'), 450, ['Wall'])).toEqual(['Wall']);
  });
  it('never forces a wrong shape to fit', () => {
    expect(run(new Decoder(), sure('Fire'), 2000, ['Wall'])).toEqual([]);
    expect(run(new Decoder(), Array(CLASS_COUNT).fill(1 / CLASS_COUNT), 2000, ['Wall'])).toEqual([]);
  });
  it('ignores a moving hand and no hand', () => {
    expect(run(new Decoder(), sure('Wall'), 2000, ['Wall'], true)).toEqual([]);
    expect(run(new Decoder(), null, 2000, ['Wall'])).toEqual([]);
  });
});

describe('motion', () => {
  const at = (x: number, rng: () => number): Vec3[] => poseToLandmarks(POSES.Wall).map(([a, b, c]) => [a + x + gaussian(rng) * 0.025, b + gaussian(rng) * 0.025, c]);
  for (const fps of [30, 60, 120]) it(`tells a jittery held hand from a moving one at ${fps} fps`, () => {
    const rng = seeded(3), held = new MotionMeter(), moved = new MotionMeter();
    let falseAlarms = 0, caught = 0, n = 0;
    for (let t = 150; t < 1500; t += 1000 / fps) { if (held.update(at(0, rng), t)) falseAlarms++; if (moved.update(at((t / 1000) * 4, rng), t)) caught++; n++; }
    expect(falseAlarms).toBe(0);
    expect(caught / n).toBeGreaterThan(0.8);
  });
});
