import { DurableObject } from "cloudflare:workers";
import type { Faction } from "../shared/config.ts";
import type { MatchRecord, QuickAnswer, Report, Stats } from "../shared/protocol.ts";
import { pack } from "../shared/wire.ts";
import { Allowance, type Usage } from "./allowance.ts";
import { api, json, sender, type Backend } from "./api.ts";
import { CODE, Directory, type RoomInfo } from "./directory.ts";
import { openIssue } from "./issues.ts";
import { Reports, type ReportData } from "./reports.ts";
import { Room, SAVE_MAX_AGE, drive, storedUntil, type Client } from "./room.ts";

interface Env {
  ROOMS: DurableObjectNamespace<RoomObject>;
  LOBBY: DurableObjectNamespace<LobbyObject>;
  /** Secret, set in the dashboard: opens /api/reports. */
  ADMIN_KEY?: string;
  /** Secret, set in the dashboard: who runs this server, shown as imprint and in the privacy notice. */
  IMPRINT?: string;
  /** Secret, set in the dashboard: opens an issue for every new kind of problem, in ISSUES_REPO. */
  GITHUB_TOKEN?: string;
  ISSUES_REPO?: string;
}

const lobby = (env: Env) => env.LOBBY.get(env.LOBBY.idFromName("lobby"));

const backend = (env: Env): Backend => {
  const l = lobby(env);
  return {
    stats: async () => l.stats(),
    has: async (code) => l.has(code),
    create: async (by, size, bots) => l.create(by, size, bots),
    quick: async (faction, by, fresh) => l.quick(faction, by, fresh),
    report: async (r, by) => l.addReport(r, by),
    reports: async () => l.reports(),
  };
};

/** Entry point: static files are served by Cloudflare itself, only /api and /ws reach this code. */
export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(req.url);
    if (pathname.startsWith("/api/")) return api(req, backend(env), sender(req.headers.get("cf-connecting-ip") ?? ""), env.ADMIN_KEY, { imprint: env.IMPRINT, host: "cloudflare", issues: !!env.GITHUB_TOKEN });
    const m = /^\/ws\/([A-Z]+)$/.exec(pathname);
    if (!m || !CODE.test(m[1])) return json({ error: "No such room." }, 404);
    const { size, bots, spent } = await lobby(env).enter(m[1]);
    if (!size) return json({ error: "No such room." }, 404);
    if (req.headers.get("upgrade") !== "websocket") return json({ error: "Expected a WebSocket." }, 426);
    return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(new Request(`https://room/${m[1]}?size=${size}${bots ? "" : "&nobots"}${spent ? "&last" : ""}`, req));
  },
} satisfies ExportedHandler<Env>;

/** One match. Lives in memory and is stored every few seconds, so it survives a deploy. */
export class RoomObject extends DurableObject<Env> {
  private room = new Room();
  private wake = drive(this.room);
  private code = "";
  /** Since the last report to the lobby, which watches the daily allowance. */
  private messages = 0;
  private countedAt = 0;
  private upkeep: ReturnType<typeof setInterval> | null = null;
  /** An alarm is set that will look after the stored match. */
  private watched = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.room.onChange = () => ctx.waitUntil(lobby(env).report(this.code, this.room.free(), this.room.humans, this.room.filled));
    this.room.onRecord = (m) => ctx.waitUntil(lobby(env).record(m));
    this.room.onSave = (data) => {
      if (!data) return void ctx.storage.kv.delete("match");
      ctx.storage.kv.put("match", data);
      this.watch(Date.now() + SAVE_MAX_AGE);
    };
    this.room.onError = (e) => {
      console.error("Tick failed:", e);
      ctx.waitUntil(lobby(env).addReport({ kind: "error", message: `Server: ${e}`.slice(0, 300), detail: String((e as Error)?.stack ?? "").slice(0, 2000) }, ""));
    };
    try {
      const saved = ctx.storage.kv.get<string>("match");
      if (saved && !this.room.load(saved)) ctx.storage.kv.delete("match");
    } catch (e) {
      console.error("Could not restore the match:", e);
      ctx.storage.kv.delete("match");
      this.room.discard();
    }
  }

  /** One alarm at a time: setting it is a write, and a match is saved every few seconds. */
  private watch(at: number) {
    if (this.watched) return;
    this.watched = true;
    this.ctx.waitUntil(this.ctx.storage.setAlarm(at).catch((e) => {
      this.watched = false;
      console.error("Could not set the alarm:", e);
    }));
  }

  /**
   * Deletes a match with the names of its players that nobody came back to after the server was replaced. Without the
   * alarm it would stay for good, because this object only runs again when somebody opens the same room.
   */
  async alarm() {
    this.watched = false;
    const saved = this.ctx.storage.kv.get<string>("match");
    if (!saved) return;
    const until = storedUntil(saved);
    // A running match has just been saved again.
    if (until > Date.now()) return this.watch(until);
    this.ctx.storage.kv.delete("match");
    this.room.discard();
  }

  async fetch(req: Request): Promise<Response> {
    const { pathname, searchParams } = new URL(req.url);
    this.code = pathname.slice(1);
    this.room.resize(Number(searchParams.get("size")), !searchParams.has("nobots"));
    this.room.lastRound = searchParams.has("last");
    const { 0: outside, 1: ws } = new WebSocketPair();
    ws.accept();
    const client: Client = {
      playerId: 0, name: "", token: "",
      send: (msg) => { if (ws.readyState === WebSocket.OPEN) ws.send(pack(msg)); },
    };
    ws.addEventListener("message", (e) => {
      this.messages++;
      if (typeof e.data !== "string") return;
      this.room.handle(client, e.data);
      this.wake();
    });
    const gone = () => this.room.remove(client);
    ws.addEventListener("close", () => { gone(); try { ws.close(); } catch { /* already closed */ } });
    ws.addEventListener("error", gone);
    this.room.add(client);
    this.wake();
    // Runs only while someone is connected, so an empty room can be evicted.
    if (!this.upkeep) this.countedAt = Date.now();
    this.upkeep ??= setInterval(() => {
      this.room.upkeep();
      this.ctx.waitUntil(this.count());
      if (this.room.inUse) return;
      clearInterval(this.upkeep!);
      this.upkeep = null;
    }, 60_000);
    return new Response(null, { status: 101, webSocket: outside });
  }

  private async count() {
    const { messages, countedAt } = this;
    this.messages = 0;
    this.countedAt = Date.now();
    this.room.lastRound = await lobby(this.env).use(messages, (this.countedAt - countedAt) / 1000);
  }
}

