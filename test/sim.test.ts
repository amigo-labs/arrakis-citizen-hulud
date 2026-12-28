import { describe, expect, test } from "bun:test";
import { BALLISTICS, CLASSES, DT, GADGET, GEAR, GENERATOR, MATCH, MOVE, WORM, type ClassId } from "../src/shared/config.ts";
import { CENTER, FORTRESS, FREIGHTER, H, OUTPOST_SITES, SIETCH, W, ground, isRock, slope, traceWorld, wallBetween } from "../src/shared/map.ts";
import { emptyInput, type Input } from "../src/shared/protocol.ts";
import { navigate } from "../src/server/nav.ts";
import { Bots } from "../src/server/bots.ts";
import { canSee, damagePlayer, damageUnit, explode, fireHitscan } from "../src/sim/combat.ts";
import { Sim, type Player } from "../src/sim/state.ts";
import { stepSim } from "../src/sim/step.ts";
import { tryHook } from "../src/sim/worm.ts";

const byClass = (sim: Sim, cls: ClassId) => sim.players.find((p) => p.cls === cls)!;
const put = (p: Player, x: number, y: number) => { p.x = x; p.y = y; p.z = ground(x, y); p.vx = p.vy = p.vz = 0; p.air = false; };
const hold = (sim: Sim, p: Player, i: Partial<Input>) => sim.inputs.set(p.id, { ...emptyInput(), ...i });
const run = (sim: Sim, seconds: number) => { for (let t = 0; t < seconds; t += DT) stepSim(sim, DT); };

/** Quiet corner of open sand with nobody else and no harvester around. */
const SAND = { x: 1600, y: 1150 };
function empty(): Sim {
  const sim = new Sim(1);
  sim.nextHarvester = sim.nextBlow = sim.nextMinor = Infinity;
  Object.assign(sim.worm, { x: 2500, y: 1250, angle: 0 });
  return sim;
}
function wormAt(sim: Sim, x: number, y: number, state: Sim["worm"]["state"] = "under") {
  Object.assign(sim.worm, { x, y, state, trail: [], breachAt: 0 });
}
const wormPlayer = (sim: Sim) => byClass(sim, "worm");

describe("map", () => {
  test("bases and outposts stand on rock, the great blow on sand", () => {
    for (const p of [FORTRESS, SIETCH, ...OUTPOST_SITES]) expect(isRock(p.x, p.y)).toBe(true);
    expect(isRock(CENTER.x, CENTER.y)).toBe(false);
    expect(isRock(SAND.x, SAND.y)).toBe(false);
  });
  test("most of the basin is open sand", () => {
    let sand = 0, all = 0;
    for (let x = 5; x < W; x += 20) for (let y = 5; y < H; y += 20) { all++; if (!isRock(x, y)) sand++; }
    expect(sand / all).toBeGreaterThan(0.55);
    expect(sand / all).toBeLessThan(0.8);
  });
});

describe("hits", () => {
  test("the shooter learns whether a shield stopped the shot, it hurt or it killed", () => {
    const sim = empty(), fremen = byClass(sim, "sandrider"), hark = byClass(sim, "trooper"), gun = { dmg: 5, range: 300, spread: 0, type: "kinetic" as const };
    sim.players = [fremen, hark, wormPlayer(sim)];
    put(fremen, SAND.x, SAND.y); put(hark, SAND.x + 40, SAND.y);
    fremen.aim = 0; fremen.pitch = Math.atan2(hark.z + 8 - fremen.z - GEAR.eye, 40);
    const shoot = (dmg: number) => { sim.hits = []; fireHitscan(sim, fremen, { ...gun, dmg }); return sim.hits.map((h) => h.what); };
    hark.shieldOn = true;
    expect(shoot(5)).toEqual([1]);
    hark.shieldOn = false;
    expect(shoot(5)).toEqual([2]);
    expect(shoot(500)).toEqual([3]);
    expect(shoot(5)).toEqual([]);
  });
  test("only a worm above the sand can be hit", () => {
    const sim = empty(), hark = byClass(sim, "trooper");
    put(hark, SAND.x, SAND.y);
    for (const [state, hits] of [["under", 0], ["telegraph", 0], ["breach", 1], ["recover", 1]] as const) {
      wormAt(sim, SAND.x + 60, SAND.y, state);
      sim.hits = [];
      explode(sim, { x: SAND.x + 60, y: SAND.y, z: ground(SAND.x + 60, SAND.y) }, 30, 5, 1, hark);
      expect(sim.hits.length).toBe(hits);
    }
  });
});

