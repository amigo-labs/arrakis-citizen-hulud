import {
  BALLISTICS, CLASSES, DT, GADGET, GEAR, GENERATOR, MATCH, NOISE, ORNI, REWIND_TICKS, SHIELD, STORM, WORM, type DamageType, type Weapon,
} from "../shared/config.ts";
import { LAG, leap } from "../shared/burrow.ts";
import { angleDiff, clamp, dist, ground, isRock, traceWorld, type Vec2, type Vec3 } from "../shared/map.ts";
import { unsteady } from "../shared/move.ts";
import type { Value } from "../shared/text.ts";
import { who, type Player, type Sim, type Unit } from "./state.ts";
import { callHarvester } from "./economy.ts";
import { leaveOrnithopter } from "./flight.ts";
import { damageWorm, tryHook, wormSurfaced } from "./worm.ts";

/** Upright cylinder from z0 to z1. */
interface Shape extends Vec2 { r: number; z0: number; z1: number }
type Target = Shape & ({ k: "player"; p: Player } | { k: "unit"; u: Unit } | { k: "worm" });

export const UNIT_RADIUS: Record<Unit["kind"], number> = { harvester: 34, turret: 12, outpost: 34, ornithopter: 18, generator: 26 };
const UNIT_HEIGHT: Record<Unit["kind"], number> = { harvester: 34, turret: 20, outpost: 46, ornithopter: 9, generator: 40 };

export const eye = (p: Vec3): Vec3 => ({ x: p.x, y: p.y, z: p.z + GEAR.eye });

function enemyTargets(sim: Sim, owner: Player, rewind = 0): Target[] {
  const out: Target[] = [];
  for (const p of sim.players) {
    // Pilots are protected by their machine.
    if (!p.alive || p.faction === owner.faction || p.faction === "worm" || p.mount) continue;
    const past = rewind > 0 && !p.riding ? p.trace[p.trace.length - 1 - Math.min(rewind, p.trace.length - 1)] : undefined;
    const at = past ?? p;
    out.push({ k: "player", p, x: at.x, y: at.y, r: GEAR.radius + 2, z0: at.z, z1: at.z + GEAR.height });
  }
  if (owner.faction === "fremen") {
    for (const u of sim.units) {
      out.push({ k: "unit", u, x: u.x, y: u.y, r: UNIT_RADIUS[u.kind], z0: u.z - (u.kind === "ornithopter" ? 9 : 4), z1: u.z + UNIT_HEIGHT[u.kind] });
    }
  }
  if (wormSurfaced(sim)) {
    // He moves after the shots of a tick, so his newest place is already the one of the tick before.
    const w = sim.worm, now = Math.max(0, sim.wormTrace.length - Math.max(1, rewind));
    const path = (rewind > 0 && sim.wormTrace[now]?.path) || [w, ...w.trail];
    let far = 0;
    path.forEach((s, i) => {
      if (i) far += dist(s, path[i - 1]);
      const g = ground(s.x, s.y), lift = sim.wormTrace[Math.max(0, now - Math.round(far / LAG / DT))]?.lift ?? leap(w);
      out.push({ k: "worm", x: s.x, y: s.y, r: 24, z0: g - 20, z1: g + Math.max(60, lift + WORM.radius[w.stage - 1]) });
    });
  }
  return out;
}

/** Humans aim at a slightly old picture of the world; rewind targets to what they saw. */
function latency(sim: Sim, p: Player): number {
  const seen = sim.input(p).seen;
  return p.bot || !seen ? 0 : clamp(Math.round(sim.tick - seen), 0, REWIND_TICKS);
}

const middle = (t: Shape): Vec3 => ({ x: t.x, y: t.y, z: (t.z0 + t.z1) / 2 });

