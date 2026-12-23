import type { ClassId, Faction } from "./config.ts";

export interface Input {
  mx: number; my: number;
  aim: number;
  /** Cursor distance from the player, for thrown weapons. */
  reach: number;
  fire: boolean; alt: boolean;
  /** Harkonnen: jetpack. Worm: dive. */
  jump: boolean;
  /** Harkonnen: sprint. Fremen: ski. */
  shift: boolean;
  shield: boolean;
  ability: boolean;
  interact: boolean;
  /** Fremen: satchel or smoke. */
  gadget: boolean;
}

export const emptyInput = (): Input => ({
  mx: 0, my: 0, aim: 0, reach: 0, fire: false, alt: false,
  jump: false, shift: false, shield: false, ability: false, interact: false, gadget: false,
});

export type ClientMsg =
  | { t: "join"; name: string; faction: Faction; cls: ClassId }
  | { t: "class"; cls: ClassId }
  | { t: "input"; i: Input };

export interface PlayerView {
  id: number; name: string; faction: Faction; cls: ClassId;
  x: number; y: number; aim: number; hp: number; maxHp: number;
  shield: boolean; air: boolean; ski: boolean; camo: boolean; over: boolean; marked: boolean; riding: boolean;
  bot: boolean;
}

export type UnitKind = "harvester" | "turret" | "outpost" | "ornithopter" | "generator";
export interface UnitView {
  id: number; kind: UnitKind; x: number; y: number; angle: number; hp: number; maxHp: number;
  state: string; timer: number; load: number;
}

export type DeviceKind = "thumper" | "tripwire" | "charge" | "quicksand" | "veil" | "vortex" | "smoke" | "satchel";
export interface DeviceView { id: number; kind: DeviceKind; x: number; y: number; r: number }

export type WormState = "under" | "telegraph" | "breach" | "recover" | "driven" | "ridden";
export interface WormView {
  x: number; y: number; angle: number; state: WormState; stage: number;
  /** Flat x,y list from head to tail; only sent while surfaced (or to the worm itself). */
  body: number[];
  surging: boolean;
}

export type FxKind =
  | "shot" | "melee" | "flame" | "acid" | "boom" | "flash" | "breach" | "telegraph" | "emp"
  | "thump" | "eat" | "heal" | "scan" | "shield" | "surge" | "blow";
export interface Fx { k: FxKind; x: number; y: number; x2?: number; y2?: number; r?: number }

export interface SelfView {
  id: number; faction: Faction; cls: ClassId; nextCls: ClassId; alive: boolean; respawn: number;
  x: number; y: number; hp: number; maxHp: number;
  shield: number; shieldOn: boolean; shieldOff: number; fuel: number;
  cd: [number, number, number];
  stealth: boolean; blind: boolean; rooted: boolean; buff: number;
  interact: number; storm: boolean;
  /** Local seismic signature 0..1 (Harkonnen "worm attraction" meter). */
  seismic: number;
  riding: boolean; balance: number;
  satchels: number; smokeCd: number;
}

export interface Snapshot {
  t: "snap";
  tick: number;
  time: number;
  you: SelfView;
  players: PlayerView[];
  units: UnitView[];
  devices: DeviceView[];
  shots: { x: number; y: number; vx: number; vy: number; k: number }[];
  fields: { x: number; y: number; amount: number; r: number }[];
  worm: WormView | null;
  storm: { x: number; y: number; r: number } | null;
  salvage: boolean;
  fx: Fx[];
  score: {
    quota: number; outposts: number; wormStage: number;
    soldiers: number; harvesters: number; ornithopters: number;
    ride: number; fuse: number;
    /** Seconds until the fortress generator is rebuilt, 0 while it runs. */
    generatorDown: number;
  };
  /** Bearings and strength of nearby vibrations; replaces the minimap for Fremen. */
  ripples?: { a: number; s: number }[];
  /** Worm only: base64 of the 80x50 uint8 vibration field and the 16 strongest emitters. */
  vib?: string;
  emitters?: { x: number; y: number; s: number }[];
  wormSelf?: {
    hp: number; maxHp: number; momentum: number;
    breachCd: number; surgeCd: number; vortexCd: number; staticCd: number; driven: number;
  };
}

export interface GameEnd {
  winner: Faction;
  reason: string;
  awards: { title: string; name: string; detail: string }[];
}

export type ServerMsg =
  | Snapshot
  | { t: "lobby"; free: Record<Faction, number>; humans: number }
  | { t: "joined"; id: number; faction: Faction; cls: ClassId }
  | { t: "error"; msg: string }
  | { t: "feed"; msg: string }
  | { t: "start" }
  | { t: "end"; end: GameEnd; restartIn: number };