describe("shield dilemma", () => {
  test("stops bullets but not slow blades", () => {
    const sim = empty();
    const p = byClass(sim, "trooper");
    p.shieldOn = true;
    const hp = p.hp;
    damagePlayer(sim, p, 20, "kinetic", null);
    expect(p.hp).toBe(hp);
    damagePlayer(sim, p, 20, "slow", null);
    expect(p.hp).toBe(hp - 20);
  });
  test("glows on the worm's sonar on sand, not on rock", () => {
    const sim = empty();
    const p = byClass(sim, "trooper");
    put(p, SAND.x, SAND.y);
    hold(sim, p, { shield: true });
    run(sim, 3);
    expect(sim.vibrationAt(p.x, p.y)).toBeGreaterThan(5);
    put(p, OUTPOST_SITES[0].x, OUTPOST_SITES[0].y);
    run(sim, 3);
    expect(sim.vibrationAt(p.x, p.y)).toBe(0);
  });
});

describe("vibration", () => {
  test("a skiing Fremen is quieter than a walking one", () => {
    const loud = (shift: boolean) => {
      const sim = empty();
      const p = byClass(sim, "fedaykin");
      put(p, SAND.x, SAND.y);
      hold(sim, p, { mx: 1, shift });
      run(sim, 1);
      return sim.vibration.reduce((a, b) => a + b, 0);
    };
    expect(loud(true)).toBeLessThan(loud(false) * 0.25);
  });
  test("thumper energy does not depend on the tick rate", () => {
    const total = (dt: number) => {
      const sim = empty();
      sim.addDevice("thumper", SAND.x, SAND.y, 8, 22, byClass(sim, "saboteur").id);
      for (let t = 0; t < 5; t += dt) stepSim(sim, dt);
      return sim.vibrationAt(SAND.x, SAND.y);
    };
    expect(Math.abs(total(0.05) - total(0.025)) / total(0.05)).toBeLessThan(0.15);
  });
});

describe("Shai-Hulud", () => {
  test("breach is telegraphed for half a second, then swallows sand but not rock", () => {
    const sim = empty();
    const prey = byClass(sim, "trooper");
    const safe = byClass(sim, "engineer");
    put(prey, SAND.x + 40, SAND.y);
    wormAt(sim, SAND.x, SAND.y);
    hold(sim, wormPlayer(sim), { fire: true });
    run(sim, 0.4);
    expect(sim.worm.state).toBe("telegraph");
    expect(prey.alive).toBe(true);
    run(sim, 0.3);
    expect(prey.alive).toBe(false);
    expect(safe.alive).toBe(true);
    expect(sim.worm.soldiers).toBe(1);
  });
  test("jetpackers are out of reach without dive momentum", () => {
    for (const [momentum, survives] of [[0, true], [1, false]] as const) {
      const sim = empty();
      const p = byClass(sim, "trooper");
      put(p, SAND.x + 30, SAND.y);
      hold(sim, p, { jump: true });
      wormAt(sim, SAND.x, SAND.y);
      sim.worm.momentum = momentum;
      hold(sim, wormPlayer(sim), { fire: true });
      run(sim, 0.8);
      expect(p.alive).toBe(survives);
    }
  });
  test("grows after one harvester and cannot swallow the next while digesting", () => {
    const sim = empty();
    const eat = () => {
      sim.addUnit("harvester", SAND.x + 35, SAND.y, 1400).state = "harvest";
      wormAt(sim, SAND.x, SAND.y);
      hold(sim, wormPlayer(sim), { fire: true });
      run(sim, 0.8);
    };
    eat();
    expect(sim.worm.harvesters).toBe(1);
    expect(sim.worm.stage).toBe(2);
    eat();
    expect(sim.worm.harvesters).toBe(1);
    expect(sim.units.find((u) => u.kind === "harvester")!.hp).toBe(1400 - WORM.digestDamage);
  });
  test("never enters rock and never gets stuck, whatever the input", () => {
    for (let seed = 1; seed <= 6; seed++) {
      const sim = empty();
      const rng = new Sim(seed).rand;
      wormAt(sim, SAND.x, SAND.y);
      let from = { x: sim.worm.x, y: sim.worm.y };
      let travelled = 0;
      for (let i = 1; i <= 3000; i++) {
        if (i % 40 === 0) hold(sim, wormPlayer(sim), { aim: rng() * 6.28, jump: rng() < 0.3 });
        stepSim(sim, DT);
        expect(isRock(sim.worm.x, sim.worm.y)).toBe(false);
        travelled += Math.hypot(sim.worm.x - from.x, sim.worm.y - from.y);
        from = { x: sim.worm.x, y: sim.worm.y };
        if (i % 60 === 0) { expect(travelled).toBeGreaterThan(60); travelled = 0; }
      }
    }
  });
});

