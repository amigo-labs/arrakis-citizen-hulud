import { CLASSES, MATCH, MOVE, ORNI, SIZE, type Faction, type Goals } from "../shared/config.ts";
import { SIETCH, isRock, nearest } from "../shared/map.ts";
import type { GameEnd, ScoreRow, Snapshot, Stats } from "../shared/protocol.ts";
import type { Key } from "../shared/text.ts";
import { known, nameOf, num, read, t } from "./lang.ts";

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

/** Is somebody aiming at a worm that nothing can hurt right now? */
export const futile = ({ you, worm }: Snapshot, aim: { x: number; y: number }) =>
  !!worm && you.alive && !you.riding && you.faction !== "worm" && ["under", "telegraph", "driven"].includes(worm.state) && Math.hypot(worm.x - aim.x, worm.y - aim.y) < 75;

/** `wasted`: shots have just gone into the sand above the worm. */
export function updateHud(s: Snapshot, goals: Goals, wasted = false) {
  const { you, score } = s;
  const def = CLASSES[you.cls];
  $("clock").textContent = mmss(s.time);
  const quota = t("Spice {0} / {1}", score.quota, goals.quota);
  setHtml("objective",
    you.faction === "harkonnen" ? [quota, t("Outposts {0} / 3", score.outposts), t("Worm stage {0}", score.wormStage)].join(" · ")
    : you.faction === "fremen" ? [t("Outposts standing {0} / 3", score.outposts), ...(score.ride > 0 ? [t("Ride {0} / {1} s", Math.floor(score.ride), MATCH.rideToWin)] : []), quota].join(" · ")
    : [t("Soldiers {0} / {1}", score.soldiers, goals.soldiers), t("Harvesters {0} / {1}", score.harvesters, MATCH.devourHarvesters),
        ...(goals.ornithopters ? [t("Ornithopters {0} / {1}", score.ornithopters, goals.ornithopters)] : []), quota].join(" · "));

  if (you.faction === "worm" && s.wormSelf) {
    const w = s.wormSelf;
    setHtml("bars",
      bar(t("Growth stage {0} · {1} m", score.wormStage, [80, 200, 400][score.wormStage - 1]), `${w.hp} / ${w.maxHp}`, w.hp / w.maxHp)
      + bar(t("Dive momentum"), w.momentum >= 0.6 ? t("reaches the sky") : "", w.momentum, w.momentum >= 0.6 ? "#ffe0a0" : undefined));
    setHtml("slots",
      slot(t("Left mouse"), t("Breach"), w.breachCd) + slot(t("Right mouse"), t("Dune Surge"), w.surgeCd) + slot(t("Space"), t("Dive"), 0)
      + slot("F", t(score.wormStage < 3 ? "Vortex (stage 3)" : "Sand Vortex"), w.vortexCd, score.wormStage === 3)
      + slot(t("On breach"), t(score.wormStage < 2 ? "Static (stage 2)" : "Static Discharge"), w.staticCd, score.wormStage >= 2));
  } else if (you.mount) {
    const craft = s.units.find((u) => u.id === you.mount);
    setHtml("bars", bar(t("Ornithopter"), craft ? `${craft.hp} / ${craft.maxHp}` : "", craft ? craft.hp / craft.maxHp : 0)
      + bar(t("Flight time"), `${Math.ceil(craft?.timer ?? 0)} s`, (craft?.timer ?? 0) / ORNI.flightTime, "#d9a441"));
    setHtml("slots", slot(t("Left mouse"), t("Gatling gun"), 0) + slot(t("Right mouse"), t("Rocket"), you.cd[1]) + slot(t("Space"), t("Climb"), 0) + slot(t("Shift"), t("Descend"), 0) + slot("E", t("Bail out"), 0));
  } else {
    let bars = bar(t(def.name), `${you.hp} / ${you.maxHp}`, you.hp / you.maxHp, "#c9563c");
    if (you.faction === "harkonnen") {
      const danger = t(you.seismic > 0.66 ? "CRITICAL" : you.seismic > 0.25 ? "RISING" : "LOW");
      bars += bar(t("Holtzman shield"), you.shieldOff > 0 ? t("offline {0} s", Math.ceil(you.shieldOff)) : you.shieldOn ? t("ON") : score.generatorDown > 0 ? t("no recharge {0} s", Math.ceil(score.generatorDown)) : t("off"), you.shield / 100)
        + bar(t("Jetpack fuel"), "", you.fuel / 100, "#d9a441")
        + bar(t("Heat in the armour"), you.heat > MOVE.hot ? t("too hot to sprint") : "", you.heat / 100, you.heat > MOVE.hot ? "#ff4a2a" : "#b9763a")
        + bar(t("Worm attraction"), danger, you.seismic, you.seismic > 0.66 ? "#ff4a2a" : "#d98a41");
    }
    if (you.buff > 0) bars += bar(t("Smuggler tech: +50% damage"), `${Math.ceil(you.buff)} s`, you.buff / 25);
    setHtml("bars", bars);
    setHtml("slots",
      slot(t("Left mouse"), t(def.primary.name), 0) + slot(t("Right mouse"), t(def.secondary.name), you.cd[1]) + slot("F", t(def.ability.name), you.cd[2])
      + (you.faction === "harkonnen" ? slot("Q", t("Shield"), you.shieldOff) + slot(t("Space"), t("Jetpack"), 0, you.fuel > 12) : slot(t("Shift"), t("Sand-ski"), 0, !isRock(you.x, you.y))
        + (you.satchels > 0 ? slot("G", t("Satchel ×{0}", you.satchels), 0) : you.cls === "saboteur" ? slot("G", t("Smoke Grenade"), you.smokeCd) : "")));
  }
  $("alert").textContent = [alertText(s), wasted && s.you.alive ? t("Under the sand nothing can hurt Shai-Hulud. Fire when it breaks the surface!") : ""].filter(Boolean).join("\n");
  setHtml("prompt", promptText(s));
  $("map").hidden = you.faction !== "harkonnen";
}

