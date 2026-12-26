import type { Key } from "./text.ts";

/** All tuning values. 1 world unit is roughly 1 m; the basin is scaled down from the spec's 3x3 km. */

export type Faction = "harkonnen" | "fremen" | "worm";
export type ClassId =
  | "trooper" | "engineer" | "recon" | "incinerator" | "commander"
  | "fedaykin" | "sandrider" | "saboteur" | "sandwalker" | "sayyadina" | "trapper"
  | "worm";

export const TICK_HZ = 20;
export const DT = 1 / TICK_HZ;

/** Participants per match, bots included. Public matches always have the standard size. */
export const SIZE = { min: 5, standard: 12, max: 15 };

/** One worm; the rest is split evenly, with the odd one going to the Fremen. */
export const teams = (size: number): Record<Faction, number> =>
  ({ harkonnen: Math.floor((size - 1) / 2), fremen: Math.ceil((size - 1) / 2), worm: 1 });

/** Whatever was asked for, a size that exists. */
export const validSize = (v: unknown): number => {
  const n = Math.round(Number(v));
  return n >= SIZE.min && n <= SIZE.max ? n : SIZE.standard;
};

/**
 * Goals that depend on how many hands there are to reach or to prevent them, measured with `bun run balance 40 --size=N`.
 * Small matches rarely see an ornithopter, so the worm does not need one there.
 */
export interface Goals { outpostHp: number; quota: number; soldiers: number; ornithopters: number; plantTime: number }
const goal = (outpostHp: number, quota: number, soldiers: number, ornithopters: number, plantTime: number): Goals =>
  ({ outpostHp, quota, soldiers, ornithopters, plantTime });
const GOALS: Record<number, Goals> = {
  5: goal(5800, 5500, 4, 0, 12),
  6: goal(6000, 7000, 7, 0, 12),
  7: goal(5200, 9000, 8, 1, 12),
  8: goal(5500, 9500, 9, 1, 12),
  9: goal(5300, 10_000, 10, 1, 11),
  10: goal(5500, 10_500, 10, 1, 11),
  11: goal(5800, 11_000, 12, 2, 12),
  12: goal(11_300, 10_000, 15, 2, 8),
  13: goal(7000, 11_000, 14, 2, 11),
  14: goal(11_000, 11_500, 14, 2, 9),
  15: goal(10_000, 11_000, 14, 2, 9),
};
export const goals = (size: number): Goals => GOALS[size] ?? GOALS[SIZE.standard];

export const MATCH = {
  duration: 25 * 60,
  respawn: 10,
  restartDelay: 20,
  devourHarvesters: 4,
  rideToWin: 45,
  defuseTime: 4,
  fuse: 30,
};

/** Vibration energy added per second (or per pulse where noted). Only counts on sand. */
export const NOISE = {
  decayPerSecond: 0.25,
  shield: 18,
  overcharge: 60,
  sprint: 8,
  harkWalk: 3,
  fremenWalk: 1.5,
  ski: 0.15,
  harvester: 30,
  harvesterIdle: 8,
  thumperPulse: 45,
  thumperBeat: 0.9,
  landingPulse: 8,
  /** An explosion with a radius of 50 on or just above the sand; larger ones are louder. */
  blast: 14,
  max: 63,
};

export const MOVE = {
  harkWalk: 70, harkSprint: 115, harkJet: 170,
  fremenWalk: 95, fremenDash: 200,
  skiGravity: 420, skiDrag: 0.35, skiMax: 270,
  fuelDrain: 28, fuelRegen: 14,
  gravity: 130, maxFall: 90, climb: 42, thrust: 330, ceiling: 70,
  /** Share of the walking speed lost per unit of slope, the least that is left, and the most gained downhill. */
  uphill: 0.6, steepest: 0.5, downhill: 1.08,
  /** Sprinting heats up Harkonnen armour (per second, 0 to 100); above `hot` the sprint fades to a walk. Stillsuits keep cool. */
  heat: 10, cool: 14, hot: 60,
};

