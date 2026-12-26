import { BALLISTICS, CLASSES, GEAR, WORM, teams } from "../shared/config.ts";
import {
  CELL, COLS, FORTRESS, FREIGHTER, H, ROWS, SIETCH, W, angleDiff, clamp, dist, ground, isRock, nearest, slope, traceWorld, wallBetween, type Vec2, type Vec3,
} from "../shared/map.ts";
import { navigate } from "./nav.ts";
import { emptyInput, type Input } from "../shared/protocol.ts";
import { canSee, eye, UNIT_RADIUS } from "../sim/combat.ts";
import type { Player, Sim, Unit } from "../sim/state.ts";
import { wormSurfaced } from "../sim/worm.ts";

/** The Sietch raid: when it runs, where the party gathers, and how long it waits for stragglers. */
const RAID = { every: 600, length: 150, muster: { x: SIETCH.x - 420, y: SIETCH.y - 330 }, wait: 45 };
/** Engineers keep the harvesters alive and recons watch the outposts while the others raid. */
const raids = (p: Player) => p.faction === "harkonnen" && p.cls !== "engineer" && p.cls !== "recon";

interface Memory { goal: Vec2; until: number; side: number; rallyUntil: number }

const blockedCell = Uint8Array.from({ length: COLS * ROWS }, (_, i) => {
  const x = ((i % COLS) + 0.5) * CELL, y = (Math.floor(i / COLS) + 0.5) * CELL;
  const near = [[0, 0], [26, 0], [-26, 0], [0, 26], [0, -26]].some(([dx, dy]) => isRock(x + dx, y + dy));
  return near ? 1 : 0;
});

function clearSand(a: Vec2, b: Vec2): boolean {
  const n = Math.ceil(dist(a, b) / 16);
  for (let i = 1; i <= n; i++) {
    if (isRock(a.x + ((b.x - a.x) * i) / n, a.y + ((b.y - a.y) * i) / n)) return false;
  }
  return true;
}

/** Breadth-first search from the goal; returns the farthest directly reachable point of the path. */
function sandWaypoint(from: Vec2, goal: Vec2): Vec2 | null {
  const cell = (v: Vec2) => clamp(Math.floor(v.y / CELL), 0, ROWS - 1) * COLS + clamp(Math.floor(v.x / CELL), 0, COLS - 1);
  const centre = (i: number) => ({ x: ((i % COLS) + 0.5) * CELL, y: (Math.floor(i / COLS) + 0.5) * CELL });
  const start = cell(from), end = cell(goal);
  const next = new Int32Array(COLS * ROWS).fill(-1);
  const queue = [end];
  next[end] = end;
  for (let q = 0; q < queue.length && next[start] < 0; q++) {
    const c = queue[q], cx = c % COLS;
    for (const n of [cx > 0 ? c - 1 : -1, cx < COLS - 1 ? c + 1 : -1, c - COLS, c + COLS]) {
      if (n < 0 || n >= next.length || next[n] >= 0 || (blockedCell[n] && n !== start)) continue;
      next[n] = c;
      queue.push(n);
    }
  }
  if (next[start] < 0) return null;
  let c = next[start], best = centre(c);
  for (let i = 0; i < 12 && c !== end; i++) {
    c = next[c];
    if (!clearSand(from, centre(c))) break;
    best = centre(c);
  }
  return best;
}

/** Bots only act on what their faction could perceive: line of sight, wormsign, or the vibration field. */
export class Bots {
  private mem = new Map<number, Memory>();
  /** 0..1: how readily the worm breaches on weak signals. */
  constructor(private wormAggression = 0.5) {}

  step(sim: Sim) {
    for (const p of sim.players) {
      if (!p.bot || (!sim.bots && p.faction !== "worm")) continue;
      if (p.faction === "worm") sim.inputs.set(p.id, this.worm(sim, p));
      // Staggered at 10 Hz: cheap, and gives bots a touch of reaction time.
      else if ((sim.tick + p.id) % 2 === 0) {
        sim.inputs.set(p.id, p.faction === "harkonnen" ? this.harkonnen(sim, p) : this.fremen(sim, p));
      }
    }
  }

  private memory(sim: Sim, p: Player): Memory {
    let m = this.mem.get(p.id);
    if (!m) {
      m = { goal: { x: p.x, y: p.y }, until: 0, side: sim.rand() * Math.PI * 2, rallyUntil: 0 };
      this.mem.set(p.id, m);
    }
    return m;
  }

