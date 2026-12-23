import { CLASSES, MATCH } from "../shared/config.ts";
import { isRock } from "../shared/map.ts";
import type { GameEnd, Snapshot } from "../shared/protocol.ts";
import { rockDistance } from "./render.ts";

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

const mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

export function updateHud(s: Snapshot) {
  const { you, score } = s;
  const def = CLASSES[you.cls];
  $("clock").textContent = mmss(s.time);
  const quota = `Spice ${score.quota.toLocaleString("en")} / ${MATCH.quota.toLocaleString("en")}`;
  const d = MATCH.devour;
  setHtml("objective",
    you.faction === "harkonnen" ? `${quota} · Outposts ${score.outposts} / 3 · Worm stage ${score.wormStage}`
    : you.faction === "fremen" ? `Outposts standing ${score.outposts} / 3${score.ride > 0 ? ` · Ride ${Math.floor(score.ride)} / ${MATCH.rideToWin} s` : ""} · ${quota}`
    : `Soldiers ${score.soldiers} / ${d.soldiers} · Harvesters ${score.harvesters} / ${d.harvesters} · Ornithopters ${score.ornithopters} / ${d.ornithopters} · ${quota}`);

  if (you.faction === "worm" && s.wormSelf) {
    const w = s.wormSelf;
    setHtml("bars",
      bar(`Growth stage ${score.wormStage} · ${[80, 200, 400][score.wormStage - 1]} m`, `${w.hp} / ${w.maxHp}`, w.hp / w.maxHp)
      + bar("Dive momentum", w.momentum >= 0.6 ? "reaches the sky" : "", w.momentum, w.momentum >= 0.6 ? "#ffe0a0" : undefined));
    setHtml("slots",
      slot("Left mouse", "Breach", w.breachCd) + slot("Right mouse", "Dune Surge", w.surgeCd) + slot("Space", "Dive", 0)
      + slot("F", score.wormStage < 3 ? "Vortex (stage 3)" : "Sand Vortex", w.vortexCd, score.wormStage === 3)
      + slot("On breach", score.wormStage < 2 ? "Static (stage 2)" : "Static Discharge", w.staticCd, score.wormStage >= 2));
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
  $("map").hidden = you.faction !== "harkonnen";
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

export function showChronicle(end: GameEnd | null, restartIn = 0) {
  const el = $("chronicle");
  el.hidden = !end;
  if (!end) return;
  const title = { harkonnen: "House Harkonnen prevails", fremen: "The Fremen prevail", worm: "Shai-Hulud prevails" }[end.winner];
  el.innerHTML = `<h2>${title}</h2><p>${esc(end.reason)}</p>`
    + end.awards.map((a) => `<div><q>${esc(a.title)}</q><br>${esc(a.name)}: ${esc(a.detail)}</div>`).join("")
    + `<p>The next round begins in ${restartIn} s.</p>`;
}
