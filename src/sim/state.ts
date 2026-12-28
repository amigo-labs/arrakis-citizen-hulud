import {
  CLASSES, CRAWL, GENERATOR, MATCH, NOISE, SIZE, WORM, goals, lineup,
  type ClassId, type DamageType, type Faction,
} from "../shared/config.ts";
import { CELL, COLS, FORTRESS, H, OUTPOST_SITES, ROWS, SIETCH, W, clamp, ground, isRock, type Vec2 } from "../shared/map.ts";
import {
  emptyInput, type DeviceKind, type Fx, type GameEnd, type Input, type ScoreRow, type UnitKind, type UnitState, type WormState,
} from "../shared/protocol.ts";
import type { Key, Text, Value } from "../shared/text.ts";

/** A name for messages. Bots are called like their class, which each player reads in their own language. */
export const who = (p: Player): Value => (p.bot ? [p.name as Key] : p.name);

export interface Player {
  id: number; name: string; faction: Faction; cls: ClassId; nextCls: ClassId; bot: boolean;
  x: number; y: number; z: number; vx: number; vy: number; vz: number; aim: number; pitch: number;
  dash: boolean; rooted: boolean;
  /** Unit id of the ornithopter this player flies, or 0. */
  mount: number; prevInteract: boolean;
  /** Recent positions, newest last, for lag compensation. */
  trace: { tick: number; x: number; y: number; z: number }[];
  hp: number; alive: boolean; respawnAt: number;
  /** Nobody plays this place, in a match without bots: no body, no respawn. */
  out: boolean;
  shieldOn: boolean; shield: number;
  fuel: number; air: boolean; ski: boolean; heat: number;
  /** Next time (sim seconds) each slot may be used. */
  cd: [number, number, number];
  shieldOffUntil: number; camoUntil: number; overUntil: number; dashUntil: number;
  revealedUntil: number; blindUntil: number; rootUntil: number; buffUntil: number;
  interactT: number; prevAlt: boolean;
  riding: boolean; balance: number;
  satchels: number; smokeAt: number; prevGadget: boolean;
  stats: { kills: number; hidden: number; ride: number; deaths: number; structures: number };
}

export interface Unit {
  id: number; kind: UnitKind; x: number; y: number; angle: number;
  hp: number; maxHp: number; state: UnitState;
  /** Absolute height. */
  z: number;
  /** Player id of the pilot, or 0. */
  pilot: number; vx: number; vy: number;
  /** Outposts: index of the current or next site, and when they move again. */
  site: number; moveAt: number;
  /** When it was last damaged; outposts raise the alarm. */
  hitAt: number;
  timer: number; load: number; cd: number; offUntil: number; owner: number; marked: number;
}

export interface Device {
  id: number; kind: DeviceKind; x: number; y: number; r: number;
  until: number; owner: number; armedAt: number; nextBeat: number;
}

export interface Shot {
  x: number; y: number; z: number; vx: number; vy: number; vz: number; gravity: number; ttl: number;
  dmg: number; blast: number; struct: number; stun: number; type: DamageType; owner: number;
}

export interface Field { x: number; y: number; amount: number; r: number }

export interface Worm {
  x: number; y: number; angle: number; trail: Vec2[];
  state: WormState; t: number; momentum: number;
  stage: 1 | 2 | 3; hp: number;
  soldiers: number; harvesters: number; ornithopters: number; bestBreach: number;
  breachAt: number; surgeUntil: number; surgeAt: number; staticAt: number; vortexAt: number;
  digestUntil: number; hookAt: number;
  riders: number[]; rideTime: number; soloTime: number;
}

/** Matches saved under another version are dropped instead of loaded. */
export const SAVE_VERSION = 4;

export class Sim {
  time = 0;
  tick = 0;
  players: Player[] = [];
  units: Unit[] = [];
  devices: Device[] = [];
  shots: Shot[] = [];
  fields: Field[] = [];
  vibration = new Float32Array(COLS * ROWS);
  inputs = new Map<number, Input>();
  worm: Worm;
  quota = 0;
  evacBoostUntil = 0;
  nextHarvester = 5;
  nextBlow = 5;
  nextMinor = 0;
  salvageAt = 30;
  /** Sim time at which the charge in the Sietch goes off, or 0 if none is planted. */
  chargeAt = 0;
  /** Sim time at which the fortress generator is rebuilt, or 0 while it runs. */
  generatorAt = 0;
  storm: { x: number; y: number; r: number } | null = null;
  fx: Fx[] = [];
  feed: Text[] = [];
  /** Whose shots have hit something in this tick, and how well (`SelfView.hit`). */
  hits: { by: number; what: 1 | 2 | 3; body?: Player }[] = [];
  /** Where head and body of the worm were after each of the last ticks, and how high the head was, newest last. Not saved. */
  wormTrace: { path: Vec2[]; lift: number }[] = [];
  end: GameEnd | null = null;
  private nextId = 100;
  private seed: number;

