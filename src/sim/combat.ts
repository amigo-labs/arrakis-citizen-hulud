import { CLASSES, GADGET, GENERATOR, MATCH, SHIELD, STORM, WORM, type DamageType, type Weapon } from "../shared/config.ts";
import { angleDiff, clamp, dist, isRock, type Vec2 } from "../shared/map.ts";
import type { Input } from "../shared/protocol.ts";
import type { Player, Sim, Unit } from "./state.ts";
import { callHarvester } from "./economy.ts";
import { damageWorm, tryHook, wormSurfaced } from "./worm.ts";

type Target =
  | { k: "player"; p: Player; x: number; y: number; r: number }
  | { k: "unit"; u: Unit; x: number; y: number; r: number }
  | { k: "worm"; x: number; y: number; r: number };

export const UNIT_RADIUS: Record<Unit["kind"], number> = { harvester: 34, turret: 12, outpost: 34, ornithopter: 18, generator: 26 };

function enemyTargets(sim: Sim, owner: Player): Target[] {
  const out: Target[] = [];
  for (const p of sim.players) {
    if (p.alive && p.faction !== owner.faction && p.faction !== "worm") out.push({ k: "player", p, x: p.x, y: p.y, r: 9 });
  }
  if (owner.faction === "fremen") {
    for (const u of sim.units) out.push({ k: "unit", u, x: u.x, y: u.y, r: UNIT_RADIUS[u.kind] });
  }
  if (wormSurfaced(sim)) {
    for (const s of [sim.worm, ...sim.worm.trail]) out.push({ k: "worm", x: s.x, y: s.y, r: 22 });
  }
  return out;
}