/** Single directory of rooms plus lifetime statistics, both persisted. */
export class LobbyObject extends DurableObject<Env> {
  private dir = new Directory();
  private inbox = new Reports();
  private allowance = new Allowance();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.dir.loadStats(await ctx.storage.get<Stats>("stats"));
      this.allowance.usage = (await ctx.storage.get<Usage>("usage")) ?? this.allowance.usage;
      this.inbox.data = (await ctx.storage.get<ReportData>("reports")) ?? this.inbox.data;
      if (this.inbox.prune()) await ctx.storage.put("reports", this.inbox.data);
      for (const r of (await ctx.storage.get<RoomInfo[]>("rooms")) ?? []) this.dir.rooms.set(r.code, r);
    });
  }
  private saveRooms() {
    return this.ctx.storage.put("rooms", [...this.dir.rooms.values()].map(({ by: _, ...r }) => r));
  }
  /** Every call from outside is one request to the Worker, and a call to this object. */
  private asked() { this.allowance.add(1); }
  /** Takes down what a room has used and tells whether this has to be its last round. */
  async use(messages: number, seconds: number) {
    this.allowance.add(1, messages, seconds);
    await this.ctx.storage.put("usage", this.allowance.usage);
    return this.allowance.spent;
  }
  stats(): Stats { this.asked(); return { ...this.dir.stats, left: this.allowance.left }; }
  has(code: string) { return this.dir.has(code); }
  enter(code: string) { this.asked(); return { size: this.dir.size(code), bots: this.dir.bots(code), spent: this.allowance.spent }; }
  async create(by: string, size: number, bots: boolean): Promise<QuickAnswer> {
    this.asked();
    if (this.allowance.spent) return { refused: "spent" };
    const a = this.dir.create(false, by, size, bots);
    await this.saveRooms();
    return a;
  }
  async quick(faction: Faction, by: string, fresh: boolean): Promise<QuickAnswer> {
    this.asked();
    if (this.allowance.spent) return { refused: "spent" };
    const a = this.dir.quick(faction, by, fresh);
    await this.saveRooms();
    return a;
  }
  reports() { return this.inbox.data; }
  async addReport(r: Report, by: string) {
    const ok = this.inbox.add(r, by);
    if (!ok) return false;
    const save = () => this.ctx.storage.put("reports", this.inbox.data);
    await save();
    this.ctx.waitUntil(openIssue(this.inbox, r, { token: this.env.GITHUB_TOKEN, repo: this.env.ISSUES_REPO }).then((changed) => { if (changed) return save(); }));
    return ok;
  }
  async report(code: string, free: Record<Faction, number>, humans: number, bots: boolean) {
    this.dir.report(code, free, humans, bots);
    await this.saveRooms();
  }
  async record(m: MatchRecord) {
    this.dir.record(m);
    await this.ctx.storage.put("stats", this.dir.stats);
  }
}
