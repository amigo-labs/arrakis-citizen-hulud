import { CLASSES, DT, MATCH, ROSTER, SIZE, type ClassId, type Faction } from "../shared/config.ts";
import { CALLS, emptyInput, type CallKind, type ClientMsg, type Input, type MatchRecord, type ServerMsg } from "../shared/protocol.ts";
import { SAVE_VERSION, Sim, type Player } from "../sim/state.ts";
import { H, W } from "../shared/map.ts";
import { vacate } from "../sim/combat.ts";
import { stepSim } from "../sim/step.ts";
import { Bots } from "./bots.ts";
import { snapshotFor } from "./view.ts";

export interface Client {
  send(msg: ServerMsg): void;
  playerId: number;
  name: string;
  token: string;
  /** Message budget, refilled over time; anything beyond it is dropped. */
  budget?: number;
  budgetAt?: number;
  /** When it connected; people who only look at the menu are let go after a while. */
  since?: number;
}

/** A seat survives its connection for a while, so a dropped player can come back. */
interface Seat { token: string; playerId: number; name: string; client: Client | null; until: number; activeAt: number; last: string; calls?: number[] }

/** Everything needed to carry on after the server was replaced. */
interface Saved { v: number; at: number; restartAt: number; sim: object; seats: { token: string; playerId: number; name: string }[] }

const SAVE_EVERY = 5000;
/** A match nobody could return to for this long is over. */
export const SAVE_MAX_AGE = 600_000;
/** Ticks that may fail in a row before the match is given up. */
const MAX_FAILURES = 40;
const SEAT_GRACE = 60_000;
const QUEUE_MAX = 4;
const RATE = 60;
/** Seats of people who left the keyboard go back to a bot. */
const AFK = 300_000;
const CALL_WINDOW = 8000;
const CALL_MAX = 4;
const LOOKING = 1_200_000;

/** From when on a stored match can no longer be joined. One that can't be read was never of any use. */
export function storedUntil(raw: string): number {
  try {
    const { at } = JSON.parse(raw) as Partial<Saved>;
    return typeof at === "number" ? at + SAVE_MAX_AGE : 0;
  } catch { return 0; }
}

/**
 * One match with 5 to 15 slots. Bots hold every slot until a human takes it over, unless the
 * room does without them: then only the worm is never left alone. No runtime-specific APIs in here:
 * the same class runs inside the Bun server and inside a Cloudflare Durable Object.
 */
export class Room {
  sim: Sim;
  onRecord: (r: MatchRecord) => void = () => {};
  /** Occupancy changed (for the public room list). */
  onChange: () => void = () => {};
  /** Called every few seconds with the state to store, and with null when the match is over for everyone. */
  onSave: (data: string | null) => void = () => {};
  onError: (e: unknown) => void = () => {};
  /** The host has no capacity for another round: the running one is played to its end. */
  lastRound = false;
  private savedAt = 0;
  private failures = 0;
  private bots = new Bots();
  private clients = new Set<Client>();
  private seats = new Map<string, Seat>();
  private queues = new Map<number, Input[]>();
  private restartAt = 0;

  constructor(private now: () => number = Date.now, private size = SIZE.standard, private fill = true) {
    this.sim = new Sim(this.now(), size, fill);
  }

  /** Whether bots play the empty places. */
  get filled() { return this.fill; }

  /** Only before anyone has a seat; a match keeps its size. */
  resize(size: number, fill = true) {
    if ((size === this.size && fill === this.fill) || this.seats.size > 0) return;
    this.size = size;
    this.fill = fill;
    this.discard();
  }

  add(c: Client) {
    c.since = this.now();
    this.clients.add(c);
    c.send(this.lobby());
    this.onChange();
  }

  /** The connection is gone; the seat stays reserved for a grace period while a bot plays on or the body stands still. */
  remove(c: Client) {
    this.clients.delete(c);
    const seat = this.seats.get(c.token);
    if (seat && seat.client === c) {
      seat.client = null;
      seat.until = this.now() + SEAT_GRACE;
      this.toBot(seat.playerId, seat.name);
    }
    this.changed();
  }

