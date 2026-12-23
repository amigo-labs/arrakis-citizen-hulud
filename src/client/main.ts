import { CLASSES, ROSTER, TEAM_SIZE, type ClassId, type Faction } from "../shared/config.ts";
import { angleDiff } from "../shared/map.ts";
import { emptyInput, type ClientMsg, type ServerMsg, type Snapshot } from "../shared/protocol.ts";
import { Audio } from "./audio.ts";
import { addFeed, showChronicle, updateHud } from "./hud.ts";
import { Renderer } from "./render.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>("view");
const renderer = new Renderer(canvas);
const audio = new Audio();

// ---- Menu ----
const FACTIONS: Record<Faction, { name: string; line: string; help: string }> = {
  harkonnen: {
    name: "House Harkonnen", line: "Firepower, jetpacks, shields",
    help: "Win: lift 10,000 spice, or hold E at the Sietch core to plant a charge.\nWASD move, Shift sprint, Space jetpack, Q shield, E call the carryall early. A shield on sand calls the worm.",
  },
  fremen: {
    name: "The Fremen", line: "Stealth, thumpers, worm riding",
    help: "Win: destroy all three command outposts, or ride Shai-Hulud with two Sandriders into the fortress (north-west).\nWASD move, hold Shift to ski down dunes, G throws smoke (Saboteur) or satchels looted from the freighter. Blue ripples at the screen edge point to vibrations.",
  },
  worm: {
    name: "Shai-Hulud", line: "One player. Everything is food",
    help: "Win: devour 15 soldiers, 4 harvesters and 2 ornithopters, or outlast the clock.\nSteer with the mouse or A/D. Hunt the rings, stay clear of red rock. Dive with Space to build momentum and reach flyers.",
  },
};
let faction: Faction = "harkonnen";
let cls: ClassId = "trooper";
let free: Record<Faction, number> | null = null;
let myId = 0;

function radio(parent: HTMLElement, checked: boolean, html: string, onPick: () => void, disabled = false) {
  const b = document.createElement("button");
  b.type = "button"; b.disabled = disabled;
  b.setAttribute("role", "radio"); b.setAttribute("aria-checked", String(checked));
  b.innerHTML = html;
  b.onclick = onPick;
  parent.append(b);
}

function drawMenu() {
  document.body.dataset.faction = faction;
  const f = $("factions"), c = $("classes");
  f.replaceChildren(); c.replaceChildren();
  for (const id of Object.keys(FACTIONS) as Faction[]) {
    const open = free ? free[id] : TEAM_SIZE[id];
    radio(f, id === faction, `<strong>${FACTIONS[id].name}</strong><span>${FACTIONS[id].line}<br>${open} of ${TEAM_SIZE[id]} open</span>`,
      () => { faction = id; cls = ROSTER[id][0]; drawMenu(); }, open === 0);
  }
  if (faction !== "worm") for (const id of ROSTER[faction]) radio(c, id === cls, CLASSES[id].name, () => { cls = id; drawMenu(); });
  const d = CLASSES[cls];
  $("about").textContent = FACTIONS[faction].help
    + (faction === "worm" ? "" : `\n\n${d.name}: ${d.primary.name}, ${d.secondary.name}. F: ${d.ability.name} (${d.ability.hint}).`);
  $<HTMLButtonElement>("go").disabled = !free || free[faction] === 0;
}

// ---- Network ----
let ws: WebSocket | null = null;
let prev: Snapshot | null = null;
let last: Snapshot | null = null;
let lastAt = 0;

const send = (m: ClientMsg) => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };

function connect() {
  ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
  ws.onopen = () => { $("status").textContent = "Empty slots are played by bots."; };
  ws.onmessage = (e) => receive(JSON.parse(e.data) as ServerMsg);
  ws.onclose = () => {
    toMenu("Connection lost. Reconnecting…");
    free = null;
    drawMenu();
    setTimeout(connect, 1500);
  };
}

function toMenu(status: string) {
  myId = 0; prev = last = null;
  $("menu").hidden = false; $("hud").hidden = true;
  showChronicle(null);
  $("status").textContent = status;
}

function receive(m: ServerMsg) {
  switch (m.t) {
    case "lobby": free = m.free; if (!myId) drawMenu(); break;
    case "error": $("status").textContent = m.msg; break;
    case "joined":
      myId = m.id; prev = last = null; input = emptyInput(); keys.clear();
      document.body.dataset.faction = m.faction;
      $("menu").hidden = true; $("hud").hidden = false;
      break;
    case "start": prev = last = null; showChronicle(null); break;
    case "feed": addFeed(m.msg); break;
    case "end": showChronicle(m.end, m.restartIn); break;
    case "snap":
      prev = last; last = m; lastAt = performance.now();
      renderer.addFx(m.fx, lastAt / 1000, m.you);
      audio.update(m); audio.play(m.fx, m);
      updateHud(m);
      if (m.you.faction === "harkonnen") renderer.drawMap($<HTMLCanvasElement>("map"), m);
      break;
  }
}