export function damagePlayer(sim: Sim, p: Player, amount: number, type: DamageType, attacker: Player | null) {
  if (!p.alive || p.faction === "worm" || sim.time < p.overUntil) return;
  if (p.shieldOn) {
    if (type === "kinetic" || type === "blast") {
      const blocked = type === "kinetic" ? amount : amount / 2;
      p.shield -= blocked * SHIELD.absorb;
      sim.fx.push({ k: "shield", x: p.x, y: p.y, z: p.z + 8 });
      amount -= blocked;
      if (p.shield <= 0) breakShield(sim, p, SHIELD.breakTime);
    }
  }
  if (amount <= 0) return;
  p.hp -= amount;
  if (p.hp <= 0) kill(sim, p, attacker);
}

export function breakShield(sim: Sim, p: Player, seconds: number) {
  p.shieldOn = false;
  p.shield = Math.max(0, Math.min(p.shield, 20));
  p.shieldOffUntil = Math.max(p.shieldOffUntil, sim.time + seconds);
}

function letGo(sim: Sim, p: Player) {
  if (p.mount) leaveOrnithopter(sim, p);
  if (!p.riding) return;
  p.riding = false;
  sim.worm.riders = sim.worm.riders.filter((id) => id !== p.id);
}

/** Takes a player out of a match without bots. Whoever gets the place next waits as long as after a death. */
export function vacate(sim: Sim, p: Player) {
  if (p.alive) p.respawnAt = sim.time + MATCH.respawn;
  letGo(sim, p);
  p.out = true;
  p.alive = p.shieldOn = p.air = p.ski = false;
  p.hp = 0;
}

export function kill(sim: Sim, p: Player, attacker: Player | null, by?: Value) {
  if (!p.alive) return;
  // Whoever is swallowed leaves nothing behind; everybody else falls where they stood.
  if (by !== "Shai-Hulud") sim.fx.push({ k: "fall", x: p.x, y: p.y, z: p.z, id: p.id, vx: p.vx, vy: p.vy });
  p.alive = false;
  p.hp = 0;
  p.stats.deaths++;
  p.respawnAt = sim.time + MATCH.respawn;
  p.shieldOn = p.air = p.ski = false;
  letGo(sim, p);
  if (attacker && attacker.faction !== p.faction) attacker.stats.kills++;
  sim.feed.push(["{0} ▸ {1}", by ?? (attacker ? who(attacker) : ["The desert"]), who(p)]);
}

export function damageUnit(sim: Sim, u: Unit, amount: number, by: Player | null = null) {
  if (u.hp <= 0) return;
  if (u.kind === "outpost" && sim.time - u.hitAt > 25) sim.feed.push("Command outpost under attack!");
  u.hitAt = sim.time;
  u.hp -= amount;
  if (u.hp > 0) return;
  if (by && by.faction === "fremen") by.stats.structures++;
  sim.fx.push({ k: "boom", x: u.x, y: u.y, z: u.z + 10, r: 70 });
  if (sim.alt(u) < 20) sim.addVibration(u.x, u.y, (NOISE.blast * 70) / 50);
  if (u.pilot) {
    const pilot = sim.player(u.pilot);
    if (pilot) leaveOrnithopter(sim, pilot);
  }
  sim.units = sim.units.filter((o) => o !== u);
  if (u.kind === "harvester") sim.feed.push(["Harvester destroyed: {0} spice lost", Math.round(u.load)]);
  if (u.kind === "ornithopter") sim.feed.push("Ornithopter shot down");
  if (u.kind === "generator") {
    sim.generatorAt = sim.time + GENERATOR.rebuild;
    sim.feed.push("Fortress generator down: Harkonnen shields no longer recharge");
  }
  if (u.kind === "outpost") {
    const left = sim.units.filter((o) => o.kind === "outpost").length;
    sim.feed.push(["Command outpost destroyed. {0} left", left]);
    if (left === 0) sim.finish("fremen", "The Jihad: all three Harkonnen command outposts lie in ruins.");
  }
}

