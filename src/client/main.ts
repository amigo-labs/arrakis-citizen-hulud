import { CLASSES, MATCH, ROSTER, SIZE, goals, teams, validSize, type ClassId, type Faction, type Goals } from "../shared/config.ts";
import { clamp, type Vec3 } from "../shared/map.ts";
import { CALLS, emptyInput, type CallKind, type QuickAnswer, type ScoreRow, type ServerMsg, type Snapshot, type Stats } from "../shared/protocol.ts";
import type { Key } from "../shared/text.ts";
import { Audio } from "./sound/audio.ts";
import { BlackBox, onTarget } from "./blackbox.ts";
import { Coach } from "./coach.ts";
import { Pace, STAGES } from "./pace.ts";
import { addFeed, showBoard, showChronicle, showStats, updateHud, futile } from "./hud.ts";
import { LANGUAGES, choose, known, read, setLanguage, t, translatePage } from "./lang.ts";
import { Connection, Prediction, Timeline } from "./net.ts";
import { Feedback, allowReports, describe, gpu, reportError, send, watchErrors } from "./report.ts";
import { Overlay } from "./view/overlay.ts";
import { Scene, type View } from "./view/scene.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>("view");

const store = {
  get(key: string, fallback: string) { try { return localStorage.getItem(`arrakis-${key}`) ?? fallback; } catch { return fallback; } },
  set(key: string, value: string) { try { localStorage.setItem(`arrakis-${key}`, value); } catch { /* private mode */ } },
};

// A new name, because "reports" was the consent to less than these reports contain today.
allowReports(store.get("bugs", "0") === "1");
watchErrors();
setLanguage(choose(store.get("lang", ""), navigator.languages));
translatePage();
for (const a of document.querySelectorAll<HTMLAnchorElement>("#operator a, #consent a")) a.search = `lang=${document.documentElement.lang}`;

function startScene(): Scene {
  try { return new Scene(canvas); } catch (e) {
    $("status").textContent = t("This game needs WebGL 2. Please enable hardware acceleration in your browser.");
    $<HTMLButtonElement>("go").disabled = true;
    reportError(`No WebGL: ${(e as Error).message}`);
    throw e;
  }
}
const scene = startScene();
const overlay = new Overlay($<HTMLCanvasElement>("overlay"), scene);
const audio = new Audio();
const coach = new Coach($("coach"));
const timeline = new Timeline();
const prediction = new Prediction();
const net = new Connection(receive, onStatus);

let myId = 0;
let board: ScoreRow[] = [];
/** Until when to explain that a buried worm cannot be hurt. */
let wastedUntil = 0;
let result = "running";
describe(canvas.getContext("webgl2")!, () => `${myId ? `${timeline.latest?.you.faction} ${timeline.latest?.you.cls}` : "menu"} · quality ${scene.level}`, () => box.log());
const box = new BlackBox((what) => reportError(what));
prediction.onJump = (d) => box.jump(d, performance.now());
const feedback = new Feedback(() => ({ faction: timeline.latest?.you.faction ?? "", result }));
$("opinion").append(feedback.form);

/** Phones and tablets without a mouse cannot play; a mouse plugged in later counts. */
const mouseLess = matchMedia("not all and (any-pointer: fine)");
mouseLess.onchange = () => drawMenu();