$("join").onsubmit = (e) => {
  e.preventDefault();
  audio.start();
  const name = $<HTMLInputElement>("name").value;
  try { localStorage.setItem("arrakis-name", name); } catch { /* private mode */ }
  (document.activeElement as HTMLElement | null)?.blur();
  send({ t: "join", name, faction, cls });
};

// ---- Input ----
let input = emptyInput();
const keys = new Set<string>();
const mouse = { x: innerWidth / 2 + 50, y: innerHeight / 2, left: false, right: false };

window.addEventListener("keydown", (e) => {
  if (!myId || e.ctrlKey || e.metaKey) return;
  if (["Space", "Tab"].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === "KeyQ") input.shield = !input.shield;
  if (e.code === "KeyM") audio.muted = !audio.muted;
  const n = /^Digit([1-6])$/.exec(e.code);
  const mine = last?.you.faction;
  const pick = n && mine && ROSTER[mine][Number(n[1]) - 1];
  if (pick && mine !== "worm") { send({ t: "class", cls: pick }); addFeed(`Next deployment: ${CLASSES[pick].name}`); }
});
window.addEventListener("keyup", (e) => keys.delete(e.code));
window.addEventListener("blur", () => { keys.clear(); mouse.left = mouse.right = false; });
window.addEventListener("mousemove", (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });
canvas.addEventListener("mousedown", (e) => { if (e.button === 0) mouse.left = true; if (e.button === 2) mouse.right = true; });
window.addEventListener("mouseup", (e) => { if (e.button === 0) mouse.left = false; if (e.button === 2) mouse.right = false; });
window.addEventListener("contextmenu", (e) => { if (myId) e.preventDefault(); });

setInterval(() => {
  if (!myId) return;
  const on = (...codes: string[]) => codes.some((c) => keys.has(c));
  input.mx = Number(on("KeyD", "ArrowRight")) - Number(on("KeyA", "ArrowLeft"));
  input.my = Number(on("KeyS", "ArrowDown")) - Number(on("KeyW", "ArrowUp"));
  // The camera stops at the map edge, so the player is not always at the screen centre.
  const zoom = renderer.cam.zoom / Math.min(2, devicePixelRatio || 1);
  const me = last?.you ?? renderer.cam;
  const dx = (mouse.x - innerWidth / 2) / zoom + renderer.cam.x - me.x;
  const dy = (mouse.y - innerHeight / 2) / zoom + renderer.cam.y - me.y;
  input.aim = Math.atan2(dy, dx);
  input.reach = Math.hypot(dx, dy);
  input.fire = mouse.left; input.alt = mouse.right;
  input.jump = on("Space"); input.shift = on("ShiftLeft", "ShiftRight");
  input.ability = on("KeyF"); input.interact = on("KeyE"); input.gadget = on("KeyG");
  send({ t: "input", i: input });
}, 50);

// ---- Frame loop: render one tick in the past and interpolate ----
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

function blendById<T extends { id: number; x: number; y: number }>(from: T[], to: T[], k: number): T[] {
  const old = new Map(from.map((o) => [o.id, o]));
  return to.map((o) => {
    const p = old.get(o.id);
    // Large jumps are respawns, not movement.
    if (!p || Math.hypot(p.x - o.x, p.y - o.y) > 120) return o;
    return { ...o, x: lerp(p.x, o.x, k), y: lerp(p.y, o.y, k) };
  });
}

function interpolated(now: number): Snapshot | null {
  if (!last || !prev) return last;
  // Frame timestamps can lie slightly before the snapshot that arrived in the same frame.
  const k = Math.max(0, Math.min(1, (now - lastAt) / 50));
  const near = Math.hypot(prev.you.x - last.you.x, prev.you.y - last.you.y) < 120;
  const s: Snapshot = {
    ...last,
    you: near ? { ...last.you, x: lerp(prev.you.x, last.you.x, k), y: lerp(prev.you.y, last.you.y, k) } : last.you,
    players: blendById(prev.players, last.players, k),
    units: blendById(prev.units, last.units, k),
  };
  if (last.worm && prev.worm) {
    const a = prev.worm, b = last.worm;
    s.worm = {
      ...b, x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), angle: a.angle + angleDiff(a.angle, b.angle) * k,
      body: a.body.length === b.body.length ? b.body.map((v, i) => lerp(a.body[i], v, k)) : b.body,
    };
  }
  return s;
}

let before = performance.now();
function frame(now: number) {
  const dt = Math.min(0.1, (now - before) / 1000);
  before = now;
  const s = interpolated(now);
  if (s) renderer.draw(s, now / 1000, dt, now / 1000);
  requestAnimationFrame(frame);
}

try { $<HTMLInputElement>("name").value = localStorage.getItem("arrakis-name") ?? ""; } catch { /* private mode */ }
drawMenu();
connect();
requestAnimationFrame(frame);
