import { describe, expect, it } from 'vitest';
import { airborne, endlessWave, Sim, WAVES, type Enemy, type GameEvent, type Kind } from '../src/game/sim';
import { PERK_IDS, type PerkId } from '../src/game/perks';
import { countOf, ELEMENTS, ESSENCES, nextSigns, SPELL_IDS, spellFor, SPELLS, type SpellId } from '../src/game/spells';
import type { Sign } from '../src/signs/hand';
import { seeded } from '../src/signs/model';

const advance = (s: Sim, seconds: number) => { const ev: GameEvent[] = []; for (let t = 0; t < seconds; t += 1 / 60) { s.update(1 / 60); ev.push(...s.drain()); } return ev; };
const reacted = (ev: GameEvent[]) => ev.flatMap((e) => (e.type === 'hit' && e.reaction ? [e.reaction] : []));
const arena = (kinds: [Kind, number][], ...perks: PerkId[]) => { const s = new Sim(); perks.forEach((p) => s.take(p)); s.startWave(0, [...kinds.map(([k, x]): [Kind, number, number] => [k, x, 0]), ['husk', 7, 999]]); advance(s, 0.1); return s; };
const only = (s: Sim, k: Kind) => s.enemies.filter((e) => e.kind === k);

describe('grammar', () => {
  it('reaches all 84 spells, each with one, two or three casts', () => {
    const found = new Set<string>(), endings = new Set<string>();
    const walk = (typed: Sign[]) => { for (const n of nextSigns(typed)) { const t = [...typed, n], spell = spellFor(t); if (spell) { found.add(spell.id); endings.add(spell.id + countOf(t)); } else walk(t); } };
    walk([]);
    expect(found.size).toBe(84);
    expect(SPELL_IDS).toHaveLength(84);
    expect(endings.size).toBe(252);
    expect(new Set(SPELL_IDS.map((id) => SPELLS[id].name)).size).toBe(84);
  });
  it('fuses every pair in either order, and never the same element twice', () => {
    for (const a of ELEMENTS) for (const b of ELEMENTS) if (a !== b) expect(spellFor([a, b, 'Shoot'])).toBe(spellFor([b, a, 'Shoot']));
    expect(Object.keys(ESSENCES)).toHaveLength(21);
    expect(nextSigns(['Fire']).has('Fire')).toBe(false);
    expect([...nextSigns(['Fire', 'Two'])]).toEqual(['Shoot', 'Wall', 'Wave', 'Trap']);
  });
});

describe('spells', () => {
  it('chain into every reaction', () => {
    const chain = (...ids: SpellId[]) => { const s = arena([['warden', 0]]); return ids.flatMap((id) => { s.cast(id); return reacted(advance(s, 0.9)); }); };
    expect(chain('Water Shoot', 'Fire Shoot')).toContain('Scald');
    expect(chain('Mud Shoot', 'Fire Shoot', 'Earth Shoot')).toEqual(expect.arrayContaining(['Baked', 'Crumble']));
    expect(chain('Water Shoot', 'Ice Shoot', 'Earth Shoot')).toEqual(expect.arrayContaining(['Freeze', 'Shatter']));
    expect(chain('Water Shoot', 'Thunder Shoot')).toContain('Conduct');
    expect(chain('Fire Shoot', 'Air Shoot')).toContain('Firestorm');
  });
  it('all 84 do something to a foe', () => {
    for (const id of SPELL_IDS) {
      const s = arena([['husk', 0]]), free = arena([['husk', 0]]);
      advance(s, 5); advance(free, 5);
      s.cast(id); advance(s, 6); advance(free, 6);
      const a = only(s, 'husk')[0] as Enemy | undefined, b = only(free, 'husk')[0];
      expect(!a || a.hp < a.maxHp || a.z < b.z - 1, id).toBe(true);
    }
  });
  it('Two and Three repeat a spell, and charging makes it stronger', () => {
    const damage = (count: number, charge: number) => { const s = arena([['warden', 0]]); s.cast('Earth Shoot', count, charge); advance(s, 1.5); return 1500 - only(s, 'warden')[0].hp; };
    expect(damage(2, 0)).toBeGreaterThan(damage(1, 0));
    expect(damage(3, 0)).toBeGreaterThan(damage(2, 0));
    expect(damage(1, 1)).toBeCloseTo(damage(1, 0) * 2, 0);
    const s = arena([['husk', -4], ['husk', 4]]); s.cast('Ice Trap', 2); advance(s, 0.6);
    expect(s.fields.filter((f) => f.kind === 'trap')).toHaveLength(2);
  });
  it('keeps walls and traps to a limit', () => {
    const s = arena([['husk', 0]]);
    for (let i = 0; i < 4; i++) { s.cast('Air Wall', 3); s.cast('Air Trap', 3); advance(s, 0.9); }
    expect(s.fields.filter((f) => f.kind === 'wall').length).toBeLessThanOrEqual(3);
    expect(s.fields.filter((f) => f.kind === 'trap').length).toBeLessThanOrEqual(6);
  });
});