describe("win conditions", () => {
  test("Harkonnen: quota", () => {
    const sim = empty();
    sim.quota = sim.goals.quota - 100;
    const h = sim.addUnit("harvester", SAND.x, SAND.y, 1400);
    Object.assign(h, { state: "evac", timer: 0.1, load: 200 });
    run(sim, 0.5);
    expect(sim.end?.winner).toBe("harkonnen");
  });
  test("Harkonnen: Sietch charge, unless it is defused", () => {
    for (const defuse of [false, true]) {
      const sim = empty();
      for (const p of sim.players) if (p.faction === "fremen") put(p, 2500, 1300);
      const h = byClass(sim, "trooper"), f = byClass(sim, "sayyadina");
      put(h, SIETCH.x, SIETCH.y);
      hold(sim, h, { interact: true });
      run(sim, sim.goals.plantTime + 0.5);
      expect(sim.chargeAt).toBeGreaterThan(0);
      hold(sim, h, {});
      if (defuse) { put(f, SIETCH.x, SIETCH.y); hold(sim, f, { interact: true }); }
      run(sim, MATCH.fuse + 1);
      expect(sim.end?.winner).toBe(defuse ? undefined : "harkonnen");
    }
  });
  test("Fremen: all outposts destroyed", () => {
    const sim = empty();
    const s = byClass(sim, "saboteur");
    for (const u of sim.units) if (u.kind === "outpost") u.hp = 5;
    for (const o of OUTPOST_SITES.slice(0, 3)) {
      put(s, o.x + 60, o.y); s.hp = 1e6; s.cd = [0, 0, 0];
      hold(sim, s, { fire: true, aim: Math.PI, reach: 60 });
      run(sim, 1);
    }
    expect(sim.end?.winner).toBe("fremen");
  });
  test("Fremen: two riders steer the worm into the fortress", () => {
    const sim = empty();
    const a = byClass(sim, "sandrider"), b = byClass(sim, "trapper");
    wormAt(sim, 1030, 420, "breach");
    sim.worm.t = 1;
    put(a, 1040, 420); put(b, 1040, 430);
    expect(tryHook(sim, a)).toBe(true);
    expect(tryHook(sim, b)).toBe(true);
    sim.worm.rideTime = MATCH.rideToWin;
    for (let i = 0; i < 400 && !sim.end; i++) {
      a.hp = b.hp = 1e6; a.balance = b.balance = 0;
      hold(sim, a, { aim: Math.atan2(FORTRESS.y - sim.worm.y, FORTRESS.x - sim.worm.x) });
      stepSim(sim, DT);
    }
    expect(sim.end?.winner).toBe("fremen");
  });
  test("worm: tribute, or running out the clock", () => {
    const sim = empty();
    Object.assign(sim.worm, { soldiers: sim.goals.soldiers - 1, harvesters: 4, ornithopters: 2 });
    put(byClass(sim, "trooper"), SAND.x + 35, SAND.y);
    wormAt(sim, SAND.x, SAND.y);
    hold(sim, wormPlayer(sim), { fire: true });
    run(sim, 0.8);
    expect(sim.end?.winner).toBe("worm");

    const late = empty();
    late.time = MATCH.duration - 0.1;
    run(late, 0.3);
    expect(late.end?.winner).toBe("worm");
  });
});