/** What E would do right here. */
function promptText(s: Snapshot): string {
  const { you } = s;
  if (!you.alive || you.faction === "worm" || you.mount || you.riding || you.interact > 0) return "";
  const near = (p: { x: number; y: number }, d: number) => Math.hypot(p.x - you.x, p.y - you.y) < d;
  if (near(SIETCH, 45)) {
    if (you.faction === "harkonnen" && s.score.fuse === 0) return t("Hold <kbd>E</kbd> to arm the atomic charge");
    if (you.faction === "fremen" && s.score.fuse > 0) return t("Hold <kbd>E</kbd> to defuse the charge");
  }
  if (you.faction !== "harkonnen") return "";
  if (s.units.some((u) => u.kind === "ornithopter" && !u.pilot && near(u, ORNI.boardRange + 30))) return t("<kbd>E</kbd> Fly the ornithopter");
  const h = s.units.find((u) => u.kind === "harvester" && u.state === "harvest" && u.load > 100 && near(u, 80));
  return h ? t("<kbd>E</kbd> Call the carryall now ({0} spice)", h.load) : "";
}

function alertText(s: Snapshot): string {
  const { you, score, worm } = s;
  if (!you.alive) return `${t("The desert takes you. Return in {0} s", Math.ceil(you.respawn))}\n${t("Next: {0} (change with 1–{1})", [CLASSES[you.nextCls].name], you.faction === "fremen" ? 6 : 5)}`;
  if (you.interact > 0) return t(you.faction === "harkonnen" ? "Arming {0}%" : "Defusing {0}%", Math.round(you.interact * 100));
  if (score.fuse > 0 && you.faction !== "worm") return t("Atomic charge in the Sietch: {0} s", Math.ceil(score.fuse));
  if (you.riding) return t(score.ride >= MATCH.rideToWin ? "RIDE INTO THE FORTRESS" : score.ride > 0 ? "Hold your balance with A / D. The first rider steers" : "Hold on with A / D. You need a second rider!");
  if (you.rooted) return t("Quicksand!");
  if (you.faction === "worm") return s.wormSelf?.driven ? t("Driven into the deep: {0} s", Math.ceil(s.wormSelf.driven)) : worm?.state === "ridden" ? t("Riders on your back! Shake them off with A / D") : "";
  if (worm && !isRock(you.x, you.y) && Math.hypot(worm.x - you.x, worm.y - you.y) < 330 && worm.state !== "ridden") {
    const r = rockDistance(you.x, you.y);
    return Number.isFinite(r) ? t("WORMSIGN — rock {0} m away", Math.round(r)) : t("WORMSIGN");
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

const NAMES: Record<Faction, Key> = { harkonnen: "House Harkonnen", fremen: "The Fremen", worm: "Shai-Hulud" };

function table(rows: ScoreRow[], me: number): string {
  return (Object.keys(NAMES) as Faction[]).map((f) => {
    const list = rows.filter((r) => r.faction === f).sort((a, b) => b.kills + b.structures - a.kills - a.structures);
    return `<table><thead><tr><th>${t(NAMES[f])}</th><th>${t(f === "worm" ? "Eaten" : "Kills")}</th><th>${f === "worm" ? t("Machines") : f === "fremen" ? t("Destroyed") : ""}</th><th>${f === "worm" ? "" : t("Deaths")}</th></tr></thead><tbody>`
      + list.map((r) => `<tr${r.id === me ? ' class="me"' : ""}><td>${esc(nameOf(r))}<small>${t(r.bot ? "Bot" : CLASSES[r.cls].name)}</small></td><td>${r.kills}</td><td>${f === "harkonnen" ? "" : r.structures}</td><td>${f === "worm" ? "" : r.deaths}</td></tr>`).join("")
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
  const title = t(({ harkonnen: "House Harkonnen prevails", fremen: "The Fremen prevail", worm: "Shai-Hulud prevails" } as const)[end.winner]);
  story.innerHTML = `<h2>${title}</h2><p>${esc(t(end.reason))}</p><p id="countdown"></p><div class="awards">`
    + end.awards.map((a) => `<div><q>${esc(t(a.title))}</q><br>${esc(Array.isArray(a.name) ? known(a.name[0]) : String(a.name))}: ${esc(read(a.detail))}</div>`).join("")
    + `</div><div class="tables">${table(end.board, me)}</div>`;
  const until = Date.now() + restartIn * 1000;
  const tick = () => {
    const line = document.getElementById("countdown");
    if (!line || el.hidden) return;
    line.textContent = last ? t("That was the last round for today: the test server has used up its free playing time.") : t("The next round begins in {0} s.", Math.max(0, Math.ceil((until - Date.now()) / 1000)));
    setTimeout(tick, 500);
  };
  tick();
}

/** Lifetime numbers in the menu. */
export function showStats(s: Stats) {
  $("trial").hidden = s.left === undefined;
  if (s.left !== undefined) $("trial").textContent = t("Test server, for everyone together: {0}% of today's playing time left", Math.round(s.left * 100));
  const el = $("stats") as HTMLDetailsElement;
  el.hidden = s.matches === 0;
  if (!s.matches) return;
  const pct = (f: Faction) => Math.round((s.wins[f] / s.matches) * 100);
  $("statsbody").innerHTML = `<p>${s.matches === 1 ? t("1 match, {0} minutes", Math.round(s.minutes)) : t("{0} matches, {1} minutes on average", s.matches, Math.round(s.minutes / s.matches))}</p>`
    + (Object.keys(NAMES) as Faction[]).map((f) => `<div class="win" data-faction="${f}"><span>${t(NAMES[f])}</span><i style="--v:${pct(f) / 100}"></i><b>${pct(f)}%</b></div>`).join("")
    + (s.versus.matches ? `<p>${t("With people on at least two sides ({0}): {1}", s.versus.matches, (Object.keys(NAMES) as Faction[]).map((f) => `${t(NAMES[f])} ${Math.round((s.versus.wins[f] / s.versus.matches) * 100)}%`).join(", "))}</p>` : "")
    + `<table><thead><tr><th>${t("Class")}</th><th>${t("Kills")}</th><th>${t("Deaths")}</th></tr></thead><tbody>`
    + Object.entries(s.classes).sort((a, b) => b[1]!.kills - a[1]!.kills).map(([c, v]) => `<tr><td>${t(CLASSES[c as keyof typeof CLASSES].name)}</td><td>${num(v!.kills)}</td><td>${num(v!.deaths)}</td></tr>`).join("")
    + `</tbody></table><p>${t("Latest: {0}", s.recent.slice(0, 5).map((r) => t("{0} ({1} min, {2} of {3} human)", [NAMES[r.winner]], Math.round(r.minutes), r.humans, r.size ?? SIZE.standard)).join(" · "))}</p>`;
}
