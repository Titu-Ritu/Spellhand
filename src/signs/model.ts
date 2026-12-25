/** A small neural network (one hidden layer) with training, written from scratch so it also runs in the browser. */
export interface Sample { x: number[]; y: number }
export interface Weights { inputs: number; hidden: number; outputs: number; mean: number[]; std: number[]; w1: number[]; b1: number[]; w2: number[]; b2: number[] }
export type Rng = () => number;

export function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const gaussian = (rng: Rng) => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());

export function initWeights(data: Sample[], hidden: number, outputs: number, rng: Rng): Weights {
  const inputs = data[0].x.length;
  const mean = Array<number>(inputs).fill(0), std = Array<number>(inputs).fill(0);
  for (const s of data) s.x.forEach((v, i) => (mean[i] += v / data.length));
  for (const s of data) s.x.forEach((v, i) => (std[i] += (v - mean[i]) ** 2 / data.length));
  const init = (n: number, fanIn: number) => Array.from({ length: n }, () => gaussian(rng) * Math.sqrt(2 / fanIn));
  return {
    inputs, hidden, outputs, mean, std: std.map((v) => Math.sqrt(v) || 1),
    w1: init(inputs * hidden, inputs), b1: Array(hidden).fill(0), w2: init(hidden * outputs, hidden), b2: Array(outputs).fill(0),
  };
}

function forward(m: Weights, x: number[], h: Float64Array, p: Float64Array, n: Float64Array) {
  for (let i = 0; i < m.inputs; i++) n[i] = (x[i] - m.mean[i]) / m.std[i];
  for (let j = 0; j < m.hidden; j++) {
    let s = m.b1[j];
    for (let i = 0; i < m.inputs; i++) s += m.w1[j * m.inputs + i] * n[i];
    h[j] = s > 0 ? s : 0;
  }
  let max = -Infinity;
  for (let k = 0; k < m.outputs; k++) {
    let s = m.b2[k];
    for (let j = 0; j < m.hidden; j++) s += m.w2[k * m.hidden + j] * h[j];
    p[k] = s;
    if (s > max) max = s;
  }
  let sum = 0;
  for (let k = 0; k < m.outputs; k++) sum += p[k] = Math.exp(p[k] - max);
  for (let k = 0; k < m.outputs; k++) p[k] /= sum;
}

export function predict(m: Weights, x: number[]): number[] {
  const p = new Float64Array(m.outputs);
  forward(m, x, new Float64Array(m.hidden), p, new Float64Array(m.inputs));
  return Array.from(p);
}

/** Adam on softmax cross-entropy. Returns new weights and leaves `start` untouched. */
export function train(start: Weights, data: Sample[], opts: { epochs: number; lr: number; batch?: number; decay?: number }, rng: Rng): Weights {
  const m: Weights = { ...start, w1: [...start.w1], b1: [...start.b1], w2: [...start.w2], b2: [...start.b2] };
  const { epochs, lr, batch = 32, decay = 1e-4 } = opts;
  const params = [m.w1, m.b1, m.w2, m.b2];
  const grads = params.map((a) => new Float64Array(a.length));
  const m1 = params.map((a) => new Float64Array(a.length));
  const m2 = params.map((a) => new Float64Array(a.length));
  const h = new Float64Array(m.hidden), p = new Float64Array(m.outputs), n = new Float64Array(m.inputs);
  const order = data.map((_, i) => i);
  let t = 0;
  for (let e = 0; e < epochs; e++) {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const rate = lr * 0.5 * (1 + Math.cos((Math.PI * e) / epochs));
    for (let b = 0; b < order.length; b += batch) {
      grads.forEach((g) => g.fill(0));
      const size = Math.min(batch, order.length - b);
      for (let q = b; q < b + size; q++) {
        const s = data[order[q]];
        forward(m, s.x, h, p, n);
        for (let k = 0; k < m.outputs; k++) p[k] -= k === s.y ? 1 : 0;
        for (let k = 0; k < m.outputs; k++) {
          grads[3][k] += p[k];
          for (let j = 0; j < m.hidden; j++) grads[2][k * m.hidden + j] += p[k] * h[j];
        }
        for (let j = 0; j < m.hidden; j++) {
          if (h[j] <= 0) continue;
          let d = 0;
          for (let k = 0; k < m.outputs; k++) d += p[k] * m.w2[k * m.hidden + j];
          grads[1][j] += d;
          for (let i = 0; i < m.inputs; i++) grads[0][j * m.inputs + i] += d * n[i];
        }
      }
      t++;
      params.forEach((a, l) => {
        for (let i = 0; i < a.length; i++) {
          const g = grads[l][i] / size + (l % 2 === 0 ? decay * a[i] : 0);
          m1[l][i] = 0.9 * m1[l][i] + 0.1 * g;
          m2[l][i] = 0.999 * m2[l][i] + 0.001 * g * g;
          a[i] -= (rate * (m1[l][i] / (1 - 0.9 ** t))) / (Math.sqrt(m2[l][i] / (1 - 0.999 ** t)) + 1e-8);
        }
      });
    }
  }
  return m;
}

export function evaluate(m: Weights, data: Sample[]) {
  const confusion = Array.from({ length: m.outputs }, () => Array<number>(m.outputs).fill(0));
  let right = 0;
  for (const s of data) {
    const p = predict(m, s.x);
    const guess = p.indexOf(Math.max(...p));
    confusion[s.y][guess]++;
    if (guess === s.y) right++;
  }
  return { accuracy: data.length ? right / data.length : 0, confusion };
}
