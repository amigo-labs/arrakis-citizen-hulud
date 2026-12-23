import { MATCH, MOVE, NOISE, SHIELD } from "../shared/config.ts";
import { H, W, clamp, isRock, slope } from "../shared/map.ts";
import { canSee, stepCombat } from "./combat.ts";
import { stepEconomy } from "./economy.ts";
import { stepWorm } from "./worm.ts";
import type { Player, Sim } from "./state.ts";

function stepInfantry(sim: Sim, p: Player, dt: number) {
  const input = sim.input(p);
  p.aim = input.aim;
  if (p.riding) return;

  const len = Math.hypot(input.mx, input.my);
  const mx = len > 1 ? input.mx / len : input.mx;
  const my = len > 1 ? input.my / len : input.my;
  const onRock = isRock(p.x, p.y);
  const rooted = sim.time < p.rootUntil;
  const jammed = sim.inStorm(p.x, p.y);
  let speed = 0;

  if (p.faction === "harkonnen") {
    const over = sim.time < p.overUntil;
    p.shieldOn = over || (input.shield && !jammed && sim.time >= p.shieldOffUntil && p.shield > 5);
    if (!p.shieldOn && sim.time >= p.shieldOffUntil && sim.generatorAt === 0) p.shield = Math.min(100, p.shield + SHIELD.regen * dt);

    const wasAir = p.air;
    // Needs a small reserve to lift off, so an empty tank does not flicker.
    p.air = input.jump && !rooted && (wasAir ? p.fuel > 0 : p.fuel > 12);
    p.fuel = clamp(p.fuel + (p.air ? -MOVE.fuelDrain : MOVE.fuelRegen) * dt, 0, 100);
    if (wasAir && !p.air) sim.addVibration(p.x, p.y, NOISE.landingPulse);

    speed = p.air ? MOVE.harkJet : input.shift ? MOVE.harkSprint : MOVE.harkWalk;
    if (p.shieldOn) sim.addVibration(p.x, p.y, (over ? NOISE.overcharge : NOISE.shield) * dt);
    if (!p.air && len > 0.1) sim.addVibration(p.x, p.y, (input.shift ? NOISE.sprint : NOISE.harkWalk) * dt);
  } else {
    p.ski = input.shift && !onRock && !rooted;
    speed = sim.time < p.dashUntil ? MOVE.fremenDash : MOVE.fremenWalk;
    if (p.ski) {
      const g = slope(p.x, p.y);
      p.vx += (-g.x * MOVE.skiGravity + mx * 75) * dt;
      p.vy += (-g.y * MOVE.skiGravity + my * 75) * dt;
      const drag = Math.exp(-MOVE.skiDrag * dt);
      p.vx *= drag; p.vy *= drag;
      const v = Math.hypot(p.vx, p.vy);
      if (v > MOVE.skiMax) { p.vx *= MOVE.skiMax / v; p.vy *= MOVE.skiMax / v; }
      sim.addVibration(p.x, p.y, NOISE.ski * dt);
    } else if (len > 0.1) {
      sim.addVibration(p.x, p.y, NOISE.fremenWalk * dt);
    }
  }

  if (!p.ski) {
    if (rooted) speed *= 0.08;
    // Knockback decays through the same easing that drives normal movement.
    const v = Math.hypot(p.vx, p.vy);
    const k = 1 - Math.exp(-(v > speed + 40 ? 4 : 9) * dt);
    p.vx += (mx * speed - p.vx) * k;
    p.vy += (my * speed - p.vy) * k;
  }
  p.x = clamp(p.x + p.vx * dt, 8, W - 8);
  p.y = clamp(p.y + p.vy * dt, 8, H - 8);
}

export function stepSim(sim: Sim, dt: number) {
  if (sim.end) return;
  sim.time += dt;
  sim.tick++;
  sim.fx = [];
  sim.feed = [];

  const decay = Math.pow(NOISE.decayPerSecond, dt);
  for (let i = 0; i < sim.vibration.length; i++) sim.vibration[i] *= decay;

  for (const p of sim.players) {
    if (p.faction === "worm") continue;
    if (p.alive) stepInfantry(sim, p, dt);
    else if (sim.time >= p.respawnAt) sim.spawn(p);
  }
  for (const d of sim.devices) {
    if (d.kind === "thumper" && sim.time >= d.nextBeat) {
      d.nextBeat += NOISE.thumperBeat;
      sim.addVibration(d.x, d.y, NOISE.thumperPulse);
      sim.fx.push({ k: "thump", x: d.x, y: d.y });
    }
  }
  stepCombat(sim, dt);
  stepWorm(sim, dt);
  stepEconomy(sim, dt);

  const harks = sim.players.filter((p) => p.faction === "harkonnen" && p.alive);
  for (const f of sim.players) {
    if (f.faction === "fremen" && f.alive && !harks.some((h) => canSee(sim, h, f))) f.stats.hidden += dt;
  }
  if (sim.time >= MATCH.duration) sim.finish("worm", "Time runs out. The spice stays in the sand, and the desert endures.");
}
