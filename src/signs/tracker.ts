import type { HandLandmarker } from '@mediapipe/tasks-vision';
import { extractFeatures } from './features';
import type { Vec3 } from './hand';
import { predict, type Weights } from './model';

const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export interface Reading {
  /** 0 to 1 screen positions, not mirrored. */
  screen: Vec3[];
  features: number[];
  probs: number[];
  moving: boolean;
}

/**
 * Is the hand travelling between shapes, or being held? Measured over about a tenth of a
 * second: neighbouring frames can be a few milliseconds apart, where jitter looks like speed.
 */
export class MotionMeter {
  private past: { at: number; points: Vec3[] }[] = [];
  reset() { this.past = []; }
  update(points: Vec3[], now: number): boolean {
    while (this.past.length > 1 && now - this.past[1].at >= 100) this.past.shift();
    const from = this.past[0];
    this.past.push({ at: now, points });
    if (!from || now - from.at < 60) return false;
    const size = Math.hypot(points[9][0] - points[0][0], points[9][1] - points[0][1]) || 1;
    const travel = points.reduce((sum, p, i) => sum + Math.hypot(p[0] - from.points[i][0], p[1] - from.points[i][1]), 0) / points.length;
    return travel / size / ((now - from.at) / 1000) > 2.2; // palm lengths per second
  }
}

/** Webcam to hand landmarks to letter probabilities. Video never leaves the page. */
export class HandTracker {
  readonly video = document.createElement('video');
  weights: Weights;
  latest: Reading | null = null;
  inferenceMs = 0;
  private landmarker: HandLandmarker | null = null;
  private stream: MediaStream | null = null;
  private lastTime = -1;
  private lastAt = 0;
  private readonly motion = new MotionMeter();

  constructor(weights: Weights) {
    this.weights = weights;
    this.video.playsInline = true;
    this.video.muted = true;
  }

  get running() { return this.stream !== null; }

  async loadModel() {
    if (this.landmarker) return;
    const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision');
    const files = await FilesetResolver.forVisionTasks(new URL('wasm', document.baseURI).href);
    const create = (delegate: 'GPU' | 'CPU') => HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate }, runningMode: 'VIDEO', numHands: 1,
    });
    this.landmarker = await create('GPU').catch(() => create('CPU'));
  }

  private starting: Promise<void> | null = null;

  /** Safe to call twice: both callers wait for the same camera. */
  start(): Promise<void> {
    if (this.stream) return Promise.resolve();
    return (this.starting ??= this.open().finally(() => { this.starting = null; }));
  }

  private async open() {
    if (!navigator.mediaDevices) throw new DOMException('No camera API', 'NotFoundError');
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, frameRate: { ideal: 30 }, facingMode: 'user' } });
    try {
      await this.loadModel();
      this.video.srcObject = stream;
      // Browsers cancel play() if the element was moved in the page a moment ago; a second try succeeds.
      await this.video.play().catch(() => this.video.play());
      this.stream = stream;
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop());
      throw e;
    }
  }

  stop() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.latest = null;
  }

  /** Returns true when a new camera frame was read. */
  update(now: number): boolean {
    if (!this.stream || !this.landmarker || this.video.readyState < 2 || this.video.currentTime === this.lastTime || now - this.lastAt < 24) return false; // 30 to 40 readings a second is plenty
    this.lastTime = this.video.currentTime;
    const t0 = performance.now();
    const result = this.landmarker.detectForVideo(this.video, now);
    this.inferenceMs += (performance.now() - t0 - this.inferenceMs) * 0.1;
    const world = result.worldLandmarks[0], screen = result.landmarks[0];
    this.lastAt = now;
    if (!world || !screen) { this.latest = null; this.motion.reset(); return true; }
    const points = screen.map((p): Vec3 => [p.x, p.y, p.z]);
    const features = extractFeatures(world.map((p): Vec3 => [p.x, p.y, p.z]));
    const moving = this.motion.update(points, now);
    this.latest = { screen: points, features, probs: predict(this.weights, features), moving };
    return true;
  }
}
