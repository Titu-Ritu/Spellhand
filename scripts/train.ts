import { writeFileSync } from 'node:fs';
import { SIGNS } from '../src/signs/hand';
import { evaluate, initWeights, seeded, train } from '../src/signs/model';
import { CLASS_COUNT, syntheticSamples } from '../src/signs/synthetic';

const data = syntheticSamples(2500, seeded(1));
const test = syntheticSamples(200, seeded(2));
const rng = seeded(3);
const started = performance.now();
const model = train(initWeights(data, 40, CLASS_COUNT, rng), data, { epochs: 25, lr: 0.003, decay: 1e-3 }, rng);
const { accuracy, confusion } = evaluate(model, test);
console.log(`${data.length} samples, ${((performance.now() - started) / 1000).toFixed(1)}s`);
console.log(`Accuracy on unseen SYNTHETIC hands: ${(accuracy * 100).toFixed(1)}%`);
const names = [...SIGNS, 'none'];
console.log('     ' + names.map((n) => n.padStart(7)).join(''));
confusion.forEach((row, i) => console.log(names[i].padStart(7) + ' ' + row.map((n) => String(n || '.').padStart(7)).join('')));
const round = (a: number[]) => a.map((v) => +v.toFixed(4));
writeFileSync('src/signs/weights.json', JSON.stringify({ ...model, mean: round(model.mean), std: round(model.std), w1: round(model.w1), b1: round(model.b1), w2: round(model.w2), b2: round(model.b2) }));
