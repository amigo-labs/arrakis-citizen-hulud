import type { Faction } from "../shared/config.ts";
import { FREIGHTER, SIETCH } from "../shared/map.ts";
import type { Snapshot } from "../shared/protocol.ts";
import type { Key } from "../shared/text.ts";
import { t } from "./lang.ts";

interface Step { text: Key; done: (s: Snapshot, from: Snapshot) => boolean }

const moved = (d: number) => (s: Snapshot, from: Snapshot) => Math.hypot(s.you.x - from.you.x, s.you.y - from.you.y) > d;
const near = (s: Snapshot, p: { x: number; y: number }, d: number) => Math.hypot(s.you.x - p.x, s.you.y - p.y) < d;
const acted = (i: 0 | 1 | 2) => (s: Snapshot) => s.you.cd[i] > 0;

const STEPS: Record<Faction, Step[]> = {
  harkonnen: [
    { text: "Look around with the mouse, move with <kbd>W A S D</kbd>. <kbd>Shift</kbd> sprints.", done: moved(90) },
    { text: "Hold <kbd>Space</kbd> to fly with the jetpack. In the air you make no vibrations.", done: (s) => s.you.air && s.you.vz > 5 },
    { text: "<kbd>Q</kbd> switches your Holtzman shield. It stops bullets, but on sand it calls the worm. Try it.", done: (s) => s.you.shieldOn },
    { text: "Fire with the <kbd>left</kbd> mouse button, use your second weapon with the <kbd>right</kbd> one.", done: acted(0) },
    { text: "Use your class ability with <kbd>F</kbd>.", done: acted(2) },
    { text: "Harvesters win the game. Follow an orange marker and guard one until the carryall lifts it out.", done: (s) => s.units.some((u) => u.kind === "harvester" && near(s, u, 180)) },
    { text: "If the worm comes, run for rock: it cannot follow you there. The meter “Worm attraction” warns you.", done: () => false },
  ],
  fremen: [
    { text: "Look around with the mouse, move with <kbd>W A S D</kbd>.", done: moved(90) },
    { text: "Hold <kbd>Shift</kbd> on sand to ski. Slide down dunes to get fast and stay silent.", done: (s) => s.players.some((p) => p.id === s.you.id && p.ski) && Math.hypot(s.you.vx, s.you.vy) > 90 },
    { text: "Attack with the <kbd>left</kbd> mouse button, use your second weapon with the <kbd>right</kbd> one.", done: (s) => s.you.cd[1] > 0 || s.fx.some((f) => (f.k === "shot" || f.k === "melee") && near(s, f, 25)) },
    { text: "Use your class ability with <kbd>F</kbd>.", done: acted(2) },
    { text: "Blue ripples at the edge of the screen show where the sand trembles. Up means straight ahead.", done: (s, from) => from.time - s.time > 9 },
    { text: "Follow a pale marker to a command outpost. All three have to fall. The freighter holds satchels against them.", done: (s) => near(s, FREIGHTER, 90) || s.units.some((u) => u.kind === "outpost" && near(s, u, 260)) },
    { text: "Or ride Shai-Hulud: two Sandriders latch on with <kbd>F</kbd> and steer him into the fortress. Your Sietch lies in the south-east.", done: (s) => s.you.riding || near(s, SIETCH, 10) },
  ],
  worm: [
    { text: "You feel the desert instead of seeing it. Steer by turning the view with the mouse.", done: moved(260) },
    { text: "Rings are vibrations: blue is quiet, orange is loud. Red, hatched rock is closed to you.", done: (s, from) => from.time - s.time > 8 },
    { text: "Hold <kbd>Space</kbd> to dive. Depth builds momentum, and momentum reaches flyers.", done: (s) => (s.wormSelf?.momentum ?? 0) > 0.45 },
    { text: "Get under your prey and breach with the <kbd>left</kbd> mouse button. The ring around your head shows the maw.", done: (s) => s.worm?.state === "breach" },
    { text: "<kbd>Right</kbd> button: Dune Surge, a wave that throws people off their feet.", done: (s) => (s.wormSelf?.surgeCd ?? 0) > 0 },
    { text: "Food makes you grow. If someone climbs your back, shake them off with <kbd>A</kbd> and <kbd>D</kbd>.", done: () => false },
  ],
};

const HOLD = 14_000;

/** Short first-match lessons; each one goes away as soon as the player has done it. */
export class Coach {
  private step = 0;
  private from: Snapshot | null = null;
  private since = 0;
  private faction: Faction = "harkonnen";
  private active = false;

  constructor(private el: HTMLElement) {}

  private get key() { return `arrakis-coach-${this.faction}`; }

  begin(faction: Faction, force = false) {
    this.faction = faction;
    let done = false;
    try { done = localStorage.getItem(this.key) === "done"; } catch { /* private mode */ }
    this.active = force || !done;
    this.step = 0; this.from = null;
    this.show();
  }

  skip() {
    this.active = false;
    try { localStorage.setItem(this.key, "done"); } catch { /* private mode */ }
    this.show();
  }

  stop() { this.active = false; this.show(); }

  private show() {
    const s = STEPS[this.faction];
    this.el.hidden = !this.active;
    if (this.active) this.el.innerHTML = `<b>${this.step + 1} / ${s.length}</b><span>${t(s[this.step].text)}</span><small><kbd>H</kbd> ${t("hides the lessons")}</small>`;
  }

  update(s: Snapshot, now: number) {
    if (!this.active || (!s.you.alive && s.you.faction !== "worm")) return;
    // A new round starts the clock again, so what a lesson has measured so far means nothing any more.
    if (!this.from || s.tick < this.from.tick) { this.from = s; this.since = now; }
    const steps = STEPS[this.faction], last = this.step === steps.length - 1;
    // Everything stays long enough to be read; the last lesson leaves by itself.
    if (now - this.since < 2500 || !(steps[this.step].done(s, this.from) || (last && now - this.since > HOLD))) return;
    if (last) return this.skip();
    this.step++;
    this.from = s; this.since = now;
    this.show();
  }
}