function hit(sim: Sim, t: Target, dmg: number, w: { type: DamageType; struct?: number }, owner: Player) {
  if (sim.time < owner.buffUntil) dmg *= 1.5;
  if (t.k === "player") {
    const { p } = t, before = p.hp;
    damagePlayer(sim, p, dmg, w.type, owner);
    sim.hits.push({ by: owner.id, what: !p.alive ? 3 : p.hp < before ? 2 : 1, body: p });
  } else if (t.k === "unit") {
    damageUnit(sim, t.u, dmg * (w.struct ?? (t.u.kind === "ornithopter" || t.u.kind === "turret" ? 1 : 0.15)), owner);
    sim.hits.push({ by: owner.id, what: t.u.hp > 0 ? 2 : 3 });
  } else {
    damageWorm(sim, dmg);
    sim.hits.push({ by: owner.id, what: sim.worm.state === "driven" ? 3 : 2 });
  }
}

export function explode(
  sim: Sim, at: Vec3, radius: number, dmg: number, struct: number, owner: Player, stun = 0,
) {
  sim.fx.push({ k: stun > 0 ? "flash" : "boom", x: at.x, y: at.y, z: at.z, r: radius });
  // The shock runs through the sand, and the worm feels it.
  if (stun === 0 && sim.alt(at) < 20) sim.addVibration(at.x, at.y, (NOISE.blast * radius) / 50);
  const from = { ...at, z: at.z + 6 };
  let wormHit = false;
  for (const t of enemyTargets(sim, owner)) {
    const flat = Math.max(0, dist(at, t) - t.r);
    const d = Math.hypot(flat, Math.max(0, t.z0 - at.z, at.z - t.z1));
    if (d > radius) continue;
    if (t.k === "worm") {
      if (wormHit) continue;
      wormHit = true;
    }
    // Rock and walls shelter infantry from the blast.
    if (t.k === "player" && traceWorld(from, middle(t)) < 1) continue;
    if (t.k === "player") {
      if (stun > 0) t.p.blindUntil = sim.time + stun;
      else if (!t.p.riding) {
        const away = Math.atan2(t.y - at.y, t.x - at.x), force = BALLISTICS.shove * (1 - d / radius);
        t.p.vx += Math.cos(away) * force; t.p.vy += Math.sin(away) * force;
      }
    }
    hit(sim, t, dmg * (1 - (d / radius) * 0.6), { type: "blast", struct }, owner);
  }
}

interface Hitscan { dmg: number; range: number; spread: number; type: DamageType; struct?: number }

/** Instant shot along the player's aim: stops at the first enemy, terrain or wall. */
export function fireHitscan(sim: Sim, p: Player, w: Hitscan) {
  // The guns of an ornithopter sit in a mount that does not care how fast it flies.
  const spread = w.spread * (p.mount ? 1 : unsteady(p));
  const yaw = p.aim + (sim.rand() - 0.5) * 2 * spread;
  const pitch = p.pitch + (sim.rand() - 0.5) * spread;
  const cx = Math.cos(yaw), cy = Math.sin(yaw), rise = Math.tan(pitch);
  const from = eye(p);
  const flat = w.range * Math.cos(pitch);
  let reach = flat * traceWorld(from, { x: p.x + cx * flat, y: p.y + cy * flat, z: from.z + rise * flat });
  let target: Target | null = null;
  for (const t of enemyTargets(sim, p, latency(sim, p))) {
    const rx = t.x - p.x, ry = t.y - p.y;
    const along = rx * cx + ry * cy;
    if (along < 0 || Math.abs(rx * cy - ry * cx) > t.r) continue;
    const d = Math.max(0, along - t.r);
    if (d >= reach) continue;
    const z = from.z + rise * along;
    if (z < t.z0 - 2 || z > t.z1 + 2) continue;
    reach = d;
    target = t;
  }
  sim.fx.push({ k: "shot", x: p.x, y: p.y, z: from.z - 3, x2: p.x + cx * reach, y2: p.y + cy * reach, z2: from.z + rise * reach });
  if (!target) return;
  const weak = 1 - BALLISTICS.falloff * clamp((reach / w.range) * 2 - 1, 0, 1);
  const top = target.k === "player" && from.z + rise * reach > target.z1 - BALLISTICS.headHeight;
  hit(sim, target, w.dmg * weak * (top ? BALLISTICS.head : 1), w, p);
}