  // ---- Shai-Hulud: follows the vibration field, nothing else ----
  private worm(sim: Sim, p: Player): Input {
    const w = sim.worm;
    const m = this.memory(sim, p);
    const input = emptyInput();
    input.aim = w.angle;
    if (w.state === "ridden") {
      input.mx = Math.sin(sim.time * 2.3) > 0 ? 0.6 : -0.6;
      return input;
    }
    if (sim.tick % 6 === 0 || sim.time > m.until) {
      let best = 0.9, cell = -1;
      for (let i = 0; i < sim.vibration.length; i++) {
        const v = sim.vibration[i];
        // A digesting worm has no use for harvesters and thumpers; it hunts infantry instead.
        if (v < 0.9 || (v > 16 && sim.time < w.digestUntil)) continue;
        const d = Math.hypot(((i % COLS) + 0.5) * CELL - w.x, (Math.floor(i / COLS) + 0.5) * CELL - w.y);
        const score = (Math.min(v, 30) * 300) / (300 + d);
        if (score > best) { best = score; cell = i; }
      }
      if (cell >= 0) {
        m.goal = { x: ((cell % COLS) + 0.5) * CELL, y: (Math.floor(cell / COLS) + 0.5) * CELL };
        m.until = sim.time + 1;
      } else if (sim.time > m.until && (dist(w, m.goal) < 120 || sim.time > m.until + 8)) {
        m.goal = { x: 200 + sim.rand() * (W - 400), y: 200 + sim.rand() * (H - 400) };
        m.until = sim.time;
      }
    }
    const d = dist(w, m.goal);
    input.aim = this.wormPath(w, w.angle, m.goal);
    input.jump = w.momentum < 0.7 && d > 80;
    // Inside the turning circle: slow down and come around.
    if (d < 130 && Math.abs(angleDiff(w.angle, input.aim)) > 1) input.my = 1;

    let near = 0;
    for (let gy = -1; gy <= 1; gy++) for (let gx = -1; gx <= 1; gx++) {
      near = Math.max(near, sim.vibrationAt(w.x + gx * CELL, w.y + gy * CELL));
    }
    const threshold = 4 - this.wormAggression * 3;
    if (d < 38 && near > threshold) input.fire = true;
    if (w.stage === 3 && near > 12 && d < 90) input.ability = true;
    if (near > 1 && near < threshold && sim.rand() < 0.02) input.alt = true;
    return input;
  }

  /** Heading towards goal: straight if the sand is clear, otherwise along a grid path around the rock. */
  private wormPath(from: Vec2, heading: number, goal: Vec2): number {
    const next = clearSand(from, goal) ? goal : sandWaypoint(from, goal);
    return next ? Math.atan2(next.y - from.y, next.x - from.x) : heading;
  }

  // ---- shared infantry helpers ----
  private seekEnemy(sim: Sim, p: Player, range: number): Player | null {
    let best: Player | null = null, bestD = range;
    for (const e of sim.players) {
      if (!e.alive || e.faction === p.faction || e.faction === "worm") continue;
      const d = dist(p, e);
      if (d < bestD && canSee(sim, p, e, range)) { best = e; bestD = d; }
    }
    return best;
  }

  private moveTo(p: Player, input: Input, goal: Vec2, stop = 12) {
    if (dist(p, goal) < stop && !wallBetween(p, goal)) return;
    const via = navigate(p, goal);
    const d = Math.max(1, dist(p, via));
    input.mx = (via.x - p.x) / d;
    input.my = (via.y - p.y) / d;
    input.aim = Math.atan2(input.my, input.mx);
  }

  private aimAt(sim: Sim, p: Player, input: Input, t: Vec3 & { vx?: number; vy?: number }, error = 0.06, height = GEAR.height / 2) {
    const speed = CLASSES[p.cls].primary.speed;
    const lead = speed ? dist(p, t) / speed : 0;
    const x = t.x + (t.vx ?? 0) * lead, y = t.y + (t.vy ?? 0) * lead;
    input.aim = Math.atan2(y - p.y, x - p.x) + (sim.rand() - 0.5) * 2 * error;
    input.reach = Math.hypot(x - p.x, y - p.y);
    input.pitch = Math.atan2(t.z + height - (p.z + GEAR.eye), Math.max(10, input.reach)) + (sim.rand() - 0.5) * error * 0.6;
    // Darts drop on their way.
    const dart = CLASSES[p.cls].secondary;
    if (input.alt && dart.kind === "projectile" && !dart.blast) input.pitch += (BALLISTICS.dartGravity * input.reach) / (2 * dart.speed! ** 2);
  }

