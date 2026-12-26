import { CRAWL, MATCH, WORM } from "../shared/config.ts";
import { FORTRESS, H, W, angleDiff, clamp, dist, ground, isRock, nearest } from "../shared/map.ts";
import { breakShield, damagePlayer, damageUnit, kill } from "./combat.ts";
import type { Key } from "../shared/text.ts";
import { who, type Player, type Sim } from "./state.ts";

export const wormSurfaced = (sim: Sim) =>
  sim.worm.state === "breach" || sim.worm.state === "recover" || sim.worm.state === "ridden";

export const mawRadius = (sim: Sim) => WORM.mawRadius + sim.worm.momentum * WORM.mawMomentumBonus;

export function damageWorm(sim: Sim, amount: number) {
  const w = sim.worm;
  if (!wormSurfaced(sim)) return;
  w.hp -= amount;
  if (w.hp > 0) return;
  throwRiders(sim, "The Maker dives");
  w.state = "driven";
  w.t = WORM.drivenTime;
  w.hp = WORM.hp[w.stage - 1] * 0.5;
  sim.feed.push("Shai-Hulud is driven back into the deep");
}

function throwRiders(sim: Sim, why: Key) {
  const w = sim.worm;
  if (w.riders.length === 0) return;
  for (const id of w.riders) {
    const p = sim.player(id);
    if (!p) continue;
    p.riding = false;
    p.cd[2] = sim.time + 12;
    p.vx = Math.cos(w.angle + 1.6) * 260;
    p.vy = Math.sin(w.angle + 1.6) * 260;
  }
  w.riders = [];
  w.hookAt = sim.time + WORM.hookImmunity;
  w.rideTime = 0;
  w.soloTime = 0;
  sim.feed.push(why);
}

export function tryHook(sim: Sim, p: Player): boolean {
  const w = sim.worm;
  if (!wormSurfaced(sim) || sim.time < w.hookAt || w.riders.length >= 2 || w.riders.includes(p.id)) return false;
  if (![w, ...w.trail].some((s) => dist(s, p) < WORM.hookRange)) return false;
  w.riders.push(p.id);
  p.riding = true;
  p.balance = 0;
  w.state = "ridden";
  w.soloTime = 0;
  sim.feed.push(w.riders.length === 2
    ? "TWO RIDERS on Shai-Hulud. The Maker obeys!"
    : ["{0} has hooked Shai-Hulud. A second rider is needed!", who(p)]);
  return true;
}

function grow(sim: Sim) {
  const w = sim.worm;
  const stage = w.harvesters >= 3 ? 3 : w.harvesters >= 1 || w.soldiers >= 5 ? 2 : 1;
  if (stage > w.stage) {
    w.stage = stage;
    w.hp = WORM.hp[stage - 1];
    sim.feed.push(stage === 3 ? "GRANDFATHER OF THE DESERT has awakened (stage 3)" : "Shai-Hulud grows (stage 2)");
  }
  if (w.soldiers >= sim.goals.soldiers && w.harvesters >= MATCH.devourHarvesters && w.ornithopters >= sim.goals.ornithopters) {
    sim.finish("worm", "The desert has taken its tribute.");
  }
}