interface Launch { dmg: number; blast: number; struct: number; stun: number; type: DamageType; speed: number; range: number }

/** Rockets fly straight, darts drop a little; lobbed ones follow an arc that lands where the player aims. */
export function launch(sim: Sim, p: Player, w: Launch, lob: boolean) {
  const from = eye(p);
  const cx = Math.cos(p.aim), cy = Math.sin(p.aim), rise = Math.tan(p.pitch);
  if (lob) {
    const reach = clamp(sim.input(p).reach, 30, w.range);
    const t = reach / w.speed, g = 260;
    const drop = clamp(rise * reach, -w.range, w.range);
    sim.shots.push({
      ...from, vx: cx * w.speed, vy: cy * w.speed, vz: drop / t + (g * t) / 2, gravity: g, ttl: t + 0.6,
      dmg: w.dmg, blast: w.blast, struct: w.struct, stun: w.stun, type: w.type, owner: p.id,
    });
  } else {
    const c = Math.cos(p.pitch);
    sim.shots.push({
      ...from, vx: cx * c * w.speed, vy: cy * c * w.speed, vz: Math.sin(p.pitch) * w.speed, gravity: w.blast > 0 ? 0 : BALLISTICS.dartGravity, ttl: w.range / w.speed,
      dmg: w.dmg, blast: w.blast, struct: w.struct, stun: w.stun, type: w.type, owner: p.id,
    });
  }
}

/** Where a thrown or placed item lands: along the aim, but never through a wall. */
function throwPoint(sim: Sim, p: Player, max: number): Vec2 {
  const r = clamp(sim.input(p).reach, 0, max);
  const from = eye(p), x = p.x + Math.cos(p.aim) * r, y = p.y + Math.sin(p.aim) * r;
  const k = traceWorld(from, { x, y, z: Math.max(from.z, ground(x, y) + 4) });
  return { x: p.x + (x - p.x) * k * (k < 1 ? 0.85 : 1), y: p.y + (y - p.y) * k * (k < 1 ? 0.85 : 1) };
}

/** Targets in front of the player and not behind cover, for melee and sprayers. */
function inCone(sim: Sim, p: Player, range: number, spread: number): { t: Target; d: number }[] {
  const from = eye(p);
  const out: { t: Target; d: number }[] = [];
  for (const t of enemyTargets(sim, p, latency(sim, p))) {
    const d = dist(p, t) - t.r;
    if (d > range || (d > 0 && Math.abs(angleDiff(p.aim, Math.atan2(t.y - p.y, t.x - p.x))) > spread)) continue;
    const z = from.z + Math.tan(p.pitch) * Math.max(0, d);
    if (z < t.z0 - 14 - d * 0.2 || z > t.z1 + 14 + d * 0.2) continue;
    if (traceWorld(from, middle(t)) < 1 && t.k === "player") continue;
    out.push({ t, d });
  }
  return out.sort((a, b) => a.d - b.d);
}