  /** Distance to wormsign if the player could notice it. */
  private wormNear(sim: Sim, p: Player): number {
    if (sim.worm.state === "driven") return Infinity;
    const d = dist(p, sim.worm);
    return d < WORM.wormsign * 0.7 && !sim.inStorm(p.x, p.y) ? d : Infinity;
  }

  private dodgeBreach(sim: Sim, p: Player, input: Input): boolean {
    if (sim.worm.state !== "telegraph" || dist(p, sim.worm) > 80 || isRock(p.x, p.y)) return false;
    // Humans do not dodge perfectly either: roughly every other telegraph catches a bot off guard.
    if ((p.id * 7 + Math.floor(sim.time / 3)) % 2 === 0) return false;
    const a = Math.atan2(p.y - sim.worm.y, p.x - sim.worm.x);
    input.mx = Math.cos(a); input.my = Math.sin(a);
    input.jump = input.shift = p.faction === "harkonnen";
    return true;
  }

  /** Can a shot from p reach a building or vehicle? Otherwise the bot has to move closer. */
  private clearShot(p: Player, u: Unit): boolean {
    return traceWorld(eye(p), { x: u.x, y: u.y, z: u.z + 30 }) > 1 - (UNIT_RADIUS[u.kind] + 8) / Math.max(60, dist(p, u));
  }

  /** Sidestep while shooting, so bots are not standing targets. */
  private strafe(sim: Sim, p: Player, input: Input, enemy: Vec2) {
    const side = Math.sin(sim.time * 1.3 + p.id * 2) > 0 ? 1 : -1;
    const a = Math.atan2(enemy.y - p.y, enemy.x - p.x) + (side * Math.PI) / 2;
    input.mx = Math.cos(a); input.my = Math.sin(a);
  }

  private orbit(sim: Sim, m: Memory, c: Vec2, r: number): Vec2 {
    const a = m.side + sim.time * 0.12;
    return { x: clamp(c.x + Math.cos(a) * r, 20, W - 20), y: clamp(c.y + Math.sin(a) * r, 20, H - 20) };
  }

  // ---- Harkonnen: escort harvesters, hold outposts, late Sietch raid ----
  private harkonnen(sim: Sim, p: Player): Input {
    const input = emptyInput();
    input.aim = p.aim;
    const m = this.memory(sim, p);
    const def = CLASSES[p.cls];
    const harvesters = sim.units.filter((u) => u.kind === "harvester");
    const posts = sim.units.filter((u) => u.kind === "outpost");
    const alarm = posts.filter((o) => sim.time - o.hitAt < 10).sort((a, b) => dist(a, p) - dist(b, p))[0];
    const raidT = sim.time % RAID.every - (RAID.every - RAID.length);
    const raiding = raids(p) && (raidT > 0 || sim.chargeAt > 0 && dist(p, SIETCH) < 500);

    let goal: Vec2 = this.orbit(sim, m, posts[p.id % Math.max(1, posts.length)] ?? FORTRESS, 70);
    if (raiding) {
      const party = sim.players.filter((a) => a.alive && raids(a));
      const inside = party.filter((a) => dist(a, SIETCH) < 330);
      // Gather outside, then storm the core together.
      const gathered = party.filter((a) => dist(a, RAID.muster) < 150).length + inside.length;
      if (sim.chargeAt === 0 && inside.length === 0 && raidT < RAID.wait && gathered < party.length) {
        goal = this.orbit(sim, m, RAID.muster, 60);
      } else {
        goal = SIETCH;
        // The one closest to the core plants, the others keep the defenders off.
        const planter = inside.reduce<Player | null>((a, b) => (a && dist(a, SIETCH) <= dist(b, SIETCH) ? a : b), null);
        if (sim.chargeAt === 0 && planter === p && dist(p, SIETCH) < 40) input.interact = true;
        else if (dist(p, SIETCH) < 60) goal = this.orbit(sim, m, SIETCH, 40);
      }
    } else if (alarm && (p.cls === "trooper" || p.cls === "recon")) {
      goal = this.orbit(sim, m, alarm, 75);
    } else if (harvesters.length > 0 && p.cls !== "recon") {
      const h = harvesters.reduce((a, b) => (dist(a, p) < dist(b, p) ? a : b));
      goal = this.orbit(sim, m, h, p.cls === "engineer" ? 55 : 105);
      if (p.cls === "engineer" && h.hp < h.maxHp * 0.9 && dist(p, h) < 90) input.alt = true;
    } else if (p.cls === "engineer") {
      const f = [...sim.fields].sort((a, b) => dist(a, FORTRESS) - dist(b, FORTRESS))[0];
      if (f) goal = f;
    }
    this.moveTo(p, input, goal, raiding ? 15 : 30);

    const enemy = this.seekEnemy(sim, p, Math.min(def.primary.range * 0.95, 430));
    const wormD = this.wormNear(sim, p);
    const onSand = !isRock(p.x, p.y);
    if (enemy && !input.interact) {
      this.aimAt(sim, p, input, enemy, 0.12);
      input.fire = true;
      if (p.cls === "trooper" || p.cls === "incinerator") input.alt = dist(p, enemy) < 200;
      if (p.cls !== "incinerator" && dist(p, enemy) < def.primary.range * 0.6) this.strafe(sim, p, input, enemy);
      if (p.hp < def.hp * 0.35 && p.cls !== "incinerator") {
        // Badly hurt: break contact towards the nearest outpost guns.
        const { aim, pitch } = input;
        this.moveTo(p, input, posts.reduce((a: Vec2, b) => (dist(b, p) < dist(a, p) ? b : a), FORTRESS), 40);
        Object.assign(input, { aim, pitch });
        input.shift = true;
      }
      if (p.cls === "incinerator") { this.moveTo(p, input, enemy, 60); this.aimAt(sim, p, input, enemy); }
      // The shield dilemma: worth it under fire, suicidal with wormsign close by.
      input.shield = dist(p, enemy) < 260 && (wormD > 260 || !onSand);
      if (p.cls === "incinerator" && dist(p, enemy) < 90 && !onSand) input.ability = true;
    } else if (wormSurfaced(sim) && dist(p, sim.worm) < def.primary.range) {
      this.aimAt(sim, p, input, { x: sim.worm.x, y: sim.worm.y, z: ground(sim.worm.x, sim.worm.y) + 12 });
      input.fire = true;
    }
    if (p.cls === "commander" && (enemy || harvesters.some((h) => h.state === "evac"))) input.ability = true;
    if (p.cls === "recon" && enemy) input.ability = true;
    if (p.cls === "engineer" && harvesters.length < 2) input.ability = sim.fields.some((f) => dist(p, f) < f.r);
    if (p.cls === "engineer" && enemy) input.ability = true;

    if (onSand && wormD < 170) {
      const rock = nearest("rock", p.x, p.y);
      if (rock) { const aim = input.aim; this.moveTo(p, input, rock); input.aim = aim; }
      input.jump = true; input.shift = true;
    } else if (dist(p, goal) > 160) {
      input.jump = p.fuel > (p.air ? 5 : 80) && sim.alt(p) < 34;
    }
    this.dodgeBreach(sim, p, input);
    return input;
  }

