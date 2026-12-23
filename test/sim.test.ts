import { describe, expect, test } from "bun:test";
import { DT, GADGET, GENERATOR, MATCH, WORM, type ClassId } from "../src/shared/config.ts";
import { CENTER, FORTRESS, FREIGHTER, H, OUTPOSTS, SIETCH, W, isRock } from "../src/shared/map.ts";
import { emptyInput, type Input } from "../src/shared/protocol.ts";
import { Bots } from "../src/server/bots.ts";
import { canSee, damagePlayer, damageUnit } from "../src/sim/combat.ts";
import { Sim, type Player } from "../src/sim/state.ts";
import { stepSim } from "../src/sim/step.ts";
import { tryHook } from "../src/sim/worm.ts";

const byClass = (sim: Sim, cls: ClassId) => sim.players.find((p) => p.cls === cls)!;
const put = (p: Player, x: number, y: number) => { p.x = x; p.y = y; p.vx = p.vy = 0; };
const hold = (sim: Sim, p: Player, i: Partial<Input>) => sim.inputs.set(p.id, { ...emptyInput(), ...i });
const run = (sim: Sim, seconds: number) => { for (let t = 0; t < seconds; t += DT) stepSim(sim, DT); };

/** Quiet corner of open sand with nobody else and no harvester around. */
const SAND = { x: 1280, y: 960 };
function empty(): Sim {
  const sim = new Sim(1);
  sim.nextHarvester = sim.nextBlow = sim.nextMinor = Infinity;
  Object.assign(sim.worm, { x: 2300, y: 1000, angle: 0 });
  return sim;
}
function wormAt(sim: Sim, x: number, y: number, state: Sim["worm"]["state"] = "under") {
  Object.assign(sim.worm, { x, y, state, trail: [], breachAt: 0 });
}
const wormPlayer = (sim: Sim) => byClass(sim, "worm");

describe("map", () => {
  test("bases and outposts stand on rock, the great blow on sand", () => {
    for (const p of [FORTRESS, SIETCH, ...OUTPOSTS]) expect(isRock(p.x, p.y)).toBe(true);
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
    put(p, OUTPOSTS[0].x, OUTPOSTS[0].y);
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
    sim.quota = MATCH.quota - 100;
    const h = sim.addUnit("harvester", SAND.x, SAND.y, 1400);
    Object.assign(h, { state: "evac", timer: 0.1, load: 200 });
    run(sim, 0.5);
    expect(sim.end?.winner).toBe("harkonnen");
  });
  test("Harkonnen: Sietch charge, unless it is defused", () => {
    for (const defuse of [false, true]) {
      const sim = empty();
      for (const p of sim.players) if (p.faction === "fremen") put(p, 2400, 1000);
      const h = byClass(sim, "trooper"), f = byClass(sim, "sayyadina");
      put(h, SIETCH.x, SIETCH.y);
      hold(sim, h, { interact: true });
      run(sim, MATCH.plantTime + 0.5);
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
    for (const o of OUTPOSTS) {
      put(s, o.x + 70, o.y); s.hp = 1e6; s.cd = [0, 0, 0];
      hold(sim, s, { fire: true, aim: Math.PI, reach: 70 });
      run(sim, 1);
    }
    expect(sim.end?.winner).toBe("fremen");
  });
  test("Fremen: two riders steer the worm into the fortress", () => {
    const sim = empty();
    const a = byClass(sim, "sandrider"), b = byClass(sim, "trapper");
    wormAt(sim, 860, 300, "breach");
    sim.worm.t = 1;
    put(a, 870, 300); put(b, 870, 310);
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
    Object.assign(sim.worm, { soldiers: 14, harvesters: 4, ornithopters: 2 });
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
    const s = byClass(sim, "saboteur"), viewer = { x: SAND.x + 200, y: SAND.y };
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

test("bot-only matches always finish with a sane state", () => {
  const sim = new Sim(42), bots = new Bots();
  while (!sim.end) {
    bots.step(sim); stepSim(sim, DT);
    for (const p of sim.players) if (!Number.isFinite(p.x + p.y + p.hp)) throw new Error(`broken player ${p.name}`);
  }
  expect(sim.time).toBeLessThanOrEqual(MATCH.duration + 1);
});
