import { ESSENCES, SPELLS, type Effect, type Essence, type Reaction, type SpellId, type Status } from './spells';
import { PERK_IDS, type PerkId } from './perks';

export type Kind = 'husk' | 'runner' | 'shell' | 'brute' | 'ember' | 'flyer' | 'archer' | 'splitter' | 'mote' | 'warden';
export interface Enemy {
  id: number; kind: Kind; x: number; z: number; hp: number; maxHp: number;
  /** Seconds left on each status. */
  status: Record<Status, number>;
  alive: boolean;
  /** Seconds left of hammering on a wall, for animation. */
  striking: number;
  /** Archers: seconds spent drawing the bow. */
  aim: number;
  /** Walls that have already had their one-time effect on this foe. */
  touched: Set<number>;
  /** Times shoved or turned around. Each one works less than the last. */
  wary: number;
}
export interface Field {
  id: number; essence: Essence; kind: 'wall' | 'pool' | 'trap'; x: number; z: number;
  halfWidth: number; depth: number; solid: boolean; hp: number; maxHp: number; life: number; age: number; power: number;
}
export type GameEvent =
  | { type: 'spawn'; enemy: Enemy }
  | { type: 'cast'; spell: SpellId; targets: Enemy[]; power: number }
  | { type: 'hit'; enemy: Enemy; amount: number; spell: SpellId; reaction: Reaction | null; note: '' | 'blocked' | 'healed' }
  | { type: 'field'; field: Field }
  | { type: 'fieldEnd'; field: Field; broken: boolean }
  | { type: 'blast'; x: number; z: number; radius: number; essence: Essence }
  | { type: 'death'; enemy: Enemy }
  | { type: 'breach'; enemy: Enemy }
  | { type: 'arrow'; x: number; from: number; to: number; seconds: number }
  | { type: 'arrowHit'; x: number; z: number; blocked: boolean }
  | { type: 'waveClear'; wave: number }
  | { type: 'over'; won: boolean };

const KINDS: Record<Kind, { hp: number; speed: number; score: number; damage: number; strike: number }> = {
  husk: { hp: 46, speed: 1.55, score: 100, damage: 1, strike: 9 },
  runner: { hp: 26, speed: 2.9, score: 120, damage: 1, strike: 6 },
  shell: { hp: 80, speed: 1.25, score: 220, damage: 1, strike: 9 },
  brute: { hp: 190, speed: 1, score: 320, damage: 2, strike: 24 },
  ember: { hp: 70, speed: 1.6, score: 200, damage: 1, strike: 10 },
  flyer: { hp: 34, speed: 2, score: 180, damage: 1, strike: 0 },
  archer: { hp: 44, speed: 1.9, score: 220, damage: 1, strike: 6 },
  splitter: { hp: 90, speed: 1.2, score: 200, damage: 1, strike: 10 },
  mote: { hp: 18, speed: 2.3, score: 40, damage: 1, strike: 4 },
  warden: { hp: 1500, speed: 0.66, score: 2000, damage: 2, strike: 36 },
};

export const START_Z = -31;
export const WARD_Z = -5;
export const MAX_WARDS = 5;
export const ARCHER_Z = -19;
/** Seconds an archer needs to draw, and the arrow's flight. */
export const DRAW = 5;
const TOUGHER = 0.09, FLIGHT = 1.3, MAX_WALLS = 3, MAX_TRAPS = 6;
export type Spawn = [kind: Kind, x: number, at: number];

/** What to say the first time each foe shows up. */
export const INTRO: Partial<Record<Kind, string>> = {
  shell: 'Armored: fuse two elements',
  ember: 'Ember: fire heals it, water hurts it',
  flyer: 'Flyer: walls and traps miss it. Shoot it or use Air',
  archer: 'Archer: block its arrows with any wall',
  splitter: 'Splitter: breaks into three, so hit a wide area',
  brute: 'Brute: big and slow. Freeze it, then hit it with Earth',
  warden: 'The Warden: chain reactions to bring it down',
};