/** How bullets, blades and blasts behave beyond the values of the single weapon. */
export const BALLISTICS = {
  /** Bullets keep their force for half of their range and lose up to this share until its end. */
  falloff: 0.4,
  /** Spread of a shooter who stands still, who runs, and who hangs in the air; a factor on the weapon's own. */
  still: 0.6, running: 1.7, air: 1.9,
  /** Damage of a hit in the head, and how much of the body counts as one. */
  head: 1.5, headHeight: 3.5,
  /** Darts and pistol bullets are slow enough to drop on their way. */
  dartGravity: 45,
  /** Speed that a blast gives to someone right beside it. */
  shove: 170,
};

/** Body dimensions. People are drawn at heroic scale: 16 units tall. */
export const GEAR = { radius: 7, height: 16, eye: 13 };

/** Ornithopter: escorts the commander by itself until a Harkonnen boards it with E. */
export const ORNI = {
  hp: 420, escortTime: 40, flightTime: 100, boardRange: 45,
  speed: 190, climb: 55, minAlt: 18, maxAlt: 130, escortAlt: 48,
  gun: { dmg: 11, rate: 0.1, range: 420 }, rocket: { dmg: 70, rate: 2.2, range: 420, speed: 330, blast: 48 },
};

/** Command outposts pack up and crawl to another rock from time to time. */
export const CRAWL = { every: 300, stagger: 95, speed: 17, breachDamage: 900 };

/** How many ticks into the past the server rewinds targets for a shooter's latency. */
export const REWIND_TICKS = 8;

export const SHIELD = { absorb: 0.5, regen: 7, breakTime: 6 };

export const WORM = {
  length: [80, 200, 400],
  hp: [600, 1000, 1500],
  /** Body radius per stage; riders stand on top of it. */
  radius: [21, 27, 34],
  speed: 210, breachSpeed: 340, diveSpeed: 165, telegraphSpeed: 120, riddenSpeed: 150,
  /** Radians per second in each stage: the longer the body, the wider the turn. */
  turn: [2.5, 2.2, 1.85],
  telegraph: 0.5, breach: 1.1, recover: 0.9, breachCd: 5,
  mawRadius: 40, mawMomentumBonus: 15,
  /** Dive momentum needed to snatch jetpackers and ornithopters out of the air. */
  airMomentum: 0.6,
  /** Height above ground the maw reaches, without and with full momentum. */
  reachBase: 12, reachMomentum: 70,
  drivenTime: 25,
  surgeTime: 1.6, surgeCd: 12, surgeRadius: 120,
  staticCd: 20, staticRadius: 100, staticOff: 5,
  vortexCd: 40, vortexTime: 8, vortexRadius: 220,
  thumperPull: 1.1, thumperRange: 550,
  sight: 250, wormsign: 420,
  hookRange: 60, soloRide: 15,
  /** No new hooks for this long after a ride ends. */
  hookImmunity: 45,
  /** After swallowing a harvester another one is only damaged, not eaten. */
  digest: 45, digestDamage: 250,
};

export const ECON = {
  harvesterHp: 1400, harvesterLoad: 1250, harvestRate: 14,
  dropTime: 6, evacTime: 60,
  autoInterval: 20, autoMax: 2, engineerMax: 3,
  blowInterval: 240, blowAmount: 5000,
  minorInterval: 60, minorAmount: 1500, maxFields: 7,
  salvageInterval: 60, salvageBuff: 25,
};

export const STORM = { interval: 420, duration: 60, radius: 380, sight: 50 };

/** Fremen satchels come from the freighter; smoke belongs to the Saboteur. Both are thrown with G. */
export const GADGET = {
  satchels: 2, satchelFuse: 4, satchelDmg: 130, satchelBlast: 60, satchelStruct: 2.5, satchelReach: 60,
  smokeCd: 14, smokeTime: 8, smokeRadius: 80, smokeReach: 180,
};

/** Fortress generator: while it is down, personal shields do not recharge. */
export const GENERATOR = { hp: 2500, rebuild: 90 };

export type WeaponKind =
  | "hitscan" | "projectile" | "melee" | "cone"
  | "mark" | "repair" | "heal" | "tripwire" | "charge";