  /** Nobody is here and nobody may come back: the host can stop ticking. */
  get idle() {
    return this.seats.size === 0;
  }

  /** Someone is connected, seated or not: the room must stay listed. */
  get inUse() {
    return this.clients.size > 0 || this.seats.size > 0;
  }

  /** Called by the host about once a minute, also while nobody plays. */
  upkeep() {
    for (const c of [...this.clients]) {
      if (this.seats.has(c.token) || this.now() - (c.since ?? 0) < LOOKING) continue;
      c.send({ t: "expired", why: "idle" });
      this.clients.delete(c);
    }
    if (this.inUse) this.onChange();
  }

  save(): string {
    const seats = [...this.seats.values()].map(({ token, playerId, name }) => ({ token, playerId, name }));
    const data: Saved = { v: SAVE_VERSION, at: this.now(), restartAt: this.restartAt, sim: this.sim.save(), seats };
    return JSON.stringify(data);
  }

  /** Bots take over until the players are back, who get the usual time for it. */
  load(raw: string): boolean {
    const d = JSON.parse(raw) as Saved;
    if (d.v !== SAVE_VERSION || !d.seats.length || this.now() - d.at > SAVE_MAX_AGE) return false;
    this.sim = Sim.load(d.sim);
    this.size = this.sim.size;
    this.fill = this.sim.bots;
    this.restartAt = d.restartAt;
    for (const s of d.seats) {
      this.seats.set(s.token, { ...s, client: null, until: this.now() + SEAT_GRACE, activeAt: this.now(), last: "" });
      this.toBot(s.playerId, s.name);
    }
    for (const p of this.sim.players) if (!p.bot) this.toBot(p.id);
    return true;
  }

  /** Forgets a match that could not be restored. */
  discard() {
    this.seats.clear();
    this.sim = new Sim(this.now(), this.size, this.fill);
    this.bots = new Bots();
  }

  get humans() {
    return this.seats.size;
  }

  free(): Record<Faction, number> {
    const free = { harkonnen: 0, fremen: 0, worm: 0 };
    const taken = new Set([...this.seats.values()].map((s) => s.playerId));
    for (const p of this.sim.players) if (!taken.has(p.id)) free[p.faction]++;
    return free;
  }

  private changed() {
    const msg = this.lobby();
    for (const c of this.clients) c.send(msg);
    // Carries the names, which snapshots leave out.
    if (this.seats.size) this.broadcast({ t: "board", rows: this.sim.board() });
    this.onChange();
  }

  private lobby(): ServerMsg {
    return { t: "lobby", free: this.free(), humans: this.humans, size: this.size, bots: this.fill };
  }

  /** With a name the seat is still reserved; without one the place is free. */
  private toBot(id: number, name?: string) {
    const p = this.sim.player(id);
    if (!p) return;
    p.bot = true;
    p.name = name ?? CLASSES[p.cls].name;
    this.sim.inputs.delete(id);
    this.queues.delete(id);
    if (!this.fill && !name && p.faction !== "worm") vacate(this.sim, p);
  }

  private drop(seat: Seat) {
    this.seats.delete(seat.token);
    if (this.seats.size === 0) this.onSave(null);
    this.toBot(seat.playerId);
    if (seat.client) { seat.client.playerId = 0; seat.client.token = ""; }
  }

  private seated() {
    return [...this.seats.values()].filter((s) => s.client);
  }

  private broadcast(msg: ServerMsg) {
    for (const s of this.seated()) s.client!.send(msg);
  }

