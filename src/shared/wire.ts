import { CLASSES, type ClassId } from "./config.ts";
import { COLS } from "./map.ts";
import type { DeviceKind, Fx, FxKind, PlayerView, ScoreRow, ServerMsg, Snapshot, UnitKind, UnitState, WormState } from "./protocol.ts";

/**
 * How messages of the server travel. What is sent many times a second (snapshots, the board) is binary and fits into
 * one network packet, so a lost packet holds up as little as possible. Everything else is JSON.
 */

/** Raise when the layout below changes: pages that are still open from before a deployment then load the new version. */
export const WIRE_VERSION = 1;
/** Bytes that go into one packet of 1500 with room for the headers of IPv6, TCP, TLS and WebSocket. */
export const PACKET = 1400;

const CLS = Object.keys(CLASSES) as ClassId[];
const UNITS: UnitKind[] = ["harvester", "turret", "outpost", "ornithopter", "generator"];
const UNIT_STATES: UnitState[] = ["drop", "harvest", "evac", "active", "moving"];
const DEVICES: DeviceKind[] = ["thumper", "tripwire", "charge", "quicksand", "veil", "vortex", "smoke", "satchel"];
const WORMS: WormState[] = ["under", "telegraph", "breach", "recover", "driven", "ridden"];
/** The ones that matter most first: if a tick has more effects than fit, shots at the end of the list go missing. */
const FX: FxKind[] = ["fall", "breach", "telegraph", "eat", "surge", "blow", "emp", "boom", "flash", "scan", "heal", "shield", "thump", "melee", "flame", "acid", "shot"];

const text = { to: new TextEncoder(), from: new TextDecoder() };
const scratch = new Uint8Array(16384), view = new DataView(scratch.buffer);

/** Writes, or reads back in the same order: every method returns the value, so one description serves both ways. */
class Io {
  pos = 0;
  constructor(readonly from: Uint8Array | null) {}

  byte(v: number): number {
    if (this.from) {
      if (this.pos >= this.from.length) throw new Error("Message ends too early");
      return this.from[this.pos++];
    }
    if (this.pos >= scratch.length) throw new Error("Message too long");
    return (scratch[this.pos++] = v);
  }
  /** Whole number from 0 up, in as few bytes as it needs. */
  uint(v: number): number {
    if (this.from) {
      let n = 0, k = 1, b: number;
      do { b = this.byte(0); n += (b & 127) * k; k *= 128; } while (b & 128);
      return n;
    }
    let n = Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0;
    while (n > 127) { this.byte((n % 128) | 128); n = Math.floor(n / 128); }
    this.byte(n);
    return v;
  }
  /** Any number, exact to 1/scale. */
  num(v: number, scale = 1): number {
    const i = Math.round((v ?? 0) * scale), n = this.uint(i < 0 ? -2 * i - 1 : 2 * i);
    return this.from ? (n % 2 ? -(n + 1) / 2 : n / 2) / scale : v;
  }
  exact(v: number): number {
    if (!this.from) { view.setFloat64(this.pos, v); this.pos += 8; return v; }
    this.pos += 8;
    return new DataView(this.from.buffer, this.from.byteOffset).getFloat64(this.pos - 8);
  }
  flags<T extends boolean[]>(...v: T): T {
    const n = this.uint(v.reduce((sum, b, i) => sum + (b ? 2 ** i : 0), 0));
    return this.from ? (v.map((_, i) => Math.floor(n / 2 ** i) % 2 === 1) as T) : v;
  }
  pick<T>(v: T, all: readonly T[]): T {
    const i = this.from ? 0 : all.indexOf(v);
    if (i < 0) throw new Error(`Unknown value ${v}`);
    return all[this.byte(i)];
  }
  str(v: string): string {
    if (this.from) { const n = this.uint(0); this.pos += n; return text.from.decode(this.from.subarray(this.pos - n, this.pos)); }
    const raw = text.to.encode(v);
    this.uint(raw.length);
    if (this.pos + raw.length > scratch.length) throw new Error("Message too long");
    scratch.set(raw, this.pos); this.pos += raw.length;
    return v;
  }
  list<T>(v: T[], item: (o: T) => T): T[] {
    const n = this.uint(this.from ? 0 : v.length), out: T[] = [];
    for (let i = 0; i < n; i++) out.push(item(this.from ? ({} as T) : v[i]));
    return out;
  }
  maybe<T>(v: T | null | undefined, item: (o: T) => T): T | undefined {
    return this.flags(!!v)[0] ? item(this.from ? ({} as T) : v!) : undefined;
  }
}

/** Names travel with the board, which comes when they change and every two seconds. */
export type Names = Map<number, { name: string; bot: boolean }>;