export const WAVES: Spawn[][] = [
  [['husk', 0, 0], ['husk', -5, 2], ['husk', 5, 2.5], ['runner', 0, 6], ['husk', -3, 8], ['husk', 3, 8.4], ['runner', -5, 11], ['runner', 5, 11.5]],
  [['flyer', -4, 0], ['husk', 0, 1], ['husk', 4, 1.5], ['flyer', 4, 5], ['flyer', 0, 5.6], ['brute', -2, 7], ['runner', 5, 10], ['flyer', -5, 12], ['husk', 2, 13], ['brute', 3, 14]],
  [['ember', 0, 0], ['ember', -5, 1.5], ['husk', 4, 2.5], ['husk', 6, 3], ['ember', 5, 7], ['flyer', -3, 8], ['shell', 0, 10], ['runner', 4, 12], ['ember', -4, 13], ['ember', 3, 13.5], ['brute', 0, 16]],
  [['archer', -5, 0], ['husk', 0, 1], ['husk', 2, 1.5], ['archer', 5, 4], ['brute', 0, 6], ['archer', 0, 10], ['flyer', -4, 11], ['flyer', 4, 11.5], ['ember', -2, 14], ['archer', -6, 17], ['archer', 6, 17.5], ['shell', 0, 19]],
  [['splitter', 0, 0], ['husk', -5, 1], ['splitter', 4, 4], ['shell', -3, 6], ['flyer', 0, 8], ['splitter', -5, 10], ['shell', 3, 11], ['ember', 0, 13], ['archer', 5, 15], ['splitter', 2, 17], ['runner', -4, 18], ['runner', 4, 18.4]],
  [['splitter', -4, 0], ['splitter', 4, 0.5], ['archer', -6, 3], ['archer', 6, 3.5], ['ember', 0, 6], ['runner', -3, 8], ['runner', 0, 8.4], ['runner', 3, 8.8], ['brute', -3, 12], ['shell', 3, 13], ['flyer', 0, 15], ['flyer', -4, 15.4], ['brute', 4, 18], ['splitter', 0, 20], ['archer', 0, 22], ['ember', 5, 23], ['shell', -5, 24]],
  [['warden', 0, 0], ['archer', -6, 5], ['ember', 5, 7], ['flyer', -4, 12], ['flyer', 4, 12.5], ['splitter', 0, 18], ['shell', -5, 24], ['shell', 5, 24.5], ['archer', 6, 30], ['brute', 0, 34], ['ember', -3, 40], ['flyer', 0, 41], ['splitter', 4, 46]],
];

/** Endless play: waves that keep growing. */
export function endlessWave(i: number, rng: () => number = Math.random): Spawn[] {
  const cost: Record<Kind, number> = { mote: 1, runner: 1, husk: 1, flyer: 1.5, ember: 2, shell: 2, archer: 2, splitter: 2.5, brute: 3, warden: 10 };
  const pool: Kind[] = i < 1 ? ['husk', 'husk', 'runner', 'flyer'] : ['husk', 'runner', 'shell', 'brute', 'ember', 'flyer', 'archer', 'splitter'];
  const out: Spawn[] = [];
  let budget = 8 + i * 4.5, at = 0;
  if (i % 5 === 4) { out.push(['warden', 0, 0]); budget -= 8; at = 5; }
  while (budget >= 1) {
    const kind = pool[Math.floor(rng() * pool.length)];
    out.push([kind, Math.round(rng() * 14 - 7), at]);
    budget -= cost[kind];
    at += rng() < 0.5 ? 0.4 : (1.5 + rng() * 2) / (1 + i * 0.05);
  }
  return out;
}

const none = (): Record<Status, number> => ({ wet: 0, burning: 0, muddy: 0, stone: 0, chilled: 0, frozen: 0, lost: 0, stunned: 0, grounded: 0 });
export const airborne = (e: Enemy) => e.kind === 'flyer' && e.status.grounded <= 0;
export type SimMode = 'siege' | 'endless' | 'practice';

/** All game rules, with no graphics or timers, so whole matches can be simulated in tests. */
export class Sim {
  enemies: Enemy[] = [];
  fields: Field[] = [];
  wards = MAX_WARDS;
  score = 0;
  combo = 0;
  bestCombo = 0;
  wave = -1;
  casts = 0;
  /** The last few spells cast. Repeating one wears it out. */
  recent: SpellId[] = [];
  over = false;
  readonly perks = new Set<PerkId>();
  private comboTimer = 0;
  private time = 0;
  private queue: Spawn[] = [];
  private pending: { at: number; run: () => void }[] = [];
  private events: GameEvent[] = [];
  private nextId = 1;
  private waveActive = false;

