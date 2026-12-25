/**
 * A jointed model of a right hand, palm toward the viewer.
 * Axes: +x toward the thumb, +y toward the fingertips, +z out of the palm.
 * Unit length: wrist to middle knuckle.
 *
 * The same model draws the sign guides and generates training data, so what
 * players are shown is what the recognizer learned.
 * Landmark order follows MediaPipe: wrist, thumb x4, index x4, middle, ring, pinky.
 */
export type Vec3 = [number, number, number];

export const SIGNS = ['Fire', 'Water', 'Earth', 'Air', 'Thunder', 'Ice', 'Two', 'Three', 'Shoot', 'Wall', 'Wave', 'Trap'] as const;
export type Sign = (typeof SIGNS)[number];

/** Flexion of each joint and sideways spread, in degrees. */
export interface FingerPose { flex: Vec3; spread: number }
export interface HandPose {
  /** Direction of each thumb bone. */
  thumb: [Vec3, Vec3, Vec3];
  /** Index, middle, ring, pinky. */
  fingers: [FingerPose, FingerPose, FingerPose, FingerPose];
}

const KNUCKLES: Vec3[] = [[0.28, 0.96, 0], [0.05, 1, 0], [-0.17, 0.93, 0], [-0.37, 0.82, 0]];
const BONES: Vec3[] = [[0.45, 0.27, 0.22], [0.5, 0.31, 0.23], [0.46, 0.29, 0.22], [0.36, 0.21, 0.19]];
const THUMB_BASE: Vec3 = [0.28, 0.25, 0.08];
const THUMB_BONES: Vec3 = [0.42, 0.33, 0.28];

const up = (spread = 0): FingerPose => ({ flex: [4, 5, 4], spread });
const fist = (): FingerPose => ({ flex: [82, 98, 55], spread: 0 });
const bend = (a: number, b: number, c: number, spread = 0): FingerPose => ({ flex: [a, b, c], spread });

const THUMB_OVER: HandPose['thumb'] = [[0.3, 0.5, 0.8], [-0.6, 0.5, 0.5], [-0.95, 0.2, 0]];
const THUMB_OUT: HandPose['thumb'] = [[0.8, 0.6, 0.1], [0.95, 0.3, 0], [1, 0.1, 0]];

export const POSES: Record<Sign, HandPose> = {
  Fire: { thumb: THUMB_OUT, fingers: [fist(), fist(), fist(), fist()] },
  Water: { thumb: [[0.3, 0.4, 0.85], [0, 0.45, 0.9], [0, 0.6, 0.8]], fingers: [bend(30, 45, 30), bend(30, 45, 30), bend(30, 45, 30), bend(30, 45, 30)] },
  Earth: { thumb: THUMB_OVER, fingers: [fist(), fist(), fist(), fist()] },
  Air: { thumb: [[0.2, 0.6, 0.75], [-0.2, 0.7, 0.7], [-0.3, 0.8, 0.5]], fingers: [bend(50, 60, 35), up(-2), up(-9), up(-18)] },
  Thunder: { thumb: THUMB_OVER, fingers: [up(4), fist(), fist(), up(-8)] },
  Ice: { thumb: THUMB_OUT, fingers: [up(12), up(2), up(-9), up(-20)] },
  Two: { thumb: THUMB_OVER, fingers: [up(13), up(-10), fist(), fist()] },
  Three: { thumb: [[0, 0.5, 0.85], [-0.7, 0.3, 0.5], [-0.95, 0.1, 0.1]], fingers: [up(13), up(0), up(-13), fist()] },
  Shoot: { thumb: THUMB_OUT, fingers: [up(2), fist(), fist(), fist()] },
  Wall: { thumb: [[0.1, 0.7, 0.6], [-0.7, 0.5, 0.35], [-0.95, 0.2, 0.1]], fingers: [up(), up(), up(), up()] },
  Wave: { thumb: THUMB_OUT, fingers: [fist(), fist(), fist(), up(-22)] },
  Trap: { thumb: THUMB_OVER, fingers: [fist(), fist(), fist(), up(-6)] },
};

/** What a hand looks like when it isn't signing. */
export const REST_POSE: HandPose = { thumb: [[0.7, 0.7, 0.3], [0.6, 0.75, 0.3], [0.4, 0.9, 0.2]], fingers: [bend(18, 25, 12, 6), bend(20, 28, 14), bend(24, 30, 15, -5), bend(26, 30, 15, -12)] };

/** Shapes that mean nothing; the recognizer learns to reject them. */
export const OTHER_POSES: HandPose[] = [
  REST_POSE,
  { thumb: THUMB_OVER, fingers: [up(), fist(), fist(), fist()] }, // pointing
  { thumb: THUMB_OUT, fingers: [up(8), up(-6), fist(), fist()] }, // thumb and two fingers
];

const norm = (v: Vec3): Vec3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const step = (p: Vec3, d: Vec3, l: number): Vec3 => [p[0] + d[0] * l, p[1] + d[1] * l, p[2] + d[2] * l];

/** Forward kinematics. `boneScale` lets the data generator vary hand proportions. */
export function poseToLandmarks(pose: HandPose, boneScale: (bone: number) => number = () => 1): Vec3[] {
  const out: Vec3[] = [[0, 0, 0], THUMB_BASE];
  let p = THUMB_BASE;
  pose.thumb.forEach((dir, i) => {
    p = step(p, norm(dir), THUMB_BONES[i] * boneScale(i));
    out.push(p);
  });
  pose.fingers.forEach((finger, f) => {
    const s = (finger.spread * Math.PI) / 180;
    let angle = 0;
    p = KNUCKLES[f];
    out.push(p);
    finger.flex.forEach((deg, j) => {
      angle += (deg * Math.PI) / 180;
      const reach = Math.cos(angle);
      p = step(p, [Math.sin(s) * reach, Math.cos(s) * reach, Math.sin(angle)], BONES[f][j] * boneScale(3 + f * 3 + j));
      out.push(p);
    });
  });
  return out;
}

/** Smoothly mix two landmark sets, for animating between signs. */
export const mixLandmarks = (a: Vec3[], b: Vec3[], t: number): Vec3[] =>
  a.map((p, i) => [p[0] + (b[i][0] - p[0]) * t, p[1] + (b[i][1] - p[1]) * t, p[2] + (b[i][2] - p[2]) * t]);

export const HAND_BONES: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];

export const SIGN_TIPS: Record<Sign, string> = {
  Fire: 'Make a fist and stick your thumb straight out, like a lighter.',
  Water: 'Curve your hand as if holding a cup of water.',
  Earth: 'Make a tight fist with your thumb over your fingers.',
  Air: 'Touch your thumb to your index fingertip. Keep the other three fingers up.',
  Thunder: 'Index and little fingers up. Thumb holds the middle two down.',
  Ice: 'Open hand, all five fingers spread wide.',
  Two: 'Two fingers up, spread apart. Thumb across your palm.',
  Three: 'Index, middle and ring fingers up. Thumb holds the little finger.',
  Shoot: 'Finger gun: index finger up, thumb straight out.',
  Wall: 'Flat hand, fingers together. Fold your thumb across your palm.',
  Wave: 'Surf’s up: thumb and little finger out, the rest folded.',
  Trap: 'Little finger up only. Thumb over the other fingers.',
};