const player = (io: Io, names: Names) => (p: PlayerView): PlayerView => {
  const id = io.uint(p.id), cls = io.pick(p.cls, CLS), known = names.get(id);
  const [mounted, shield, air, ski, camo, over, marked, riding] = io.flags(p.mounted, p.shield, p.air, p.ski, p.camo, p.over, p.marked, p.riding);
  return {
    id, cls, faction: CLASSES[cls].faction, name: known?.name ?? CLASSES[cls].name, bot: known?.bot ?? true, maxHp: CLASSES[cls].hp,
    mounted, shield, air, ski, camo, over, marked, riding,
    x: io.num(p.x, 10), y: io.num(p.y, 10), z: io.num(p.z, 10), aim: io.num(p.aim, 100), pitch: io.num(p.pitch, 100), hp: io.uint(p.hp),
  };
};

const effect = (io: Io) => (f: Fx): Fx => {
  const out: Fx = { k: io.pick(f.k, FX), x: io.num(f.x), y: io.num(f.y) };
  const [z, line, r, body] = io.flags(f.z !== undefined, f.x2 !== undefined, f.r !== undefined, f.id !== undefined);
  if (z) out.z = io.num(f.z!);
  if (line) { out.x2 = io.num(f.x2!); out.y2 = io.num(f.y2!); out.z2 = io.num(f.z2!); }
  if (r) out.r = io.num(f.r!, 10);
  if (body) { out.id = io.uint(f.id!); out.vx = io.num(f.vx!); out.vy = io.num(f.vy!); }
  return out;
};

/** Everything but the effects, which fill up the rest of the packet. */
function snapshot(io: Io, s: Snapshot, names: Names): Snapshot {
  const y = s.you;
  const you = (): Snapshot["you"] => {
    const [alive, air, dash, shieldOn, stealth, blind, rooted, storm, riding] =
      io.flags(y.alive, y.air, y.dash, y.shieldOn, y.stealth, y.blind, y.rooted, y.storm, y.riding);
    const cls = io.pick(y.cls, CLS);
    return {
      alive, air, dash, shieldOn, stealth, blind, rooted, storm, riding, cls, faction: CLASSES[cls].faction, maxHp: CLASSES[cls].hp,
      id: io.uint(y.id), nextCls: io.pick(y.nextCls, CLS), respawn: io.num(y.respawn, 10), ack: io.uint(y.ack), mount: io.uint(y.mount),
      x: io.num(y.x, 100), y: io.num(y.y, 100), z: io.num(y.z, 100), vx: io.num(y.vx, 100), vy: io.num(y.vy, 100), vz: io.num(y.vz, 100),
      hp: io.uint(y.hp), shield: io.num(y.shield), shieldOff: io.num(y.shieldOff, 10), fuel: io.num(y.fuel, 100), heat: io.num(y.heat, 100),
      cd: [io.num(y.cd?.[0], 10), io.num(y.cd?.[1], 10), io.num(y.cd?.[2], 10)], buff: io.num(y.buff, 10),
      interact: io.num(y.interact, 100), seismic: io.num(y.seismic, 100), balance: io.num(y.balance, 100),
      satchels: io.uint(y.satchels), smokeCd: io.num(y.smokeCd, 10), hit: io.uint(y.hit) as Snapshot["you"]["hit"],
    };
  };
  const [salvage] = io.flags(s.salvage);
  const out: Snapshot = {
    t: "snap", salvage, tick: io.uint(s.tick), time: io.num(s.time, 10), you: you(),
    players: io.list(s.players, player(io, names)),
    units: io.list(s.units, (u) => ({
      id: io.uint(u.id), kind: io.pick(u.kind, UNITS), state: io.pick(u.state, UNIT_STATES), alarm: io.flags(u.alarm)[0],
      x: io.num(u.x, 10), y: io.num(u.y, 10), z: io.num(u.z, 10), angle: io.num(u.angle, 100), hp: io.num(u.hp), maxHp: io.uint(u.maxHp),
      timer: io.num(u.timer, 10), load: io.num(u.load), pilot: io.uint(u.pilot),
    })),
    devices: io.list(s.devices, (d) => ({ id: io.uint(d.id), kind: io.pick(d.kind, DEVICES), x: io.num(d.x, 10), y: io.num(d.y, 10), r: io.num(d.r) })),
    shots: io.list(s.shots, (q) => ({ x: io.num(q.x, 10), y: io.num(q.y, 10), z: io.num(q.z, 10), vx: io.num(q.vx), vy: io.num(q.vy), k: io.uint(q.k) })),
    fields: io.list(s.fields, (f) => ({ x: io.num(f.x), y: io.num(f.y), amount: io.num(f.amount), r: io.num(f.r) })),
    worm: io.maybe(s.worm, (w) => ({
      x: io.num(w.x, 10), y: io.num(w.y, 10), angle: io.num(w.angle, 1000), state: io.pick(w.state, WORMS), stage: io.uint(w.stage),
      t: io.exact(w.t), momentum: io.num(w.momentum, 100), surging: io.flags(w.surging)[0], body: io.list(w.body, (v) => io.num(v, 10)),
    })) ?? null,
    storm: io.maybe(s.storm, (o) => ({ x: io.num(o.x), y: io.num(o.y), r: io.num(o.r) })) ?? null,
    score: io.maybe(s.score, (c) => ({
      quota: io.num(c.quota), outposts: io.uint(c.outposts), wormStage: io.uint(c.wormStage), soldiers: io.uint(c.soldiers), harvesters: io.uint(c.harvesters),
      ornithopters: io.uint(c.ornithopters), ride: io.num(c.ride, 10), fuse: io.num(c.fuse, 10), generatorDown: io.num(c.generatorDown, 10),
    }))!,
    fx: [],
  };
  const ripples = io.maybe(s.ripples, (l) => io.list(l, (r) => ({ a: io.num(r.a, 100), s: io.num(r.s, 100) })));
  if (ripples) out.ripples = ripples;
  const emitters = io.maybe(s.emitters, (l) => io.list(l, (e) => ({ x: io.num(e.x), y: io.num(e.y), s: io.num(e.s, 100) })));
  if (emitters) out.emitters = emitters;
  const own = io.maybe(s.wormSelf, (w) => ({
    hp: io.num(w.hp), maxHp: io.uint(w.maxHp), momentum: io.num(w.momentum, 100), breachCd: io.num(w.breachCd, 100), surgeCd: io.num(w.surgeCd, 10),
    vortexCd: io.num(w.vortexCd, 10), staticCd: io.num(w.staticCd, 10), driven: io.num(w.driven, 10),
  }));
  if (own) out.wormSelf = own;
  const vib = io.maybe(s.vib, (v) => ({ row: io.uint(v.row), cells: quiet(io, v.cells) }));
  if (vib) out.vib = vib;
  return out;
}

