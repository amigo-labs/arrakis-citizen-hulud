/**
 * The server inside the desktop program: the same rooms and rules as everywhere, on Node, which Electron brings along.
 * scripts/desktop.ts bundles it; desktop/main.cjs starts it in a process of its own and stops it with the message "stop".
 */
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage } from "node:http";
import { extname, join } from "node:path";
import { WebSocketServer } from "ws";
import { pack } from "../shared/wire.ts";
import { api } from "./api.ts";
import { callerOf, openHouse, operator, roomCode } from "./house.ts";
import type { Client } from "./room.ts";

const files = join(import.meta.dirname, "client");
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const house = await openHouse({ dataDir: process.env.DATA_DIR ?? "data", reportTo: process.env.REPORT_TO });
let port = Number(process.env.PORT ?? 3000);

const urlOf = (req: IncomingMessage) => `http://${req.headers.host ?? "localhost"}${req.url ?? "/"}`;
const callerAt = (req: IncomingMessage) => callerOf(req.socket.remoteAddress ?? "");

async function answer(req: IncomingMessage): Promise<Response> {
  const url = new URL(urlOf(req));
  if (url.pathname === "/health") return new Response("ok");
  if (url.pathname.startsWith("/api/")) {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const c of req) { size += c.length; if (size > 8000) return new Response("Too long.", { status: 413 }); chunks.push(c); }
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
    const body = req.method === "GET" || req.method === "HEAD" ? undefined : Buffer.concat(chunks).toString();
    return api(new Request(url, { method: req.method, headers, body }), house.backend, callerAt(req), undefined, operator(url.href, port));
  }
  // The build puts all files into one folder, so a name with a slash is never one of them.
  const name = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
  if (!/^[\w-][\w.-]*$/.test(name)) return new Response("Not found", { status: 404 });
  try {
    return new Response(new Uint8Array(await readFile(join(files, name))), { headers: { "content-type": TYPES[extname(name)] ?? "application/octet-stream", "cache-control": "no-cache" } });
  } catch { return new Response("Not found", { status: 404 }); }
}

const server = createServer(async (req, res) => {
  try {
    const r = await answer(req);
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) {
    console.error("Request failed:", e);
    if (!res.headersSent) res.writeHead(400);
    res.end();
  }
});

const sockets = new WebSocketServer({ noServer: true, maxPayload: 4096 });
server.on("upgrade", (req, socket, head) => {
  let code = "";
  try { code = roomCode(req.url ?? "/"); } catch { /* no address */ }
  if (!house.has(code)) { socket.destroy(); return; }
  sockets.handleUpgrade(req, socket, head, (ws) => {
    const client: Client = {
      playerId: 0, name: "", token: "",
      send: (msg) => {
        // A client that cannot keep up skips snapshots instead of building an ever-growing queue.
        if (ws.readyState !== ws.OPEN || (msg.t === "snap" && ws.bufferedAmount > 256 * 1024)) return;
        ws.send(pack(msg));
      },
    };
    // Somebody whose computer has gone to sleep never says goodbye.
    let alive = true;
    const pulse = setInterval(() => { if (!alive) return ws.terminate(); alive = false; ws.ping(); }, 15_000);
    ws.on("pong", () => { alive = true; });
    ws.on("message", (data, binary) => { alive = true; if (!binary) house.handle(code, client, data.toString()); });
    ws.on("error", () => ws.terminate());
    ws.on("close", () => { clearInterval(pulse); house.remove(code, client); });
    house.add(code, client);
  });
});

/** Electron's way to the main process; missing when started with plain Node. */
const parent = (process as unknown as { parentPort?: { postMessage(m: unknown): void; on(e: "message", f: (e: { data: unknown }) => void): void } }).parentPort;
async function stop() { await house.close(); process.exit(0); }
parent?.on("message", (e) => { if (e.data === "stop") stop(); });
for (const signal of ["SIGTERM", "SIGINT"] as const) process.once(signal, stop);

// Another program may already use the port; friends then get the address with the next one.
const last = port + 9;
server.on("error", (e: NodeJS.ErrnoException) => {
  if (e.code === "EADDRINUSE" && port < last) return void server.listen(++port, "0.0.0.0");
  console.error("Could not start the server:", e.message);
  process.exit(1);
});
server.on("listening", () => { console.log(`http://localhost:${port}`); parent?.postMessage({ port }); });
server.listen(port, "0.0.0.0");
