import { networkInterfaces } from "node:os";
import { TICK_HZ } from "../shared/config.ts";
import page from "../client/index.html";
import { Room, type Client } from "./room.ts";

const room = new Room();
const port = Number(process.env.PORT ?? 3000);

const server = Bun.serve<{ client?: Client }>({
  port,
  hostname: "0.0.0.0",
  development: process.env.NODE_ENV !== "production",
  routes: { "/": page },
  fetch(req, server) {
    const { pathname } = new URL(req.url);
    if (pathname === "/ws" && server.upgrade(req, { data: {} })) return;
    return new Response("Not found", { status: 404 });
  },
  websocket: {
    maxPayloadLength: 4096,
    perMessageDeflate: true,
    open(ws) {
      const client: Client = {
        playerId: 0,
        name: "",
        // A client that cannot keep up skips snapshots instead of building an ever-growing queue.
        send: (msg) => {
          if (msg.t === "snap" && ws.getBufferedAmount() > 256 * 1024) return;
          ws.send(JSON.stringify(msg), msg.t === "snap");
        },
      };
      ws.data.client = client;
      room.add(client);
    },
    message(ws, data) {
      if (typeof data === "string" && ws.data.client) room.handle(ws.data.client, data);
    },
    close(ws) {
      if (ws.data.client) room.remove(ws.data.client);
    },
  },
});

setInterval(() => room.tick(), 1000 / TICK_HZ);

console.log(`Arrakis: Citizen Hulud\n  local  http://localhost:${server.port}`);
for (const list of Object.values(networkInterfaces())) {
  for (const n of list ?? []) if (n.family === "IPv4" && !n.internal) console.log(`  LAN    http://${n.address}:${server.port}`);
}