// ---- Menu ----
const FACTIONS: Record<Faction, { name: Key; line: Key; goal: (g: Goals) => string; keys: Key }> = {
  harkonnen: {
    name: "House Harkonnen", line: "Firepower, jetpacks, shields",
    goal: (g) => t("Lift {0} spice, or arm an atomic charge at the core of the Sietch labyrinth.", g.quota),
    keys: "WASD move, Shift sprint, Space jetpack, Q shield. E calls the carryall early, boards an ornithopter and, when held at the core of the Sietch, arms the charge. A shield on sand calls the worm.",
  },
  fremen: {
    name: "The Fremen", line: "Stealth, thumpers, worm riding",
    goal: () => t("Destroy all three command outposts, or ride Shai-Hulud with two Sandriders into the fortress in the north-west."),
    keys: "WASD move, hold Shift to ski down dunes. Rocks and dunes are cover. G throws smoke (Saboteur) or satchels looted from the freighter.",
  },
  worm: {
    name: "Shai-Hulud", line: "One player. Everything is food",
    goal: (g) => t(!g.ornithopters ? "Devour {0} soldiers and {1} harvesters, or outlast the clock."
      : g.ornithopters === 1 ? "Devour {0} soldiers, {1} harvesters and one ornithopter, or outlast the clock."
      : "Devour {0} soldiers, {1} harvesters and {2} ornithopters, or outlast the clock.", g.soldiers, MATCH.devourHarvesters, g.ornithopters),
    keys: "Steer with the mouse or A/D. Hunt the rings, stay clear of red rock. Dive with Space to build momentum and reach flyers.",
  },
};
const stored = store.get("faction", "harkonnen");
let faction: Faction = Object.hasOwn(FACTIONS, stored) ? (stored as Faction) : "harkonnen";
/** The class last played on a side. */
const usual = (f: Faction): ClassId => { const c = store.get(`class-${f}`, ""); return ROSTER[f].find((x) => x === c) ?? ROSTER[f][0]; };
let cls = usual(faction);
let free: Record<Faction, number> | null = null;
/** Participants in the room we are in, bots included. */
let size = SIZE.standard;
let busy = false;

function radio(parent: HTMLElement, checked: boolean, html: string, onPick: () => void, disabled = false) {
  const b = document.createElement("button");
  b.type = "button"; b.disabled = disabled;
  b.setAttribute("role", "radio"); b.setAttribute("aria-checked", String(checked));
  b.innerHTML = html;
  b.tabIndex = checked ? 0 : -1;
  b.onclick = onPick;
  parent.append(b);
}
/** Arrow keys walk through the choices, as in any group of radio buttons. */
for (const id of ["factions", "classes"]) $(id).onkeydown = (e) => {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key], all = [...$(id).querySelectorAll<HTMLButtonElement>("button:enabled")];
  if (!step || !all.length) return;
  e.preventDefault();
  all[(all.indexOf(document.activeElement as HTMLButtonElement) + step + all.length) % all.length].click();
};

/** Friends cannot use "localhost". */
let home = location.origin;
const link = () => `${home}/#${net.code}`;

function drawMenu() {
  document.body.dataset.faction = faction;
  const f = $("factions"), c = $("classes"), held = [f, c].find((x) => x.contains(document.activeElement));
  f.replaceChildren(); c.replaceChildren();
  const n = free ? size : SIZE.standard, team = teams(n);
  for (const id of Object.keys(FACTIONS) as Faction[]) {
    const seats = free ? t("{0} of {1} open", free[id], team[id]) : "";
    radio(f, id === faction, `<strong>${t(FACTIONS[id].name)}</strong><span>${t(FACTIONS[id].line)}${seats && `<br>${seats}`}</span>`,
      () => { faction = id; cls = usual(id); store.set("faction", id); drawMenu(); }, free?.[id] === 0);
  }
  if (faction !== "worm") for (const id of ROSTER[faction]) radio(c, id === cls, t(CLASSES[id].name), () => { cls = id; store.set(`class-${faction}`, id); drawMenu(); });
  held?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
  const d = CLASSES[cls];
  const row = (name: Key, text: string) => `<dt>${t(name)}</dt><dd>${text}</dd>`;
  $("about").innerHTML = row("Goal", FACTIONS[faction].goal(goals(n)))
    + (faction === "worm" ? "" : row("Weapons", `${t(d.primary.name)}, ${t(d.secondary.name)}`) + row("Ability", `${t(d.ability.name)}: ${t(d.ability.hint)}`));
  $("keys").textContent = t(FACTIONS[faction].keys);
  $("friends").hidden = !!net.code;
  $("room").hidden = !net.code;
  $("roomcode").textContent = net.code;
  const go = $<HTMLButtonElement>("go");
  $("phone").hidden = !mouseLess.matches;
  go.disabled = busy || mouseLess.matches || (!!net.code && (!free || free[faction] === 0));
  go.textContent = t(net.code ? "Enter this room" : "Play now");
}