describe("gadgets, freighter and generator", () => {
  test("smoke hides Fremen from a distance until it clears", () => {
    const sim = empty();
    const s = byClass(sim, "saboteur"), viewer = { x: SAND.x + 200, y: SAND.y, z: ground(SAND.x, SAND.y) + 60 };
    put(s, SAND.x, SAND.y);
    expect(canSee(sim, viewer, s)).toBe(true);
    hold(sim, s, { gadget: true });
    run(sim, 1);
    expect(sim.devices.filter((d) => d.kind === "smoke").length).toBe(1);
    expect(canSee(sim, viewer, s)).toBe(false);
    run(sim, GADGET.smokeTime);
    expect(canSee(sim, viewer, s)).toBe(true);
  });
  test("freighter gives Fremen satchels and Harkonnen shield and damage tech", () => {
    const sim = empty();
    const f = byClass(sim, "trapper"), h = byClass(sim, "trooper");
    put(f, FREIGHTER.x, FREIGHTER.y);
    sim.salvageAt = 0;
    run(sim, 0.1);
    expect(f.satchels).toBe(GADGET.satchels);
    expect(f.buffUntil).toBe(0);
    put(f, SIETCH.x, SIETCH.y); put(h, FREIGHTER.x, FREIGHTER.y);
    h.shield = 5; h.shieldOffUntil = 1e9; sim.salvageAt = 0;
    run(sim, 0.1);
    expect(h.shield).toBe(100);
    expect(h.buffUntil).toBeGreaterThan(sim.time);
  });
  test("a held key throws one satchel, which goes off after its fuse", () => {
    const sim = empty();
    const f = byClass(sim, "trapper");
    const post = sim.units.find((u) => u.kind === "outpost")!;
    put(f, post.x + 60, post.y); f.hp = 1e6; f.satchels = 2;
    hold(sim, f, { gadget: true, aim: Math.PI, reach: 60 });
    run(sim, GADGET.satchelFuse - 0.5);
    expect(f.satchels).toBe(1);
    expect(post.hp).toBe(post.maxHp);
    run(sim, 1);
    expect(post.hp).toBeLessThan(post.maxHp - 200);
  });
  test("shields recharge only while the generator runs, and it is rebuilt", () => {
    const sim = empty();
    const p = byClass(sim, "trooper");
    p.shield = 50;
    damageUnit(sim, sim.units.find((u) => u.kind === "generator")!, 1e9);
    run(sim, 2);
    expect(p.shield).toBe(50);
    run(sim, GENERATOR.rebuild);
    expect(sim.units.some((u) => u.kind === "generator")).toBe(true);
    expect(p.shield).toBeGreaterThan(50);
  });
});

