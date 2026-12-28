import { WORM } from "./config.ts";
import { FORTRESS, H, W, angleDiff, clamp, dist, isRock, nearest, type Vec2 } from "./map.ts";
import type { Input, WormState } from "./protocol.ts";

/** Everything the worm's movement depends on. Runs identically on the server and in client prediction. */
export interface Burrower {
  x: number; y: number; angle: number; trail: Vec2[];
  state: WormState; t: number; momentum: number; stage: number;
  /** When it may breach again, on the same clock as the `now` of `steerWorm`. */
  breachAt: number;
}

/** Turns the worm and moves it on from state to state. Returns the speed for this tick and what it has just begun. */
export function steerWorm(w: Burrower, input: Input, now: number, thumpers: Vec2[], riders: number, dt: number): { speed: number; event?: "telegraph" | "bite" } {
  // Steering: A/D if pressed, otherwise towards the cursor.
  const steer = Math.abs(input.mx) > 0.1
    ? clamp(input.mx, -1, 1)
    : clamp(angleDiff(w.angle, input.aim) * 3, -1, 1);
  if (w.state !== "breach" && !(w.state === "ridden" && riders === 2)) w.angle += steer * WORM.turn[w.stage - 1] * dt;

  switch (w.state) {
    case "under": {
      const thumper = thumpers.filter((d) => dist(d, w) < WORM.thumperRange).sort((a, b) => dist(a, w) - dist(b, w))[0];
      if (thumper && dist(thumper, w) > 30) {
        const pull = clamp(angleDiff(w.angle, Math.atan2(thumper.y - w.y, thumper.x - w.x)), -1, 1);
        w.angle += pull * WORM.thumperPull * dt;
      }
      const speed = input.jump ? WORM.diveSpeed : input.my > 0.5 ? WORM.speed * 0.5 : WORM.speed;
      w.momentum = clamp(w.momentum + (input.jump ? 0.4 : -0.08) * dt, 0, 1);
      if (!input.fire || now < w.breachAt || isRock(w.x, w.y)) return { speed };
      w.state = "telegraph"; w.t = WORM.telegraph;
      return { speed, event: "telegraph" };
    }
    case "telegraph":
      if (w.t > 0) return { speed: WORM.telegraphSpeed };
      w.state = "breach"; w.t = WORM.breach;
      return { speed: WORM.telegraphSpeed, event: "bite" };
    case "breach":
      if (w.t <= 0) { w.state = "recover"; w.t = WORM.recover; w.momentum = 0; }
      return { speed: WORM.breachSpeed * 0.4 };
    case "recover":
      if (w.t <= 0) { w.state = "under"; w.breachAt = now + WORM.breachCd; }
      return { speed: 110 };
    case "driven":
      if (w.t <= 0) { w.state = "under"; w.breachAt = now + 1; }
      return { speed: WORM.speed };
    case "ridden":
      return { speed: riders === 2 ? WORM.riddenSpeed : 100 };
  }
}

/** Heading offsets to try, nearest first. Fine steps, or the worm twitches from side to side along a rock. */
const SLIDE = [0, ...Array.from({ length: 31 }, (_, i) => (i + 1) / 10).flatMap((o) => [o, -o]), Math.PI];

/** Moves the head along its heading, around rock, and drags the body behind it. */
export function crawl(w: Burrower, speed: number, fortressOpen: boolean, dt: number) {
  advance(w, speed, fortressOpen, dt);
  const n = 6 + w.stage * 6;
  const gap = WORM.length[w.stage - 1] / n;
  while (w.trail.length < n) {
    const last = w.trail[w.trail.length - 1] ?? w;
    w.trail.push({ x: last.x - Math.cos(w.angle) * 0.1, y: last.y - Math.sin(w.angle) * 0.1 });
  }
  let prev: Vec2 = w;
  for (const s of w.trail) {
    const d = dist(prev, s);
    if (d > gap) {
      s.x = prev.x + ((s.x - prev.x) / d) * gap;
      s.y = prev.y + ((s.y - prev.y) / d) * gap;
    }
    prev = s;
  }
}

function advance(w: Burrower, speed: number, fortressOpen: boolean, dt: number) {
  if (isRock(w.x, w.y) && !fortressOpen) {
    // A ride onto the fortress rock was broken off: the worm grinds its way back to the sand.
    const out = nearest("sand", w.x, w.y, 700);
    const d = out ? dist(w, out) : 0;
    if (!out || d < 1) return;
    const v = Math.min(d, speed * dt);
    w.angle = Math.atan2(out.y - w.y, out.x - w.x);
    w.x += ((out.x - w.x) / d) * v; w.y += ((out.y - w.y) / d) * v;
    return;
  }
  const blocked = (x: number, y: number) =>
    x < 20 || y < 20 || x > W - 20 || y > H - 20 || (isRock(x, y) && !(fortressOpen && dist({ x, y }, FORTRESS) < 560));
  // Slide along rock: take the free direction closest to the heading. The way back is always
  // free, so the worm can never wedge itself.
  const nose = 22;
  for (const o of SLIDE) {
    const a = w.angle + o;
    const v = speed * dt * Math.max(0.6, 1 - Math.abs(o));
    const cx = Math.cos(a), cy = Math.sin(a);
    if (blocked(w.x + cx * v, w.y + cy * v) || blocked(w.x + cx * (v + nose), w.y + cy * (v + nose))) continue;
    w.x += cx * v; w.y += cy * v;
    // It faces where it goes. If it kept facing the rock, it would jump between both directions.
    w.angle += o;
    return;
  }
}

/** Below ground, seen from the surface. */
export const HIDDEN = -75;
/** Each part of the body flies the arc of the head, later by its distance over this. */
export const LAG = 150;

/** Height of the middle of the head above the sand over the course of a breach: a long leap and a dive. Drawn and hit alike. */
export function leap(w: Pick<Burrower, "state" | "t" | "momentum">): number {
  switch (w.state) {
    case "telegraph": return HIDDEN + (1 - w.t / WORM.telegraph) * 45;
    case "breach": case "recover": {
      const k = (w.state === "breach" ? WORM.breach - w.t : WORM.breach + WORM.recover - w.t) / (WORM.breach + WORM.recover);
      return -30 + Math.sin(Math.PI * Math.min(1, k * 1.08)) * (95 + w.momentum * 75);
    }
    case "ridden": return 5;
    default: return HIDDEN;
  }
}