/** Rows of the vibration field without the silence at both ends. */
function quiet(io: Io, cells: Uint8Array): Uint8Array {
  const rows = io.uint(io.from ? 0 : cells.length / COLS), out = io.from ? new Uint8Array(rows * COLS) : cells;
  for (let r = 0; r < rows; r++) {
    let a = 0, b = COLS;
    if (!io.from) {
      while (b > 0 && !cells[r * COLS + b - 1]) b--;
      while (a < b && !cells[r * COLS + a]) a++;
    }
    a = io.byte(a); b = io.byte(b);
    for (let i = a; i < b; i++) out[r * COLS + i] = io.byte(out[r * COLS + i]);
  }
  return out;
}

const board = (io: Io, rows: ScoreRow[]) => io.list(rows, (r) => {
  const cls = io.pick(r.cls, CLS);
  return {
    cls, faction: CLASSES[cls].faction, id: io.uint(r.id), name: io.str(r.name), bot: io.flags(r.bot)[0],
    kills: io.uint(r.kills), deaths: io.uint(r.deaths), structures: io.uint(r.structures),
  };
});

const enum Kind { snap, board, end }
const NOBODY: Names = new Map();

export function pack(m: ServerMsg): string | Uint8Array<ArrayBuffer> {
  if (m.t !== "snap" && m.t !== "board" && m.t !== "end") return JSON.stringify(m);
  const io = new Io(null);
  io.byte(WIRE_VERSION);
  if (m.t === "board") { io.byte(Kind.board); board(io, m.rows); }
  else if (m.t === "end") {
    io.byte(Kind.end); board(io, m.end.board);
    io.str(JSON.stringify({ ...m, end: { ...m.end, board: [] } }));
  } else {
    io.byte(Kind.snap); snapshot(io, m, NOBODY);
    const one = effect(io);
    for (const f of m.fx.length > 1 ? [...m.fx].sort((a, b) => FX.indexOf(a.k) - FX.indexOf(b.k)) : m.fx) {
      const at = io.pos;
      one(f);
      if (io.pos > PACKET) { io.pos = at; break; }
    }
  }
  return scratch.slice(0, io.pos);
}

/** The message, or null if it comes from a server with another layout. */
export function unpack(data: string | ArrayBuffer | Uint8Array, names: Names = NOBODY): ServerMsg | null {
  if (typeof data === "string") return JSON.parse(data);
  const io = new Io(data instanceof Uint8Array ? data : new Uint8Array(data));
  if (io.byte(0) !== WIRE_VERSION) return null;
  const kind: Kind = io.byte(0);
  if (kind === Kind.board) return { t: "board", rows: board(io, []) };
  if (kind === Kind.end) {
    const rows = board(io, []), m = JSON.parse(io.str(""));
    m.end.board = rows;
    return m;
  }
  const s = snapshot(io, { you: {} } as Snapshot, names), one = effect(io);
  while (io.pos < io.from!.length) s.fx.push(one({} as Fx));
  return s;
}
