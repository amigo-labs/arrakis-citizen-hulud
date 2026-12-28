import { appendFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import type { MatchRecord } from "../shared/protocol.ts";
import page from "../client/index.html";
import { pack } from "../shared/wire.ts";
import { api, sender, type Backend } from "./api.ts";
import { CODE, Directory, type RoomInfo } from "./directory.ts";
import { Reports } from "./reports.ts";
import { Room, drive, type Client } from "./room.ts";

const port = Number(process.env.PORT ?? 3000);
const dataDir = process.env.DATA_DIR ?? "data";
const log = join(dataDir, "matches.jsonl");
const reportFile = join(dataDir, "reports.json"), roomFile = join(dataDir, "rooms.json");

const directory = new Directory(Number(process.env.MAX_ROOMS ?? 20));
const reports = new Reports();
const rooms = new Map<string, { room: Room; wake: () => void }>();

for (const line of (await readFile(log, "utf8").catch(() => "")).split("\n")) {
  try { if (line) directory.record(JSON.parse(line) as MatchRecord); } catch { console.warn("Skipping a damaged line in", log); }
}

const readJson = async (file: string) => {
  try { return JSON.parse(await readFile(file, "utf8")); } catch { return null; }
};
reports.data = (await readJson(reportFile)) ?? reports.data;

let saving = Promise.resolve();
function saveReports() {
  saving = saving.then(() => mkdir(dataDir, { recursive: true })).then(() => writeFile(reportFile, JSON.stringify(reports.data)))
    .catch((e) => console.error("Could not save the reports:", e.message));
}

function roomFor(code: string, size?: number, bots?: boolean) {
  let r = rooms.get(code);
  if (!r) {
    const room = new Room(Date.now, size, bots);
    room.onChange = () => directory.report(code, room.free(), room.humans, room.filled);
    room.onRecord = (m) => {
      directory.record(m);
      mkdir(dataDir, { recursive: true }).then(() => appendFile(log, JSON.stringify(m) + "\n"))
        .catch((e) => console.error("Could not save the match:", e.message));
    };
    room.onError = (e) => {
      console.error("Tick failed:", e);
      reports.add({ kind: "error", message: `Server: ${e}`.slice(0, 300), detail: String((e as Error)?.stack ?? "").slice(0, 2000) }, "");
      saveReports();
    };
    r = { room, wake: drive(room) };
    rooms.set(code, r);
  }
  return r;
}

setInterval(() => {
  if (reports.prune()) saveReports();
  for (const [code, { room }] of rooms) {
    room.upkeep();
    if (!room.inUse && !directory.has(code)) rooms.delete(code);
  }
}, 30_000);

// Matches that were running when the server was stopped.
for (const { info, data } of ((await readJson(roomFile)) ?? []) as { info: RoomInfo; data: string }[]) {
  try {
    if (!roomFor(info.code).room.load(data)) { rooms.delete(info.code); continue; }
    directory.rooms.set(info.code, { ...info, seen: Date.now() });
    roomFor(info.code).wake();
  } catch (e) { rooms.delete(info.code); console.warn("Could not restore room", info.code, e); }
}
await rm(roomFile, { force: true });

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, async () => {
    const running = [...rooms].filter(([code, { room }]) => !room.idle && directory.rooms.has(code))
      .map(([code, { room }]) => ({ info: { ...directory.rooms.get(code)!, by: undefined }, data: room.save() }));
    try {
      await mkdir(dataDir, { recursive: true });
      if (running.length) await writeFile(roomFile, JSON.stringify(running));
      await saving;
    } catch (e) { console.error("Could not save the running matches:", (e as Error).message); }
    process.exit(0);
  });
}

const host: Backend = {
  stats: () => directory.stats,
  has: (code) => directory.has(code),
  create: (by, size, bots) => directory.create(false, by, size, bots),
  quick: (faction, by, fresh) => directory.quick(faction, by, fresh),
  report: (r, by) => { const ok = reports.add(r, by); if (ok) saveReports(); return ok; },
  reports: () => reports.data,
};

/** Private addresses are a LAN or an unconfigured proxy, where one address may stand for everyone. */
const LOCAL = /^(::ffff:)?(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|^::1$|^f[cd]|^fe80/;
function caller(req: Request, server: Bun.Server<unknown>): string {
  const behind = process.env.TRUST_PROXY === "1" && req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  const ip = behind || server.requestIP(req)?.address || "";
  return LOCAL.test(ip) ? "" : sender(ip);
}

/** The thread that makes the models is a file of its own, which the bundler does not find through the page. */
let smith: Promise<string> | undefined;
async function buildSmith() {
  const { outputs } = await Bun.build({ entrypoints: [join(import.meta.dir, "../client/view/smith.ts")], target: "browser", minify: process.env.NODE_ENV === "production" });
  return outputs[0].text();
}

const server = Bun.serve<{ code: string; client?: Client }>({
  port,
  hostname: "0.0.0.0",
  development: process.env.NODE_ENV !== "production",
  routes: {
    "/": page,
    "/smith.js": async () => new Response(await (smith ??= buildSmith()), { headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache" } }),
    "/health": () => new Response("ok"),
  },
  fetch(req, server) {
    if (new URL(req.url).pathname.startsWith("/api/")) return api(req, host, caller(req, server), process.env.ADMIN_KEY, { imprint: process.env.IMPRINT, host: "own" });
    const code = /^\/ws\/([A-Z]+)$/.exec(new URL(req.url).pathname)?.[1];
    if (code && CODE.test(code) && directory.has(code) && server.upgrade(req, { data: { code } })) return;
    return new Response("Not found", { status: 404 });
  },
  websocket: {
    maxPayloadLength: 4096,
    idleTimeout: 30,
    perMessageDeflate: true,
    open(ws) {
      const client: Client = {
        playerId: 0, name: "", token: "",
        // A client that cannot keep up skips snapshots instead of building an ever-growing queue.
        send: (msg) => {
          if (msg.t === "snap" && ws.getBufferedAmount() > 256 * 1024) return;
          ws.send(pack(msg));
        },
      };
      ws.data.client = client;
      roomFor(ws.data.code, directory.size(ws.data.code) || undefined, directory.bots(ws.data.code)).room.add(client);
    },
    message(ws, data) {
      const { room, wake } = roomFor(ws.data.code);
      if (typeof data === "string" && ws.data.client) room.handle(ws.data.client, data);
      wake();
    },
    close(ws) {
      if (ws.data.client) roomFor(ws.data.code).room.remove(ws.data.client);
    },
  },
});

console.log(`Arrakis: Citizen Hulud\n  local  http://localhost:${server.port}`);
for (const list of Object.values(networkInterfaces())) {
  for (const n of list ?? []) if (n.family === "IPv4" && !n.internal) console.log(`  LAN    http://${n.address}:${server.port}`);
}
