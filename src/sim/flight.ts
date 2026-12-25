import { GEAR, ORNI } from "../shared/config.ts";
import { H, W, clamp, dist, ground } from "../shared/map.ts";
import { fireHitscan, launch } from "./combat.ts";
import { who, type Player, type Sim, type Unit } from "./state.ts";

export function board(sim: Sim, p: Player): boolean {
  const o = sim.units.find((u) => u.kind === "ornithopter" && !u.pilot && dist(u, p) < ORNI.boardRange + 30);
  if (!o) return false;
  o.pilot = p.id;
  o.timer = ORNI.flightTime;
  p.mount = o.id;
  p.shieldOn = p.air = false;
  sim.feed.push(["{0} takes the controls of the ornithopter", who(p)]);
  return true;
}

export function leaveOrnithopter(sim: Sim, p: Player) {
  const o = sim.units.find((u) => u.id === p.mount);
  if (o) { o.pilot = 0; o.timer = Math.min(o.timer, 12); }
  p.mount = 0;
  p.air = true;
  p.vz = 0;
}

function fly(sim: Sim, u: Unit, p: Player, dt: number) {
  const input = sim.input(p);
  const len = Math.max(1, Math.hypot(input.mx, input.my));
  const k = 1 - Math.exp(-2.4 * dt);
  u.vx += ((input.mx / len) * ORNI.speed - u.vx) * k;
  u.vy += ((input.my / len) * ORNI.speed - u.vy) * k;
  u.x = clamp(u.x + u.vx * dt, 20, W - 20);
  u.y = clamp(u.y + u.vy * dt, 20, H - 20);
  const climb = (Number(input.jump) - Number(input.shift)) * ORNI.climb;
  const floor = ground(u.x, u.y);
  u.z = clamp(u.z + climb * dt, floor + ORNI.minAlt, floor + ORNI.maxAlt);
  u.angle = input.aim;
  p.x = u.x; p.y = u.y; p.z = u.z - GEAR.height / 2;
  p.vx = u.vx; p.vy = u.vy; p.vz = 0;
  if (input.fire && sim.time >= p.cd[0]) {
    p.cd[0] = sim.time + ORNI.gun.rate;
    fireHitscan(sim, p, { dmg: ORNI.gun.dmg, range: ORNI.gun.range, spread: 0.025, type: "kinetic", struct: 1 });
  }
  if (input.alt && sim.time >= p.cd[1]) {
    p.cd[1] = sim.time + ORNI.rocket.rate;
    const r = ORNI.rocket;
    launch(sim, p, { dmg: r.dmg, blast: r.blast, struct: 1, stun: 0, type: "blast", speed: r.speed, range: r.range }, false);
  }
}

export function stepFlight(sim: Sim, dt: number) {
  for (const p of sim.players) {
    if (p.faction !== "harkonnen") continue;
    const edge = sim.input(p).interact && !p.prevInteract;
    p.prevInteract = sim.input(p).interact;
    if (!p.alive || !edge) continue;
    if (p.mount) leaveOrnithopter(sim, p);
    else board(sim, p);
  }
  for (const u of [...sim.units]) {
    if (u.kind !== "ornithopter") continue;
    u.timer -= dt;
    const pilot = u.pilot ? sim.player(u.pilot) : undefined;
    if (pilot && pilot.alive && pilot.mount === u.id) {
      if (u.timer > 0) { fly(sim, u, pilot, dt); continue; }
      leaveOrnithopter(sim, pilot);
    }
    const lead = sim.player(u.owner);
    if (u.timer <= 0 || !lead) { sim.units = sim.units.filter((o) => o !== u); continue; }
    // Autopilot: circle the commander.
    const a = sim.time * 0.9;
    const tx = lead.x + Math.cos(a) * 60, ty = lead.y + Math.sin(a) * 60;
    const k = Math.min(1, dt * 1.6);
    u.x += (tx - u.x) * k;
    u.y += (ty - u.y) * k;
    u.z += (ground(u.x, u.y) + ORNI.escortAlt - u.z) * k;
  }
}