describe('foes', () => {
  it('embers: fire heals, water hurts more', () => {
    const s = arena([['ember', 0]]), e = only(s, 'ember')[0];
    e.hp = 30; s.cast('Fire Shoot'); advance(s, 1); expect(e.hp).toBeGreaterThan(30);
    const before = e.hp; s.cast('Water Shoot'); advance(s, 1); expect(before - e.hp).toBeGreaterThan(25);
  });
  it('flyers pass over ramparts until wind grounds them', () => {
    const s = arena([['flyer', 0]]), e = only(s, 'flyer')[0];
    s.cast('Earth Wall'); advance(s, 6); expect(e.z).toBeGreaterThan(s.fields[0].z);
    s.cast('Air Shoot'); advance(s, 0.5); expect(airborne(e)).toBe(false);
  });
  it('archers cost a ward unless a wall stops the arrow', () => {
    const open = arena([['archer', 0]]); advance(open, 14); expect(open.wards).toBe(4);
    const shut = arena([['archer', 0]]); advance(shut, 8); shut.cast('Earth Wall'); const ev = advance(shut, 6);
    expect(shut.wards).toBe(5); expect(ev.some((e) => e.type === 'arrowHit' && e.blocked)).toBe(true);
  });
  it('splitters break into three', () => {
    const s = arena([['splitter', 0]]); for (const id of ['Earth Shoot', 'Lava Shoot', 'Glacier Shoot'] as const) { s.cast(id); advance(s, 0.65); }
    expect(only(s, 'mote')).toHaveLength(3);
  });
});

describe('upgrades', () => {
  it('offers three different ones, and mends only when a ward is down', () => {
    const s = new Sim(1, 'siege', seeded(4));
    for (let i = 0; i < 30; i++) { const o = s.offer(); expect(new Set(o).size).toBe(3); expect(o).not.toContain('mend'); }
    s.wards = 3; s.take('mend'); expect(s.wards).toBe(4); expect(s.perks.has('mend')).toBe(false);
  });
  it('each combat upgrade changes the fight', () => {
    const total = (perks: PerkId[], script: (s: Sim) => void) => { const s = arena([['brute', 0], ['brute', 2], ['brute', -2]], ...perks); script(s); return s.enemies.reduce((n, e) => n + (e.kind === 'brute' ? e.hp : 0), 0); };
    const go = (...ids: SpellId[]) => (s: Sim) => ids.forEach((id) => { s.cast(id); advance(s, 1); });
    const cases: [PerkId, (s: Sim) => void][] = [
      ['ricochet', go('Fire Shoot')], ['aftershock', go('Water Shoot', 'Ice Shoot', 'Earth Shoot')], ['echo', go('Fire Shoot', 'Fire Shoot', 'Fire Shoot', 'Earth Shoot')],
      ['springs', (s) => { s.cast('Earth Trap'); advance(s, 9); }], ['twins', (s) => { s.cast('Earth Shoot', 3); advance(s, 2); }], ['volatile', (s) => { s.cast('Earth Wall'); advance(s, 20); }],
    ];
    for (const [perk, script] of cases) expect(total([perk], script), perk).toBeLessThan(total([], script));
  });
});

