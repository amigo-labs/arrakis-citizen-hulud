import { join } from "node:path";
import page from "../client/index.html";
import { pack } from "../shared/wire.ts";
import { api } from "./api.ts";
import { callerOf, lanAddresses, openHouse, operator, roomCode } from "./house.ts";
import type { Client } from "./room.ts";

const port = Number(process.env.PORT ?? 3000);
const house = await openHouse({ dataDir: process.env.DATA_DIR ?? "data", maxRooms: Number(process.env.MAX_ROOMS ?? 20), reportTo: process.env.REPORT_TO,
  tracker: { token: process.env.GITHUB_TOKEN, repo: process.env.ISSUES_REPO } });

for (const signal of ["SIGTERM", "SIGINT"] as const) process.once(signal, async () => { await house.close(); process.exit(0); });

function caller(req: Request, server: Bun.Server<unknown>): string {
  const behind = process.env.TRUST_PROXY === "1" && req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  return callerOf(behind || server.requestIP(req)?.address || "");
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
    if (new URL(req.url).pathname.startsWith("/api/")) return api(req, house.backend, caller(req, server), process.env.ADMIN_KEY, operator(req.url, port));
    const code = roomCode(req.url);
    if (house.has(code) && server.upgrade(req, { data: { code } })) return;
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
      house.add(ws.data.code, client);
    },
    message(ws, data) { if (typeof data === "string" && ws.data.client) house.handle(ws.data.code, ws.data.client, data); },
    close(ws) { if (ws.data.client) house.remove(ws.data.code, ws.data.client); },
  },
});

console.log(`Arrakis: Citizen Hulud\n  local  http://localhost:${server.port}`);
for (const a of lanAddresses()) console.log(`  LAN    http://${a}:${server.port}`);
