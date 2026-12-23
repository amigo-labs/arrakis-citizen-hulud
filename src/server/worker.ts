import { DurableObject } from "cloudflare:workers";
import type { Faction } from "../shared/config.ts";
import type { MatchRecord, Stats } from "../shared/protocol.ts";
import { BUSY, CODE, Directory, factionOf, json, type RoomInfo } from "./directory.ts";
import { Room, drive, type Client } from "./room.ts";

interface Env {
  ROOMS: DurableObjectNamespace<RoomObject>;
  LOBBY: DurableObjectNamespace<LobbyObject>;
}

const lobby = (env: Env) => env.LOBBY.get(env.LOBBY.idFromName("lobby"));

/** Entry point: static files are served by Cloudflare itself, only /api and /ws reach this code. */
export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(req.url);
    if (pathname === "/api/stats") return json(await lobby(env).stats());
    if (pathname === "/api/quick" || pathname === "/api/rooms") {
      if (req.method !== "POST") return json({ error: "Use POST." }, 405);
      const code = pathname === "/api/quick" ? await lobby(env).quick(factionOf(req.url)) : await lobby(env).create();
      return code ? json({ code }) : json(BUSY, 503);
    }
    const m = /^\/(?:api\/rooms|ws)\/([A-Z]+)$/.exec(pathname);
    if (!m || !CODE.test(m[1]) || !(await lobby(env).has(m[1]))) return json({ error: "No such room." }, 404);
    if (pathname.startsWith("/api/")) return json({ code: m[1] });
    if (req.headers.get("upgrade") !== "websocket") return json({ error: "Expected a WebSocket." }, 426);
    return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(req);
  },
} satisfies ExportedHandler<Env>;

/** One match. Lives in memory while people are connected; a deploy ends running matches. */
export class RoomObject extends DurableObject<Env> {
  private room = new Room();
  private wake = drive(this.room);
  private code = "";
  private upkeep: ReturnType<typeof setInterval> | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.room.onChange = () => ctx.waitUntil(lobby(env).report(this.code, this.room.free(), this.room.humans));
    this.room.onRecord = (m) => ctx.waitUntil(lobby(env).record(m));
  }

  async fetch(req: Request): Promise<Response> {
    this.code = new URL(req.url).pathname.split("/").pop()!;
    const { 0: outside, 1: ws } = new WebSocketPair();
    ws.accept();
    const client: Client = {
      playerId: 0, name: "", token: "",
      send: (msg) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg)); },
    };
    ws.addEventListener("message", (e) => {
      if (typeof e.data !== "string") return;
      this.room.handle(client, e.data);
      this.wake();
    });
    const gone = () => this.room.remove(client);
    ws.addEventListener("close", () => { gone(); try { ws.close(); } catch { /* already closed */ } });
    ws.addEventListener("error", gone);
    this.room.add(client);
    // Runs only while someone is connected, so an empty room can be evicted.
    this.upkeep ??= setInterval(() => {
      this.room.upkeep();
      if (this.room.inUse) return;
      clearInterval(this.upkeep!);
      this.upkeep = null;
    }, 60_000);
    return new Response(null, { status: 101, webSocket: outside });
  }
}

/** Single directory of rooms plus lifetime statistics, both persisted. */
export class LobbyObject extends DurableObject<Env> {
  private dir = new Directory();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.dir.stats = (await ctx.storage.get<Stats>("stats")) ?? this.dir.stats;
      for (const r of (await ctx.storage.get<RoomInfo[]>("rooms")) ?? []) this.dir.rooms.set(r.code, r);
    });
  }
  private saveRooms() {
    return this.ctx.storage.put("rooms", [...this.dir.rooms.values()]);
  }
  stats() { return this.dir.stats; }
  has(code: string) { return this.dir.has(code); }
  async create() { const code = this.dir.create(false); await this.saveRooms(); return code; }
  async quick(faction: Faction) { const code = this.dir.quick(faction); await this.saveRooms(); return code; }
  async report(code: string, free: Record<Faction, number>, humans: number) {
    this.dir.report(code, free, humans);
    await this.saveRooms();
  }
  async record(m: MatchRecord) {
    this.dir.record(m);
    await this.ctx.storage.put("stats", this.dir.stats);
  }
}
