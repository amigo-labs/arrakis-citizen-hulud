import { BALLISTICS, GEAR, MOVE, type Faction } from "./config.ts";
import { H, W, clamp, collideWalls, ground, inSietch, isRock, slope } from "./map.ts";
import type { Input } from "./protocol.ts";

/** Everything infantry movement depends on. Runs identically on the server and in client prediction. */
export interface Body {
  faction: Faction;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  fuel: number; air: boolean; ski: boolean;
  /** Harkonnen armour, 0 to 100. */
  heat: number;
  dash: boolean; rooted: boolean;
}

/** How much the shooter's own movement widens the spread of a gun. The crosshair shows the same. */
export function unsteady(b: { vx: number; vy: number; air: boolean }): number {
  if (b.air) return BALLISTICS.air;
  return BALLISTICS.still + (BALLISTICS.running - BALLISTICS.still) * Math.min(1, Math.hypot(b.vx, b.vy) / MOVE.harkSprint);
}

/** One movement tick. Returns true on a landing, which the worm can feel. */
export function moveBody(b: Body, input: Input, dt: number): boolean {
  const len = Math.hypot(input.mx, input.my);
  const mx = len > 1 ? input.mx / len : input.mx;
  const my = len > 1 ? input.my / len : input.my;
  const floor = ground(b.x, b.y);
  const wasAir = b.air;
  let speed: number;

  if (b.faction === "harkonnen") {
    // Needs a small reserve to lift off, so an empty tank does not flicker.
    const thrust = input.jump && !b.rooted && !inSietch(b.x, b.y) && (wasAir ? b.fuel > 0 : b.fuel > 12);
    b.fuel = clamp(b.fuel + (thrust ? -MOVE.fuelDrain : wasAir ? 0 : MOVE.fuelRegen) * dt, 0, 100);
    if (thrust) {
      const lift = b.z - floor < MOVE.ceiling ? MOVE.climb : -6;
      b.vz += clamp(lift - b.vz, -MOVE.thrust * dt, MOVE.thrust * dt);
    }
    if (!thrust || inSietch(b.x, b.y)) b.vz -= MOVE.gravity * dt;
    const sprint = !wasAir && input.shift && len > 0.1;
    speed = wasAir ? MOVE.harkJet : MOVE.harkWalk;
    if (sprint) speed += (MOVE.harkSprint - MOVE.harkWalk) * (1 - clamp((b.heat - MOVE.hot) / (100 - MOVE.hot), 0, 1));
    b.heat = clamp(b.heat + (sprint ? MOVE.heat : -MOVE.cool) * dt, 0, 100);
  } else {
    b.vz -= MOVE.gravity * dt;
    speed = b.dash ? MOVE.fremenDash : MOVE.fremenWalk;
  }
  // Suspensors (and dune craft) break every fall.
  b.vz = Math.max(b.vz, -MOVE.maxFall);

  b.ski = b.faction === "fremen" && input.shift && !b.rooted && !isRock(b.x, b.y);
  if (b.ski) {
    if (!wasAir) {
      const g = slope(b.x, b.y);
      b.vx += (-g.x * MOVE.skiGravity + mx * 75) * dt;
      b.vy += (-g.y * MOVE.skiGravity + my * 75) * dt;
      const drag = Math.exp(-MOVE.skiDrag * dt);
      b.vx *= drag; b.vy *= drag;
    }
    const v = Math.hypot(b.vx, b.vy);
    if (v > MOVE.skiMax) { b.vx *= MOVE.skiMax / v; b.vy *= MOVE.skiMax / v; }
  } else {
    if (b.rooted) speed *= 0.08;
    // Climbing a dune or a rock face takes time; downhill the feet run by themselves.
    if (!wasAir && len > 0.1) {
      const g = slope(b.x, b.y);
      speed *= clamp(1 - (g.x * mx + g.y * my) * MOVE.uphill, MOVE.steepest, MOVE.downhill);
    }
    // Knockback decays through the same easing that drives normal movement.
    const v = Math.hypot(b.vx, b.vy);
    const k = 1 - Math.exp(-(wasAir ? 3 : v > speed + 40 ? 4 : 9) * dt);
    b.vx += (mx * speed - b.vx) * k;
    b.vy += (my * speed - b.vy) * k;
  }

  b.z += b.vz * dt;
  // Small steps: a boosted body covers more than a wall's thickness in one tick.
  const steps = Math.max(1, Math.ceil((Math.hypot(b.vx, b.vy) * dt) / 6));
  for (let i = 0; i < steps; i++) {
    b.x = clamp(b.x + (b.vx * dt) / steps, 8, W - 8);
    b.y = clamp(b.y + (b.vy * dt) / steps, 8, H - 8);
    collideWalls(b, GEAR.radius);
  }

  const under = ground(b.x, b.y);
  // Walking downhill keeps contact; only real leaps and ledges count as airborne.
  if (b.z <= under || (!wasAir && b.vz <= 0 && b.z - under < 7)) {
    b.z = under;
    b.vz = 0;
    b.air = false;
  } else {
    b.air = true;
  }
  return wasAir && !b.air;
}
