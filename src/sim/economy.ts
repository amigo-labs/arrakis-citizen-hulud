import { CRAWL, ECON, GADGET, GENERATOR, MATCH, NOISE, STORM } from "../shared/config.ts";
import { CENTER, FORTRESS, FREIGHTER, H, OUTPOST_SITES, SIETCH, W, dist, ground, isRock, traceWorld } from "../shared/map.ts";
import { canSee, damagePlayer, eye } from "./combat.ts";
import { damageWorm, wormSurfaced } from "./worm.ts";
import { who, type Field, type Player, type Sim, type Unit } from "./state.ts";

const harvesters = (sim: Sim) => sim.units.filter((u) => u.kind === "harvester");

function freeField(sim: Sim, f: Field) {
  return f.amount > 100 && !harvesters(sim).some((h) => dist(h, f) < f.r);
}

function dropHarvester(sim: Sim, f: Field) {
  const h = sim.addUnit("harvester", f.x, f.y, ECON.harvesterHp);
  h.state = "drop";
  h.timer = ECON.dropTime;
  sim.feed.push("Harvester inbound");
}

/** Engineer beacon. Returns false when not standing at a free field, so the caller drops a turret instead. */
export function callHarvester(sim: Sim, p: Player): boolean {
  if (harvesters(sim).length >= ECON.engineerMax) return false;
  const f = sim.fields.find((f) => dist(p, f) < f.r + 60 && freeField(sim, f));
  if (!f) return false;
  dropHarvester(sim, f);
  return true;
}

function spawnField(sim: Sim, x: number, y: number, amount: number, r: number) {
  sim.fields.push({ x, y, amount, r });
  sim.fx.push({ k: "blow", x, y, r });
}

function stepFields(sim: Sim) {
  sim.fields = sim.fields.filter((f) => f.amount > 1);
  if (sim.time >= sim.nextBlow) {
    sim.nextBlow += ECON.blowInterval;
    const old = sim.fields.find((f) => dist(f, CENTER) < 1);
    if (old) old.amount = ECON.blowAmount;
    else spawnField(sim, CENTER.x, CENTER.y, ECON.blowAmount, 110);
    sim.feed.push("THE GREAT SPICE BLOW erupts in the deep desert");
  }
  if (sim.time >= sim.nextMinor) {
    sim.nextMinor += ECON.minorInterval;
    if (sim.fields.length < ECON.maxFields) {
      for (let i = 0; i < 40; i++) {
        const x = 120 + sim.rand() * (W - 240), y = 120 + sim.rand() * (H - 240);
        const clear = [0, 1, 2, 3, 4, 5, 6, 7].every((k) => !isRock(x + Math.cos(k * 0.785) * 70, y + Math.sin(k * 0.785) * 70));
        if (!clear || isRock(x, y) || sim.fields.some((f) => dist(f, { x, y }) < 260)) continue;
        spawnField(sim, x, y, ECON.minorAmount, 60);
        break;
      }
    }
  }
}

function stepHarvester(sim: Sim, u: Unit, dt: number) {
  if (u.state === "drop") {
    u.timer -= dt;
    if (u.timer <= 0) u.state = "harvest";
    return;
  }
  if (u.state === "harvest") {
    sim.addVibration(u.x, u.y, NOISE.harvester * dt);
    const f = sim.fields.find((f) => dist(f, u) < f.r);
    const take = Math.min(ECON.harvestRate * dt, f?.amount ?? 0, ECON.harvesterLoad - u.load);
    if (f) f.amount -= take;
    u.load += take;
    const called = u.load > 100 && sim.players.some(
      (p) => p.alive && p.faction === "harkonnen" && dist(p, u) < 80 && sim.input(p).interact,
    );
    if (called || take <= 0 || u.load >= ECON.harvesterLoad - 0.01) {
      u.state = "evac";
      u.timer = ECON.evacTime;
      sim.feed.push(["Carryall called for {0} spice", Math.round(u.load)]);
    }
    return;
  }
  sim.addVibration(u.x, u.y, NOISE.harvesterIdle * dt);
  u.timer -= dt * (sim.time < sim.evacBoostUntil ? 2 : 1);
  if (u.timer <= 0) {
    sim.units = sim.units.filter((o) => o !== u);
    sim.quota += u.load;
    sim.feed.push(["{0} spice lifted into orbit", Math.round(u.load)]);
    if (sim.quota >= sim.goals.quota) sim.finish("harkonnen", "The Quota is met: the spice flows to Giedi Prime.");
  }
}