  constructor(private readonly pace = 1, readonly mode: SimMode = 'siege', private readonly rng: () => number = Math.random) {}

  get endless() { return this.mode === 'endless'; }
  get comboTimeLeft() { return Math.max(0, this.comboTimer / 9); }

  startWave(index: number, spawns?: Spawn[]) {
    this.wave = index;
    this.time = 0;
    this.pending = [];
    this.queue = spawns ? [...spawns] : this.endless ? endlessWave(index, this.rng) : [...WAVES[index]];
    this.waveActive = true;
  }

  drain(): GameEvent[] { const e = this.events; this.events = []; return e; }

  /** Three different upgrades the player doesn't have yet. */
  offer(): PerkId[] {
    const left = PERK_IDS.filter((p) => (p === 'mend' ? this.wards < MAX_WARDS : !this.perks.has(p)));
    const out: PerkId[] = [];
    while (out.length < 3 && left.length) out.push(...left.splice(Math.floor(this.rng() * left.length), 1));
    return out;
  }
  take(p: PerkId) { if (p === 'mend') this.wards = Math.min(MAX_WARDS, this.wards + 1); else this.perks.add(p); }

  update(dt: number) {
    if (this.over || !this.waveActive) return;
    this.time += dt;
    while (this.queue.length && this.queue[0][2] <= this.time) { const [kind, x] = this.queue.shift()!; this.spawn(kind, x, this.mode === 'practice' ? -15 : START_Z); }
    const due = this.pending.filter((p) => p.at <= this.time);
    this.pending = this.pending.filter((p) => p.at > this.time);
    due.forEach((p) => p.run());
    if (this.over) return;

    this.comboTimer -= dt;
    if (this.comboTimer <= 0) this.combo = 0;

    for (const e of [...this.enemies]) if (e.alive) { this.step(e, dt); if (this.over) return; }
    for (const f of [...this.fields]) {
      f.age += dt; f.life -= dt;
      if (f.kind === 'trap' && f.age > 0.4 && this.enemies.some((e) => e.alive && !airborne(e) && Math.hypot(e.x - f.x, e.z - f.z) < f.halfWidth)) this.spring(f);
      const broken = f.solid && f.hp <= 0;
      if (f.life > 0 && !broken) continue;
      this.events.push({ type: 'fieldEnd', field: f, broken });
      if (f.solid && this.perks.has('volatile')) for (const x of [-7, 0, 7]) this.blast(`${f.essence} Trap`, f.x + x, f.z, 5, 1.2);
    }
    this.fields = this.fields.filter((f) => f.life > 0 && (!f.solid || f.hp > 0));
    this.enemies = this.enemies.filter((e) => e.alive);
    if (!this.enemies.length && !this.queue.length && this.mode !== 'practice') {
      this.waveActive = false;
      for (const f of this.fields) this.events.push({ type: 'fieldEnd', field: f, broken: false });
      this.fields = [];
      this.events.push({ type: 'waveClear', wave: this.wave });
      if (!this.endless && this.wave === WAVES.length - 1) this.finish(true);
    }
  }