  handle(c: Client, raw: string) {
    const now = this.now();
    c.budget = Math.min(RATE, (c.budget ?? RATE) + ((now - (c.budgetAt ?? now)) / 1000) * RATE);
    c.budgetAt = now;
    if (c.budget < 1) return;
    c.budget--;

    const msg = parse(raw);
    if (!msg) return;
    if (msg.t === "join") return this.join(c, msg.name, msg.faction, msg.cls);
    if (msg.t === "resume") return this.resume(c, msg.token);
    const seat = this.seats.get(c.token);
    if (!seat || seat.client !== c) return;
    if (msg.t === "leave") {
      this.drop(seat);
      this.changed();
    } else if (msg.t === "call") {
      this.call(seat, msg.kind, msg.x, msg.y);
    } else if (msg.t === "class") {
      const p = this.sim.player(c.playerId);
      if (p && CLASSES[msg.cls].faction === p.faction) p.nextCls = msg.cls;
    } else {
      const { seq: _, seen: __, aim, pitch: ___, reach: ____, ...held } = msg.i;
      // A soldier's aim also changes by itself, as soon as somebody else moves the body: only keys and buttons tell that
      // somebody is there. The worm is steered with the mouse alone.
      const now = JSON.stringify(this.sim.player(c.playerId)?.faction === "worm" ? [held, aim] : held);
      if (now !== seat.last) { seat.last = now; seat.activeAt = this.now(); }
      const q = this.queues.get(c.playerId) ?? [];
      q.push(msg.i);
      // A burst after a hiccup must not turn into permanent delay.
      if (q.length > QUEUE_MAX) q.splice(0, q.length - 2);
      this.queues.set(c.playerId, q);
    }
  }

  /** Reaches the people on the same side and nobody else. */
  private call(seat: Seat, kind: CallKind, x: number, y: number) {
    const p = this.sim.player(seat.playerId), now = this.now();
    seat.calls = (seat.calls ?? []).filter((t) => now - t < CALL_WINDOW);
    if (!p?.alive || p.faction === "worm" || seat.calls.length >= CALL_MAX) return;
    seat.calls.push(now);
    if (kind === "help" || kind === "coming") { x = p.x; y = p.y; }
    for (const s of this.seated()) {
      if (this.sim.player(s.playerId)?.faction === p.faction) s.client!.send({ t: "call", kind, x: Math.round(x), y: Math.round(y), id: p.id, name: p.name });
    }
  }

  private join(c: Client, name: string, faction: Faction, cls: ClassId) {
    if (this.lastRound && this.seats.size === 0) return c.send({ t: "expired", why: "spent" });
    // An empty room idles, so the first human always starts a fresh match.
    if (this.seats.size === 0) this.reset();
    const old = this.seats.get(c.token);
    const current = old && this.sim.player(old.playerId);
    if (old && current?.faction === faction) {
      current.nextCls = cls;
      return this.welcome(old, cls);
    }
    const taken = new Set([...this.seats.values()].filter((s) => s !== old).map((s) => s.playerId));
    const open = this.sim.players.filter((p) => p.faction === faction && !taken.has(p.id));
    const slot = open.find((p) => p.cls === cls && p.alive) ?? open.find((p) => p.alive) ?? open[0];
    if (!slot) return c.send({ t: "error", msg: "This faction is full." });
    if (old) this.drop(old);
    const seat: Seat = { token: crypto.randomUUID(), playerId: slot.id, name, client: c, until: 0, activeAt: this.now(), last: "" };
    this.seats.set(seat.token, seat);
    this.connect(seat, c);
    this.enter(slot, name, cls);
    this.welcome(seat, slot.nextCls);
  }

  private resume(c: Client, token: string) {
    const seat = this.seats.get(token);
    const p = seat && this.sim.player(seat.playerId);
    if (!seat || !p) return c.send({ t: "expired" });
    if (seat.client && seat.client !== c) {
      seat.client.send({ t: "expired", why: "replaced" });
      seat.client.playerId = 0;
      seat.client.token = "";
    }
    this.connect(seat, c);
    p.bot = false;
    p.name = seat.name;
    this.sim.inputs.set(p.id, emptyInput());
    this.welcome(seat, p.cls);
  }