/** kinetic is stopped by Holtzman shields; slow and fire pass through; blast is halved. */
export type DamageType = "kinetic" | "slow" | "fire" | "blast";

export interface Weapon {
  name: Key;
  kind: WeaponKind;
  dmg: number;
  rate: number;
  range: number;
  type: DamageType;
  spread?: number;
  pellets?: number;
  speed?: number;
  blast?: number;
  /** Damage multiplier against vehicles and buildings (default 0.15: small arms barely scratch them). */
  struct?: number;
  stun?: number;
}

export interface ClassDef {
  id: ClassId;
  name: Key;
  faction: Faction;
  hp: number;
  primary: Weapon;
  secondary: Weapon;
  ability: { name: Key; cd: number; hint: Key };
}

const NONE: Weapon = { name: "-", kind: "mark", dmg: 0, rate: 1, range: 0, type: "slow" };

export const CLASSES: Record<ClassId, ClassDef> = {
  trooper: {
    id: "trooper", name: "Shock Trooper", faction: "harkonnen", hp: 130,
    primary: { name: "Repeater", kind: "hitscan", dmg: 9, rate: 0.12, range: 330, type: "kinetic", spread: 0.06 },
    secondary: { name: "Grenade", kind: "projectile", dmg: 55, rate: 3, range: 260, speed: 240, type: "blast", blast: 45 },
    ability: { name: "Suspensor Boost", cd: 10, hint: "Mid-air dash and refuel" },
  },
  engineer: {
    id: "engineer", name: "Harvester Engineer", faction: "harkonnen", hp: 120,
    primary: { name: "Combat Shotgun", kind: "hitscan", dmg: 8, rate: 0.8, range: 170, type: "kinetic", spread: 0.16, pellets: 7 },
    secondary: { name: "Repair Torch", kind: "repair", dmg: 45, rate: 0.5, range: 70, type: "fire" },
    ability: { name: "Drop Beacon", cd: 25, hint: "On a spice field: harvester. Elsewhere: sentry turret" },
  },
  recon: {
    id: "recon", name: "Sardaukar Recon", faction: "harkonnen", hp: 95,
    primary: { name: "Precision Rifle", kind: "hitscan", dmg: 60, rate: 1.5, range: 560, type: "kinetic", spread: 0.008 },
    secondary: { name: "Maula Pistol", kind: "projectile", dmg: 16, rate: 0.4, range: 220, speed: 320, type: "slow" },
    ability: { name: "Seismic Scanner", cd: 18, hint: "Reveal Fremen and the worm within 150 m" },
  },
  incinerator: {
    id: "incinerator", name: "Incinerator", faction: "harkonnen", hp: 150,
    primary: { name: "Flamethrower", kind: "cone", dmg: 5.5, rate: 0.1, range: 110, type: "fire", spread: 0.35 },
    secondary: { name: "Flashbang", kind: "projectile", dmg: 5, rate: 6, range: 200, speed: 240, type: "blast", blast: 70, stun: 2 },
    ability: { name: "Holtzman Overcharge", cd: 30, hint: "Indestructible for 6 s. The worm will notice" },
  },
  commander: {
    id: "commander", name: "Commander", faction: "harkonnen", hp: 110,
    primary: { name: "Compact SMG", kind: "hitscan", dmg: 8, rate: 0.11, range: 240, type: "kinetic", spread: 0.09 },
    secondary: { name: "Laser Designator", kind: "mark", dmg: 0, rate: 4, range: 450, type: "slow" },
    ability: { name: "Ornithopter & Carryall", cd: 60, hint: "Gunship escort, carryalls work double speed" },
  },
  fedaykin: {
    id: "fedaykin", name: "Fedaykin Warrior", faction: "fremen", hp: 130,
    primary: { name: "Crysknife", kind: "melee", dmg: 48, rate: 0.5, range: 34, type: "slow" },
    secondary: { name: "Poison Dart", kind: "projectile", dmg: 20, rate: 0.9, range: 240, speed: 330, type: "slow" },
    ability: { name: "Desert Sprint", cd: 9, hint: "Burst of speed; hits from behind do double damage" },
  },
  sandrider: {
    id: "sandrider", name: "Sandrider", faction: "fremen", hp: 130,
    primary: { name: "Sawed-off Maula", kind: "hitscan", dmg: 9, rate: 1, range: 140, type: "slow", spread: 0.2, pellets: 5 },
    secondary: { name: "Crysknife", kind: "melee", dmg: 35, rate: 0.6, range: 32, type: "slow" },
    ability: { name: "Maker Hooks", cd: 2, hint: "Latch onto the surfaced worm. Two riders steer it" },
  },
  saboteur: {
    id: "saboteur", name: "Saboteur", faction: "fremen", hp: 118,
    primary: { name: "Limpet Mine", kind: "projectile", dmg: 60, rate: 1.6, range: 130, speed: 200, type: "blast", blast: 35, struct: 1.6 },
    secondary: { name: "Remote C4", kind: "charge", dmg: 130, rate: 2, range: 60, type: "blast", blast: 60, struct: 2.5 },
    ability: { name: "Deploy Thumper", cd: 28, hint: "Drags the worm towards it" },
  },
  sandwalker: {
    id: "sandwalker", name: "Sandwalker", faction: "fremen", hp: 108,
    primary: { name: "Needle Rifle", kind: "hitscan", dmg: 26, rate: 0.7, range: 400, type: "kinetic", spread: 0.015 },
    secondary: { name: "Binoculars", kind: "mark", dmg: 0, rate: 3, range: 600, type: "slow" },
    ability: { name: "Stillsuit Camouflage", cd: 16, hint: "Near-invisible while standing still (12 s)" },
  },
  sayyadina: {
    id: "sayyadina", name: "Sayyadina", faction: "fremen", hp: 124,
    primary: { name: "Acid Sprayer", kind: "cone", dmg: 4, rate: 0.1, range: 90, type: "fire", spread: 0.35, struct: 0.35 },
    secondary: { name: "Spice Pouch", kind: "heal", dmg: 35, rate: 4, range: 90, type: "slow" },
    ability: { name: "Sandstorm Veil", cd: 24, hint: "Dust cloud: hides and heals allies" },
  },
  trapper: {
    id: "trapper", name: "Dune Trapper", faction: "fremen", hp: 124,
    primary: { name: "Explosive Crossbow", kind: "projectile", dmg: 38, rate: 1.3, range: 300, speed: 340, type: "blast", blast: 28, struct: 0.9 },
    secondary: { name: "Tripwire", kind: "tripwire", dmg: 60, rate: 8, range: 0, type: "blast", blast: 45 },
    ability: { name: "Quicksand Trap", cd: 20, hint: "Sand patch that holds Harkonnen infantry" },
  },
  worm: {
    id: "worm", name: "Shai-Hulud", faction: "worm", hp: 600,
    primary: NONE, secondary: NONE,
    ability: { name: "Sand Vortex", cd: WORM.vortexCd, hint: "Stage 3: funnel that drags everything in" },
  },
};

export const ROSTER: Record<Faction, ClassId[]> = {
  harkonnen: ["trooper", "engineer", "recon", "incinerator", "commander"],
  fremen: ["fedaykin", "sandrider", "saboteur", "sandwalker", "sayyadina", "trapper"],
  worm: ["worm"],
};

/** Which classes the bots bring to a small match: those that a side needs to reach its goals come first. */
const LINEUP: Record<Faction, ClassId[]> = {
  harkonnen: ["trooper", "engineer", "commander", "recon", "incinerator"],
  fremen: ["saboteur", "fedaykin", "sandrider", "trapper", "sandwalker", "sayyadina"],
  worm: ["worm"],
};
export function lineup(faction: Faction, size: number): ClassId[] {
  const n = teams(size)[faction], order = LINEUP[faction], roster = ROSTER[faction];
  const first = roster.filter((c) => order.indexOf(c) < n);
  return [...first, ...order.slice(0, n - first.length)];
}
