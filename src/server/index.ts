import { appendFile, mkdir, readFile } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import type { MatchRecord } from "../shared/protocol.ts";
import page from "../client/index.html";
import { BUSY, CODE, Directory, factionOf, json } from "./directory.ts";
import { Room, drive, type Client } from "./room.ts";

const port = Number(process.env.PORT ?? 3000);
const dataDir = process.env.DATA_DIR ?? "data";
const log = join(dataDir, "matches.jsonl");

const directory = new Directory(Number(process.env.MAX_ROOMS ?? 20));
const rooms = new Map<string, { room: Room; wake: () => void }>();

for (const line of (await readFile(log, "utf8").catch(() => "")).split("\n")) {
  try { if (line) directory.record(JSON.parse(line) as MatchRecord); } catch { console.warn("Skipping a damaged line in", log); }
}

function roomFor(code: string) {
  let r = rooms.get(code);
  if (!r) {
    const room = new Room();
    room.onChange = () => directory.report(code, room.free(), room.humans);
    room.onRecord = (m) => {
      directory.record(m);
      mkdir(dataDir, { recursive: true }).then(() => appendFile(log, JSON.stringify(m) + "\n"))
        .catch((e) => console.error("Could not save the match:", e.message));
    };
    r = { room, wake: drive(room) };
    rooms.set(code, r);
  }
  return r;
}

setInterval(() => {
  for (const [code, { room }] of rooms) {
    if (!room.idle) room.onChange();
    else if (!directory.has(code)) rooms.delete(code);
  }
}, 30_000);

const server = Bun.serve<{ code: string; client?: Client }>({
  port,
  hostname: "0.0.0.0",
  development: process.env.NODE_ENV !== "production",
  routes: {
    "/": page,
    "/health": () => new Response("ok"),
    "/api/stats": () => json(directory.stats),
    "/api/quick": { POST: (req: Request) => { const code = directory.quick(factionOf(req.url)); return code ? json({ code }) : json(BUSY, 503); } },
    "/api/rooms": { POST: () => { const code = directory.create(false); return code ? json({ code }) : json(BUSY, 503); } },
    "/api/rooms/:code": (req: Bun.BunRequest<"/api/rooms/:code">) => (directory.has(req.params.code) ? json({ code: req.params.code }) : json({ error: "No such room." }, 404)),
  },
  fetch(req, server) {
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
          ws.send(JSON.stringify(msg), msg.t === "snap");
        },
      };
      ws.data.client = client;
      roomFor(ws.data.code).room.add(client);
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