function bite(sim: Sim) {
  const w = sim.worm;
  const r = mawRadius(sim);
  const top = WORM.reachBase + w.momentum * WORM.reachMomentum;
  sim.fx.push({ k: "breach", x: w.x, y: w.y, r });

  for (const p of sim.players) {
    if (!p.alive || p.faction === "worm" || p.riding || isRock(p.x, p.y)) continue;
    if (p.mount || sim.alt(p) > top) continue;
    if (dist(p, w) > r) continue;
    kill(sim, p, null, "Shai-Hulud");
    w.soldiers++;
    sim.fx.push({ k: "eat", x: p.x, y: p.y });
  }
  let swallowed = 0;
  for (const u of [...sim.units]) {
    if (u.kind === "generator" || isRock(u.x, u.y) && u.kind !== "ornithopter") continue;
    if (u.kind === "ornithopter" && sim.alt(u) > top) continue;
    if (u.kind === "harvester" && u.state === "drop") continue;
    if (dist(u, w) > r + 12) continue;
    // A crawling outpost is too big to swallow, but out on the sand it takes a beating.
    if (u.kind === "outpost") {
      damageUnit(sim, u, CRAWL.breachDamage);
      continue;
    }
    if (u.kind === "harvester" && sim.time < w.digestUntil) {
      damageUnit(sim, u, WORM.digestDamage);
      continue;
    }
    sim.units = sim.units.filter((o) => o !== u);
    if (u.kind === "harvester") {
      swallowed++;
      w.harvesters++;
      w.digestUntil = sim.time + WORM.digest;
      sim.feed.push(["Shai-Hulud swallows a harvester with {0} spice", Math.round(u.load)]);
    } else if (u.kind === "ornithopter") {
      const pilot = u.pilot ? sim.player(u.pilot) : undefined;
      if (pilot) {
        pilot.mount = 0;
        kill(sim, pilot, null, "Shai-Hulud");
        w.soldiers++;
      }
      w.ornithopters++;
      sim.feed.push("Shai-Hulud snatches an ornithopter from the sky");
    }
  }
  w.bestBreach = Math.max(w.bestBreach, swallowed);
  sim.devices = sim.devices.filter((d) => d.kind === "vortex" || d.kind === "veil" || d.kind === "smoke" || dist(d, w) > r);

  if (w.stage >= 2 && sim.time >= w.staticAt) {
    w.staticAt = sim.time + WORM.staticCd;
    sim.fx.push({ k: "emp", x: w.x, y: w.y, r: WORM.staticRadius });
    for (const p of sim.players) if (p.faction === "harkonnen" && dist(p, w) < WORM.staticRadius) breakShield(sim, p, WORM.staticOff);
    for (const u of sim.units) if (dist(u, w) < WORM.staticRadius) u.offUntil = sim.time + WORM.staticOff;
  }
  if (w.stage === 3) {
    // Shockwave: strong enough to throw infantry off low rock.
    for (const p of sim.players) {
      const d = dist(p, w);
      if (!p.alive || p.riding || p.mount || p.air || p.faction === "worm" || d > 200) continue;
      const pull = isRock(p.x, p.y) ? -1 : 1;
      const a = Math.atan2(p.y - w.y, p.x - w.x);
      p.vx += Math.cos(a) * pull * 420 * (1 - d / 260);
      p.vy += Math.sin(a) * pull * 420 * (1 - d / 260);
    }
  }
  grow(sim);
}

/** Heading offsets to try, nearest first. */
const SLIDE = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.6, -1.6, 2.1, -2.1, 2.6, -2.6, Math.PI];

function advance(sim: Sim, speed: number, dt: number) {
  const w = sim.worm;
  const fortressOpen = w.riders.length === 2 && w.rideTime >= MATCH.rideToWin;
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
    const v = speed * dt * (o === 0 ? 1 : 0.6);
    const cx = Math.cos(a), cy = Math.sin(a);
    if (blocked(w.x + cx * v, w.y + cy * v) || blocked(w.x + cx * (v + nose), w.y + cy * (v + nose))) continue;
    w.x += cx * v; w.y += cy * v;
    w.angle += clamp(o, -5 * dt, 5 * dt);
    return;
  }
}

function stepTrail(sim: Sim) {
  const w = sim.worm;
  const n = 6 + w.stage * 6;
  const gap = WORM.length[w.stage - 1] / n;
  while (w.trail.length < n) {
    const last = w.trail[w.trail.length - 1] ?? w;
    w.trail.push({ x: last.x - Math.cos(w.angle) * 0.1, y: last.y - Math.sin(w.angle) * 0.1 });
  }
  let prev: { x: number; y: number } = w;
  for (const s of w.trail) {
    const d = dist(prev, s);
    if (d > gap) {
      s.x = prev.x + ((s.x - prev.x) / d) * gap;
      s.y = prev.y + ((s.y - prev.y) / d) * gap;
    }
    prev = s;
  }
}

