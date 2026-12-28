// Not named *.test.cjs: `bun test` in the main folder would run it too, without the server that `bun run build:desktop` makes.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const SERVER = path.join(__dirname, "app", "server.mjs");

test("the server inside serves the game, runs a match and saves it at the end", { timeout: 30_000 }, async (t) => {
  assert.ok(fs.existsSync(SERVER), "run `bun run build:desktop` first");
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "arrakis-"));
  t.after(() => fs.rmSync(data, { recursive: true, force: true }));
  const server = spawn(process.execPath, [SERVER], { env: { ...process.env, DATA_DIR: data, PORT: "38217", REPORT_TO: "" } });
  t.after(() => server.kill("SIGKILL"));
  const url = await new Promise((done, fail) => {
    server.stdout.on("data", (d) => done(String(d).trim()));
    server.once("exit", (code) => fail(new Error(`ended with ${code}`)));
  });

  const page = await (await fetch(url)).text();
  for (const [, file] of page.matchAll(/(?:src|href)="\.\/([^"]+)"/g)) assert.equal((await fetch(`${url}/${file}`)).status, 200, file);
  assert.equal((await fetch(`${url}/smith.js`)).status, 200);
  for (const bad of ["..%2fserver.mjs", "%2e%2e/server.mjs", ".hidden", "nothing.js"]) assert.equal((await fetch(`${url}/${bad}`)).status, 404, bad);
  assert.equal((await fetch(`${url}/api/rooms/QQQQQ`)).status, 404);

  const { code } = await (await fetch(`${url}/api/rooms`, { method: "POST" })).json();
  const ws = new WebSocket(`${url.replace("http", "ws")}/ws/${code}`);
  ws.binaryType = "arraybuffer";
  let packets = 0;
  await new Promise((done, fail) => {
    ws.onopen = () => ws.send(JSON.stringify({ t: "join", name: "Test", faction: "worm" }));
    ws.onmessage = (e) => { if (typeof e.data !== "string" && ++packets === 40) done(); };
    ws.onerror = () => fail(new Error("no connection"));
  });
  // Windows has no signals; there the program asks through Electron.
  if (process.platform === "win32") return;
  const ended = new Promise((done) => server.once("exit", done));
  server.kill("SIGTERM");
  assert.equal(await ended, 0);
  assert.equal(JSON.parse(fs.readFileSync(path.join(data, "rooms.json"), "utf8"))[0].info.code, code);
});