function useWeapon(sim: Sim, p: Player, w: Weapon) {
  const cx = Math.cos(p.aim), cy = Math.sin(p.aim);
  switch (w.kind) {
    case "hitscan":
      for (let i = 0; i < (w.pellets ?? 1); i++) fireHitscan(sim, p, { ...w, spread: w.spread ?? 0 });
      break;
    case "projectile":
      launch(sim, p, {
        dmg: w.dmg, blast: w.blast ?? 0, struct: w.struct ?? 0.15, stun: w.stun ?? 0, type: w.type,
        speed: w.speed ?? 300, range: w.range,
      }, !!w.blast);
      break;
    case "melee": {
      sim.fx.push({ k: "melee", x: p.x + cx * 14, y: p.y + cy * 14, z: p.z + 10 });
      const best = inCone(sim, p, w.range, 1.1)[0]?.t;
      if (best) {
        const behind = best.k === "player" && p.cls === "fedaykin"
          && Math.abs(angleDiff(best.p.aim, Math.atan2(best.y - p.y, best.x - p.x))) < 1;
        hit(sim, best, w.dmg * (behind ? 2 : 1), w, p);
      }
      break;
    }
    case "cone": {
      const from = eye(p), c = Math.cos(p.pitch);
      sim.fx.push({
        k: p.faction === "harkonnen" ? "flame" : "acid", x: p.x, y: p.y, z: from.z - 3,
        x2: p.x + cx * c * w.range, y2: p.y + cy * c * w.range, z2: from.z + Math.sin(p.pitch) * w.range,
      });
      let wormHit = false;
      for (const { t } of inCone(sim, p, w.range, w.spread ?? 0.3)) {
        if (t.k === "worm") { if (wormHit) continue; wormHit = true; }
        if (t.k === "player" && p.faction === "fremen") t.p.shield = Math.max(0, t.p.shield - 3);
        hit(sim, t, w.dmg, w, p);
      }
      break;
    }
    case "mark": {
      let best: Target | null = null, bestA = 0.12;
      for (const t of enemyTargets(sim, p)) {
        const a = Math.abs(angleDiff(p.aim, Math.atan2(t.y - p.y, t.x - p.x)));
        if (dist(p, t) < w.range && a < bestA) { best = t; bestA = a; }
      }
      if (best?.k === "player") best.p.revealedUntil = sim.time + 10;
      if (best?.k === "unit") best.u.marked = sim.time + 20;
      if (best) sim.fx.push({ k: "scan", x: best.x, y: best.y, r: 30 });
      break;
    }
    case "repair":
      for (const u of sim.units) {
        if (dist(p, u) < w.range + UNIT_RADIUS[u.kind]) {
          u.hp = Math.min(u.maxHp, u.hp + w.dmg);
          sim.fx.push({ k: "heal", x: u.x, y: u.y });
        }
      }
      break;
    case "heal":
      for (const a of sim.players) {
        if (a.alive && a.faction === p.faction && dist(p, a) < w.range) {
          a.hp = Math.min(CLASSES[a.cls].hp, a.hp + w.dmg);
          sim.fx.push({ k: "heal", x: a.x, y: a.y });
        }
      }
      break;
    case "tripwire":
      sim.addDevice("tripwire", p.x, p.y, 26, 120, p.id);
      break;
    case "charge": {
      // First press plants, second press detonates.
      const placed = sim.devices.find((d) => d.kind === "charge" && d.owner === p.id);
      if (placed) {
        sim.devices = sim.devices.filter((d) => d !== placed);
        explode(sim, { ...placed, z: ground(placed.x, placed.y) }, w.blast ?? 50, w.dmg, w.struct ?? 1, p);
      } else {
        const at = throwPoint(sim, p, w.range);
        sim.addDevice("charge", at.x, at.y, 10, 120, p.id);
        p.cd[1] = sim.time + 0.4;
        return;
      }
      break;
    }
  }
}