  // ---- Fremen: thumper lures, outpost sabotage, worm riding ----
  private fremen(sim: Sim, p: Player): Input {
    const input = emptyInput();
    input.aim = p.aim;
    const m = this.memory(sim, p);
    const def = CLASSES[p.cls];
    if (p.riding) return this.ride(sim, p, input);
    this.pickClass(sim, p);

    const harvesters = sim.units.filter((u) => u.kind === "harvester" && u.state !== "drop");
    const posts = sim.units.filter((u) => u.kind === "outpost");
    const enemy = this.seekEnemy(sim, p, p.cls === "fedaykin" ? 260 : Math.min(def.primary.range, 400));
    // The raiding party focuses one outpost at a time, starting with the one closest to home.
    const target = posts.sort((a, b) => dist(a, SIETCH) - dist(b, SIETCH))[0] as Unit | undefined;
    let goal: Vec2 = target ?? FORTRESS;
    let stop = 10;

    if (sim.chargeAt > 0 || sim.players.some((e) => e.faction === "harkonnen" && e.interactT > 0)) {
      goal = SIETCH;
      if (sim.chargeAt > 0 && dist(p, SIETCH) < 40) input.interact = true;
    } else if (p.cls === "saboteur") {
      const h = harvesters.sort((a, b) => dist(a, p) - dist(b, p))[0];
      if (h && sim.time >= p.cd[2]) {
        goal = h;
        if (dist(p, h) < 85) { input.ability = true; input.reach = 0; }
      }
    } else if (p.cls === "sandrider") {
      const w = sim.worm;
      const lure = sim.devices.find((d) => d.kind === "thumper") ?? harvesters[0];
      if (w.riders.length === 1 || wormSurfaced(sim) && dist(p, w) < 260) goal = w;
      else if (lure) { goal = this.orbit(sim, m, lure, 75); stop = 20; }
      if (wormSurfaced(sim)) input.ability = true;
    } else if (p.cls === "sandwalker" && enemy) {
      goal = this.orbit(sim, m, enemy, 300);
    } else if (sim.time > sim.salvageAt && dist(p, FREIGHTER) < 350) goal = FREIGHTER;

    const attacking = target && goal === target;
    if (attacking) stop = clamp(def.primary.range * 0.6, 30, 200);
    if (attacking && !this.clearShot(p, target)) stop = 40;
    this.moveTo(p, input, goal, stop);
    if (attacking && !enemy) this.rally(sim, p, m, input, target);

    if (enemy && !input.interact) {
      const d = dist(p, enemy);
      if (p.cls !== "fedaykin" && p.cls !== "sandrider" && d < def.primary.range * 0.5) this.strafe(sim, p, input, enemy);
      if (p.cls === "fedaykin") {
        this.moveTo(p, input, enemy, 14);
        input.ability = d < 130 && d > 40;
        input.alt = d > 60;
      }
      if (p.cls === "trapper") { input.alt = d < 80; input.ability = d < 150 && !input.ability; }
      if (p.cls === "sandwalker") { input.alt = true; input.ability = d < 150; }
      if (p.cls === "sayyadina") input.ability = d < 200;
      const abilityWasThumper = p.cls === "saboteur" && input.ability;
      this.aimAt(sim, p, input, enemy);
      if (abilityWasThumper) input.reach = 0;
      input.fire = d < def.primary.range;
    } else if (attacking && target && dist(p, target) - UNIT_RADIUS.outpost < def.primary.range && this.clearShot(p, target)) {
      this.aimAt(sim, p, input, target, 0.02, 24);
      input.fire = true;
    }
    if (p.cls === "saboteur" && target && dist(p, target) < 95) {
      this.moveTo(p, input, target, 40);
      this.aimAt(sim, p, input, target, 0, 0);
      const placed = sim.devices.some((d) => d.kind === "charge" && d.owner === p.id);
      input.alt = !p.prevAlt && (!placed || sim.tick % 8 < 2);
    }
    // Satchels go onto the outpost; without them the saboteur covers the approach with smoke.
    if (target && !p.prevGadget) {
      const d = dist(p, target);
      if (p.satchels > 0 ? d < 90 : p.cls === "saboteur" && d < 240) {
        input.gadget = true;
        if (p.satchels > 0) { input.aim = Math.atan2(target.y - p.y, target.x - p.x); input.reach = d; }
      }
    }
    if (p.cls === "sayyadina") {
      input.alt = sim.players.some((a) => a.alive && a.faction === "fremen" && dist(a, p) < 90 && a.hp < CLASSES[a.cls].hp * 0.7);
    }

    // Ski whenever the slope helps.
    if (!isRock(p.x, p.y) && dist(p, goal) > 120 && !enemy) {
      const g = slope(p.x, p.y);
      input.shift = -(g.x * input.mx + g.y * input.my) > (p.ski ? -0.12 : 0.1);
    }
    if (p.cls !== "sandrider") this.dodgeBreach(sim, p, input);
    return input;
  }

