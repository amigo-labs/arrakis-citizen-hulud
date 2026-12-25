import { CLASSES, MATCH, ORNI, SIZE, type Faction, type Goals } from "../shared/config.ts";
import { SIETCH, isRock, nearest } from "../shared/map.ts";
import type { GameEnd, ScoreRow, Snapshot, Stats } from "../shared/protocol.ts";

const $ = (id: string) => document.getElementById(id)!;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const cache = new Map<string, string>();

function setHtml(id: string, html: string) {
  if (cache.get(id) === html) return;
  cache.set(id, html);
  $(id).innerHTML = html;
}

const bar = (label: string, value: string, v: number, color?: string) =>
  `<div class="bar"><b><span>${label}</span><span>${value}</span></b><i style="--v:${Math.max(0, Math.min(1, v)).toFixed(3)}${color ? `;--c:${color}` : ""}"></i></div>`;

const slot = (key: string, name: string, cd: number, usable = true) =>
  `<div class="slot${cd > 0 || !usable ? " wait" : ""}"><kbd>${key}</kbd>${name}${cd >= 1 ? `<em>${Math.ceil(cd)}</em>` : ""}</div>`;

/** Metres to the nearest rock, for the "reach solid ground" hint. */
function rockDistance(x: number, y: number): number {
  const r = nearest("rock", x, y, 400);
  return r ? Math.hypot(r.x - x, r.y - y) : Infinity;
}

const mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

export function updateHud(s: Snapshot, goals: Goals) {
  const { you, score } = s;
  const def = CLASSES[you.cls];
  $("clock").textContent = mmss(s.time);
  const quota = `Spice ${score.quota.toLocaleString("en")} / ${goals.quota.toLocaleString("en")}`;
  setHtml("objective",
    you.faction === "harkonnen" ? `${quota} · Outposts ${score.outposts} / 3 · Worm stage ${score.wormStage}`
    : you.faction === "fremen" ? `Outposts standing ${score.outposts} / 3${score.ride > 0 ? ` · Ride ${Math.floor(score.ride)} / ${MATCH.rideToWin} s` : ""} · ${quota}`
    : `Soldiers ${score.soldiers} / ${goals.soldiers} · Harvesters ${score.harvesters} / ${MATCH.devourHarvesters}${goals.ornithopters ? ` · Ornithopters ${score.ornithopters} / ${goals.ornithopters}` : ""} · ${quota}`);

  if (you.faction === "worm" && s.wormSelf) {
    const w = s.wormSelf;
    setHtml("bars",
      bar(`Growth stage ${score.wormStage} · ${[80, 200, 400][score.wormStage - 1]} m`, `${w.hp} / ${w.maxHp}`, w.hp / w.maxHp)
      + bar("Dive momentum", w.momentum >= 0.6 ? "reaches the sky" : "", w.momentum, w.momentum >= 0.6 ? "#ffe0a0" : undefined));
    setHtml("slots",
      slot("Left mouse", "Breach", w.breachCd) + slot("Right mouse", "Dune Surge", w.surgeCd) + slot("Space", "Dive", 0)
      + slot("F", score.wormStage < 3 ? "Vortex (stage 3)" : "Sand Vortex", w.vortexCd, score.wormStage === 3)
      + slot("On breach", score.wormStage < 2 ? "Static (stage 2)" : "Static Discharge", w.staticCd, score.wormStage >= 2));
  } else if (you.mount) {
    const craft = s.units.find((u) => u.id === you.mount);
    setHtml("bars", bar("Ornithopter", craft ? `${craft.hp} / ${craft.maxHp}` : "", craft ? craft.hp / craft.maxHp : 0)
      + bar("Flight time", `${Math.ceil(craft?.timer ?? 0)} s`, (craft?.timer ?? 0) / ORNI.flightTime, "#d9a441"));
    setHtml("slots", slot("Left mouse", "Gatling gun", 0) + slot("Right mouse", "Rocket", you.cd[1]) + slot("Space", "Climb", 0) + slot("Shift", "Descend", 0) + slot("E", "Bail out", 0));
  } else {
    let bars = bar(def.name, `${you.hp} / ${you.maxHp}`, you.hp / you.maxHp, "#c9563c");
    if (you.faction === "harkonnen") {
      const danger = you.seismic > 0.66 ? "CRITICAL" : you.seismic > 0.25 ? "RISING" : "LOW";
      bars += bar("Holtzman shield", you.shieldOff > 0 ? `offline ${Math.ceil(you.shieldOff)} s` : you.shieldOn ? "ON" : score.generatorDown > 0 ? `no recharge ${Math.ceil(score.generatorDown)} s` : "off", you.shield / 100)
        + bar("Jetpack fuel", "", you.fuel / 100, "#d9a441")
        + bar("Worm attraction", danger, you.seismic, you.seismic > 0.66 ? "#ff4a2a" : "#d98a41");
    }
    if (you.buff > 0) bars += bar("Smuggler tech: +50% damage", `${Math.ceil(you.buff)} s`, you.buff / 25);
    setHtml("bars", bars);
    setHtml("slots",
      slot("Left mouse", def.primary.name, 0) + slot("Right mouse", def.secondary.name, you.cd[1]) + slot("F", def.ability.name, you.cd[2])
      + (you.faction === "harkonnen" ? slot("Q", "Shield", you.shieldOff) + slot("Space", "Jetpack", 0, you.fuel > 12) : slot("Shift", "Sand-ski", 0, !isRock(you.x, you.y))
        + (you.satchels > 0 ? slot("G", `Satchel ×${you.satchels}`, 0) : you.cls === "saboteur" ? slot("G", "Smoke Grenade", you.smokeCd) : "")));
  }
  $("alert").textContent = alertText(s);
  setHtml("prompt", promptText(s));
  $("map").hidden = you.faction !== "harkonnen";
}