  constructor(seed = 1, readonly size = SIZE.standard, readonly bots = true) {
    this.seed = seed >>> 0;
    this.worm = {
      x: W / 2, y: H / 2 + 100, angle: 0, trail: [],
      state: "under", t: 0, momentum: 0, stage: 1, hp: WORM.hp[0],
      soldiers: 0, harvesters: 0, ornithopters: 0, bestBreach: 0,
      breachAt: 10, surgeUntil: 0, surgeAt: 0, staticAt: 0, vortexAt: 0, digestUntil: 0, hookAt: 0,
      riders: [], rideTime: 0, soloTime: 0,
    };
    let id = 1;
    for (const faction of ["harkonnen", "fremen", "worm"] as Faction[]) {
      for (const cls of lineup(faction, size)) this.players.push(this.makePlayer(id++, faction, cls));
    }
    // The desert is never without its worm.
    if (!bots) for (const p of this.players) if (p.faction !== "worm") { p.out = true; p.alive = false; p.hp = 0; }
    for (let i = 0; i < 3; i++) {
      const o = this.addUnit("outpost", OUTPOST_SITES[i].x, OUTPOST_SITES[i].y, this.goals.outpostHp);
      o.site = i;
      o.moveAt = CRAWL.every + i * CRAWL.stagger;
    }
    this.addUnit("generator", FORTRESS.x, FORTRESS.y, GENERATOR.hp);
  }