  private connect(seat: Seat, c: Client) {
    seat.client = c;
    seat.until = 0;
    seat.activeAt = this.now();
    c.playerId = seat.playerId;
    c.token = seat.token;
    c.name = seat.name;
    this.queues.set(seat.playerId, []);
  }

  private welcome(seat: Seat, cls: ClassId) {
    const p = this.sim.player(seat.playerId)!;
    seat.client!.send({ t: "joined", id: p.id, faction: p.faction, cls, token: seat.token, name: seat.name });
    if (this.sim.end) this.sendEnd(seat.client!);
    this.savedAt = 0;
    this.changed();
  }

  /** Puts a human into a slot with a fresh body. */
  private enter(p: Player, name: string, cls: ClassId) {
    p.bot = false;
    p.name = name;
    p.nextCls = CLASSES[cls].faction === p.faction ? cls : ROSTER[p.faction][0];
    this.sim.inputs.set(p.id, emptyInput());
    if (p.out) {
      p.out = false;
      if (this.sim.time >= p.respawnAt) this.sim.spawn(p);
      return;
    }
    // A dead body waits for its respawn like everyone else, or leaving would beat the timer.
    if (p.faction === "worm" || !p.alive) return;
    if (p.riding) this.sim.worm.riders = this.sim.worm.riders.filter((id) => id !== p.id);
    const craft = this.sim.units.find((u) => u.pilot === p.id);
    if (craft) craft.pilot = 0;
    this.sim.spawn(p);
  }

  private reset() {
    const old = this.sim;
    this.sim = new Sim(this.now(), this.size, this.fill);
    this.bots = new Bots();
    this.restartAt = 0;
    this.queues.clear();
    for (const s of this.seats.values()) {
      const p = this.sim.player(s.playerId)!;
      this.enter(p, s.name, old.player(s.playerId)?.nextCls ?? p.cls);
      if (!s.client) this.toBot(p.id, s.name);
    }
    this.broadcast({ t: "start" });
  }

  private sendEnd(c: Client) {
    const restartIn = Math.max(0, Math.ceil((this.restartAt - this.now()) / 1000));
    c.send({ t: "end", end: this.sim.end!, restartIn, last: this.lastRound || undefined });
  }

  private close() {
    for (const s of [...this.seats.values()]) {
      s.client?.send({ t: "expired", why: "spent" });
      this.drop(s);
    }
    this.changed();
  }

  /** One authoritative tick; the host calls this at TICK_HZ. */
  tick() {
    const now = this.now();
    for (const s of [...this.seats.values()]) {
      if (s.client ? now - s.activeAt < AFK : now <= s.until) continue;
      s.client?.send({ t: "expired", why: "idle" });
      this.drop(s);
      this.changed();
    }
    if (this.seats.size === 0) return;
    if (now - this.savedAt >= SAVE_EVERY) { this.savedAt = now; this.onSave(this.save()); }
    if (this.sim.end) {
      if (now >= this.restartAt) { if (this.lastRound) this.close(); else this.reset(); }
      return;
    }
    // Exactly one input per tick, in order, so client prediction can replay the same steps.
    for (const [id, q] of this.queues) {
      const next = q.shift();
      if (next) this.sim.inputs.set(id, next);
    }
    this.bots.step(this.sim);
    stepSim(this.sim, DT);
    for (const s of this.seated()) s.client!.send(snapshotFor(this.sim, this.sim.player(s.playerId)!));
    for (const msg of this.sim.feed) this.broadcast({ t: "feed", msg });
    if (this.sim.tick % 40 === 0) this.broadcast({ t: "board", rows: this.sim.board() });
    if (this.sim.end) {
      this.restartAt = now + MATCH.restartDelay * 1000;
      for (const s of this.seated()) this.sendEnd(s.client!);
      this.onRecord(this.record());
    }
  }