const GUN_HEIGHT: Partial<Record<Unit["kind"], number>> = { turret: 16, outpost: 44 };

/** Turrets, outposts and ornithopters share one simple autocannon. */
function shootNearby(sim: Sim, u: Unit, range: number, dmg: number, rate: number) {
  if (sim.time < u.offUntil || sim.time < u.cd) return;
  const gun = { x: u.x, y: u.y, z: u.z + (GUN_HEIGHT[u.kind] ?? 0) };
  let best: Player | null = null, bestD = range;
  for (const p of sim.players) {
    if (p.faction !== "fremen" || !p.alive) continue;
    const d = dist(u, p) - (sim.time < p.revealedUntil ? 100 : 0);
    if (d < bestD && canSee(sim, u, p, range, GUN_HEIGHT[u.kind] ?? 0)) { best = p; bestD = d; }
  }
  const owner = sim.player(u.owner) ?? null;
  if (best) {
    u.cd = sim.time + rate;
    u.angle = Math.atan2(best.y - u.y, best.x - u.x);
    sim.fx.push({ k: "shot", x: u.x, y: u.y, z: gun.z, x2: best.x, y2: best.y, z2: best.z + 9 });
    const moving = Math.hypot(best.vx, best.vy) > 140 ? 0.35 : 0.7;
    if (sim.rand() < moving && traceWorld(gun, eye(best)) >= 1) damagePlayer(sim, best, dmg, "kinetic", owner);
  } else if (wormSurfaced(sim) && dist(u, sim.worm) < range) {
    u.cd = sim.time + rate;
    u.angle = Math.atan2(sim.worm.y - u.y, sim.worm.x - u.x);
    sim.fx.push({ k: "shot", x: u.x, y: u.y, z: gun.z, x2: sim.worm.x, y2: sim.worm.y, z2: ground(sim.worm.x, sim.worm.y) + 30 });
    damageWorm(sim, dmg);
  }
}

function stepUnits(sim: Sim, dt: number) {
  for (const u of [...sim.units]) {
    if (u.kind === "harvester") stepHarvester(sim, u, dt);
    else if (u.kind === "turret") shootNearby(sim, u, 200, 7, 0.3);
    else if (u.kind === "outpost") stepOutpost(sim, u, dt);
    else if (u.kind === "ornithopter" && !u.pilot) shootNearby(sim, u, 230, 8, 0.25);
  }
}

/** Outposts hold a rock, then crawl to a free one nearby. Under way they are loud and only half as well armed. */
function stepOutpost(sim: Sim, u: Unit, dt: number) {
  if (u.state === "active") {
    shootNearby(sim, u, 220, 9, 0.45);
    if (sim.time < u.moveAt) return;
    const taken = new Set(sim.units.filter((o) => o.kind === "outpost").map((o) => o.site));
    const next = OUTPOST_SITES.map((s, i) => ({ i, d: dist(s, u) }))
      .filter((s) => !taken.has(s.i)).sort((a, b) => a.d - b.d)[0];
    u.site = next.i;
    u.state = "moving";
    sim.feed.push("A command outpost is on the move");
    return;
  }
  const to = OUTPOST_SITES[u.site];
  const d = dist(u, to);
  if (d < 3) {
    u.state = "active";
    u.moveAt = sim.time + CRAWL.every;
    return;
  }
  const step = Math.min(d, CRAWL.speed * dt);
  u.x += ((to.x - u.x) / d) * step;
  u.y += ((to.y - u.y) / d) * step;
  u.z = ground(u.x, u.y);
  sim.addVibration(u.x, u.y, NOISE.harvesterIdle * dt);
  shootNearby(sim, u, 220, 9, 0.9);
}

