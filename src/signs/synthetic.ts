import { extractFeatures } from './features';
import { SIGNS, OTHER_POSES, POSES, poseToLandmarks, type HandPose, type Vec3 } from './hand';
import { gaussian, type Rng, type Sample } from './model';

/** Class index for "not one of our signs". */
export const NONE = SIGNS.length;
export const CLASS_COUNT = SIGNS.length + 1;

function jitter(pose: HandPose, rng: Rng): HandPose {
  // Joints in a real hand move together, so mix shared and per-joint noise.
  const shared = gaussian(rng) * 6;
  // Trackers tend to report bent fingers as straighter than they are.
  const understated = 0.68 + rng() * 0.37;
  return {
    thumb: pose.thumb.map((d) => d.map((v) => v + gaussian(rng) * 0.2) as Vec3) as HandPose['thumb'],
    fingers: pose.fingers.map((f) => {
      const own = gaussian(rng) * 5;
      return {
        flex: f.flex.map((a) => Math.max(-8, a * understated + shared + own + gaussian(rng) * 8)) as Vec3,
        spread: f.spread + gaussian(rng) * 4,
      };
    }) as HandPose['fingers'],
  };
}

/** Rotate as if in front of a webcam, then degrade depth, which cameras estimate poorly. */
function photograph(lm: Vec3[], rng: Rng): Vec3[] {
  const [ax, ay, az] = [gaussian(rng) * 0.3, gaussian(rng) * 0.5, gaussian(rng) * 0.3];
  const depth = 0.55 + rng() * 0.6;
  const rot = (a: number, b: number, t: number): [number, number] => [a * Math.cos(t) - b * Math.sin(t), a * Math.sin(t) + b * Math.cos(t)];
  const mirror = rng() < 0.5 ? -1 : 1;
  return lm.map(([x, y, z]) => {
    [y, z] = rot(y, z, ax);
    [z, x] = rot(z, x, ay);
    [x, y] = rot(x, y, az);
    return [(x + gaussian(rng) * 0.03) * mirror, y + gaussian(rng) * 0.03, (z + gaussian(rng) * 0.06) * depth];
  });
}

export function syntheticLandmarks(classIndex: number, rng: Rng): Vec3[] {
  const base = classIndex === NONE ? OTHER_POSES[Math.floor(rng() * OTHER_POSES.length)] : POSES[SIGNS[classIndex]];
  const size = Array.from({ length: 15 }, () => 1 + gaussian(rng) * 0.05);
  return photograph(poseToLandmarks(jitter(base, rng), (b) => size[b]), rng);
}

export function syntheticSamples(perClass: number, rng: Rng): Sample[] {
  const out: Sample[] = [];
  for (let y = 0; y < CLASS_COUNT; y++) {
    const n = y === NONE ? perClass * 3 : perClass;
    for (let i = 0; i < n; i++) out.push({ x: extractFeatures(syntheticLandmarks(y, rng)), y });
  }
  return out;
}