const say = (text: string) => { $("status").textContent = text; };

function toMenu(status = t("Empty places are played by bots.")) {
  myId = 0; busy = false;
  timeline.clear(); prediction.clear(); scene.clear(); overlay.clear(); coach.stop();
  if (document.pointerLockElement) document.exitPointerLock();
  audio.quiet();
  $("menu").hidden = false; $("offer").hidden = true;
  overlay.calls = [];
  for (const id of ["hud", "pause", "lost"]) $(id).hidden = true;
  showChronicle(null); showBoard(null);
  say(status);
  drawMenu();
  loadStats();
}

function loadStats() {
  fetch("/api/stats").then((r) => r.json()).then((s: Stats) => { showStats(s); $("imprint").hidden = !s.imprint; home = s.lan ?? location.origin; showPause(); }).catch(() => { /* the menu works without */ });
}

type Offer = Extract<QuickAnswer, { offer: unknown }>["offer"];
async function newRoom(path: string): Promise<{ code?: string; offer?: Offer } | null> {
  const res = await fetch(path, { method: "POST" }).catch(() => null);
  const body = await res?.json().catch(() => null) as { code?: string; offer?: Offer; error?: string } | null;
  if (!body?.code && !body?.offer) say(known(body?.error ?? "The server does not answer. Please try again."));
  return body;
}

async function openRoom(code: string) {
  code = code.trim().toUpperCase();
  if (!/^[A-Z]{5}$/.test(code)) return say(t("A room code has five letters."));
  const res = await fetch(`/api/rooms/${code}`).catch(() => null);
  if (!res) return say(t("The server does not answer. Please try again."));
  if (!res.ok) { history.replaceState(null, "", location.pathname); return say(t("Room {0} does not exist (any more).", code)); }
  history.replaceState(null, "", `#${code}`);
  free = null;
  net.open(code);
  say(t("Share the link with your friends."));
  drawMenu();
}

/** The wanted side is taken where people already play: join them on another side, or start alone. */
function showOffer(o: Offer) {
  const box = $("offer"), [text, buttons] = [box.children[0], box.children[1]];
  text.textContent = o.humans === 1 ? t("Someone is playing right now, but this side is taken there: {0}. Join them on another side?", [FACTIONS[faction].name])
    : t("{0} people are playing right now, but this side is taken there: {1}. Join them on another side?", o.humans, [FACTIONS[faction].name]);
  buttons.replaceChildren();
  const button = (label: string, onPick: () => void) => {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = label;
    b.onclick = () => { box.hidden = true; onPick(); };
    buttons.append(b);
  };
  for (const f of Object.keys(FACTIONS) as Faction[]) {
    if (o.free[f] > 0) button(t("Join as {0}", [FACTIONS[f].name]), () => { faction = f; cls = usual(f); store.set("faction", f); drawMenu(); play(o.code); });
  }
  button(t("Start a new match as {0}", [FACTIONS[faction].name]), () => play(null, true));
  box.hidden = false;
  say("");
  (buttons.firstElementChild as HTMLElement).focus();
}

