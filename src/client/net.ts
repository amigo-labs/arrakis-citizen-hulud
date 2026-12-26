import type { ClassId, Faction } from "../shared/config.ts";
import { DT } from "../shared/config.ts";
import { angleDiff } from "../shared/map.ts";
import { moveBody, type Body } from "../shared/move.ts";
import type { ClientMsg, Input, ServerMsg, Snapshot } from "../shared/protocol.ts";

const STEP = DT * 1000;
/** Others are shown this many ticks in the past, which hides network jitter. */
const DELAY = 2;
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** Runs our own movement ahead of the server and folds its answers back in. */
export class Prediction {
  private body: Body | null = null;
  private before = { x: 0, y: 0, z: 0 };
  /** Remaining visual correction; fades out quickly instead of snapping. */
  private error = { x: 0, y: 0, z: 0 };
  private pending: Input[] = [];
  private steppedAt = 0;

  clear() { this.body = null; this.pending = []; }

  private active(s: Snapshot) {
    return s.you.faction !== "worm" && s.you.alive && !s.you.riding && !s.you.mount;
  }

  reconcile(s: Snapshot) {
    if (!this.active(s)) return this.clear();
    const { you } = s, shown = this.body && { x: this.body.x, y: this.body.y, z: this.body.z };
    this.pending = this.pending.filter((i) => i.seq > you.ack).slice(-20);
    const body: Body = {
      faction: you.faction, x: you.x, y: you.y, z: you.z, vx: you.vx, vy: you.vy, vz: you.vz,
      fuel: you.fuel, heat: you.heat, air: you.air, ski: false, dash: you.dash, rooted: you.rooted,
    };
    for (const i of this.pending) { this.before = { x: body.x, y: body.y, z: body.z }; moveBody(body, i, DT); }
    if (!this.pending.length) this.before = { x: body.x, y: body.y, z: body.z };
    this.body = body;
    if (!shown) { this.error = { x: 0, y: 0, z: 0 }; return; }
    const e = { x: this.error.x + shown.x - body.x, y: this.error.y + shown.y - body.y, z: this.error.z + shown.z - body.z };
    // Respawns and long stalls jump; everything else glides.
    this.error = Math.hypot(e.x, e.y, e.z) > 60 ? { x: 0, y: 0, z: 0 } : e;
  }

  step(input: Input, now: number) {
    this.steppedAt = now;
    if (!this.body) return;
    this.pending.push({ ...input });
    this.before = { x: this.body.x, y: this.body.y, z: this.body.z };
    moveBody(this.body, input, DT);
  }

  apply(s: Snapshot, now: number, dt: number) {
    if (!this.body || !this.active(s)) return;
    const fade = Math.exp(-12 * dt);
    this.error.x *= fade; this.error.y *= fade; this.error.z *= fade;
    const k = Math.max(0, Math.min(1, (now - this.steppedAt) / STEP)), b = this.body;
    s.you.x = lerp(this.before.x, b.x, k) + this.error.x;
    s.you.y = lerp(this.before.y, b.y, k) + this.error.y;
    s.you.z = lerp(this.before.z, b.z, k) + this.error.z;
    s.you.air = b.air;
    s.you.fuel = b.fuel; s.you.heat = b.heat; s.you.vx = b.vx; s.you.vy = b.vy;
    s.players = s.players.map((p) => (p.id === s.you.id ? { ...p, x: s.you.x, y: s.you.y, z: s.you.z, air: b.air, ski: b.ski } : p));
  }
}

/** Buffers snapshots and blends between the two around the display time. */
export class Timeline {
  private buffer: Snapshot[] = [];
  private offset = NaN;
  latest: Snapshot | null = null;
  /** The server tick currently on screen, for lag compensation. */
  seen = 0;

  clear() { this.buffer = []; this.latest = null; this.offset = NaN; }

  push(s: Snapshot, now: number) {
    if (this.latest && s.tick < this.latest.tick) this.clear();
    this.latest = s;
    this.buffer.push(s);
    if (this.buffer.length > 20) this.buffer.shift();
    const o = now - s.tick * STEP;
    // Follow the fastest arrivals closely and drift only slowly towards late ones.
    this.offset = Number.isNaN(this.offset) || Math.abs(o - this.offset) > 1000 ? o : o < this.offset ? lerp(this.offset, o, 0.3) : lerp(this.offset, o, 0.02);
  }

