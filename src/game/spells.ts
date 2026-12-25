import type { Sign } from '../signs/hand';

export const ELEMENTS = ['Fire', 'Water', 'Earth', 'Air', 'Thunder', 'Ice'] as const;
export const NUMBERS = ['Two', 'Three'] as const;
export const SHAPES = ['Shoot', 'Wall', 'Wave', 'Trap'] as const;
export type Element = (typeof ELEMENTS)[number];
export type NumberSign = (typeof NUMBERS)[number];
export type Shape = (typeof SHAPES)[number];
type Fusion = 'Steam' | 'Lava' | 'Mud' | 'Blaze' | 'Plasma' | 'Frostfire' | 'Mist' | 'Surge' | 'Hail' | 'Sand' | 'Magnet' | 'Glacier' | 'Storm' | 'Blizzard' | 'Crystal';
/** One element, or what two become when fused. */
export type Essence = Element | Fusion;
export type SpellId = `${Essence} ${Shape}`;
export type Status = 'wet' | 'burning' | 'muddy' | 'stone' | 'chilled' | 'frozen' | 'lost' | 'stunned' | 'grounded';
export type Reaction = 'Scald' | 'Baked' | 'Crumble' | 'Freeze' | 'Shatter' | 'Conduct' | 'Firestorm';

/** The building blocks every spell is made of. Reactions come out of these, so new essences get them for free. */
export type Effect = 'burn' | 'soak' | 'mud' | 'quake' | 'gust' | 'shock' | 'chill' | 'lose' | 'pull' | 'shove';

export interface EssenceInfo {
  parts: Element[]; color: string; does: string; damage: number; effects: Effect[];
  /** How a Shoot spell lands: one foe, a burst of this radius, a whole lane, or several foes. */
  aim: { area: number } | 'one' | 'lane' | { foes: number };
  /** Seconds before a shot lands. */
  delay: number;
  /** Strength of the wall if it blocks the way; foes walk through the others. */
  solid?: number;
  /** Half the thickness of the wall. */
  depth: number;
}
const essence = (parts: Element[], color: string, damage: number, effects: Effect[], aim: EssenceInfo['aim'], does: string, depth = 0.9, solid?: number, delay = 0.35): EssenceInfo =>
  ({ parts, color, damage, effects, aim, does, depth, solid, delay });

export const ESSENCES: Record<Essence, EssenceInfo> = {
  Fire: essence(['Fire'], '#ff8a3c', 24, ['burn'], 'one', 'sets foes alight', 0.9, undefined, 0.3),
  Water: essence(['Water'], '#4aa8ff', 12, ['soak', 'shove'], 'lane', 'soaks foes and shoves them back', 0.9, undefined, 0.25),
  Earth: essence(['Earth'], '#d9b27a', 40, ['quake'], 'one', 'slams and stuns foes', 0.7, 150, 0.5),
  Air: essence(['Air'], '#bfeee0', 14, ['gust'], { area: 3.5 }, 'blows foes back and grounds flyers', 1.2),
  Thunder: essence(['Thunder'], '#ffe45c', 28, ['shock'], 'one', 'jolts foes, and leaps between soaked ones', 0.8, undefined, 0.12),
  Ice: essence(['Ice'], '#9fe3ff', 20, ['chill'], 'one', 'slows foes, and freezes soaked ones', 0.7, 110, 0.3),
  Steam: essence(['Fire', 'Water'], '#dcecf2', 30, ['soak', 'lose'], { area: 6.5 }, 'bursts over groups and turns them around', 1.8),
  Lava: essence(['Fire', 'Earth'], '#ff5a2a', 44, ['burn'], 'one', 'hits hard and keeps burning', 0.7, 100, 0.6),
  Mud: essence(['Water', 'Earth'], '#b07f4e', 14, ['mud'], { foes: 3 }, 'nearly stops foes in their tracks', 3.4, undefined, 0.45),
  Blaze: essence(['Fire', 'Air'], '#ffb03a', 26, ['burn', 'gust'], { area: 5 }, 'spreads fire through a crowd', 1.6),
  Plasma: essence(['Fire', 'Thunder'], '#ff6fd0', 40, ['burn', 'shock'], 'lane', 'burns straight through a lane', 0.8, undefined, 0.15),
  Frostfire: essence(['Fire', 'Ice'], '#7ff0d8', 40, ['burn', 'chill'], { area: 3.5 }, 'burns and slows at once', 0.9),
  Mist: essence(['Water', 'Air'], '#a9cfe0', 10, ['soak', 'lose'], { area: 8 }, 'soaks a crowd and hides the way', 2.4),
  Surge: essence(['Water', 'Thunder'], '#5fc8ff', 26, ['shock', 'soak'], { area: 5 }, 'soaks foes, then jolts them if you hit again', 0.9),
  Hail: essence(['Water', 'Ice'], '#c2ecff', 24, ['chill', 'soak'], { area: 5 }, 'soaks foes, then freezes them if you hit again', 1.4),
  Sand: essence(['Earth', 'Air'], '#e8c98a', 24, ['lose'], { area: 5.5 }, 'blinds foes so they wander off', 2),
  Magnet: essence(['Earth', 'Thunder'], '#c08cff', 28, ['pull', 'shock'], { area: 8 }, 'drags foes together', 0.7, 120),
  Glacier: essence(['Earth', 'Ice'], '#7fb8e8', 48, ['quake', 'chill'], { area: 3 }, 'crushes foes and leaves them slow', 1, 200, 0.55),
  Storm: essence(['Air', 'Thunder'], '#d6d0ff', 24, ['shock', 'gust'], { foes: 4 }, 'strikes many foes and grounds flyers', 1.6, undefined, 0.2),
  Blizzard: essence(['Air', 'Ice'], '#e6f6ff', 18, ['chill', 'gust'], { area: 7 }, 'slows and scatters a crowd', 2.4),
  Crystal: essence(['Thunder', 'Ice'], '#f0a8ff', 38, ['chill', 'shock'], 'lane', 'pierces and slows a whole lane', 0.7, 90, 0.2),
};