$("join").onsubmit = (e) => { e.preventDefault(); play(); };
async function play(room: string | null = null, fresh = false) {
  if (mouseLess.matches || busy || (net.code && !free)) return;
  audio.start();
  lock();
  const name = $<HTMLInputElement>("name").value.trim();
  const wish = { name: name || t("Stranger"), faction, cls };
  store.set("name", name);
  (document.activeElement as HTMLElement | null)?.blur();
  if (net.code && !room) return net.join(wish);
  busy = true; $("offer").hidden = true; drawMenu(); say(t("Looking for a match…"));
  const found = room ? { code: room } : await newRoom(`/api/quick?faction=${faction}${fresh ? "&new" : ""}`);
  if (!found?.code) {
    busy = false;
    if (document.pointerLockElement) document.exitPointerLock();
    drawMenu();
    if (found?.offer) showOffer(found.offer);
    return;
  }
  net.open(found.code);
  net.wish = wish;
}
const sizes = $<HTMLSelectElement>("size");
for (let n = SIZE.min; n <= SIZE.max; n++) {
  const team = teams(n);
  sizes.add(new Option(t("{0} players (1 + {1} + {2})", n, team.harkonnen, team.fremen), String(n)));
}
sizes.value = String(validSize(store.get("size", String(SIZE.standard))));
sizes.onchange = () => store.set("size", sizes.value);
const fill = $<HTMLInputElement>("fill");
fill.checked = store.get("bots", "1") !== "0";
fill.onchange = () => store.set("bots", fill.checked ? "1" : "0");
$("create").onclick = async () => { const code = (await newRoom(`/api/rooms?size=${sizes.value}${fill.checked ? "" : "&bots=0"}`))?.code; if (code) openRoom(code); };
$("enter").onclick = () => openRoom($<HTMLInputElement>("code").value);
$("code").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); $("enter").click(); } };
$("copy").onclick = () => navigator.clipboard.writeText(link()).then(() => say(t("Link copied.")), () => say(t("Copy this link: {0}", link())));
$("quit").onclick = () => { history.replaceState(null, "", location.pathname); net.close(); free = null; toMenu(); };
window.addEventListener("hashchange", () => { if (!myId && location.hash.length > 1) openRoom(location.hash.slice(1)); });

// ---- Network ----
let dropped = false;
function onStatus(s: "off" | "connecting" | "open" | "lost") {
  $("lost").hidden = !(s === "lost" && myId);
  // Reported once there is a connection again to report it over.
  if (s === "lost" && myId) dropped = true;
  if (s === "open" && dropped) { dropped = false; box.lost(performance.now()); }
  if (s === "lost" && !myId) { free = null; say(t("Connection lost. Reconnecting…")); drawMenu(); }
}

function receive(m: ServerMsg) {
  const now = performance.now();
  switch (m.t) {
    case "lobby": size = m.size; if (!myId && location.hash.length > 1) {
      if (!free) say(t(m.bots ? "Share the link with your friends. Empty places are played by bots."
        : "Share the link with your friends. Empty places stay empty here; only the worm plays by itself until someone takes it."));
      free = m.free; drawMenu();
    } break;
    case "error": {
      // In a private room the player can pick another side; everywhere else the attempt is over.
      if (!net.code || location.hash.length <= 1) { net.close(); free = null; history.replaceState(null, "", location.pathname); }
      toMenu(read(m.msg));
      break;
    }
    case "expired":
      net.close(); free = null;
      history.replaceState(null, "", location.pathname);
      toMenu(t(m.why === "idle" ? "You were away for a while, so your place is free again." : m.why === "replaced" ? "This match continues in another tab." : m.why === "spent" ? "The test server has used up its free playing time for today. It is back at 00:00 UTC." : "Your seat is gone. Start a new match."));
      break;
    case "joined":
      myId = m.id; busy = false; result = "running";
      timeline.clear(); prediction.clear(); scene.clear();
      keys.clear(); input = { ...emptyInput(), seq: input.seq };
      net.wish = { name: m.name, faction: m.faction, cls: m.cls };
      document.body.dataset.faction = m.faction;
      $("menu").hidden = true; $("hud").hidden = false;
      showChronicle(null);
      coach.begin(m.faction);
      view.pitch = m.faction === "worm" ? 0 : -0.08;
      facing = false;
      showPause();
      break;
    case "start": {
      // Whoever is still writing goes on in the pause panel.
      const writing = feedback.form.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
      result = "running";
      timeline.clear(); prediction.clear(); scene.clear(); showChronicle(null); facing = false;
      $("opinion").append(feedback.form);
      if (writing) $<HTMLDetailsElement>("opinion").open = true;
      showPause();
      writing?.focus();
      break;
    }
    case "feed": addFeed(read(m.msg)); break;
    case "board": board = m.rows; if (!$("board").hidden) showBoard(board, myId); break;
    case "end":
      result = m.end.winner === timeline.latest?.you.faction ? "won" : "lost";
      audio.finale(result === "won");
      showChronicle(m.end, m.restartIn, myId, m.last);
      // The form needs a mouse pointer, and there is nothing left to aim at.
      $("rate").append(feedback.form);
      if (document.pointerLockElement) document.exitPointerLock();
      break;
    case "call": {
      overlay.calls = [...overlay.calls.filter((c) => c.id !== m.id || c.kind !== m.kind), { ...m, until: now / 1000 + 7 }];
      addFeed(`${m.name}: ${t(CALLS[m.kind].label)}!`);
      audio.call(m.kind === "danger" || m.kind === "help");
      break;
    }
    case "snap":
      if (!myId) break;
      timeline.push(m, now);
      prediction.reconcile(m);
      if (!facing) {
        facing = true;
        view.yaw = scene.openView(m.you);
      }
      scene.addFx(m.fx, now / 1000, m);
      if (m.vib) scene.setHeat(m.vib);
      audio.update(m, view.yaw); audio.play(m.fx, m);
      box.snapshot(m, now, mouse.left ? onTarget(m, aim) : "");
      if (m.you.hit) { overlay.hit(m.you.hit, now / 1000); audio.hit(m.you.hit); }
      if (mouse.left && futile(m, aim)) wastedUntil = now + 3000;
      updateHud(m, goals(size), now < wastedUntil); coach.update(m, now);
      if (m.you.faction === "harkonnen" && m.tick % 4 === 0) overlay.map($<HTMLCanvasElement>("map"), m, view.yaw);
      break;
  }
}