  at(now: number): Snapshot | null {
    const { buffer: b, latest } = this;
    if (!latest) return null;
    const tick = Math.max(b[0].tick, Math.min(latest.tick, (now - this.offset) / STEP - DELAY));
    this.seen = Math.round(tick);
    let i = b.length - 1;
    while (i > 0 && b[i].tick > tick) i--;
    const from = b[i], to = b[Math.min(i + 1, b.length - 1)];
    const k = to === from ? 0 : (tick - from.tick) / (to.tick - from.tick);
    // Status comes from the newest snapshot, positions from the display time.
    const s: Snapshot = {
      ...latest, you: { ...latest.you },
      players: blend(from.players, to.players, k, (a, o) => ({ aim: a.aim + angleDiff(a.aim, o.aim) * k, pitch: lerp(a.pitch, o.pitch, k) })),
      units: blend(from.units, to.units, k, (a, o) => ({ angle: a.angle + angleDiff(a.angle, o.angle) * k })),
      shots: from.shots.map((q) => ({ ...q, x: q.x + q.vx * k * DT, y: q.y + q.vy * k * DT })),
      worm: to.worm,
    };
    if (from.worm && to.worm) {
      const p = from.worm, q = to.worm;
      s.worm = {
        ...q, x: lerp(p.x, q.x, k), y: lerp(p.y, q.y, k), angle: p.angle + angleDiff(p.angle, q.angle) * k,
        t: p.state === q.state ? lerp(p.t, q.t, k) : q.t,
        body: p.body.length === q.body.length ? q.body.map((v, j) => lerp(p.body[j], v, k)) : q.body,
      };
    }
    if (Math.hypot(from.you.x - to.you.x, from.you.y - to.you.y) < 120) {
      s.you.x = lerp(from.you.x, to.you.x, k); s.you.y = lerp(from.you.y, to.you.y, k); s.you.z = lerp(from.you.z, to.you.z, k);
    }
    if (s.you.mount) {
      const craft = s.units.find((u) => u.id === s.you.mount);
      if (craft) { s.you.x = craft.x; s.you.y = craft.y; s.you.z = craft.z - 8; }
    }
    return s;
  }
}

function blend<T extends { id: number; x: number; y: number; z: number }>(from: T[], to: T[], k: number, extra: (a: T, b: T) => Partial<T>): T[] {
  const old = new Map(from.map((o) => [o.id, o]));
  return to.map((o) => {
    const p = old.get(o.id);
    // Large jumps are respawns, not movement.
    if (!p || Math.hypot(p.x - o.x, p.y - o.y) > 120) return o;
    return { ...o, x: lerp(p.x, o.x, k), y: lerp(p.y, o.y, k), z: lerp(p.z, o.z, k), ...extra(p, o) };
  });
}

type Status = "off" | "connecting" | "open" | "lost";
export interface Ticket { code: string; token: string }
export interface Wish { name: string; faction: Faction; cls: ClassId }

const TICKET = "arrakis-seat";

/** Connection to one room, including getting back into it after a drop. */
export class Connection {
  private ws: WebSocket | null = null;
  private retry = 0;
  code = "";
  token = "";
  wish: Wish | null = null;
  status: Status = "off";

  constructor(private onMessage: (m: ServerMsg) => void, private onStatus: (s: Status) => void) {}

  static savedTicket(): Ticket | null {
    try { return JSON.parse(sessionStorage.getItem(TICKET) ?? "null"); } catch { return null; }
  }

  private save() {
    try {
      if (this.token) sessionStorage.setItem(TICKET, JSON.stringify({ code: this.code, token: this.token }));
      else sessionStorage.removeItem(TICKET);
    } catch { /* private mode */ }
  }

  send(m: ClientMsg) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)); }

  open(code: string, token = "") {
    this.close();
    this.code = code; this.token = token;
    this.dial();
  }

  join(wish: Wish) { this.wish = wish; this.send({ t: "join", ...wish }); }

  close() {
    clearTimeout(this.retry);
    const old = this.ws;
    this.ws = null;
    old?.close();
    this.code = this.token = ""; this.wish = null;
    this.set("off");
  }

  leave() {
    this.send({ t: "leave" });
    this.close();
    this.save();
  }

  private set(s: Status) { this.status = s; this.onStatus(s); }

  private dial() {
    if (this.status !== "lost") this.set("connecting");
    const ws = (this.ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/${this.code}`));
    ws.onopen = () => {
      if (ws !== this.ws) return;
      this.set("open");
      if (this.token) this.send({ t: "resume", token: this.token });
      else if (this.wish) this.send({ t: "join", ...this.wish });
    };
    ws.onmessage = (e) => {
      if (ws !== this.ws) return;
      const m = JSON.parse(e.data) as ServerMsg;
      if (m.t === "joined") { this.token = m.token; this.save(); }
      if (m.t === "expired") {
        this.token = ""; this.save();
        // The room restarted under us: take a fresh seat in the same team.
        if (!m.why && this.wish) return this.send({ t: "join", ...this.wish });
      }
      this.onMessage(m);
    };
    ws.onclose = () => {
      if (ws !== this.ws) return;
      this.set("lost");
      this.retry = window.setTimeout(() => this.redial(), 1500);
    };
  }

  private async redial() {
    const { code } = this;
    const res = await fetch(`/api/rooms/${code}`).catch(() => null);
    if (code !== this.code || !code) return;
    if (res?.status === 404) {
      this.token = ""; this.save();
      this.close();
      this.onMessage({ t: "error", msg: ["Room {0} does not exist (any more).", code] });
    } else if (res?.ok) this.dial();
    else this.retry = window.setTimeout(() => this.redial(), 2500);
  }
}