function stepRide(sim: Sim, dt: number, struggle: number) {
  const w = sim.worm;
  for (const id of [...w.riders]) {
    const p = sim.player(id);
    if (!p || !p.alive) { w.riders = w.riders.filter((r) => r !== id); continue; }
    // Inverted pendulum: it falls by itself, the worm shakes it, the rider counters with left/right.
    const sway = Math.sin(sim.time * 1.7 + id) * 0.9 + (sim.rand() - 0.5) * 2;
    p.balance += (sway + p.balance * 0.8 + struggle * 0.7 + clamp(sim.input(p).mx, -1, 1) * 2) * dt;
    p.stats.ride += dt;
    if (Math.abs(p.balance) >= 1) {
      p.riding = false;
      p.cd[2] = sim.time + 6;
      p.vx = Math.cos(w.angle + 1.6 * Math.sign(p.balance)) * 220;
      p.vy = Math.sin(w.angle + 1.6 * Math.sign(p.balance)) * 220;
      w.riders = w.riders.filter((r) => r !== id);
      sim.feed.push(["{0} is thrown off the Maker", who(p)]);
    }
  }
  if (w.riders.length === 0) {
    w.hookAt = sim.time + WORM.hookImmunity;
    w.state = "under"; w.rideTime = 0; w.breachAt = sim.time + WORM.breachCd;
    return;
  }
  if (w.riders.length === 1) {
    w.soloTime += dt;
    if (w.soloTime > WORM.soloRide) {
      throwRiders(sim, "A lone rider cannot hold the Maker");
      w.state = "under";
      w.breachAt = sim.time + WORM.breachCd;
    }
    return;
  }
  w.soloTime = 0;
  w.rideTime += dt;
  const driver = sim.player(w.riders[0])!;
  w.angle += clamp(angleDiff(w.angle, driver.aim), -1.7 * dt, 1.7 * dt);
  for (const p of sim.players) {
    if (p.alive && p.faction === "harkonnen" && !p.air && !p.mount && !isRock(p.x, p.y) && dist(p, w) < 30) kill(sim, p, driver);
  }
  if (w.rideTime >= MATCH.rideToWin && dist(w, FORTRESS) < 230) {
    sim.fx.push({ k: "breach", x: w.x, y: w.y, r: 120 });
    sim.finish("fremen", "Lisan al-Gaib! Shai-Hulud crashes through the walls of the Harkonnen fortress.");
  }
}

function stepSurge(sim: Sim, dt: number) {
  const w = sim.worm;
  for (const p of sim.players) {
    if (!p.alive || p.air || p.mount || p.riding || p.faction === "worm") continue;
    const d = dist(p, w);
    if (d > WORM.surgeRadius) continue;
    p.blindUntil = Math.max(p.blindUntil, sim.time + 1);
    // On ledges the backwash drags towards the worm; on sand the wave carries people along.
    const a = isRock(p.x, p.y) ? Math.atan2(w.y - p.y, w.x - p.x) : w.angle;
    p.vx += Math.cos(a) * 1100 * dt;
    p.vy += Math.sin(a) * 1100 * dt;
    damagePlayer(sim, p, 6 * dt, "slow", null);
  }
}

function stepVortex(sim: Sim, dt: number) {
  for (const v of sim.devices) {
    if (v.kind !== "vortex") continue;
    for (const p of sim.players) {
      const d = dist(p, v);
      if (!p.alive || p.air || p.mount || p.riding || p.faction === "worm" || d > v.r || d < 5 || isRock(p.x, p.y)) continue;
      const f = 900 * (1 - d / (v.r * 1.3)) * dt;
      p.vx += ((v.x - p.x) / d) * f;
      p.vy += ((v.y - p.y) / d) * f;
    }
    for (const u of sim.units) {
      const d = dist(u, v);
      if (u.kind !== "harvester" || u.state === "drop" || d > v.r || d < 5) continue;
      u.x += ((v.x - u.x) / d) * 24 * dt;
      u.y += ((v.y - u.y) / d) * 24 * dt;
    }
  }
}

