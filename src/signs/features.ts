import type { Vec3 } from './hand';

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: Vec3): Vec3 => { const l = len(a) || 1e-6; return [a[0] / l, a[1] / l, a[2] / l]; };
const dist = (a: Vec3, b: Vec3) => len(sub(a, b));

/**
 * Re-express landmarks in the palm's own frame, so position, size, tilt and
 * left/right hand no longer matter.
 */
export function toPalmFrame(lm: Vec3[]): Vec3[] {
  const wrist = lm[0];
  const y = unit(sub(lm[9], wrist));
  const across = sub(lm[5], lm[17]);
  const x = unit(sub(across, [y[0] * dot(across, y), y[1] * dot(across, y), y[2] * dot(across, y)]));
  const z = cross(x, y);
  const scale = dist(lm[9], wrist) || 1e-6;
  const out = lm.map((p): Vec3 => {
    const d = sub(p, wrist);
    return [dot(d, x) / scale, dot(d, y) / scale, dot(d, z) / scale];
  });
  // Fingers only bend toward the palm, so their depth tells us which side the palm is on.
  // This avoids depending on a left/right label.
  let palmward = out[4][2] - out[1][2];
  for (const knuckle of [5, 9, 13, 17]) for (let j = 1; j < 4; j++) palmward += out[knuckle + j][2] - out[knuckle][2];
  if (palmward < 0) for (const p of out) p[2] = -p[2];
  return out;
}

const KNUCKLE = [5, 9, 13, 17];
const TIPS = [8, 12, 16, 20];

export function extractFeatures(landmarks: Vec3[]): number[] {
  const p = toPalmFrame(landmarks);
  const f: number[] = [];
  const bendAt = (a: number, b: number, c: number) => dot(unit(sub(p[b], p[a])), unit(sub(p[c], p[b])));
  for (const k of KNUCKLE) {
    f.push(bendAt(0, k, k + 1), bendAt(k, k + 1, k + 2), bendAt(k + 1, k + 2, k + 3), dist(p[k + 3], p[0]) - 1);
  }
  f.push(bendAt(1, 2, 3), bendAt(2, 3, 4), ...p[4]);
  for (const target of [8, 12, 6, 5, 10, 14, 18, 17]) f.push(dist(p[4], p[target]));
  for (let i = 0; i < 3; i++) f.push(dist(p[TIPS[i]], p[TIPS[i + 1]]));
  return f;
}

export const FEATURE_COUNT = 32;