// ---- Settings and pause ----
let sensitivity = Number(store.get("sens", "1")) || 1;
let quality = store.get("quality", "auto");
audio.volume = clamp(Number(store.get("volume", "0.7")), 0, 1);
let pace = new Pace(devicePixelRatio || 1);
/** The chosen quality stays as it is; the automatic one also saves pixels on very large screens. */
function picture() {
  if (quality !== "auto") { scene.setLevel(clamp(Number(quality) || 0, 0, 2)); return scene.prepare(false); }
  const { level, ratio } = STAGES[pace.stage];
  scene.setLevel(level, ratio, 3.7e6);
  scene.prepare(true);
}
picture();
$<HTMLInputElement>("sens").value = String(sensitivity);
$<HTMLInputElement>("volume").value = String(audio.volume);
audio.music = clamp(Number(store.get("music", "0.8")), 0, 1);
$<HTMLInputElement>("music").value = String(audio.music);
$("music").oninput = (e) => { audio.music = Number((e.target as HTMLInputElement).value); store.set("music", String(audio.music)); };
// Browsers allow sound only after the first click or key; then the menu gets its theme.
for (const e of ["pointerdown", "keydown"]) window.addEventListener(e, () => { audio.start(); }, { once: true });
document.addEventListener("visibilitychange", () => { if (!document.hidden || !myId) audio.rest(document.hidden); });
$<HTMLSelectElement>("quality").value = quality;
$("sens").oninput = (e) => { sensitivity = Number((e.target as HTMLInputElement).value); store.set("sens", String(sensitivity)); };
$("volume").oninput = (e) => { audio.volume = Number((e.target as HTMLInputElement).value); store.set("volume", String(audio.volume)); };
$("quality").onchange = (e) => {
  quality = (e.target as HTMLSelectElement).value;
  store.set("quality", quality);
  pace = new Pace(devicePixelRatio || 1);
  picture();
};
const reports = $<HTMLInputElement>("reports");
/** Nothing is sent before the player has answered, and the question comes only once. */
function consent(yes: boolean) {
  store.set("bugs", yes ? "1" : "0"); store.set("reports", "");
  allowReports(yes); reports.checked = yes; $("consent").hidden = true;
}
reports.checked = store.get("bugs", "0") === "1";
reports.onchange = () => consent(reports.checked);
$("consent").hidden = store.get("bugs", "") !== "";
$("consentyes").onclick = () => consent(true);
$("consentno").onclick = () => consent(false);
const languages = $<HTMLSelectElement>("lang");
for (const [code, name] of Object.entries(LANGUAGES)) languages.add(new Option(name, code));
languages.value = store.get("lang", "");
if (languages.selectedIndex < 0) languages.value = "";
// A running match goes on after the reload, just like after a lost connection.
languages.onchange = () => { store.set("lang", languages.value); location.reload(); };
$("lessons").onclick = () => { const f = timeline.latest?.you.faction; if (f) coach.begin(f, true); lock(); };
$("resume").onclick = () => { if (myId) lock(); else settings(false); };
/** The pause panel also serves as the settings of the menu. */
function settings(open: boolean) {
  $("pause").hidden = !open;
  if (open) { inGame(false); $("resume").focus(); } else $("settings").focus();
}
function inGame(on: boolean) {
  $("pausetitle").textContent = t(on ? "Paused for you, not for the desert" : "Settings");
  $("resume").textContent = t(on ? "Back to the game" : "Done");
  for (const el of document.querySelectorAll<HTMLElement>("#pause .ingame")) el.hidden = !on;
}
$("settings").onclick = () => settings(true);
window.addEventListener("keydown", (e) => { if (e.key === "Escape" && !myId && !$("pause").hidden) settings(false); });
$("again").onclick = () => lock();
$("leave").onclick = () => { net.leave(); free = null; history.replaceState(null, "", location.pathname); toMenu(); };