describe("height and cover", () => {
  test("jetpack climbs, runs dry and comes down on the surface", () => {
    const sim = empty();
    const p = byClass(sim, "trooper");
    put(p, SAND.x, SAND.y);
    hold(sim, p, { jump: true });
    run(sim, 1.5);
    expect(p.air).toBe(true);
    expect(sim.alt(p)).toBeGreaterThan(25);
    hold(sim, p, {});
    run(sim, 3);
    expect(p.air).toBe(false);
    expect(sim.alt(p)).toBeCloseTo(0, 5);
  });
  test("terrain and labyrinth walls block sight and shots", () => {
    const at = (x: number, y: number) => ({ x, y, z: ground(x, y) + 13 });
    expect(traceWorld(at(SIETCH.x, SIETCH.y), at(SIETCH.x + 260, SIETCH.y))).toBeLessThan(1);
    const low = { x: OUTPOST_SITES[0].x - 260, y: OUTPOST_SITES[0].y };
    expect(isRock(low.x, low.y)).toBe(false);
    expect(traceWorld(at(low.x, low.y), at(OUTPOST_SITES[0].x + 260, OUTPOST_SITES[0].y))).toBeLessThan(1);
  });
  test("nobody walks through walls, and every ring has a way to the core", () => {
    for (const angle of [0, 1, 2, 3, 4, 5]) {
      const sim = empty();
      const p = byClass(sim, "engineer");
      for (const f of sim.players) if (f.faction === "fremen") put(f, 2500, 1300);
      put(p, SIETCH.x + Math.cos(angle) * 240, SIETCH.y + Math.sin(angle) * 240);
      for (let i = 0; i < 60 / DT && Math.hypot(p.x - SIETCH.x, p.y - SIETCH.y) > 30; i++) {
        const before = { x: p.x, y: p.y };
        const via = navigate(p, SIETCH);
        const a = Math.atan2(via.y - p.y, via.x - p.x);
        hold(sim, p, { mx: Math.cos(a), my: Math.sin(a), jump: true });
        p.hp = 1e6;
        stepSim(sim, DT);
        expect(wallBetween(before, p)).toBe(false);
      }
      expect(Math.hypot(p.x - SIETCH.x, p.y - SIETCH.y)).toBeLessThanOrEqual(30);
    }
  });
  test("a boosted trooper does not pass through a wall", () => {
    for (let i = 0; i < 24; i++) {
      const sim = empty();
      const p = byClass(sim, "trooper"), a = (i / 24) * Math.PI * 2;
      put(p, SIETCH.x + Math.cos(a) * 211, SIETCH.y + Math.sin(a) * 211);
      hold(sim, p, { aim: a + Math.PI, ability: true });
      for (let k = 0; k < 10; k++) {
        const before = { x: p.x, y: p.y };
        stepSim(sim, DT);
        expect(wallBetween(before, p)).toBe(false);
      }
    }
  });
  test("a grenade on a wall does not hurt people behind it", () => {
    for (let i = 0; i < 24; i++) {
      const sim = empty();
      const t = byClass(sim, "trooper"), f = byClass(sim, "trapper"), a = (i / 24) * Math.PI * 2;
      put(t, SIETCH.x + Math.cos(a) * 235, SIETCH.y + Math.sin(a) * 235);
      put(f, SIETCH.x + Math.cos(a) * 178, SIETCH.y + Math.sin(a) * 178);
      if (!wallBetween(t, f)) continue;
      hold(sim, t, { aim: a + Math.PI, alt: true, reach: 60 });
      run(sim, 0.1);
      hold(sim, t, {});
      run(sim, 1.5);
      expect(f.hp).toBe(124);
    }
  });
  test("a shot needs the right vertical aim", () => {
    for (const [pitch, hit] of [[0, true], [0.6, false]] as const) {
      const sim = empty();
      const h = byClass(sim, "recon"), f = byClass(sim, "trapper");
      put(h, OUTPOST_SITES[0].x - 30, OUTPOST_SITES[0].y); put(f, h.x + 70, h.y);
      hold(sim, h, { fire: true, aim: 0, pitch });
      run(sim, 0.1);
      expect(f.hp < 124).toBe(hit);
    }
  });
});

describe("realistic weapons and bodies", () => {
  const plateau = OUTPOST_SITES[0];
  const duel = (d: number, height: number) => {
    const sim = empty(), h = byClass(sim, "recon"), f = byClass(sim, "trapper");
    put(h, plateau.x - 30, plateau.y); put(f, h.x + d, h.y);
    h.aim = 0; h.pitch = Math.atan2(f.z + height - (h.z + 13), d);
    fireHitscan(sim, h, { dmg: 10, range: 100, spread: 0, type: "kinetic" });
    return CLASSES.trapper.hp - f.hp;
  };
  test("bullets lose force over their range, and a hit in the head counts more", () => {
    expect(duel(30, 8)).toBeCloseTo(10, 5);
    const far = duel(80, 8);
    expect(far).toBeLessThan(10);
    expect(far).toBeGreaterThanOrEqual(10 * (1 - BALLISTICS.falloff));
    expect(duel(30, 15)).toBeCloseTo(10 * BALLISTICS.head, 5);
  });
  test("a runner's shots stray further than those of someone who stands still", () => {
    const stray = (vx: number) => {
      const sim = empty(), h = byClass(sim, "trooper");
      put(h, plateau.x, plateau.y); h.vx = vx;
      let worst = 0;
      for (let i = 0; i < 300; i++) fireHitscan(sim, h, { dmg: 1, range: 40, spread: 0.1, type: "kinetic" });
      for (const s of sim.fx) worst = Math.max(worst, Math.abs(Math.atan2(s.y2! - h.y, s.x2! - h.x)));
      return worst;
    };
    expect(stray(0)).toBeLessThan(0.1 * BALLISTICS.still + 0.001);
    expect(stray(115)).toBeGreaterThan(0.1);
  });
  test("a blast throws people away from it, and the worm feels it on sand but not on rock", () => {
    for (const [at, felt] of [[SAND, true], [plateau, false]] as const) {
      const sim = empty(), h = byClass(sim, "trooper"), f = byClass(sim, "trapper");
      put(h, 2500, 1300); put(f, at.x + 20, at.y);
      explode(sim, { x: at.x, y: at.y, z: ground(at.x, at.y) + 2 }, 50, 10, 1, h);
      expect(f.vx).toBeGreaterThan(20);
      expect(sim.vibrationAt(at.x, at.y) > 1).toBe(felt);
    }
  });
  test("armour overheats in a long sprint and cools down again", () => {
    const sim = empty(), h = byClass(sim, "trooper"), f = byClass(sim, "trapper");
    put(f, 2500, 1300); put(h, plateau.x, plateau.y);
    const pace = () => { put(h, plateau.x, plateau.y); run(sim, 0.4); return Math.hypot(h.vx, h.vy); };
    hold(sim, h, { mx: 1, shift: true });
    const fresh = pace();
    h.heat = 100;
    expect(pace()).toBeLessThan(fresh * 0.75);
    hold(sim, h, {});
    run(sim, 100 / MOVE.cool + 0.5);
    expect(h.heat).toBe(0);
  });
  test("walking up a dune is slower than walking down", () => {
    let at = SAND, steep = 0;
    for (let x = 1500; x < 1700; x += 5) { const g = slope(x, SAND.y).x; if (g > steep) { steep = g; at = { x, y: SAND.y }; } }
    const pace = (mx: number) => {
      const sim = empty(), f = byClass(sim, "trapper");
      put(f, at.x, at.y); hold(sim, f, { mx }); run(sim, 0.3);
      return Math.abs(f.vx);
    };
    expect(steep).toBeGreaterThan(0.1);
    expect(pace(1)).toBeLessThan(pace(-1));
  });
});