export function stepWorm(sim: Sim, dt: number) {
  const w = sim.worm;
  const pl = sim.players.find((p) => p.faction === "worm")!;
  const input = sim.input(pl);
  w.t = Math.max(0, w.t - dt);

  if (w.state === "ridden") {
    stepRide(sim, dt, clamp(input.mx, -1, 1));
    if (sim.end) return;
  }

  // Steering: A/D if pressed, otherwise towards the cursor.
  const steer = Math.abs(input.mx) > 0.1
    ? clamp(input.mx, -1, 1)
    : clamp(angleDiff(w.angle, input.aim) * 3, -1, 1);
  const controlled = w.state !== "breach" && !(w.state === "ridden" && w.riders.length === 2);
  if (controlled) w.angle += steer * WORM.turn[w.stage - 1] * dt;

  if (w.state === "under") {
    const thumper = sim.devices.filter((d) => d.kind === "thumper" && dist(d, w) < WORM.thumperRange)
      .sort((a, b) => dist(a, w) - dist(b, w))[0];
    if (thumper && dist(thumper, w) > 30) {
      const pull = clamp(angleDiff(w.angle, Math.atan2(thumper.y - w.y, thumper.x - w.x)), -1, 1);
      w.angle += pull * WORM.thumperPull * dt;
    }
  }

  let speed = WORM.speed;
  switch (w.state) {
    case "under": {
      const diving = input.jump;
      w.momentum = clamp(w.momentum + (diving ? 0.4 : -0.08) * dt, 0, 1);
      if (diving) speed = WORM.diveSpeed;
      else if (input.my > 0.5) speed *= 0.5;
      w.hp = Math.min(WORM.hp[w.stage - 1], w.hp + 12 * dt);
      if (input.fire && sim.time >= w.breachAt && !isRock(w.x, w.y)) {
        w.state = "telegraph";
        w.t = WORM.telegraph;
        sim.fx.push({ k: "telegraph", x: w.x, y: w.y, r: mawRadius(sim) });
      } else if (input.alt && sim.time >= w.surgeAt) {
        w.surgeUntil = sim.time + WORM.surgeTime;
        w.surgeAt = sim.time + WORM.surgeCd;
        sim.fx.push({ k: "surge", x: w.x, y: w.y, r: WORM.surgeRadius });
      } else if (input.ability && w.stage === 3 && sim.time >= w.vortexAt) {
        w.vortexAt = sim.time + WORM.vortexCd;
        sim.addDevice("vortex", w.x, w.y, WORM.vortexRadius, WORM.vortexTime, pl.id);
      }
      break;
    }
    case "telegraph":
      speed = WORM.telegraphSpeed;
      if (w.t <= 0) {
        w.state = "breach";
        w.t = WORM.breach;
        bite(sim);
      }
      break;
    case "breach":
      speed = WORM.breachSpeed * 0.4;
      if (w.t <= 0) { w.state = "recover"; w.t = WORM.recover; w.momentum = 0; }
      break;
    case "recover":
      speed = 110;
      if (w.t <= 0) { w.state = "under"; w.breachAt = sim.time + WORM.breachCd; }
      break;
    case "driven":
      if (w.t <= 0) { w.state = "under"; w.breachAt = sim.time + 1; }
      break;
    case "ridden":
      speed = w.riders.length === 2 ? WORM.riddenSpeed : 100;
      break;
  }
  if (sim.time < w.surgeUntil) stepSurge(sim, dt);
  stepVortex(sim, dt);
  advance(sim, speed, dt);
  stepTrail(sim);

  pl.x = w.x; pl.y = w.y; pl.z = ground(w.x, w.y); pl.aim = w.angle; pl.hp = w.hp;
  w.riders.forEach((id, i) => {
    const p = sim.player(id)!;
    const seat = w.trail[1 + i * 2];
    p.x = seat.x; p.y = seat.y; p.vx = p.vy = p.vz = 0;
    p.z = ground(seat.x, seat.y) + 4 + WORM.radius[w.stage - 1];
    p.air = false;
  });
}
