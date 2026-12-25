import { HAND_BONES, type Sign, type Vec3 } from '../signs/hand';

/** The cup only makes sense from the side, where you can see the opening. */
export const VIEW_TURN: Partial<Record<Sign, number>> = { Water: -0.95 };

/** Paint the hand model as a solid, shaded hand. `mirror` shows a right hand as its owner sees it in a mirror. */
export function drawHand(canvas: HTMLCanvasElement, lm: Vec3[], mirror: boolean, turn = 0.24) {
  const dpr = Math.min(devicePixelRatio, 2), w = canvas.clientWidth || 120, h = canvas.clientHeight || 140;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const g = canvas.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const s = Math.min(w / 2.05, h / 2.65), side = mirror ? -1 : 1;
  const c = Math.cos(turn), n = Math.sin(turn), tilt = 0.16;
  const pts = lm.map(([x, y, z]) => {
    const rx = x * c - z * n, rz = x * n + z * c, ry = y + rz * tilt;
    return { x: side * rx * s, y: h - (ry + 0.36) * s, z: rz };
  });
  const xs = pts.map((p) => p.x), shift = w / 2 - (Math.min(...xs) + Math.max(...xs)) / 2;
  for (const p of pts) p.x += shift;
  g.lineCap = g.lineJoin = 'round';
  const outline = Math.max(1.5, s * 0.035);
  const shade = (z: number) => { const t = Math.max(0, Math.min(1, (z + 0.15) / 1.05)); return `rgb(${198 + 50 * t | 0},${148 + 68 * t | 0},${112 + 62 * t | 0})`; };
  const parts: { z: number; draw: () => void }[] = [];

  parts.push({ z: -0.1, draw: () => { // palm and wrist
    const o = [0, 1, 5, 9, 13, 17].map((i) => pts[i]), wrist = pts[0];
    const trace = () => { g.beginPath(); g.moveTo(wrist.x + side * s * 0.2, wrist.y); o.slice(1).forEach((p) => g.lineTo(p.x, p.y)); g.lineTo(wrist.x - side * s * 0.24, wrist.y); g.closePath(); };
    const arm = (width: number, color: string) => { g.strokeStyle = color; g.lineWidth = width; g.beginPath(); g.moveTo(wrist.x, wrist.y - s * 0.05); g.lineTo(wrist.x, h + s); g.stroke(); };
    arm(s * 0.5 + outline * 2, '#3b2219'); trace(); g.strokeStyle = '#3b2219'; g.lineWidth = s * 0.22 + outline * 2; g.stroke();
    arm(s * 0.5, shade(0)); trace(); g.strokeStyle = g.fillStyle = shade(0.05); g.lineWidth = s * 0.22; g.stroke(); g.fill();
  } });
  for (const [a, b] of HAND_BONES) {
    if (a === 0 || (a % 4 === 1 && b % 4 === 1)) continue; // palm bones are already covered
    const p = pts[a], q = pts[b], thumb = b <= 4, tip = b % 4 === 0, width = s * (thumb ? 0.235 : b > 16 ? 0.17 : 0.2) * (tip ? 0.93 : 1);
    const z = (p.z + q.z) / 2;
    parts.push({ z, draw: () => {
      for (const [color, extra] of [['#3b2219', outline * 2], [shade(z), 0]] as const) {
        g.strokeStyle = color; g.lineWidth = width + extra; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.stroke();
      }
      // Cover the outline where this bone joins the one before it.
      if (b % 4 !== 2) { g.fillStyle = shade(p.z); g.beginPath(); g.arc(p.x, p.y, width / 2, 0, 7); g.fill(); }
    } });
  }
  parts.sort((a, b) => a.z - b.z).forEach((p) => p.draw());
}