describe("ornithopter and outposts", () => {
  const boarded = () => {
    const sim = empty();
    const p = byClass(sim, "commander");
    put(p, SAND.x, SAND.y);
    hold(sim, p, { ability: true });
    run(sim, 0.1);
    hold(sim, p, { interact: true });
    run(sim, 0.1);
    return { sim, p };
  };
  test("a Harkonnen boards, flies and gets out again", () => {
    const { sim, p } = boarded();
    expect(p.mount).toBeGreaterThan(0);
    hold(sim, p, { mx: 1, jump: true });
    run(sim, 1.5);
    expect(p.x).toBeGreaterThan(SAND.x + 100);
    expect(sim.alt(p)).toBeGreaterThan(50);
    hold(sim, p, { interact: true });
    run(sim, 0.1);
    expect(p.mount).toBe(0);
    hold(sim, p, {});
    run(sim, 4);
    expect(p.alive).toBe(true);
    expect(p.air).toBe(false);
  });
  test("the worm swallows a low ornithopter with its pilot, but only with momentum", () => {
    for (const [momentum, eaten] of [[0, false], [1, true]] as const) {
      const { sim, p } = boarded();
      hold(sim, p, {});
      wormAt(sim, p.x - 40, p.y);
      sim.worm.momentum = momentum;
      hold(sim, wormPlayer(sim), { fire: true });
      run(sim, 0.7);
      expect(sim.worm.ornithopters).toBe(eaten ? 1 : 0);
      expect(p.alive).toBe(!eaten);
    }
  });
  test("a ridden worm does not crush a pilot overhead", () => {
    const { sim, p } = boarded();
    hold(sim, p, {});
    wormAt(sim, p.x, p.y, "ridden");
    const [a, b] = [byClass(sim, "sandrider"), byClass(sim, "fedaykin")];
    a.riding = b.riding = true;
    sim.worm.riders = [a.id, b.id];
    run(sim, 0.3);
    expect(p.alive).toBe(true);
  });
  test("a worm left on the fortress rock finds back to the sand", () => {
    const sim = empty();
    wormAt(sim, FORTRESS.x + 250, FORTRESS.y);
    run(sim, 10);
    expect(isRock(sim.worm.x, sim.worm.y)).toBe(false);
  });
  test("outposts crawl to another site and settle there", () => {
    const sim = empty();
    const o = sim.units.find((u) => u.kind === "outpost")!;
    o.moveAt = 0;
    run(sim, 1);
    expect(o.state).toBe("moving");
    const to = OUTPOST_SITES[o.site];
    run(sim, 60);
    expect(o.state).toBe("active");
    expect(Math.hypot(o.x - to.x, o.y - to.y)).toBeLessThan(4);
  });
});