export function damagePlayer(sim: Sim, p: Player, amount: number, type: DamageType, attacker: Player | null) {
  if (!p.alive || p.faction === "worm" || sim.time < p.overUntil) return;
  if (p.shieldOn) {
    if (type === "kinetic" || type === "blast") {
      const blocked = type === "kinetic" ? amount : amount / 2;
      p.shield -= blocked * SHIELD.absorb;
      sim.fx.push({ k: "shield", x: p.x, y: p.y });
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

export function kill(sim: Sim, p: Player, attacker: Player | null, by?: string) {
  if (!p.alive) return;
  p.alive = false;
  p.hp = 0;
  p.stats.deaths++;
  p.respawnAt = sim.time + MATCH.respawn;
  p.shieldOn = p.air = p.ski = false;
  if (p.riding) {
    p.riding = false;
    sim.worm.riders = sim.worm.riders.filter((id) => id !== p.id);
  }
  if (attacker && attacker.faction !== p.faction) attacker.stats.kills++;
  sim.feed.push(`${by ?? attacker?.name ?? "The desert"} ▸ ${p.name}`);
}

export function damageUnit(sim: Sim, u: Unit, amount: number) {
  if (u.hp <= 0) return;
  u.hp -= amount;
  if (u.hp > 0) return;
  sim.fx.push({ k: "boom", x: u.x, y: u.y, r: 70 });
  sim.units = sim.units.filter((o) => o !== u);
  if (u.kind === "harvester") sim.feed.push(`Harvester destroyed: ${Math.round(u.load)} spice lost`);
  if (u.kind === "ornithopter") sim.feed.push("Ornithopter shot down");
  if (u.kind === "generator") {
    sim.generatorAt = sim.time + GENERATOR.rebuild;
    sim.feed.push("Fortress generator down: Harkonnen shields no longer recharge");
  }
  if (u.kind === "outpost") {
    const left = sim.units.filter((o) => o.kind === "outpost").length;
    sim.feed.push(`Command outpost destroyed. ${left} left`);
    if (left === 0) sim.finish("fremen", "The Jihad: all three Harkonnen command outposts lie in ruins.");
  }
}

function hit(sim: Sim, t: Target, dmg: number, w: { type: DamageType; struct?: number }, owner: Player) {
  if (sim.time < owner.buffUntil) dmg *= 1.5;
  if (t.k === "player") damagePlayer(sim, t.p, dmg, w.type, owner);
  else if (t.k === "unit") damageUnit(sim, t.u, dmg * (w.struct ?? (t.u.kind === "ornithopter" || t.u.kind === "turret" ? 1 : 0.15)));
  else damageWorm(sim, dmg);
}

export function explode(
  sim: Sim, at: Vec2, radius: number, dmg: number, struct: number, owner: Player, stun = 0,
) {
  sim.fx.push({ k: stun > 0 ? "flash" : "boom", x: at.x, y: at.y, r: radius });
  let wormHit = false;
  for (const t of enemyTargets(sim, owner)) {
    const d = Math.max(0, dist(at, t) - t.r);
    if (d > radius) continue;
    if (t.k === "worm") {
      if (wormHit) continue;
      wormHit = true;
    }
    if (stun > 0 && t.k === "player") t.p.blindUntil = sim.time + stun;
    hit(sim, t, dmg * (1 - (d / radius) * 0.6), { type: "blast", struct }, owner);
  }
}

/** First enemy along a ray, plus the point where the ray stops. */
function raycast(sim: Sim, owner: Player, angle: number, range: number): { target: Target | null; d: number } {
  const cx = Math.cos(angle), cy = Math.sin(angle);
  let best: Target | null = null;
  let bestD = range;
  for (const t of enemyTargets(sim, owner)) {
    const rx = t.x - owner.x, ry = t.y - owner.y;
    const along = rx * cx + ry * cy;
    if (along < 0 || along - t.r > bestD) continue;
    if (Math.abs(rx * cy - ry * cx) > t.r) continue;
    const d = Math.max(0, along - t.r);
    if (d < bestD) { bestD = d; best = t; }
  }
  return { target: best, d: bestD };
}

function useWeapon(sim: Sim, p: Player, w: Weapon, input: Input) {
  const cx = Math.cos(p.aim), cy = Math.sin(p.aim);
  switch (w.kind) {
    case "hitscan":
      for (let i = 0; i < (w.pellets ?? 1); i++) {
        const a = p.aim + (sim.rand() - 0.5) * 2 * (w.spread ?? 0);
        const { target, d } = raycast(sim, p, a, w.range);
        sim.fx.push({ k: "shot", x: p.x, y: p.y, x2: p.x + Math.cos(a) * d, y2: p.y + Math.sin(a) * d });
        if (target) hit(sim, target, w.dmg, w, p);
      }
      break;
    case "projectile": {
      const range = w.blast ? clamp(input.reach, 40, w.range) : w.range;
      const speed = w.speed ?? 300;
      sim.shots.push({
        x: p.x + cx * 12, y: p.y + cy * 12, vx: cx * speed, vy: cy * speed, ttl: range / speed,
        dmg: w.dmg, blast: w.blast ?? 0, struct: w.struct ?? 0.15, stun: w.stun ?? 0, type: w.type, owner: p.id,
      });
      break;
    }
    case "melee": {
      sim.fx.push({ k: "melee", x: p.x + cx * 18, y: p.y + cy * 18 });
      let best: Target | null = null, bestD = Infinity;
      for (const t of enemyTargets(sim, p)) {
        if (t.k === "player" && t.p.air) continue;
        const d = dist(p, t) - t.r;
        if (d < w.range && d < bestD && Math.abs(angleDiff(p.aim, Math.atan2(t.y - p.y, t.x - p.x))) < 1.1) { best = t; bestD = d; }
      }
      if (best) {
        const behind = best.k === "player" && p.cls === "fedaykin"
          && Math.abs(angleDiff(best.p.aim, Math.atan2(best.y - p.y, best.x - p.x))) < 1;
        hit(sim, best, w.dmg * (behind ? 2 : 1), w, p);
      }
      break;
    }
    case "cone": {
      sim.fx.push({ k: p.faction === "harkonnen" ? "flame" : "acid", x: p.x, y: p.y, x2: p.x + cx * w.range, y2: p.y + cy * w.range });
      let wormHit = false;
      for (const t of enemyTargets(sim, p)) {
        if (dist(p, t) - t.r > w.range) continue;
        if (Math.abs(angleDiff(p.aim, Math.atan2(t.y - p.y, t.x - p.x))) > (w.spread ?? 0.3)) continue;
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
        explode(sim, placed, w.blast ?? 50, w.dmg, w.struct ?? 1, p);
      } else {
        const r = clamp(input.reach, 0, w.range);
        sim.addDevice("charge", p.x + cx * r, p.y + cy * r, 10, 120, p.id);
        p.cd[1] = sim.time + 0.4;
        return;
      }
      break;
    }
  }
}

function useAbility(sim: Sim, p: Player, input: Input): boolean {
  const cx = Math.cos(p.aim), cy = Math.sin(p.aim);
  switch (p.cls) {
    case "trooper":
      p.fuel = 100;
      p.vx += cx * 420; p.vy += cy * 420;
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
      const o = sim.addUnit("ornithopter", p.x, p.y, 260, p.id);
      o.timer = 40;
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
      const r = clamp(input.reach, 0, 60);
      const x = p.x + cx * r, y = p.y + cy * r;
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
      const r = clamp(input.reach, 0, 160);
      const x = p.x + cx * r, y = p.y + cy * r;
      if (isRock(x, y)) return false;
      sim.addDevice("quicksand", x, y, 60, 18, p.id);
      return true;
    }
    default:
      return false;
  }
}

function useGadget(sim: Sim, p: Player, input: Input) {
  const throwTo = (max: number) => {
    const r = clamp(input.reach, 0, max);
    return { x: p.x + Math.cos(p.aim) * r, y: p.y + Math.sin(p.aim) * r };
  };
  if (p.satchels > 0) {
    p.satchels--;
    const at = throwTo(GADGET.satchelReach);
    sim.addDevice("satchel", at.x, at.y, 10, GADGET.satchelFuse, p.id);
  } else if (p.cls === "saboteur" && sim.time >= p.smokeAt) {
    p.smokeAt = sim.time + GADGET.smokeCd;
    const at = throwTo(GADGET.smokeReach);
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
    if (p.riding) continue;
    if (gadgetEdge && p.faction === "fremen") useGadget(sim, p, input);
    const def = CLASSES[p.cls];
    if (input.fire && sim.time >= p.cd[0]) {
      p.cd[0] = sim.time + def.primary.rate;
      p.camoUntil = 0;
      useWeapon(sim, p, def.primary, input);
    }
    const wantsAlt = def.secondary.kind === "charge" ? altEdge : input.alt;
    if (wantsAlt && sim.time >= p.cd[1]) {
      p.cd[1] = sim.time + def.secondary.rate;
      useWeapon(sim, p, def.secondary, input);
    }
    if (input.ability && sim.time >= p.cd[2] && useAbility(sim, p, input)) p.cd[2] = sim.time + def.ability.cd;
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
    const nx = s.x + s.vx * step, ny = s.y + s.vy * step;
    const len2 = (nx - s.x) ** 2 + (ny - s.y) ** 2 || 1;
    let struck: Target | null = null, at = 1;
    for (const t of enemyTargets(sim, owner)) {
      const u = clamp(((t.x - s.x) * (nx - s.x) + (t.y - s.y) * (ny - s.y)) / len2, 0, 1);
      if (Math.hypot(s.x + (nx - s.x) * u - t.x, s.y + (ny - s.y) * u - t.y) < t.r + 3 && u <= at) { struck = t; at = u; }
    }
    s.x += (nx - s.x) * at; s.y += (ny - s.y) * at;
    s.ttl -= step;
    if (s.blast > 0) {
      if (struck || s.ttl <= 0) { explode(sim, s, s.blast, s.dmg, s.struct, owner, s.stun); continue; }
    } else if (struck) { hit(sim, struck, s.dmg, s, owner); continue; }
    if (s.ttl > 0) live.push(s);
  }
  sim.shots = live;
}

function stepDevices(sim: Sim, dt: number) {
  for (const d of [...sim.devices]) {
    const owner = sim.player(d.owner);
    if (sim.time >= d.until) {
      sim.devices = sim.devices.filter((o) => o !== d);
      if (d.kind === "satchel" && owner) explode(sim, d, GADGET.satchelBlast, GADGET.satchelDmg, GADGET.satchelStruct, owner);
      continue;
    }
    if (d.kind === "tripwire" && sim.time >= d.armedAt && owner) {
      const prey = sim.players.some((p) => p.alive && p.faction === "harkonnen" && !p.air && dist(p, d) < d.r);
      if (prey) {
        sim.devices = sim.devices.filter((o) => o !== d);
        explode(sim, d, 45, 60, 0.5, owner);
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

/** Can `viewer` see infantryman `t`? Used for snapshots, bots and turrets alike. */
export function canSee(sim: Sim, viewer: Vec2, t: Player, range = 520): boolean {
  const d = dist(viewer, t);
  if (sim.time < t.revealedUntil) return d < range * 2;
  if (d > range) return false;
  if (d > STORM.sight && (sim.inStorm(t.x, t.y) || sim.inStorm(viewer.x, viewer.y))) return false;
  if (t.faction === "fremen" && d > STORM.sight && sim.inVeil(t.x, t.y)) return false;
  if (isCamouflaged(sim, t) && d > 40) return false;
  return true;
}

export function isCamouflaged(sim: Sim, p: Player): boolean {
  return sim.time < p.camoUntil && Math.hypot(p.vx, p.vy) < 12;
}