function useAbility(sim: Sim, p: Player): boolean {
  const cx = Math.cos(p.aim), cy = Math.sin(p.aim);
  switch (p.cls) {
    case "trooper":
      p.fuel = 100;
      p.vx += cx * 420; p.vy += cy * 420;
      if (!p.rooted) { p.vz = Math.max(p.vz, 45); p.z += 8; p.air = true; }
      return true;
    case "engineer":
      if (callHarvester(sim, p)) return true;
      sim.addUnit("turret", p.x + cx * 30, p.y + cy * 30, 180, p.id);
      {
        const mine = sim.units.filter((u) => u.kind === "turret" && u.owner === p.id);
        if (mine.length > 2) damageUnit(sim, mine[0], 1e9);
      }
      return true;
    case "recon": {
      sim.fx.push({ k: "scan", x: p.x, y: p.y, r: 150 });
      for (const e of sim.players) if (e.faction === "fremen" && e.alive && dist(p, e) < 150) e.revealedUntil = sim.time + 6;
      const w = sim.players.find((e) => e.faction === "worm");
      if (w && dist(p, sim.worm) < 150 + WORM.length[sim.worm.stage - 1]) w.revealedUntil = sim.time + 6;
      return true;
    }
    case "incinerator":
      if (sim.time < p.shieldOffUntil) return false;
      p.overUntil = sim.time + 6;
      return true;
    case "commander": {
      const o = sim.addUnit("ornithopter", p.x, p.y, ORNI.hp, p.id);
      o.z += 30;
      o.timer = ORNI.escortTime;
      sim.evacBoostUntil = sim.time + 30;
      return true;
    }
    case "fedaykin":
      p.dashUntil = sim.time + 2.2;
      p.vx = cx * 260; p.vy = cy * 260;
      return true;
    case "sandrider":
      return tryHook(sim, p);
    case "saboteur": {
      const { x, y } = throwPoint(sim, p, 60);
      if (isRock(x, y)) return false;
      sim.addDevice("thumper", x, y, 8, 22, p.id);
      return true;
    }
    case "sandwalker":
      p.camoUntil = sim.time + 12;
      return true;
    case "sayyadina":
      sim.addDevice("veil", p.x, p.y, 110, 9, p.id);
      return true;
    case "trapper": {
      const { x, y } = throwPoint(sim, p, 160);
      if (isRock(x, y)) return false;
      sim.addDevice("quicksand", x, y, 60, 18, p.id);
      return true;
    }
    default:
      return false;
  }
}

function useGadget(sim: Sim, p: Player) {
  if (p.satchels > 0) {
    p.satchels--;
    const at = throwPoint(sim, p, GADGET.satchelReach);
    sim.addDevice("satchel", at.x, at.y, 10, GADGET.satchelFuse, p.id);
  } else if (p.cls === "saboteur" && sim.time >= p.smokeAt) {
    p.smokeAt = sim.time + GADGET.smokeCd;
    const at = throwPoint(sim, p, GADGET.smokeReach);
    sim.addDevice("smoke", at.x, at.y, GADGET.smokeRadius, GADGET.smokeTime, p.id);
  }
}

export function stepCombat(sim: Sim, dt: number) {
  for (const p of sim.players) {
    if (!p.alive || p.faction === "worm") continue;
    const input = sim.input(p);
    const altEdge = input.alt && !p.prevAlt;
    p.prevAlt = input.alt;
    const gadgetEdge = input.gadget && !p.prevGadget;
    p.prevGadget = input.gadget;
    if (p.riding || p.mount) continue;
    if (gadgetEdge && p.faction === "fremen") useGadget(sim, p);
    const def = CLASSES[p.cls];
    if (input.fire && sim.time >= p.cd[0]) {
      p.cd[0] = sim.time + def.primary.rate;
      p.camoUntil = 0;
      useWeapon(sim, p, def.primary);
    }
    const wantsAlt = def.secondary.kind === "charge" ? altEdge : input.alt;
    if (wantsAlt && sim.time >= p.cd[1]) {
      p.cd[1] = sim.time + def.secondary.rate;
      useWeapon(sim, p, def.secondary);
    }
    if (input.ability && sim.time >= p.cd[2] && useAbility(sim, p)) p.cd[2] = sim.time + def.ability.cd;
  }
  stepShots(sim, dt);
  stepDevices(sim, dt);
}

