import { CLASSES, DT, MATCH, ROSTER, type ClassId, type Faction } from "../shared/config.ts";
import { emptyInput, type ClientMsg, type Input, type ServerMsg } from "../shared/protocol.ts";
import { Sim, type Player } from "../sim/state.ts";
import { stepSim } from "../sim/step.ts";
import { Bots } from "./bots.ts";
import { snapshotFor } from "./view.ts";

export interface Client {
  send(msg: ServerMsg): void;
  playerId: number;
  name: string;
}

/** One 12-slot match. Bots hold every slot until a human takes it over, and get it back when they leave. */
export class Room {
  sim = new Sim(Date.now());
  private bots = new Bots();
  private clients = new Set<Client>();
  private restartAt = 0;

  constructor(private now: () => number = Date.now) {}

  add(c: Client) {
    this.clients.add(c);
    c.send(this.lobby());
  }

  remove(c: Client) {
    this.release(c);
    this.clients.delete(c);
    this.broadcastLobby();
  }

  private humans() {
    return [...this.clients].filter((c) => c.playerId > 0);
  }

  private release(c: Client) {
    const p = this.sim.player(c.playerId);
    if (p) {
      p.bot = true;
      p.name = CLASSES[p.cls].name;
      this.sim.inputs.delete(p.id);
    }
    c.playerId = 0;
  }

  private lobby(): ServerMsg {
    const free = { harkonnen: 0, fremen: 0, worm: 0 };
    for (const p of this.sim.players) if (p.bot) free[p.faction]++;
    return { t: "lobby", free, humans: this.humans().length };
  }

  private broadcastLobby() {
    const msg = this.lobby();
    for (const c of this.clients) c.send(msg);
  }

  private broadcast(msg: ServerMsg) {
    for (const c of this.humans()) c.send(msg);
  }

  handle(c: Client, raw: string) {
    const msg = parse(raw);
    if (!msg) return;
    if (msg.t === "join") {
      this.join(c, msg.name, msg.faction, msg.cls);
    } else if (msg.t === "class") {
      const p = this.sim.player(c.playerId);
      if (p && CLASSES[msg.cls].faction === p.faction) p.nextCls = msg.cls;
    } else if (c.playerId > 0) {
      this.sim.inputs.set(c.playerId, msg.i);
    }
  }

  private join(c: Client, name: string, faction: Faction, cls: ClassId) {
    // An empty server idles, so the first human always starts a fresh match.
    if (this.humans().length === 0) this.reset();
    const current = this.sim.player(c.playerId);
    if (current?.faction !== faction) {
      const slot = this.sim.players.find((p) => p.bot && p.faction === faction && p.cls === cls)
        ?? this.sim.players.find((p) => p.bot && p.faction === faction);
      if (!slot) return c.send({ t: "error", msg: "This faction is full." });
      this.release(c);
      c.playerId = slot.id;
    }
    c.name = name;
    this.seat(this.sim.player(c.playerId)!, name, cls);
    c.send({ t: "joined", id: c.playerId, faction, cls });
    this.broadcastLobby();
  }

  private seat(p: Player, name: string, cls: ClassId) {
    p.bot = false;
    p.name = name;
    p.nextCls = CLASSES[cls].faction === p.faction ? cls : ROSTER[p.faction][0];
    this.sim.inputs.set(p.id, emptyInput());
    if (p.faction !== "worm") {
      if (p.riding) this.sim.worm.riders = this.sim.worm.riders.filter((id) => id !== p.id);
      this.sim.spawn(p);
    }
  }

  private reset() {
    const old = this.sim;
    this.sim = new Sim(Math.floor(this.now()));
    this.bots = new Bots();
    this.restartAt = 0;
    for (const c of this.humans()) {
      const p = this.sim.player(c.playerId);
      const cls = old.player(c.playerId)?.nextCls;
      if (p && cls) this.seat(p, c.name, cls);
    }
    this.broadcast({ t: "start" });
  }

  /** One authoritative tick; called at TICK_HZ. */
  tick() {
    const humans = this.humans();
    if (humans.length === 0) return;
    if (this.sim.end) {
      if (this.now() >= this.restartAt) this.reset();
      return;
    }
    this.bots.step(this.sim);
    stepSim(this.sim, DT);
    for (const c of humans) c.send(snapshotFor(this.sim, this.sim.player(c.playerId)!));
    for (const msg of this.sim.feed) this.broadcast({ t: "feed", msg });
    if (this.sim.end) {
      this.restartAt = this.now() + MATCH.restartDelay * 1000;
      this.broadcast({ t: "end", end: this.sim.end, restartIn: MATCH.restartDelay });
    }
  }
}

const num = (v: unknown, lo: number, hi: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0;

/** Everything from the network is untrusted: rebuild it field by field. */
export function parse(raw: string): ClientMsg | null {
  let m: any;
  try { m = JSON.parse(raw); } catch { return null; }
  if (!m || typeof m !== "object") return null;
  const cls = typeof m.cls === "string" && Object.hasOwn(CLASSES, m.cls) ? (m.cls as ClassId) : null;
  if (m.t === "join") {
    if (typeof m.faction !== "string" || !Object.hasOwn(ROSTER, m.faction)) return null;
    const faction = m.faction as Faction;
    const name = String(m.name ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 18) || "Stranger";
    return { t: "join", name, faction, cls: cls && CLASSES[cls].faction === faction ? cls : ROSTER[faction][0] };
  }
  if (m.t === "class") return cls && { t: "class", cls };
  if (m.t === "input" && m.i && typeof m.i === "object") {
    const i = m.i;
    const input: Input = {
      mx: num(i.mx, -1, 1), my: num(i.my, -1, 1),
      aim: num(i.aim, -Math.PI * 2, Math.PI * 2), reach: num(i.reach, 0, 2000),
      fire: i.fire === true, alt: i.alt === true, jump: i.jump === true, shift: i.shift === true,
      shield: i.shield === true, ability: i.ability === true, interact: i.interact === true,
      gadget: i.gadget === true,
    };
    return { t: "input", i: input };
  }
  return null;
}
