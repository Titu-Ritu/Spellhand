/** Upgrades for one run. After each wave the player picks one of three. */
export const PERKS = {
  ricochet: { name: 'Ricochet', does: 'Shoot spells leap on to a second foe.' },
  volatile: { name: 'Volatile walls', does: 'Solid walls explode when they break or fade.' },
  aftershock: { name: 'Aftershock', does: 'Crumble and Shatter also hit everyone nearby.' },
  wildfire: { name: 'Wildfire', does: 'Foes who die burning set their neighbors alight.' },
  coldSteam: { name: 'Cold steam', does: 'Scald freezes foes as well as burning them.' },
  overcharge: { name: 'Overcharge', does: 'Holding a shape charges it twice as fast.' },
  echo: { name: 'Echo', does: 'Every fourth spell casts itself again.' },
  springs: { name: 'Coiled traps', does: 'Traps go off twice.' },
  undertow: { name: 'Undertow', does: 'Waves push foes twice as far.' },
  twins: { name: 'Twin cores', does: 'Two and Three no longer weaken a spell.' },
  focus: { name: 'Deep focus', does: 'Time slows even more while you sign.' },
  mend: { name: 'Mend a ward', does: 'Restore one fallen ward.' },
} as const;
export type PerkId = keyof typeof PERKS;
export const PERK_IDS = Object.keys(PERKS) as PerkId[];