  /** One tick that cannot take the server down; a match that keeps failing starts over. */
  safeTick() {
    try { this.tick(); this.failures = 0; } catch (e) {
      if (this.failures++ === 0) this.onError(e);
      if (this.failures < MAX_FAILURES) return;
      this.failures = 0;
      this.reset();
    }
  }

  private record(): MatchRecord {
    const { sim } = this;
    const humans = { harkonnen: 0, fremen: 0, worm: 0 };
    const classes: MatchRecord["classes"] = {};
    for (const p of sim.players) {
      if (!p.bot) humans[p.faction]++;
      if (p.faction === "worm" || p.out) continue;
      const c = (classes[p.cls] ??= { kills: 0, deaths: 0 });
      c.kills += p.stats.kills;
      c.deaths += p.stats.deaths;
    }
    return {
      at: new Date(this.now()).toISOString(), winner: sim.end!.winner, reason: sim.end!.reason,
      minutes: Math.round(sim.time / 6) / 10, size: sim.size, humans, quota: Math.round(sim.quota),
      outpostsLeft: sim.units.filter((u) => u.kind === "outpost").length,
      soldiersEaten: sim.worm.soldiers, harvestersEaten: sim.worm.harvesters, ornithoptersEaten: sim.worm.ornithopters,
      classes,
    };
  }
}

/** Calls room.tick() at a steady rate while someone is seated and catches up after short stalls. */
export function drive(room: Room, now: () => number = Date.now) {
  let timer: ReturnType<typeof setInterval> | null = null;
  let last = 0;
  const step = DT * 1000;
  const beat = () => {
    if (now() - last > 6 * step) last = now() - step;
    while (now() - last >= step) {
      last += step;
      room.safeTick();
    }
    if (room.idle && timer) { clearInterval(timer); timer = null; }
  };
  return () => {
    if (timer || room.idle) return;
    last = now();
    timer = setInterval(beat, step / 2);
  };
}

const num = (v: unknown, lo: number, hi: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0;

/** Everything from the network is untrusted: rebuild it field by field. */
export function parse(raw: string): ClientMsg | null {
  if (raw.length > 2000) return null;
  let m: any;
  try { m = JSON.parse(raw); } catch { return null; }
  if (!m || typeof m !== "object") return null;
  const cls = typeof m.cls === "string" && Object.hasOwn(CLASSES, m.cls) ? (m.cls as ClassId) : null;
  if (m.t === "join") {
    if (typeof m.faction !== "string" || !Object.hasOwn(ROSTER, m.faction)) return null;
    const faction = m.faction as Faction;
    const name = (typeof m.name === "string" ? m.name : "").replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "").trim().slice(0, 18) || "Stranger";
    return { t: "join", name, faction, cls: cls && CLASSES[cls].faction === faction ? cls : ROSTER[faction][0] };
  }
  if (m.t === "resume") return typeof m.token === "string" ? { t: "resume", token: m.token } : null;
  if (m.t === "leave") return { t: "leave" };
  if (m.t === "call") {
    return typeof m.kind === "string" && Object.hasOwn(CALLS, m.kind) ? { t: "call", kind: m.kind as CallKind, x: num(m.x, 0, W), y: num(m.y, 0, H) } : null;
  }
  if (m.t === "class") return cls && { t: "class", cls };
  if (m.t === "input" && m.i && typeof m.i === "object") {
    const i = m.i;
    const input: Input = {
      mx: num(i.mx, -1, 1), my: num(i.my, -1, 1),
      aim: num(i.aim, -Math.PI * 2, Math.PI * 2), pitch: num(i.pitch, -1.4, 1.4), reach: num(i.reach, 0, 2000),
      fire: i.fire === true, alt: i.alt === true, jump: i.jump === true, shift: i.shift === true,
      shield: i.shield === true, ability: i.ability === true, interact: i.interact === true,
      gadget: i.gadget === true,
      seq: num(i.seq, 0, 1e9), seen: num(i.seen, 0, 1e9),
    };
    return { t: "input", i: input };
  }
  return null;
}
