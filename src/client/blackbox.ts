import { CLASSES } from "../shared/config.ts";
import type { Snapshot } from "../shared/protocol.ts";

/** What automatic reports are about. The same wording every time, so the server can count them. */
export const TROUBLE = {
  stutter: "The picture stutters", slow: "Fewer than 30 frames per second", late: "Snapshots arrive late",
  lost: "The connection was lost", back: "The server moves the player back", blunt: "Shots on target have no effect",
} as const;
export type Trouble = (typeof TROUBLE)[keyof typeof TROUBLE];

/** Seconds that a report looks back. */
const KEEP = 30;
const MINUTE = 60_000;

/** Is a player with a gun aiming at an enemy within easy reach? `aim` is where the crosshair meets something. */
export function onTarget({ you, worm, players }: Snapshot, aim: { x: number; y: number }): "worm" | "soldier" | "" {
  const gun = CLASSES[you.cls].primary;
  if (you.faction === "worm" || !you.alive || you.mount || you.riding || gun.kind !== "hitscan") return "";
  if (Math.hypot(aim.x - you.x, aim.y - you.y) > gun.range * 0.7) return "";
  const near = (x: number, y: number, r: number) => Math.hypot(x - aim.x, y - aim.y) < r;
  if (worm && (worm.state === "breach" || worm.state === "recover") && (near(worm.x, worm.y, 24) || worm.body.some((x, i) => i % 2 === 0 && near(x, worm.body[i + 1], 24)))) return "worm";
  return players.some((p) => p.faction !== you.faction && !p.mounted && near(p.x, p.y, 8)) ? "soldier" : "";
}

/** Remembers the last seconds of play in numbers, without names, and notices by itself when something is wrong. */
export class BlackBox {
  private lines: string[] = [];
  private second = NaN;
  private frames = 0; private worst = 0; private snaps = 0; private gap = 0;
  private events: string[] = [];
  private last = NaN;
  private drawn = 0;
  private state = "";
  private times = new Map<Trouble, number[]>();
  private slow = 0;
  private blunt = 0;

  constructor(private report: (what: Trouble) => void) {}

  /** A new match, a hidden tab or the menu: gaps from now on mean nothing. */
  rest() { this.second = this.last = NaN; this.frames = this.worst = this.snaps = this.gap = this.slow = this.blunt = 0; this.times.clear(); }

  log() { return this.lines.join("\n"); }
  note(event: string) { if (this.events.length < 6) this.events.push(event); }

  /** Reports what has happened `limit` times within a minute. */
  private count(what: Trouble, now: number, limit: number) {
    const t = (this.times.get(what) ?? []).filter((at) => now - at < MINUTE);
    t.push(now);
    this.times.set(what, t);
    if (t.length < limit) return;
    this.times.delete(what);
    this.note(what);
    this.close();
    this.report(what);
  }

  /** `ms`: how long the picture before this one stood. */
  frame(now: number, ms: number) {
    this.drawn = now;
    if (Number.isNaN(this.second)) { this.second = now; return; }
    this.frames++;
    this.worst = Math.max(this.worst, ms);
    if (ms > 250) this.count(TROUBLE.stutter, now, 3);
    if (now - this.second < 1000) return;
    const fps = (this.frames * 1000) / (now - this.second);
    this.close(fps);
    this.second = now;
    this.slow = fps < 30 ? this.slow + 1 : 0;
    // Long enough for the automatic graphics to have done what they can.
    if (this.slow === 25) this.count(TROUBLE.slow, now, 1);
  }

  /** Writes down what has gathered in this second. */
  private close(fps = NaN) {
    this.lines.push(`${Number.isNaN(fps) ? "now" : `${Math.round(fps)} fps`}, worst ${Math.round(this.worst)} ms, ${this.snaps} snapshots, gap ${Math.round(this.gap)} ms, ${this.state}${this.events.length ? ` | ${this.events.join(", ")}` : ""}`);
    if (this.lines.length > KEEP) this.lines.shift();
    this.frames = this.worst = this.snaps = this.gap = 0;
    this.events = [];
  }

  /** `target`: what the player is firing at right now, if anything. */
  snapshot(s: Snapshot, now: number, target: string) {
    const { you, worm } = s, gap = now - this.last;
    this.last = now;
    this.snaps++;
    this.state = `${you.cls} ${you.alive ? Math.ceil(you.hp) : "dead"} at ${Math.round(you.x)},${Math.round(you.y)},${Math.round(you.z)}${worm ? ` worm ${worm.state} ${Math.round(worm.x)},${Math.round(worm.y)}` : ""}`;
    if (gap > this.gap) this.gap = gap;
    // While the page itself stands still, nothing can arrive: that is a stutter, not the network.
    if (gap > 700 && Math.max(this.worst, now - this.drawn) < gap / 2) this.count(TROUBLE.late, now, 3);
    if (you.hit) { this.blunt = 0; this.note(`hit ${you.hit}`); }
    else if (target) {
      // Three seconds of steady fire are enough for every gun and every bad aim.
      if (++this.blunt % 20 === 1) this.note(`fires at ${target}`);
      if (this.blunt === 60) { this.count(TROUBLE.blunt, now, 1); this.blunt = 0; }
    }
  }

  /** The prediction and the server disagreed by this much. */
  jump(d: number, now: number) { this.note(`moved back ${Math.round(d)}`); this.count(TROUBLE.back, now, 4); }
  lost(now: number) { this.count(TROUBLE.lost, now, 1); this.last = NaN; }
}
