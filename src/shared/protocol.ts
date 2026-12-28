import type { ClassId, Faction } from "./config.ts";
import type { Key, Text, Value } from "./text.ts";

export interface Input {
  mx: number; my: number;
  aim: number;
  /** Up/down angle of the shot in radians. */
  pitch: number;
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
  /** Client input counter, echoed back for prediction. */
  seq: number;
  /** Server tick the client was looking at, for lag compensation. */
  seen: number;
}

export const emptyInput = (): Input => ({
  mx: 0, my: 0, aim: 0, pitch: 0, reach: 0, fire: false, alt: false,
  jump: false, shift: false, shield: false, ability: false, interact: false, gadget: false, seq: 0, seen: 0,
});

/** Short calls to the own team. The first two point at a place, the others at the caller. */
export const CALLS = {
  look: { key: "KeyC", label: "Look here" },
  danger: { key: "KeyV", label: "Danger" },
  help: { key: "KeyX", label: "Help me" },
  coming: { key: "KeyB", label: "On my way" },
} as const;
export type CallKind = keyof typeof CALLS;

export type ClientMsg =
  | { t: "call"; kind: CallKind; x: number; y: number }
  | { t: "join"; name: string; faction: Faction; cls: ClassId }
  | { t: "resume"; token: string }
  | { t: "leave" }
  | { t: "class"; cls: ClassId }
  | { t: "input"; i: Input };

export interface PlayerView {
  id: number; name: string; faction: Faction; cls: ClassId;
  x: number; y: number; z: number; aim: number; pitch: number; hp: number; maxHp: number;
  mounted: boolean;
  shield: boolean; air: boolean; ski: boolean; camo: boolean; over: boolean; marked: boolean; riding: boolean;
  bot: boolean;
}

export type UnitState = "drop" | "harvest" | "evac" | "active" | "moving";
export type UnitKind = "harvester" | "turret" | "outpost" | "ornithopter" | "generator";
export interface UnitView {
  id: number; kind: UnitKind; x: number; y: number; z: number; angle: number; hp: number; maxHp: number;
  state: UnitState; timer: number; load: number; pilot: number;
  /** Took damage within the last seconds. */
  alarm: boolean;
}

export type DeviceKind = "thumper" | "tripwire" | "charge" | "quicksand" | "veil" | "vortex" | "smoke" | "satchel";
export interface DeviceView { id: number; kind: DeviceKind; x: number; y: number; r: number }

export type WormState = "under" | "telegraph" | "breach" | "recover" | "driven" | "ridden";
export interface WormView {
  x: number; y: number; angle: number; state: WormState; stage: number;
  /** Seconds left in the current state, and dive momentum; drives the leap animation. */
  t: number; momentum: number;
  /** Flat x,y list from head to tail; only sent while surfaced (or to the worm itself). */
  body: number[];
  surging: boolean;
}

export type FxKind =
  | "shot" | "melee" | "flame" | "acid" | "boom" | "flash" | "breach" | "telegraph" | "emp"
  | "thump" | "eat" | "heal" | "scan" | "shield" | "surge" | "blow" | "fall";
export interface Fx { k: FxKind; x: number; y: number; z?: number; x2?: number; y2?: number; z2?: number; r?: number;
  /** Falls only: who, and how fast they were going. */
  id?: number; vx?: number; vy?: number;
}

export interface SelfView {
  id: number; faction: Faction; cls: ClassId; nextCls: ClassId; alive: boolean; respawn: number;
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  air: boolean; dash: boolean;
  /** Heat in Harkonnen armour, 0 to 100. */
  heat: number;
  /** Last input the server has applied. */
  ack: number;
  /** Id of the ornithopter being flown, or 0. */
  mount: number;
  hp: number; maxHp: number;
  shield: number; shieldOn: boolean; shieldOff: number; fuel: number;
  cd: [number, number, number];
  stealth: boolean; blind: boolean; rooted: boolean; buff: number;
  interact: number; storm: boolean;
  /** Local seismic signature 0..1 (Harkonnen "worm attraction" meter). */
  seismic: number;
  riding: boolean; balance: number;
  satchels: number; smokeCd: number;
  /** What the own shots have done in this tick: nothing, stopped by a shield, hurt, or killed somebody. */
  hit: 0 | 1 | 2 | 3;
}

export interface Snapshot {
  t: "snap";
  tick: number;
  time: number;
  you: SelfView;
  players: PlayerView[];
  units: UnitView[];
  devices: DeviceView[];
  shots: { x: number; y: number; z: number; vx: number; vy: number; k: number }[];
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
  /** Worm only: some rows of the vibration field, whose turn it is, and the 16 strongest emitters. */
  vib?: { row: number; cells: Uint8Array };
  emitters?: { x: number; y: number; s: number }[];
  wormSelf?: {
    hp: number; maxHp: number; momentum: number;
    breachCd: number; surgeCd: number; vortexCd: number; staticCd: number; driven: number;
  };
}

export interface ScoreRow {
  id: number; name: string; faction: Faction; cls: ClassId; bot: boolean;
  kills: number; deaths: number; structures: number;
}

/** One finished match, without anything that identifies a player. */
export interface MatchRecord {
  at: string; winner: Faction; reason: string; minutes: number;
  /** Participants including bots. */
  size: number;
  humans: Record<Faction, number>;
  quota: number; outpostsLeft: number;
  soldiersEaten: number; harvestersEaten: number; ornithoptersEaten: number;
  classes: Partial<Record<ClassId, { kills: number; deaths: number }>>;
}

export interface Stats {
  matches: number;
  minutes: number;
  wins: Record<Faction, number>;
  classes: Partial<Record<ClassId, { kills: number; deaths: number }>>;
  recent: { at: string; winner: Faction; minutes: number; humans: number; size?: number }[];
  /** Only matches with people on at least two sides: these tell something about balance. */
  versus: { matches: number; wins: Record<Faction, number> };
  /** Only on the free test server: share of today's playing time that is left, 0 to 1. */
  left?: number;
  /** Has the operator entered an imprint? */
  imprint?: boolean;
  /** Address for friends in the same network, told to somebody who plays on the computer that runs the server. */
  lan?: string;
}

/** Sent by the browser to /api/report, without a name; errors and frame rates only with the player's consent. */
export type Report =
  | { kind: "feedback"; fun: number; fair: number; text: string; faction: string; result: string }
  | { kind: "error"; message: string; detail: string }
  | { kind: "frames"; gpu: string; fps: number; level: number };

/** Where "Play now" leads: a room, or a choice if the wanted side is taken where people already play. */
export type QuickAnswer =
  | { code: string }
  | { offer: { code: string; free: Record<Faction, number>; humans: number } }
  | { refused: "full" | "many" | "spent" }

export interface GameEnd {
  board: ScoreRow[];
  winner: Faction;
  reason: Key;
  awards: { title: Key; name: Value; detail: Text }[];
}

export type ServerMsg =
  | Snapshot
  | { t: "lobby"; free: Record<Faction, number>; humans: number; size: number; bots: boolean }
  | { t: "joined"; id: number; faction: Faction; cls: ClassId; token: string; name: string }
  /** The seat is gone: the resume token is too old, its owner was idle for too long,
   *  or another tab took it over. */
  | { t: "expired"; why?: "idle" | "replaced" | "spent" }
  | { t: "board"; rows: ScoreRow[] }
  | { t: "error"; msg: Text }
  | { t: "feed"; msg: Text }
  | { t: "call"; kind: CallKind; x: number; y: number; id: number; name: string }
  | { t: "start" }
  | { t: "end"; end: GameEnd; restartIn: number; last?: boolean };