const locked = () => document.pointerLockElement === canvas;
function lock() {
  audio.start();
  // Browsers refuse a new lock for about a second after Escape; the pause panel then simply stays.
  Promise.resolve(canvas.requestPointerLock() as unknown as Promise<void> | undefined).catch(() => { showPause(); });
}
function showPause() {
  $("pause").hidden = !myId || locked() || !$("chronicle").hidden;
  if (myId) inGame(true);
  $("invite").textContent = net.code ? t("Friends can join this match: {0}", link()) : "";
}
document.addEventListener("pointerlockchange", () => {
  if (!locked()) { keys.clear(); mouse.left = mouse.right = false; }
  showPause();
});

// ---- Input ----
let input = emptyInput();
const keys = new Set<string>();
const mouse = { left: false, right: false };
const view: View = { yaw: 0, pitch: -0.08 };
let facing = false;
let aim: Vec3 = { x: 0, y: 0, z: 0 };

window.addEventListener("keydown", (e) => {
  if (!myId || e.ctrlKey || e.metaKey || !locked()) return;
  if (["Space", "Tab"].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === "Tab") showBoard(board, myId);
  const call = (Object.keys(CALLS) as CallKind[]).find((k) => CALLS[k].key === e.code);
  if (call) { const at = scene.aimPoint(shown ?? timeline.latest!, view, 1500); net.send({ t: "call", kind: call, x: at.x, y: at.y }); }
  if (e.code === "KeyQ") input.shield = !input.shield;
  if (e.code === "KeyM") audio.muted = !audio.muted;
  if (e.code === "KeyH") coach.skip();
  const n = /^Digit([1-6])$/.exec(e.code);
  const mine = timeline.latest?.you.faction;
  const pick = n && mine && ROSTER[mine][Number(n[1]) - 1];
  if (pick && mine !== "worm") { net.send({ t: "class", cls: pick }); addFeed(t("Next deployment: {0}", [CLASSES[pick].name])); }
});
window.addEventListener("keyup", (e) => { keys.delete(e.code); if (e.code === "Tab") showBoard(null); });
window.addEventListener("blur", () => { keys.clear(); mouse.left = mouse.right = false; showBoard(null); });
window.addEventListener("mousemove", (e) => {
  if (!locked()) return;
  const k = 0.0022 * sensitivity;
  // Some browsers report one huge jump right after locking.
  view.yaw += clamp(e.movementX, -250, 250) * k;
  view.pitch = clamp(view.pitch - clamp(e.movementY, -250, 250) * k, -1.25, 1.1);
});
window.addEventListener("mousedown", (e) => {
  if (!locked()) return;
  if (e.button === 0) mouse.left = true;
  if (e.button === 2) mouse.right = true;
});
window.addEventListener("mouseup", (e) => { if (e.button === 0) mouse.left = false; if (e.button === 2) mouse.right = false; });
window.addEventListener("contextmenu", (e) => { if (myId) e.preventDefault(); });
window.addEventListener("resize", () => scene.resize());