/** Plays a run. Time runs at half speed mid-spell, as in the game. */
function play(perSign: number, choose: (s: Sim, n: number) => SpellId, seed = 1, mode: 'siege' | 'endless' = 'siege') {
  const rng = seeded(seed), s = new Sim(1, mode, rng), lost: number[] = [];
  let seconds = 0, n = 0;
  for (let w = 0; w < (mode === 'siege' ? WAVES.length : 30) && !s.over; w++) {
    if (w) { const o = s.offer(); if (o.length) s.take(o.includes('mend') ? 'mend' : o[0]); }
    const before = s.wards;
    s.startWave(w);
    for (let i = 0; i < 400; i++) {
      const id = choose(s, n++), t = SPELLS[id].signs.length * perSign;
      seconds += t;
      if (advance(s, t * 0.6).some((e) => e.type === 'waveClear' || e.type === 'over')) break;
      s.cast(id);
    }
    lost.push(before - s.wards);
  }
  return { wards: s.wards, wave: s.wave + 1, lost: lost.join(' '), minutes: +(seconds / 60).toFixed(1), score: s.score };
}
const cycle = (...ids: SpellId[]) => (_: Sim, n: number) => ids[n % ids.length];
/** Reads the fight the way the hints suggest. */
function reader(s: Sim): SpellId {
  const near = s.enemies.filter((e) => e.alive).sort((a, b) => b.z - a.z), e = near[0], fresh = (...ids: SpellId[]) => [...ids].sort((a, b) => s.freshness(b) - s.freshness(a))[0], has = (k: Kind) => near.some((x) => x.kind === k);
  if (!e) return 'Water Trap';
  if (near.some((x) => x.kind === 'archer' && x.z > -21) && !s.fields.some((f) => f.kind === 'wall' && f.life > 3)) return fresh('Earth Wall', 'Ice Wall');
  if (near.some((x) => x.status.frozen > 0 || x.status.stone > 0)) return fresh('Earth Shoot', 'Glacier Shoot');
  if (e.kind === 'ember') return fresh('Water Shoot', 'Surge Shoot', 'Hail Shoot');
  if (near.filter((x) => x.status.wet > 0).length > 1) return fresh('Thunder Shoot', 'Surge Shoot');
  if (e.status.wet > 0) return e.kind === 'brute' || e.kind === 'warden' ? fresh('Ice Shoot', 'Fire Shoot') : fresh('Fire Shoot', 'Ice Shoot');
  if (e.kind === 'flyer') return fresh('Thunder Shoot', 'Storm Shoot', 'Air Shoot');
  if (has('splitter') || has('mote') || near.length > 3) return fresh('Steam Shoot', 'Surge Shoot', 'Blizzard Shoot');
  if (e.kind === 'shell') return fresh('Lava Shoot', 'Glacier Shoot', 'Frostfire Shoot');
  return e.hp > 50 ? fresh('Water Shoot', 'Glacier Shoot', 'Lava Shoot') : fresh('Fire Shoot', 'Thunder Shoot', 'Earth Shoot');
}

describe('balance', () => {
  it('rewards reading the fight over repeating yourself', () => {
    const runs = (perSign: number, c: (s: Sim, n: number) => SpellId) => [1, 2, 3, 4, 5].map((seed) => play(perSign, c, seed));
    const routine = cycle('Water Shoot', 'Fire Shoot', 'Earth Wall', 'Mud Shoot', 'Fire Shoot', 'Earth Shoot', 'Steam Shoot', 'Lava Shoot');
    const table = {
      readQuick: runs(0.9, reader), readSlow: runs(1.4, reader),
      routineQuick: runs(0.9, routine), routineSlow: runs(1.4, routine),
      fireOnly: runs(0.9, cycle('Fire Shoot')), tide: runs(0.9, cycle('Water Wave', 'Fire Wave')), surge: runs(0.9, cycle('Surge Wave')), steam: runs(0.9, cycle('Steam Shoot')), glacier: runs(0.9, cycle('Glacier Shoot')), wallSpam: runs(0.9, cycle('Glacier Wall', 'Storm Shoot')),
      endless: [1, 2, 3].map((seed) => play(0.9, reader, seed, 'endless')),
    };
    if (process.env.SHOW) for (const [k, v] of Object.entries(table)) console.log(k.padEnd(13), v.map((r) => `w${r.wave}/${r.wards} [${r.lost}] ${r.minutes}m`).join(' | '));
    const wards = (r: { wards: number }[]) => r.reduce((n, x) => n + x.wards, 0);
    expect(wards(table.readSlow)).toBeGreaterThan(wards(table.routineSlow));
    for (const spam of [table.tide, table.steam, table.glacier, table.surge]) expect(spam.every((r) => r.wards === 0)).toBe(true);
    expect(table.readQuick.filter((r) => r.wards > 0).length).toBeGreaterThanOrEqual(4);
    expect(wards(table.fireOnly)).toBe(0);
  });
  it('endless waves keep growing', () => {
    expect(endlessWave(12, seeded(1)).length).toBeGreaterThan(endlessWave(1, seeded(1)).length);
    expect(PERK_IDS.length).toBeGreaterThanOrEqual(8);
  });
});
