/**
 * End-to-end check without a person: render 3D hands of different builds and angles,
 * run them through the real MediaPipe tracker, and score the recognizer on the result.
 * The recognizer never trains on these. Open /bench.html while `npm run dev` is running.
 */
import * as THREE from 'three';
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { extractFeatures } from '../src/signs/features';
import { SIGNS, OTHER_POSES, POSES, poseToLandmarks, type HandPose, type Vec3 } from '../src/signs/hand';
import { gaussian, predict, seeded } from '../src/signs/model';
import { BASE_WEIGHTS } from '../src/signs/personal';
import { NONE } from '../src/signs/synthetic';

const canvas = document.querySelector<HTMLCanvasElement>('#c')!, out = document.querySelector('#out')!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(35, 4 / 3, 0.1, 50);
camera.position.set(0, 0.75, 5.2); camera.lookAt(0, 0.75, 0);
const key = new THREE.DirectionalLight('#fff', 2); key.position.set(2, 3, 4);
scene.add(new THREE.HemisphereLight('#fff', '#886655', 1.6), key);
const ball = new THREE.SphereGeometry(1, 16, 12);

function build(pose: HandPose, thick: number, skin: string) {
  const g = new THREE.Group(), mat = new THREE.MeshStandardMaterial({ color: skin, roughness: 0.6 }), p = poseToLandmarks(pose);
  const seg = (a: Vec3, b: Vec3, ra: number, rb: number) => {
    for (let i = 0; i <= 16; i++) {
      const t = i / 16, m = new THREE.Mesh(ball, mat);
      m.position.set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
      m.scale.setScalar((ra + (rb - ra) * t) * thick); g.add(m);
    }
  };
  for (const k of [5, 9, 13, 17]) seg([p[k][0] * 0.45, 0.05, -0.02], p[k], 0.17, 0.125);
  seg([0.1, 0.1, 0], p[2], 0.17, 0.13); seg(p[1], p[5], 0.13, 0.12);
  for (let f = 0; f < 5; f++) for (let j = 1; j < 4; j++) { const w = f === 0 ? 0.11 : f === 4 ? 0.085 : 0.1; seg(p[f * 4 + j], p[f * 4 + j + 1], w, w * 0.88); }
  seg([0, 0.05, -0.03], [0, -1.6, -0.1], 0.2, 0.24);
  return g;
}

const files = await FilesetResolver.forVisionTasks('/wasm');
const tracker = await HandLandmarker.createFromOptions(files, {
  baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task', delegate: 'GPU' }, runningMode: 'IMAGE', numHands: 1,
});
const rng = seeded(42), rows: { truth: number; guess: number; sure: number }[] = [];
const poses: [number, HandPose][] = [...SIGNS.map((l, i): [number, HandPose] => [i, POSES[l]]), ...OTHER_POSES.map((p): [number, HandPose] => [NONE, p])];
for (const [truth, pose] of poses) {
  for (const yaw of [-0.35, -0.2, -0.07, 0.07, 0.2, 0.35]) for (const thick of [0.85, 1.1]) for (const mirror of [1, -1]) {
    const varied: HandPose = { ...pose, fingers: pose.fingers.map((f) => ({ spread: f.spread, flex: f.flex.map((a) => a + gaussian(rng) * 4) as Vec3 })) as HandPose['fingers'] };
    const g = build(varied, thick, ['#d79a78', '#8a5a3c', '#f0c2a2'][Math.floor(rng() * 3)]);
    const side = truth === SIGNS.indexOf('Water') ? -0.4 : 0; // how people really hold a cup
    g.rotation.set(gaussian(rng) * 0.08, yaw + side, gaussian(rng) * 0.08);
    const holder = new THREE.Group(); holder.scale.x = mirror; holder.add(g); scene.add(holder);
    scene.background = new THREE.Color().setHSL(rng(), 0.12, 0.35 + rng() * 0.35);
    renderer.render(scene, camera); scene.remove(holder);
    const lm = tracker.detect(canvas).worldLandmarks[0];
    if (!lm) { rows.push({ truth, guess: -1, sure: 0 }); continue; }
    const p = predict(BASE_WEIGHTS, extractFeatures(lm.map((q): Vec3 => [q.x, q.y, q.z]))), guess = p.indexOf(Math.max(...p));
    rows.push({ truth, guess, sure: p[guess] });
  }
}
const names = [...SIGNS, '-'], found = rows.filter((r) => r.guess >= 0), letters = found.filter((r) => r.truth !== NONE), others = found.filter((r) => r.truth === NONE);
const rate = (a: typeof rows) => ((100 * a.filter((r) => r.guess === r.truth).length) / a.length).toFixed(1) + '%';
const result = {
  images: rows.length, handFound: found.length, letters: rate(letters), rejectsOtherShapes: rate(others),
  perLetter: names.map((n, i) => { const m = found.filter((r) => r.truth === i), wrong: Record<string, number> = {}; m.filter((r) => r.guess !== i).forEach((r) => (wrong[names[r.guess]] = (wrong[names[r.guess]] ?? 0) + 1)); return `${n} ${m.length - Object.values(wrong).reduce((a, b) => a + b, 0)}/${m.length} ${Object.keys(wrong).length ? JSON.stringify(wrong) : ''}`; }),
};
out.textContent = JSON.stringify(result, null, 2);
Object.assign(window, { bench: result });