  private step(e: Enemy, dt: number) {
    const s = e.status, k = KINDS[e.kind], boss = e.kind === 'warden', flying = airborne(e);
    if (s.burning > 0) { this.wound(e, 6 * dt); if (!e.alive) return; }
    let speed = s.stone > 0 || s.stunned > 0 || s.frozen > 0 ? 0 : s.lost > 0 ? -0.9 : s.muddy > 0 ? (boss ? 0.5 : 0.15) : s.chilled > 0 ? (boss ? 0.7 : 0.45) : s.wet > 0 ? 0.8 : 1;
    if (!flying || this.fields.some((f) => f.essence === 'Air' || f.essence === 'Storm')) for (const f of this.fields) {
      if (f.solid || f.kind === 'trap' || Math.abs(e.x - f.x) > f.halfWidth || Math.abs(e.z - f.z) > f.depth) continue;
      if (flying && !ESSENCES[f.essence].effects.includes('gust')) continue;
      speed *= this.touch(e, f);
      if (!e.alive) return;
    }
    if (this.mode === 'practice') speed = 0;
    // Archers stop at range and shoot instead of marching in.
    const shooting = e.kind === 'archer' && e.z >= ARCHER_Z;
    if (shooting && speed > 0) speed = 0, e.aim += dt;
    if (e.kind === 'archer' && (s.stunned > 0 || s.frozen > 0 || s.stone > 0 || s.lost > 0)) e.aim = 0; // spoils the shot
    if (e.aim >= DRAW) { e.aim = 0; this.loose(e); }
    const from = e.z;
    e.z = Math.max(START_Z, e.z + k.speed * this.pace * speed * dt);
    e.striking = Math.max(0, e.striking - dt);
    if (!flying) for (const f of this.fields) {
      const face = f.z - f.depth - 0.7;
      if (!f.solid || f.hp <= 0 || from > face + 0.5 || e.z < face) continue;
      e.z = face;
      if (speed <= 0) continue;
      e.striking = 0.3;
      f.hp -= k.strike * dt;
      this.touch(e, f);
      if (!e.alive) return;
    }
    for (const n of Object.keys(s) as Status[]) s[n] = Math.max(0, s[n] - dt);
    if (e.z >= WARD_Z && e.alive) {
      // The boss smashes the wards and falls back; everything else is spent on them.
      if (boss) e.z = -20; else e.alive = false;
      this.events.push({ type: 'breach', enemy: e });
      this.loseWards(k.damage);
    }
  }

  private loseWards(n: number) {
    this.wards = Math.max(0, this.wards - n);
    this.combo = 0;
    if (this.wards === 0) this.finish(false);
  }

  private loose(e: Enemy) {
    const { x, z } = e;
    this.events.push({ type: 'arrow', x, from: z, to: WARD_Z, seconds: FLIGHT });
    this.after(FLIGHT * 0.5, () => {
      const wall = this.fields.find((f) => f.kind === 'wall' && f.z > z && f.life > 0);
      if (wall) { wall.hp -= wall.solid ? 30 : 0; this.events.push({ type: 'arrowHit', x, z: wall.z, blocked: true }); return; }
      this.after(FLIGHT * 0.5, () => { this.events.push({ type: 'arrowHit', x, z: WARD_Z, blocked: false }); this.loseWards(1); });
    });
  }

  /** A foe is in, or hammering on, a wall or pool. Returns how much it is slowed. */
  private touch(e: Enemy, f: Field): number {
    const s = e.status, id: SpellId = `${f.essence} ${f.kind === 'pool' ? 'Shoot' : 'Wall'}`, first = !e.touched.has(f.id), boss = e.kind === 'warden';
    e.touched.add(f.id);
    let slow = 1;
    if (first && f.kind === 'wall') this.hit(e, ESSENCES[f.essence].damage * 0.4 * f.power, id);
    for (const effect of ESSENCES[f.essence].effects) {
      if (!e.alive) return slow;
      if (effect === 'burn') this.ignite(e, 3, id);
      else if (effect === 'soak') { if (s.frozen <= 0) s.wet = Math.max(s.wet, 5); s.burning = 0; slow *= 0.6; }
      else if (effect === 'mud') s.muddy = Math.max(s.muddy, 0.6);
      else if (effect === 'gust') { if (e.kind === 'flyer') s.grounded = 5; slow *= 0.3; }
      else if (effect === 'chill') { if (s.wet > 0 && first) this.chill(e, id); else s.chilled = Math.max(s.chilled, 1.5); }
      else if (first && effect === 'shock') this.shock(e, id, f.power);
      else if (first && effect === 'lose') s.lost = (boss ? 1.2 : 3) * this.surprise(e);
    }
    return slow;
  }

  // ---------- casting ----------

  /** 1 for a fresh spell, less each time it appears among the last three casts. */
  freshness(id: SpellId) { return [1, 0.55, 0.3, 0.15][this.recent.filter((r) => r === id).length]; }

  /** `count` comes from the Two and Three signs; `charge` (0 to 1) from holding the shape. */
  cast(id: SpellId, count = 1, charge = 0) {
    if (this.over || !this.waveActive) return;
    this.casts++;
    const power = this.freshness(id) * (this.perks.has('twins') ? 1 : [1, 0.75, 0.6][count - 1]) * (1 + charge);
    this.recent = [...this.recent, id].slice(-3);
    const times = count + (this.perks.has('echo') && this.casts % 4 === 0 ? count : 0);
    for (let i = 0; i < times; i++) { if (i) this.after(i * 0.3, () => this.castOnce(id, power, i % count)); else this.castOnce(id, power, 0); }
  }

