import { MATCH, NOISE, REWIND_TICKS, SHIELD } from "../shared/config.ts";
import { leap } from "../shared/burrow.ts";
import { moveBody } from "../shared/move.ts";
import { stepCombat, canSee } from "./combat.ts";
import { stepEconomy } from "./economy.ts";
import { stepFlight } from "./flight.ts";
import { stepWorm } from "./worm.ts";
import type { Player, Sim } from "./state.ts";

function stepInfantry(sim: Sim, p: Player, dt: number) {
  const input = sim.input(p);
  p.aim = input.aim;
  p.pitch = input.pitch;
  if (p.riding || p.mount) return;

  p.dash = sim.time < p.dashUntil;
  p.rooted = sim.time < p.rootUntil;
  const over = sim.time < p.overUntil;
  if (p.faction === "harkonnen") {
    p.shieldOn = over || (input.shield && !sim.inStorm(p.x, p.y) && sim.time >= p.shieldOffUntil && p.shield > 5);
    if (!p.shieldOn && sim.time >= p.shieldOffUntil && sim.generatorAt === 0) p.shield = Math.min(100, p.shield + SHIELD.regen * dt);
  }

  const landed = moveBody(p, input, dt);

  const walking = !p.air && Math.hypot(input.mx, input.my) > 0.1;
  if (p.faction === "harkonnen") {
    if (landed) sim.addVibration(p.x, p.y, NOISE.landingPulse);
    if (p.shieldOn) sim.addVibration(p.x, p.y, (over ? NOISE.overcharge : NOISE.shield) * dt);
    if (walking) sim.addVibration(p.x, p.y, (input.shift ? NOISE.sprint : NOISE.harkWalk) * dt);
  } else if (p.ski) {
    sim.addVibration(p.x, p.y, NOISE.ski * dt);
  } else if (walking) {
    sim.addVibration(p.x, p.y, NOISE.fremenWalk * dt);
  }
}

export function stepSim(sim: Sim, dt: number) {
  if (sim.end) return;
  sim.time += dt;
  sim.tick++;
  sim.fx = [];
  sim.feed = [];
  sim.hits = [];

  const decay = Math.pow(NOISE.decayPerSecond, dt);
  for (let i = 0; i < sim.vibration.length; i++) sim.vibration[i] *= decay;

  for (const p of sim.players) {
    if (p.faction === "worm") continue;
    if (p.alive) stepInfantry(sim, p, dt);
    else if (!p.out && sim.time >= p.respawnAt) sim.spawn(p);
  }
  stepFlight(sim, dt);
  for (const d of sim.devices) {
    if (d.kind === "thumper" && sim.time >= d.nextBeat) {
      d.nextBeat += NOISE.thumperBeat;
      sim.addVibration(d.x, d.y, NOISE.thumperPulse);
      sim.fx.push({ k: "thump", x: d.x, y: d.y });
    }
  }
  for (const p of sim.players) {
    if (p.faction === "worm" || !p.alive) continue;
    p.trace.push({ tick: sim.tick, x: p.x, y: p.y, z: p.z });
    if (p.trace.length > REWIND_TICKS + 1) p.trace.shift();
  }
  stepCombat(sim, dt);
  stepWorm(sim, dt);
  sim.wormTrace.push({ path: [sim.worm, ...sim.worm.trail].map(({ x, y }) => ({ x, y })), lift: leap(sim.worm) });
  // Longer than a leap takes, because the tail repeats what the head has done.
  if (sim.wormTrace.length > 60) sim.wormTrace.shift();
  stepEconomy(sim, dt);

  const harks = sim.players.filter((p) => p.faction === "harkonnen" && p.alive);
  for (const f of sim.players) {
    if (f.faction === "fremen" && f.alive && !harks.some((h) => canSee(sim, h, f))) f.stats.hidden += dt;
  }
  if (sim.time >= MATCH.duration) sim.finish("worm", "Time runs out. The spice stays in the sand, and the desert endures.");
}