test("lag compensation: a delayed shooter hits what they saw", () => {
  for (const [delay, hit] of [[5, true], [0, false]] as const) {
    const sim = empty();
    const h = byClass(sim, "recon"), f = byClass(sim, "trapper");
    h.bot = false;
    put(h, OUTPOST_SITES[5].x - 30, OUTPOST_SITES[5].y - 40); put(f, h.x + 60, h.y);
    hold(sim, f, { my: 1 });
    run(sim, 1);
    const old = f.trace[f.trace.length - 1 - 5];
    hold(sim, h, { fire: true, aim: Math.atan2(old.y - h.y, old.x - h.x), seen: sim.tick + 1 - delay });
    stepSim(sim, DT);
    expect(f.hp < 124).toBe(hit);
  }
});

test("lag compensation: so does one who fires at the leaping worm", () => {
  for (const [delay, hit] of [[7, true], [0, false]] as const) {
    const sim = empty(), h = byClass(sim, "recon"), w = sim.worm;
    h.bot = false;
    put(h, SAND.x, SAND.y);
    // He leaps across the line of fire.
    Object.assign(w, { x: SAND.x + 150, y: SAND.y - 40, angle: Math.PI / 2, trail: [], state: "breach", t: 1.1 });
    const seen: { x: number; y: number }[] = [];
    for (let i = 0; i < 8; i++) { h.hp = 125; stepSim(sim, DT); w.trail = []; sim.wormTrace.at(-1)!.path.length = 1; seen.push({ x: w.x, y: w.y }); }
    expect(w.state).toBe("breach");
    const old = seen[seen.length - 7], hp = w.hp;
    expect(w.y - old.y).toBeGreaterThan(30);
    hold(sim, h, { fire: true, aim: Math.atan2(old.y - h.y, old.x - h.x), pitch: 0.02, seen: sim.tick + 1 - delay });
    stepSim(sim, DT);
    expect(w.hp < hp).toBe(hit);
  }
});

test("a worm that leaps high out of a deep dive can be hit up there", () => {
  for (const [height, hit] of [[110, true], [220, false]] as const) {
    const sim = empty(), h = byClass(sim, "trooper"), w = sim.worm;
    put(h, SAND.x, SAND.y);
    Object.assign(w, { x: SAND.x + 150, y: SAND.y, angle: 0, trail: [], state: "breach", t: WORM.breach, momentum: 1 });
    run(sim, 0.8);
    const hp = w.hp, d = w.x - h.x;
    h.aim = Math.atan2(w.y - h.y, d); h.pitch = Math.atan2(ground(w.x, w.y) + height - h.z - GEAR.eye, d);
    fireHitscan(sim, h, { ...CLASSES.trooper.primary, spread: 0 });
    expect(w.hp < hp).toBe(hit);
  }
});

test("bot-only matches always finish with a sane state", () => {
  const sim = new Sim(42), bots = new Bots();
  while (!sim.end) {
    bots.step(sim); stepSim(sim, DT);
    for (const p of sim.players) if (!Number.isFinite(p.x + p.y + p.hp)) throw new Error(`broken player ${p.name}`);
  }
  expect(sim.time).toBeLessThanOrEqual(MATCH.duration + 1);
});

describe("bot raid on the Sietch", () => {
  const inputs = (chargeAt: number, time: number) => {
    const sim = empty(), bots = new Bots();
    sim.time = time;
    sim.chargeAt = chargeAt;
    const party = (["trooper", "incinerator", "commander"] as const).map((c) => byClass(sim, c));
    party.forEach((p, i) => put(p, SIETCH.x + 5 + i * 8, SIETCH.y));
    for (const p of sim.players) if (p.faction === "fremen") p.alive = false;
    for (let i = 0; i < 2; i++) { bots.step(sim); sim.tick++; }
    return { sim, party };
  };
  test("one raider plants while the others stand guard", () => {
    const { sim, party } = inputs(0, 500);
    expect(party.map((p) => sim.input(p).interact)).toEqual([true, false, false]);
  });
  test("the party stays at an armed charge after the raid window has closed", () => {
    const { sim, party } = inputs(620, 601);
    for (const p of party) {
      const i = sim.input(p);
      expect(i.interact).toBe(false);
      expect(Math.hypot(p.x + i.mx * 40 - SIETCH.x, p.y + i.my * 40 - SIETCH.y)).toBeLessThan(90);
    }
  });
});