  private castOnce(id: SpellId, power: number, nth: number) {
    const { essence, shape } = SPELLS[id], info = ESSENCES[essence];
    const near = this.enemies.filter((e) => e.alive).sort((a, b) => b.z - a.z), first = near[0];
    const say = (targets: Enemy[]) => this.events.push({ type: 'cast', spell: id, targets, power });

    if (shape === 'Wall') {
      say([]);
      // Raised a few steps ahead of the closest foe on foot, never on top of the wards.
      const lead = near.find((e) => !airborne(e)) ?? first;
      const z = Math.min(WARD_Z - 2.5 - info.depth, Math.max(-22, (lead?.z ?? -20) + 3.5 + info.depth) + nth * 2.6);
      const hp = (info.solid ?? 1) * power;
      this.after(0.25, () => this.addField({ essence, kind: 'wall', x: 0, z, halfWidth: 10.5, depth: info.depth, solid: !!info.solid, hp, life: info.solid ? 16 : 10 * Math.min(1.5, power), power }));
      return;
    }
    if (shape === 'Trap') {
      say([]);
      const walkers = near.filter((e) => !airborne(e)), at = walkers[nth] ?? walkers[0];
      const x = at ? at.x + (walkers[nth] ? 0 : nth * 3 * (at.x > 0 ? -1 : 1)) : (nth - 1) * 4, z = Math.min(WARD_Z - 3, Math.max(-24, (at?.z ?? -20) + (this.mode === 'practice' ? 0 : 4.5)));
      this.after(0.2, () => this.addField({ essence, kind: 'trap', x, z, halfWidth: 1.5, depth: 1.5, solid: false, hp: 1, life: 30, power }));
      return;
    }
    if (shape === 'Wave') {
      const reach = near.filter((e) => e.z > -26);
      say(reach);
      for (const e of reach) this.after(0.15 + (WARD_Z + 5 - e.z) / 34, () => {
        if (!e.alive) return;
        this.push(e, 2 * Math.min(1, power) * (this.perks.has('undertow') ? 2 : 1));
        this.resolve(id, e, power * 0.5, e);
      });
      return;
    }
    // Shoot. Aim where it pays off: look for foes this spell reacts with, and skip ones it would heal.
    const worth = (e: Enemy) => e.z + (this.reacts(info.effects, e) ? 9 : 0) - (e.kind === 'ember' && info.parts.includes('Fire') && !info.parts.includes('Water') ? 14 : 0)
      + (e.kind === 'ember' && info.parts.includes('Water') ? 7 : 0) + (e.kind === 'archer' && e.z >= ARCHER_Z ? 6 : 0);
    const ranked = [...near].sort((a, b) => worth(b) - worth(a)), best = ranked[nth] ?? ranked[0];
    const { aim } = info;
    let targets = !best ? [] : aim === 'one' ? [best] : aim === 'lane' ? [best, ...near.filter((e) => e !== best && Math.abs(e.x - best.x) < 2.6)]
      : 'foes' in aim ? ranked.slice(0, aim.foes) : [best, ...near.filter((e) => e !== best && Math.hypot(e.x - best.x, e.z - best.z) < aim.area)];
    say(targets);
    if (!best) return;
    const spot = { x: best.x, z: best.z };
    if (essence === 'Lava') this.after(0.62, () => this.addField({ essence, kind: 'pool', x: spot.x, z: spot.z, halfWidth: 2.4, depth: 2.4, solid: false, hp: 1, life: 6, power }));
    targets.forEach((e, i) => this.after(info.delay + (typeof aim === 'object' && 'foes' in aim ? i * 0.07 : 0), () => { if (e.alive) this.resolve(id, e, power, spot); }));
    if (this.perks.has('ricochet')) {
      targets = [...targets];
      const next = near.filter((e) => !targets.includes(e)).sort((a, b) => Math.hypot(a.x - spot.x, a.z - spot.z) - Math.hypot(b.x - spot.x, b.z - spot.z))[0];
      if (next) this.after(info.delay + 0.25, () => { if (next.alive) { this.events.push({ type: 'blast', x: next.x, z: next.z, radius: 1.5, essence }); this.resolve(id, next, power * 0.6, next); } });
    }
  }