function stepStorm(sim: Sim) {
  const phase = sim.time % STORM.interval;
  const active = sim.time >= STORM.interval && phase < STORM.duration;
  if (!active) { sim.storm = null; return; }
  if (!sim.storm) sim.feed.push("CORIOLIS STORM sweeps the basin");
  const k = phase / STORM.duration;
  const r = STORM.radius;
  sim.storm = { x: -r + (W + 2 * r) * k, y: H + r - (H + 2 * r) * k, r };
}

function stepSalvage(sim: Sim) {
  if (sim.time < sim.salvageAt) return;
  const spot = FREIGHTER;
  const p = sim.players.find((p) => p.alive && p.faction !== "worm" && !p.mount && sim.alt(p) < 40 && dist(p, spot) < 50);
  if (!p) return;
  if (p.faction === "fremen") {
    p.satchels = GADGET.satchels;
  } else {
    p.buffUntil = sim.time + ECON.salvageBuff;
    p.shield = 100;
    p.shieldOffUntil = 0;
  }
  sim.salvageAt = sim.time + ECON.salvageInterval;
  sim.feed.push(["{0} looted the smuggler freighter", who(p)]);
}

/** Harkonnen alternative win: plant a charge at the Sietch core, which Fremen can defuse. */
function stepSietch(sim: Sim, dt: number) {
  const planted = sim.chargeAt > 0;
  for (const p of sim.players) {
    if (p.faction === "worm") continue;
    const active = p.alive && !p.air && !p.mount && dist(p, SIETCH) < 45 && sim.input(p).interact
      && (p.faction === "harkonnen") === !planted;
    p.interactT = active ? p.interactT + dt : 0;
    if (p.faction === "harkonnen" && p.interactT >= sim.goals.plantTime) {
      sim.chargeAt = sim.time + MATCH.fuse;
      sim.feed.push("ATOMIC CHARGE ARMED at the Sietch core");
      for (const o of sim.players) o.interactT = 0;
      break;
    }
    if (p.faction === "fremen" && p.interactT >= MATCH.defuseTime) {
      sim.chargeAt = 0;
      sim.feed.push(["{0} defused the charge", who(p)]);
      for (const o of sim.players) o.interactT = 0;
      break;
    }
  }
  if (sim.chargeAt > 0 && sim.time >= sim.chargeAt) {
    sim.fx.push({ k: "boom", x: SIETCH.x, y: SIETCH.y, r: 300 });
    sim.finish("harkonnen", "Atomic fire guts the Sietch. The Fremen have no home left.");
  }
}

export function stepEconomy(sim: Sim, dt: number) {
  stepFields(sim);
  if (sim.time >= sim.nextHarvester) {
    sim.nextHarvester = sim.time + ECON.autoInterval;
    if (harvesters(sim).length < ECON.autoMax) {
      // Dispatch prefers fields near the fortress and avoids the deadly centre unless it is much richer.
      const f = sim.fields.filter((f) => freeField(sim, f))
        .sort((a, b) => (b.amount - dist(b, FORTRESS) * 1.5) - (a.amount - dist(a, FORTRESS) * 1.5))[0];
      if (f) dropHarvester(sim, f);
    }
  }
  stepUnits(sim, dt);
  if (sim.generatorAt > 0 && sim.time >= sim.generatorAt) {
    sim.generatorAt = 0;
    sim.addUnit("generator", FORTRESS.x, FORTRESS.y, GENERATOR.hp);
    sim.feed.push("Fortress generator back online");
  }
  stepStorm(sim);
  stepSalvage(sim);
  stepSietch(sim, dt);
}