function sample() {
  const on = (...codes: string[]) => codes.some((c) => keys.has(c));
  const side = Number(on("KeyD", "ArrowRight")) - Number(on("KeyA", "ArrowLeft"));
  const ahead = Number(on("KeyW", "ArrowUp")) - Number(on("KeyS", "ArrowDown"));
  const me = timeline.latest?.you, c = Math.cos(view.yaw), s = Math.sin(view.yaw);
  if (me?.faction === "worm") {
    input.mx = side; input.my = -ahead;
    input.aim = Math.atan2(s, c); input.pitch = 0; input.reach = 0;
  } else {
    // Movement follows the camera, except on the worm's back, where A and D shift your weight.
    input.mx = me?.riding ? side : c * ahead - s * side;
    input.my = me?.riding ? 0 : s * ahead + c * side;
    const from = shown?.you ?? me;
    if (from) {
      const dx = aim.x - from.x, dy = aim.y - from.y;
      input.reach = Math.hypot(dx, dy);
      input.aim = Math.atan2(dy, dx);
      input.pitch = clamp(Math.atan2(aim.z - (from.z + (from.mount ? 5 : 13)), Math.max(1, input.reach)), -1.4, 1.4);
    }
  }
  input.fire = mouse.left; input.alt = mouse.right;
  input.jump = on("Space"); input.shift = on("ShiftLeft", "ShiftRight");
  input.ability = on("KeyF"); input.interact = on("KeyE"); input.gadget = on("KeyG");
  input.seq++;
  input.seen = timeline.seen;
}

/** One input per server tick, no matter how fast or irregular the frames are. */
let nextInput = 0;
function pump(now: number) {
  if (!myId || !timeline.latest) { nextInput = now; return; }
  if (now - nextInput > 200) nextInput = now;
  while (nextInput <= now) {
    sample();
    net.send({ t: "input", i: input });
    prediction.step(input, nextInput);
    nextInput += 50;
  }
}
// Keeps going while the tab is in the background and no frames are drawn.
setInterval(() => pump(performance.now()), 25);

// ---- Frame loop ----
let shown: Snapshot | null = null;
let before = performance.now();
let played = 0, rate = 0;
let frames = 0, since = performance.now();

function frame() {
  requestAnimationFrame(frame);
  const now = performance.now();
  const dt = Math.min(0.1, (now - before) / 1000);
  if (myId && timeline.latest && !document.hidden) box.frame(now, now - before); else box.rest();
  before = now;
  pump(now);
  shown = myId ? timeline.at(now) : null;
  if (!shown) { if (!myId) audio.idle(); scene.idle(now / 1000, dt, faction === "worm" ? "worm" : cls); if (myId) overlay.clear(); return; }
  prediction.apply(shown, now, dt);
  scene.draw(shown, view, now / 1000, dt);
  if (shown.you.faction !== "worm") aim = scene.aimPoint(shown, view);
  overlay.draw(shown, view, aim, now / 1000);
  adapt(now);
}

/** Automatic graphics aim for 60 frames per second, and one sample per visit tells which machines struggle. */
function adapt(now: number) {
  if (document.hidden) { frames = 0; since = now; pace.pause(now); return; }
  frames++;
  if (now - since >= 1000) {
    // Taken after a minute of play.
    if (++played === 60) send({ kind: "frames", gpu: gpu(), fps: Math.round(rate / 59), level: scene.level });
    else rate += (frames * 1000) / (now - since);
    frames = 0; since = now;
  }
  if (quality === "auto" && pace.frame(now)) picture();
}

$<HTMLInputElement>("name").value = store.get("name", "");
toMenu();
const ticket = Connection.savedTicket();
if (ticket) { say(t("Returning to your match…")); net.open(ticket.code, ticket.token); }
else if (location.hash.length > 1) openRoom(location.hash.slice(1));
requestAnimationFrame(frame);