  /** Attack in waves: wait outside gun range until a few others have caught up. */
  private rally(sim: Sim, p: Player, m: Memory, input: Input, target: Unit) {
    const d = dist(p, target);
    if (d > 520 || d < 320) return;
    const friends = sim.players.filter((a) => a.alive && a.faction === "fremen" && dist(a, target) < 540).length;
    if (sim.time > m.rallyUntil + 40) m.rallyUntil = sim.time + 15;
    if (friends < Math.min(3, teams(sim.size).fremen) && sim.time < m.rallyUntil) input.mx = input.my = 0;
  }

  /** Sandriders need a partner, so dead bots retrain once the worm is worth riding. */
  private pickClass(sim: Sim, p: Player) {
    const team = sim.players.filter((f) => f.faction === "fremen");
    const riders = team.filter((f) => f.nextCls === "sandrider").length;
    if (sim.worm.stage >= 2 && riders < 2 && p.cls === "trapper") p.nextCls = "sandrider";
  }

  private ride(sim: Sim, p: Player, input: Input): Input {
    const w = sim.worm;
    if (Math.abs(p.balance) > 0.53 && sim.rand() < 0.7) input.mx = -Math.sign(p.balance);
    // Circle on open sand until the Maker is broken in, then charge the fortress.
    const goal = w.rideTime > 30 ? FORTRESS : { x: 1500, y: 720 };
    input.aim = dist(w, goal) < 150 && goal !== FORTRESS ? w.angle + 1 : this.wormPath(w, w.angle, goal);
    if (w.rideTime >= 45) input.aim = Math.atan2(FORTRESS.y - w.y, FORTRESS.x - w.x);
    return input;
  }
}