function stepShots(sim: Sim, dt: number) {
  const live: typeof sim.shots = [];
  for (const s of sim.shots) {
    const owner = sim.player(s.owner);
    if (!owner) continue;
    const step = Math.min(dt, s.ttl);
    const next = { x: s.x + s.vx * step, y: s.y + s.vy * step, z: s.z + s.vz * step - (s.gravity * step * step) / 2 };
    s.vz -= s.gravity * step;
    const dx = next.x - s.x, dy = next.y - s.y, dz = next.z - s.z;
    const len2 = dx * dx + dy * dy || 1;
    const world = traceWorld(s, next);
    let struck: Target | null = null, at = world;
    for (const t of enemyTargets(sim, owner)) {
      const u = clamp(((t.x - s.x) * dx + (t.y - s.y) * dy) / len2, 0, 1);
      const z = s.z + dz * u;
      if (u <= at && Math.hypot(s.x + dx * u - t.x, s.y + dy * u - t.y) < t.r + 3 && z > t.z0 - 3 && z < t.z1 + 3) { struck = t; at = u; }
    }
    s.x += dx * at; s.y += dy * at; s.z += dz * at;
    if (!struck && world < 1) {
      // Burst just in front of the wall, so the blast stays on the side it came from.
      const back = 2 / Math.max(1, Math.hypot(dx, dy, dz));
      s.x -= dx * back; s.y -= dy * back; s.z -= dz * back;
    }
    s.ttl -= step;
    const stopped = !!struck || world < 1;
    if (s.blast > 0) {
      if (stopped || s.ttl <= 0) { explode(sim, s, s.blast, s.dmg, s.struct, owner, s.stun); continue; }
    } else if (stopped) {
      if (struck) hit(sim, struck, s.dmg, s, owner);
      continue;
    }
    if (s.ttl > 0) live.push(s);
  }
  sim.shots = live;
}

function stepDevices(sim: Sim, dt: number) {
  for (const d of [...sim.devices]) {
    const owner = sim.player(d.owner);
    if (sim.time >= d.until) {
      sim.devices = sim.devices.filter((o) => o !== d);
      if (d.kind === "satchel" && owner) explode(sim, { ...d, z: ground(d.x, d.y) }, GADGET.satchelBlast, GADGET.satchelDmg, GADGET.satchelStruct, owner);
      continue;
    }
    if (d.kind === "tripwire" && sim.time >= d.armedAt && owner) {
      const prey = sim.players.some((p) => p.alive && p.faction === "harkonnen" && !p.air && !p.mount && dist(p, d) < d.r);
      if (prey) {
        sim.devices = sim.devices.filter((o) => o !== d);
        explode(sim, { ...d, z: ground(d.x, d.y) }, 45, 60, 0.5, owner);
      }
    } else if (d.kind === "quicksand") {
      for (const p of sim.players) {
        if (p.alive && p.faction === "harkonnen" && !p.air && dist(p, d) < d.r && !isRock(p.x, p.y)) p.rootUntil = sim.time + 0.2;
      }
    } else if (d.kind === "veil") {
      for (const p of sim.players) {
        if (p.alive && p.faction === "fremen" && dist(p, d) < d.r) p.hp = Math.min(CLASSES[p.cls].hp, p.hp + 9 * dt);
      }
    }
  }
}

/** Can `viewer` see infantryman `t`? Used for snapshots, bots and turrets alike. `up` is the viewer's eye height. */
export function canSee(sim: Sim, viewer: Vec3, t: Player, range = 520, up = GEAR.eye): boolean {
  const d = dist(viewer, t);
  if (sim.time < t.revealedUntil) return d < range * 2;
  if (d > range) return false;
  if (d > STORM.sight && (sim.inStorm(t.x, t.y) || sim.inStorm(viewer.x, viewer.y))) return false;
  if (t.faction === "fremen" && d > STORM.sight && sim.inVeil(t.x, t.y)) return false;
  if (isCamouflaged(sim, t) && d > 40) return false;
  if (d < 20) return true;
  return traceWorld({ x: viewer.x, y: viewer.y, z: viewer.z + up }, { x: t.x, y: t.y, z: t.z + GEAR.height - 1 }) >= 1;
}

export function isCamouflaged(sim: Sim, p: Player): boolean {
  return sim.time < p.camoUntil && Math.hypot(p.vx, p.vy) < 12;
}