const NAMES: Record<Essence, [shoot: string, wall: string, wave: string, trap: string]> = {
  Fire: ['Firebolt', 'Flame wall', 'Heat wave', 'Fire pit'],
  Water: ['Water jet', 'Waterfall', 'Tidal wave', 'Geyser'],
  Earth: ['Boulder', 'Rampart', 'Earthquake', 'Spike pit'],
  Air: ['Gust', 'Wind wall', 'Gale', 'Updraft'],
  Thunder: ['Lightning', 'Arc fence', 'Thunderclap', 'Shock mine'],
  Ice: ['Ice lance', 'Ice wall', 'Cold snap', 'Frost mine'],
  Steam: ['Steam blast', 'Fog bank', 'Steam front', 'Steam vent'],
  Lava: ['Magma bomb', 'Lava rampart', 'Eruption', 'Lava pit'],
  Mud: ['Mudslide', 'Bog', 'Mud flood', 'Quicksand'],
  Blaze: ['Wildfire', 'Inferno', 'Firestorm front', 'Fire whirl'],
  Plasma: ['Plasma beam', 'Plasma veil', 'Solar flare', 'Star mine'],
  Frostfire: ['Coldflame', 'Frostfire veil', 'Ghost fire', 'Coldflame pit'],
  Mist: ['Mist shroud', 'Mist veil', 'Sea fog', 'Mist well'],
  Surge: ['Riptide', 'Live water', 'Storm surge', 'Eel pit'],
  Hail: ['Hailstones', 'Sleet curtain', 'Ice flood', 'Slush pit'],
  Sand: ['Sandblast', 'Dust wall', 'Sandstorm', 'Sinkhole'],
  Magnet: ['Lodestone', 'Iron wall', 'Polar shift', 'Magnet mine'],
  Glacier: ['Iceberg', 'Glacier wall', 'Avalanche', 'Permafrost'],
  Storm: ['Chain storm', 'Storm wall', 'Tempest', 'Cyclone trap'],
  Blizzard: ['Snow squall', 'Whiteout', 'Blizzard', 'Snowdrift'],
  Crystal: ['Prism lance', 'Crystal wall', 'Shard wave', 'Crystal mine'],
};
const HOW: Record<Shape, string> = { Shoot: 'A shot that', Wall: 'A barrier that', Wave: 'A sweep across the whole path that', Trap: 'A trap that' };

export interface Spell { id: SpellId; essence: Essence; shape: Shape; name: string; does: string; color: string; signs: Sign[] }
export const SPELLS = Object.fromEntries((Object.keys(ESSENCES) as Essence[]).flatMap((e) => SHAPES.map((shape, i): [SpellId, Spell] => {
  const { parts, color, does } = ESSENCES[e];
  return [`${e} ${shape}`, { id: `${e} ${shape}`, essence: e, shape, name: NAMES[e][i], does: `${HOW[shape]} ${does}`, color, signs: [...parts, shape] }];
}))) as Record<SpellId, Spell>;
export const SPELL_IDS = Object.keys(SPELLS) as SpellId[];

const within = (list: readonly string[], s: Sign | undefined) => s !== undefined && list.includes(s);
export const isElement = (s: Sign | undefined): s is Element => within(ELEMENTS, s);
export const isNumber = (s: Sign | undefined): s is NumberSign => within(NUMBERS, s);
export const isShape = (s: Sign | undefined): s is Shape => within(SHAPES, s);

/** Order never matters: Fire then Water is the same as Water then Fire. */
export function essenceOf(elements: Element[]): Essence {
  if (elements.length === 1) return elements[0];
  return (Object.keys(ESSENCES) as Essence[]).find((e) => ESSENCES[e].parts.length === 2 && ESSENCES[e].parts.every((p) => elements.includes(p)))!;
}

/** The grammar: one or two different elements, maybe a number, then a shape, which casts. */
export function nextSigns(typed: Sign[]): Set<Sign> {
  const last = typed.at(-1);
  if (!last) return new Set(ELEMENTS);
  if (isShape(last)) return new Set();
  if (isNumber(last)) return new Set(SHAPES);
  return new Set<Sign>([...(typed.length === 1 ? ELEMENTS.filter((e) => e !== last) : []), ...NUMBERS, ...SHAPES]);
}

export const countOf = (typed: Sign[]) => (typed.includes('Three') ? 3 : typed.includes('Two') ? 2 : 1);

/** The spell these signs make, once a shape has been signed. */
export function spellFor(typed: Sign[]): Spell | null {
  const shape = typed.at(-1);
  return isShape(shape) ? SPELLS[`${essenceOf(typed.filter(isElement))} ${shape}`] : null;
}