  private reacts(effects: Effect[], e: Enemy) {
    const s = e.status, has = (f: Effect) => effects.includes(f);
    return (has('burn') && (s.wet > 0 || s.muddy > 0)) || (has('quake') && (s.stone > 0 || s.frozen > 0)) || ((has('chill') || has('shock')) && s.wet > 0) || (has('gust') && s.burning > 0);
  }

  private after(seconds: number, run: () => void) { this.pending.push({ at: this.time + seconds, run }); }

  private addField(f: Omit<Field, 'id' | 'maxHp' | 'age'>) {
    const field: Field = { ...f, id: this.nextId++, maxHp: f.hp, age: 0 };
    const same = this.fields.filter((w) => w.kind === f.kind);
    if (f.kind !== 'pool' && same.length >= (f.kind === 'wall' ? MAX_WALLS : MAX_TRAPS)) { this.fields = this.fields.filter((w) => w !== same[0]); this.events.push({ type: 'fieldEnd', field: same[0], broken: false }); }
    this.fields.push(field);
    this.events.push({ type: 'field', field });
  }

  private spring(f: Field) {
    f.life = 0;
    const go = () => this.blast(`${f.essence} Trap`, f.x, f.z, 4, 1.4 * f.power);
    go();
    if (this.perks.has('springs')) this.after(0.8, go);
  }

  /** Everyone on foot within the radius takes the spell. */
  private blast(id: SpellId, x: number, z: number, radius: number, power: number) {
    this.events.push({ type: 'blast', x, z, radius, essence: SPELLS[id].essence });
    for (const e of [...this.enemies]) if (e.alive && !airborne(e) && Math.hypot(e.x - x, e.z - z) < radius) this.resolve(id, e, power, { x, z });
  }

  private push(e: Enemy, distance: number) {
    if (this.mode !== 'practice') e.z = Math.max(START_Z, e.z - this.surprise(e) * distance * (e.kind === 'warden' ? 0.3 : e.kind === 'brute' ? 0.6 : 1));
  }

  private surprise(e: Enemy) { return 1 / (1 + 0.35 * e.wary++); }

  private resolve(id: SpellId, e: Enemy, power: number, center: { x: number; z: number }) {
    const s = e.status, info = ESSENCES[SPELLS[id].essence], boss = e.kind === 'warden';
    // Effects first: they decide which reactions happen, and what the blow finds.
    let dealt = info.damage * power;
    for (const effect of info.effects) {
      if (!e.alive) return;
      switch (effect) {
        case 'burn': this.ignite(e, 4, id); break;
        case 'soak': if (s.frozen <= 0) s.wet = 8; s.burning = 0; break;
        case 'shove': this.push(e, 4.5 * Math.min(1, power)); break;
        case 'mud': if (!airborne(e)) { s.wet = s.burning = 0; s.muddy = 5; } break;
        case 'lose': s.lost = Math.max(s.lost, (boss ? 0.6 : 1.8) * this.surprise(e)); break;
        case 'pull': e.x += (center.x - e.x) * 0.75; if (!boss) e.z += (center.z - e.z) * 0.6; break;
        case 'chill': this.chill(e, id); break;
        case 'shock': this.shock(e, id, power); break;
        case 'gust':
          if (s.burning > 0 && !info.parts.includes('Fire')) this.fan(e, id);
          if (e.kind === 'flyer') s.grounded = 6;
          this.push(e, 3 * Math.min(1, power));
          break;
        case 'quake': {
          const reaction = s.stone > 0 ? 'Crumble' : s.frozen > 0 ? 'Shatter' : null;
          if (!reaction) { s.stunned = Math.max(s.stunned, boss ? 0.4 : 1.2); break; }
          s.stone = s.frozen = 0; dealt = 0;
          this.hit(e, 120 * power, id, reaction);
          if (this.perks.has('aftershock')) for (const o of this.around(e, 5)) this.hit(o, 50 * power, id, reaction);
          break;
        }
      }
    }
    if (dealt > 0) this.hit(e, dealt, id);
  }

  private around(e: Enemy, radius: number) { return this.enemies.filter((o) => o !== e && o.alive && Math.hypot(o.x - e.x, o.z - e.z) < radius); }