/** What E would do right here. */
function promptText(s: Snapshot): string {
  const { you } = s;
  if (!you.alive || you.faction === "worm" || you.mount || you.riding || you.interact > 0) return "";
  const near = (p: { x: number; y: number }, d: number) => Math.hypot(p.x - you.x, p.y - you.y) < d;
  if (near(SIETCH, 45)) {
    if (you.faction === "harkonnen" && s.score.fuse === 0) return "Hold <kbd>E</kbd> to arm the atomic charge";
    if (you.faction === "fremen" && s.score.fuse > 0) return "Hold <kbd>E</kbd> to defuse the charge";
  }
  if (you.faction !== "harkonnen") return "";
  if (s.units.some((u) => u.kind === "ornithopter" && !u.pilot && near(u, ORNI.boardRange + 30))) return "<kbd>E</kbd> Fly the ornithopter";
  const h = s.units.find((u) => u.kind === "harvester" && u.state === "harvest" && u.load > 100 && near(u, 80));
  return h ? `<kbd>E</kbd> Call the carryall now (${h.load} spice)` : "";
}

function alertText(s: Snapshot): string {
  const { you, score, worm } = s;
  if (!you.alive) return `The desert takes you. Return in ${Math.ceil(you.respawn)} s\nNext: ${CLASSES[you.nextCls].name} (change with 1–${you.faction === "fremen" ? 6 : 5})`;
  if (you.interact > 0) return `${you.faction === "harkonnen" ? "Arming" : "Defusing"} ${Math.round(you.interact * 100)}%`;
  if (score.fuse > 0 && you.faction !== "worm") return `Atomic charge in the Sietch: ${Math.ceil(score.fuse)} s`;
  if (you.riding) return score.ride > 0 ? (score.ride >= MATCH.rideToWin ? "RIDE INTO THE FORTRESS" : "Hold your balance with A / D. The first rider steers") : "Hold on with A / D. You need a second rider!";
  if (you.rooted) return "Quicksand!";
  if (you.faction === "worm") return s.wormSelf?.driven ? `Driven into the deep: ${Math.ceil(s.wormSelf.driven)} s` : worm?.state === "ridden" ? "Riders on your back! Shake them off with A / D" : "";
  if (worm && !isRock(you.x, you.y) && Math.hypot(worm.x - you.x, worm.y - you.y) < 330 && worm.state !== "ridden") {
    const r = rockDistance(you.x, you.y);
    return Number.isFinite(r) ? `WORMSIGN — rock ${Math.round(r)} m away` : "WORMSIGN";
  }
  return "";
}

export function addFeed(msg: string) {
  const div = document.createElement("div");
  div.textContent = msg;
  div.addEventListener("animationend", () => div.remove());
  $("feed").append(div);
  while ($("feed").childElementCount > 7) $("feed").firstElementChild!.remove();
}