  /** mulberry32: seeded so bot matches and tests are reproducible. */
  rand = (): number => {
    this.seed = (this.seed + 0x6d2b79f5) >>> 0;
    let t = this.seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  private makePlayer(id: number, faction: Faction, cls: ClassId): Player {
    const p: Player = {
      id, name: `${CLASSES[cls].name}`, faction, cls, nextCls: cls, bot: true,
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, aim: 0, pitch: 0,
      dash: false, rooted: false, mount: 0, prevInteract: false, trace: [],
      hp: 1, alive: true, respawnAt: 0, out: false,
      shieldOn: false, shield: 100, fuel: 100, air: false, ski: false, heat: 0, cd: [0, 0, 0],
      shieldOffUntil: 0, camoUntil: 0, overUntil: 0, dashUntil: 0,
      revealedUntil: 0, blindUntil: 0, rootUntil: 0, buffUntil: 0,
      interactT: 0, prevAlt: false, riding: false, balance: 0,
      satchels: 0, smokeAt: 0, prevGadget: false,
      stats: { kills: 0, hidden: 0, ride: 0, deaths: 0, structures: 0 },
    };
    this.spawn(p);
    return p;
  }

  spawn(p: Player) {
    const home = p.faction === "harkonnen" ? FORTRESS : SIETCH;
    let at: Vec2 = home;
    // Harkonnen may deploy from any surviving command outpost.
    if (p.faction === "harkonnen") {
      const posts = this.units.filter((u) => u.kind === "outpost");
      const pick = Math.floor(this.rand() * (posts.length + 1));
      if (pick < posts.length) at = posts[pick];
    }
    const a = this.rand() * Math.PI * 2;
    p.cls = p.nextCls;
    const r = p.faction === "fremen" ? 38 : 58;
    p.x = at.x + Math.cos(a) * r; p.y = at.y + Math.sin(a) * r;
    p.z = ground(p.x, p.y);
    p.vx = p.vy = p.vz = 0; p.mount = 0; p.trace = [];
    p.hp = CLASSES[p.cls].hp;
    p.alive = true;
    p.shield = 100; p.shieldOn = false; p.fuel = 100; p.heat = 0;
    p.air = p.ski = p.riding = false;
    p.cd = [0, 0, 0];
    p.shieldOffUntil = p.camoUntil = p.overUntil = p.dashUntil = 0;
    p.revealedUntil = p.blindUntil = p.rootUntil = p.buffUntil = 0;
    p.interactT = 0; p.balance = 0;
    p.satchels = 0; p.smokeAt = 0;
  }

  addUnit(kind: UnitKind, x: number, y: number, hp: number, owner = 0): Unit {
    const u: Unit = {
      id: this.nextId++, kind, x, y, z: ground(x, y), pilot: 0, vx: 0, vy: 0, site: 0, moveAt: 0, hitAt: -99,
      angle: 0, hp, maxHp: hp, state: "active",
      timer: 0, load: 0, cd: 0, offUntil: 0, owner, marked: 0,
    };
    this.units.push(u);
    return u;
  }

  addDevice(kind: DeviceKind, x: number, y: number, r: number, life: number, owner: number): Device {
    const d: Device = {
      id: this.nextId++, kind, x, y, r, until: this.time + life, owner,
      armedAt: this.time + 1, nextBeat: this.time,
    };
    this.devices.push(d);
    return d;
  }

  player(id: number): Player | undefined {
    return this.players.find((p) => p.id === id);
  }

  input(p: Player): Input {
    return this.inputs.get(p.id) ?? emptyInput();
  }

  inStorm(x: number, y: number): boolean {
    return !!this.storm && Math.hypot(x - this.storm.x, y - this.storm.y) < this.storm.r;
  }

  inVeil(x: number, y: number): boolean {
    return this.devices.some((d) => (d.kind === "veil" || d.kind === "smoke") && Math.hypot(x - d.x, y - d.y) < d.r);
  }

  /** Height above the ground. */
  alt(p: { x: number; y: number; z: number }): number {
    return p.z - ground(p.x, p.y);
  }

  /** Rock swallows vibration, and the Coriolis storm masks it. */
  addVibration(x: number, y: number, amount: number) {
    if (isRock(x, y) || this.inStorm(x, y)) return;
    const gx = clamp(Math.floor(x / CELL), 0, COLS - 1);
    const gy = clamp(Math.floor(y / CELL), 0, ROWS - 1);
    const i = gy * COLS + gx;
    this.vibration[i] = Math.min(NOISE.max, this.vibration[i] + amount);
  }

  vibrationAt(x: number, y: number): number {
    const gx = clamp(Math.floor(x / CELL), 0, COLS - 1);
    const gy = clamp(Math.floor(y / CELL), 0, ROWS - 1);
    return this.vibration[gy * COLS + gx];
  }

  finish(winner: Faction, reason: Key) {
    if (this.end) return;
    const awards: GameEnd["awards"] = [];
    const best = (list: Player[], score: (p: Player) => number) =>
      list.reduce<Player | null>((b, p) => (score(p) > (b ? score(b) : 0) ? p : b), null);
    const butcher = best(this.players.filter((p) => p.faction === "harkonnen"), (p) => p.stats.kills);
    if (butcher) awards.push({ title: "Butcher of Sietch Tabr", name: who(butcher), detail: ["{0} Fremen eliminated", butcher.stats.kills] });
    const silent = best(this.players.filter((p) => p.faction === "fremen"), (p) => Math.max(p.stats.hidden, p.stats.ride));
    if (silent) awards.push({
      title: "Silent Rider", name: who(silent),
      detail: silent.stats.ride > silent.stats.hidden
        ? ["{0} s on the back of the Maker", Math.round(silent.stats.ride)]
        : ["{0} s unseen by any Harkonnen", Math.round(silent.stats.hidden)],
    });
    if (this.worm.bestBreach > 0) {
      const w = this.players.find((p) => p.faction === "worm")!;
      awards.push({
        title: "Glutton of the Deep Desert", name: who(w),
        detail: this.worm.bestBreach === 1 ? ["One harvester in a single breach, {0} in total", this.worm.harvesters]
          : ["{0} harvesters in a single breach, {1} in total", this.worm.bestBreach, this.worm.harvesters],
      });
    }
    this.end = { winner, reason, awards, board: this.board() };
  }

  board(): ScoreRow[] {
    return this.players.filter((p) => !p.out).map((p) => ({
      id: p.id, name: p.name, faction: p.faction, cls: p.cls, bot: p.bot,
      kills: p.faction === "worm" ? this.worm.soldiers : p.stats.kills,
      deaths: p.stats.deaths,
      structures: p.faction === "worm" ? this.worm.harvesters + this.worm.ornithopters : p.stats.structures,
    }));
  }

  /** Plain data for storage; raise SAVE_VERSION whenever the shape of this class changes. */
  save(): object {
    const { inputs: _, rand: __, fx: ___, feed: ____, hits: _____, wormTrace: ______, vibration, ...rest } = this;
    return { ...rest, vibration: Array.from(vibration, (v) => Math.round(v * 100) / 100) };
  }

  static load(data: any): Sim {
    const sim = new Sim();
    return Object.assign(sim, data, { vibration: Float32Array.from(data.vibration) });
  }

  get goals() { return goals(this.size); }

  get timeLeft() { return Math.max(0, MATCH.duration - this.time); }
}