  /** Set a foe alight. What it is covered in decides what really happens. */
  private ignite(e: Enemy, seconds: number, by: SpellId) {
    const s = e.status;
    if (!e.alive || s.stone > 0 || e.kind === 'ember') return;
    if (s.muddy > 0) { s.muddy = s.wet = 0; s.stone = e.kind === 'warden' ? 2.5 : 6; this.hit(e, 12, by, 'Baked'); }
    else if (s.wet > 0) { s.wet = 0; if (this.perks.has('coldSteam')) s.frozen = e.kind === 'warden' ? 1 : 2.5; this.hit(e, 48, by, 'Scald'); }
    else { s.frozen = 0; s.burning = Math.max(s.burning, seconds); }
  }

  private chill(e: Enemy, by: SpellId) {
    const s = e.status;
    if (s.wet > 0) { s.wet = s.burning = 0; s.frozen = e.kind === 'warden' ? 1.5 : 4; this.hit(e, 14, by, 'Freeze'); } else s.chilled = 4;
  }

  /** Lightning leaps between soaked foes. */
  private shock(e: Enemy, by: SpellId, power: number) {
    const s = e.status;
    if (s.wet <= 0) { s.stunned = Math.max(s.stunned, 0.5); return; }
    const others = this.around(e, 8).filter((o) => o.status.wet > 0).slice(0, 4);
    for (const o of [e, ...others]) { o.status.wet = 0; o.status.stunned = Math.max(o.status.stunned, 1); this.hit(o, 36 * power, by, 'Conduct'); }
  }

  /** Wind fans a burning foe's flames over its neighbors. */
  private fan(e: Enemy, by: SpellId) {
    e.status.burning = 5;
    this.hit(e, 26, by, 'Firestorm');
    for (const o of this.around(e, 6)) this.ignite(o, 5, by);
  }

  private hit(e: Enemy, amount: number, spell: SpellId, reaction: Reaction | null = null) {
    if (!e.alive) return;
    const { parts } = ESSENCES[SPELLS[spell].essence], ember = e.kind === 'ember';
    if (ember && parts.includes('Fire') && !parts.includes('Water') && !reaction) {
      e.hp = Math.min(e.maxHp, e.hp + amount * 0.6);
      this.events.push({ type: 'hit', enemy: e, amount: Math.round(amount * 0.6), spell, reaction: null, note: 'healed' });
      return;
    }
    // Shells shrug off single elements; fusions and reactions go straight through.
    const blocked = e.kind === 'shell' && parts.length === 1 && !reaction;
    const dealt = amount * (blocked ? 0.3 : ember && parts.includes('Water') ? 2.5 : 1);
    if (reaction) {
      this.combo++;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      this.comboTimer = 9;
      this.score += 50 * Math.min(20, this.combo);
    }
    this.events.push({ type: 'hit', enemy: e, amount: Math.round(dealt), spell, reaction, note: blocked ? 'blocked' : '' });
    this.wound(e, dealt);
  }

  private wound(e: Enemy, amount: number) {
    e.hp -= amount;
    if (e.hp > 0 || !e.alive) return;
    e.alive = false;
    this.score += Math.round(KINDS[e.kind].score * (1 + 0.1 * Math.min(10, this.combo)));
    this.events.push({ type: 'death', enemy: e });
    if (e.kind === 'splitter') for (const [dx, dz] of [[-1.3, 0], [1.3, 0], [0, -1.5]]) this.spawn('mote', e.x + dx, e.z + dz - 0.8);
    if (e.status.burning > 0 && this.perks.has('wildfire')) for (const o of this.around(e, 5)) this.ignite(o, 5, 'Fire Shoot');
  }

  private spawn(kind: Kind, x: number, z: number) {
    // Later waves are tougher; endless ones keep getting tougher.
    const hp = Math.round(KINDS[kind].hp * (this.mode === 'practice' || kind === 'warden' && !this.endless ? 1 : 1 + this.wave * TOUGHER));
    const enemy: Enemy = { id: this.nextId++, kind, x, z: Math.max(START_Z, z), hp, maxHp: hp, status: none(), alive: true, striking: 0, aim: 0, touched: new Set(), wary: 0 };
    this.enemies.push(enemy);
    this.events.push({ type: 'spawn', enemy });
  }

  private finish(won: boolean) {
    if (this.over) return;
    this.over = true;
    if (won) this.score += this.wards * 500;
    this.events.push({ type: 'over', won });
  }
}