const NAMES: Record<Faction, string> = { harkonnen: "House Harkonnen", fremen: "The Fremen", worm: "Shai-Hulud" };

function table(rows: ScoreRow[], me: number): string {
  return (Object.keys(NAMES) as Faction[]).map((f) => {
    const list = rows.filter((r) => r.faction === f).sort((a, b) => b.kills + b.structures - a.kills - a.structures);
    return `<table><thead><tr><th>${NAMES[f]}</th><th>${f === "worm" ? "Eaten" : "Kills"}</th><th>${f === "worm" ? "Machines" : f === "fremen" ? "Destroyed" : ""}</th><th>${f === "worm" ? "" : "Deaths"}</th></tr></thead><tbody>`
      + list.map((r) => `<tr${r.id === me ? ' class="me"' : ""}><td>${esc(r.name)}<small>${r.bot ? "Bot" : CLASSES[r.cls].name}</small></td><td>${r.kills}</td><td>${f === "harkonnen" ? "" : r.structures}</td><td>${f === "worm" ? "" : r.deaths}</td></tr>`).join("")
      + "</tbody></table>";
  }).join("");
}

export function showBoard(rows: ScoreRow[] | null, me = 0) {
  const el = $("board");
  el.hidden = !rows;
  if (rows) el.innerHTML = table(rows, me);
}

export function showChronicle(end: GameEnd | null, restartIn = 0, me = 0, last = false) {
  const el = $("chronicle"), story = $("story");
  el.hidden = !end;
  if (!end) return;
  const title = { harkonnen: "House Harkonnen prevails", fremen: "The Fremen prevail", worm: "Shai-Hulud prevails" }[end.winner];
  story.innerHTML = `<h2>${title}</h2><p>${esc(end.reason)}</p><p id="countdown"></p><div class="awards">`
    + end.awards.map((a) => `<div><q>${esc(a.title)}</q><br>${esc(a.name)}: ${esc(a.detail)}</div>`).join("")
    + `</div><div class="tables">${table(end.board, me)}</div>`;
  const until = Date.now() + restartIn * 1000;
  const tick = () => {
    const line = document.getElementById("countdown");
    if (!line || el.hidden) return;
    line.textContent = last ? "That was the last round for today: the test server has used up its free playing time." : `The next round begins in ${Math.max(0, Math.ceil((until - Date.now()) / 1000))} s.`;
    setTimeout(tick, 500);
  };
  tick();
}

/** Lifetime numbers in the menu. */
export function showStats(s: Stats) {
  $("trial").hidden = s.left === undefined;
  if (s.left !== undefined) $("trial").textContent = `This is a test server with limited playing time per day, shared by everyone. Left today: ${Math.round(s.left * 100)}%`;
  const el = $("stats") as HTMLDetailsElement;
  el.hidden = s.matches === 0;
  if (!s.matches) return;
  const pct = (f: Faction) => Math.round((s.wins[f] / s.matches) * 100);
  $("statsbody").innerHTML = `<p>${s.matches} ${s.matches === 1 ? "match" : "matches"}, ${Math.round(s.minutes / s.matches)} minutes on average</p>`
    + (Object.keys(NAMES) as Faction[]).map((f) => `<div class="win" data-faction="${f}"><span>${NAMES[f]}</span><i style="--v:${pct(f) / 100}"></i><b>${pct(f)}%</b></div>`).join("")
    + (s.versus.matches ? `<p>With people on at least two sides (${s.versus.matches}): ${(Object.keys(NAMES) as Faction[]).map((f) => `${NAMES[f]} ${Math.round((s.versus.wins[f] / s.versus.matches) * 100)}%`).join(", ")}</p>` : "")
    + `<table><thead><tr><th>Class</th><th>Kills</th><th>Deaths</th></tr></thead><tbody>`
    + Object.entries(s.classes).sort((a, b) => b[1]!.kills - a[1]!.kills).map(([c, v]) => `<tr><td>${CLASSES[c as keyof typeof CLASSES].name}</td><td>${v!.kills}</td><td>${v!.deaths}</td></tr>`).join("")
    + `</tbody></table><p>Latest: ${s.recent.slice(0, 5).map((r) => `${NAMES[r.winner]} (${Math.round(r.minutes)} min, ${r.humans} of ${r.size ?? SIZE.standard} human)`).join(" · ")}</p>`;
}
