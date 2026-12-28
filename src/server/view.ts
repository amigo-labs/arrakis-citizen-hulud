import { CLASSES, MATCH, NOISE, WORM } from "../shared/config.ts";
import { CELL, COLS, ROWS, angleDiff, dist, isRock } from "../shared/map.ts";
import type { Input, PlayerView, SelfView, Snapshot } from "../shared/protocol.ts";
import { canSee, isCamouflaged } from "../sim/combat.ts";
import type { Player, Sim } from "../sim/state.ts";
import { wormSurfaced } from "../sim/worm.ts";

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;
/** The same direction between -π and π, which takes fewer bytes. */
const turn = (a: number) => angleDiff(0, a);
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** What the worm perceives: noise anywhere, movement on sand nearby, everything while its head is above ground. */
function wormSenses(sim: Sim, p: Player): boolean {
  const w = sim.worm;
  const d = dist(p, w);
  if (wormSurfaced(sim) && d < 450) return true;
  if (isRock(p.x, p.y) || p.air || p.mount) return false;
  if (p.shieldOn) return true;
  if (d > WORM.sight) return false;
  return Math.hypot(p.vx, p.vy) > 12 && !(p.ski && d > 80);
}

function visible(sim: Sim, me: Player, p: Player): boolean {
  if (p === me || p.faction === me.faction) return true;
  if (me.faction === "worm") return wormSenses(sim, p);
  // The third-person camera sits above the shoulder, so it sees a little more than the eye does.
  return canSee(sim, me, p, 760, 34);
}

function self(sim: Sim, p: Player, input: Input): SelfView {
  const left = (t: number) => r1(Math.max(0, t - sim.time));
  const watched = p.faction === "fremen"
    && sim.players.some((h) => h.faction === "harkonnen" && h.alive && canSee(sim, h, p));
  const need = p.faction === "harkonnen" ? sim.goals.plantTime : MATCH.defuseTime;
  return {
    id: p.id, faction: p.faction, cls: p.cls, nextCls: p.nextCls, alive: p.alive,
    respawn: p.alive ? 0 : left(p.respawnAt),
    x: r2(p.x), y: r2(p.y), z: r2(p.z), vx: r2(p.vx), vy: r2(p.vy), vz: r2(p.vz),
    air: p.air, dash: p.dash, ack: input.seq, mount: p.mount,
    hp: Math.ceil(p.hp), maxHp: CLASSES[p.cls].hp,
    shield: Math.round(p.shield), shieldOn: p.shieldOn, shieldOff: left(p.shieldOffUntil), fuel: r2(p.fuel), heat: r2(p.heat),
    cd: [left(p.cd[0]), left(p.cd[1]), left(p.cd[2])],
    stealth: !watched, blind: sim.time < p.blindUntil, rooted: sim.time < p.rootUntil, buff: left(p.buffUntil),
    interact: input.interact ? r2(p.interactT / need) : 0,
    storm: sim.inStorm(p.x, p.y),
    seismic: r2(Math.min(1, sim.vibrationAt(p.x, p.y) / 14)),
    riding: p.riding, balance: r2(p.balance),
    satchels: p.satchels, smokeCd: left(p.smokeAt),
    // A hit on somebody out of sight stays a secret, or shots into the dark would find the hidden. Every death is announced anyway.
    hit: sim.hits.reduce<SelfView["hit"]>((best, h) => (h.by === p.id && h.what > best && (h.what === 3 || !h.body || visible(sim, p, h.body)) ? h.what : best), 0),
  };
}

export function snapshotFor(sim: Sim, me: Player): Snapshot {
  const w = sim.worm;
  const worm = me.faction === "worm";
  const players: PlayerView[] = [];
  for (const p of sim.players) {
    if (p.faction === "worm" || !p.alive || !visible(sim, me, p)) continue;
    players.push({
      id: p.id, name: p.name, faction: p.faction, cls: p.cls,
      x: r1(p.x), y: r1(p.y), z: r1(p.z), aim: r2(turn(p.aim)), pitch: r2(p.pitch), mounted: p.mount > 0, hp: Math.ceil(p.hp), maxHp: CLASSES[p.cls].hp,
      shield: p.shieldOn, air: p.air, ski: p.ski, camo: isCamouflaged(sim, p),
      over: sim.time < p.overUntil, marked: sim.time < p.revealedUntil, riding: p.riding, bot: p.bot,
    });
  }

  const surfaced = wormSurfaced(sim);
  const pilot = sim.players.find((p) => p.faction === "worm")!;
  const scanned = sim.time < pilot.revealedUntil && me.faction === "harkonnen";
  const d = dist(me, w);
  // Surface dwellers get the worm itself only when it breaches; before that just wormsign.
  const seesWorm = worm || (surfaced && d < 1100) || (w.state !== "driven" && d < WORM.wormsign) || scanned;

  const nearby = (x: number, y: number, range: number) => Math.hypot(x - me.x, y - me.y) < range;
  const units = sim.units.filter((u) =>
    me.faction === "harkonnen" || u.kind === "outpost"
    || (worm ? (u.kind === "harvester" ? u.state !== "drop" : nearby(u.x, u.y, 350)) : nearby(u.x, u.y, 1000)));
  const devices = sim.devices.filter((o) => {
    if (o.kind === "vortex" || o.kind === "veil" || o.kind === "smoke") return nearby(o.x, o.y, 900);
    if (worm) return o.kind === "thumper";
    if (me.faction === "fremen") return true;
    // Traps show up for Harkonnen only at arm's length.
    return nearby(o.x, o.y, o.kind === "thumper" ? 450 : 45);
  });

  const snap: Snapshot = {
    t: "snap", tick: sim.tick, time: r1(sim.timeLeft),
    you: self(sim, me, sim.input(me)),
    players,
    units: units.map((u) => ({
      id: u.id, kind: u.kind, x: r1(u.x), y: r1(u.y), z: r1(u.z), angle: r2(turn(u.angle)), hp: Math.ceil(u.hp), maxHp: u.maxHp,
      state: u.state, timer: r1(u.timer), load: Math.round(u.load), pilot: u.pilot, alarm: sim.time - u.hitAt < 6,
    })),
    devices: devices.map((o) => ({ id: o.id, kind: o.kind, x: r1(o.x), y: r1(o.y), r: Math.round(o.r) })),
    // A dart in flight would point an underground worm at the shooter.
    shots: worm && !surfaced ? [] : sim.shots.filter((s) => nearby(s.x, s.y, 700))
      .map((s) => ({ x: r1(s.x), y: r1(s.y), z: r1(s.z), vx: Math.round(s.vx), vy: Math.round(s.vy), k: s.blast > 0 ? 1 : 0 })),
    fields: sim.fields.map((f) => ({ x: Math.round(f.x), y: Math.round(f.y), amount: Math.round(f.amount), r: Math.round(f.r) })),
    worm: seesWorm ? {
      x: r1(w.x), y: r1(w.y), angle: r3(turn(w.angle)), state: w.state, stage: w.stage, // Unrounded for the worm itself, whose client counts on from here to the same tick.
      t: worm ? w.t : w.state !== "driven" ? r2(w.t) : 0,
      // How deep it has dived is the worm's secret until it breaks the surface.
      momentum: worm || surfaced ? r2(w.momentum) : 0,
      body: worm || surfaced ? w.trail.flatMap((s) => [r1(s.x), r1(s.y)]) : [],
      surging: sim.time < w.surgeUntil,
    } : null,
    storm: sim.storm && { x: Math.round(sim.storm.x), y: Math.round(sim.storm.y), r: Math.round(sim.storm.r) },
    salvage: sim.time >= sim.salvageAt,
    fx: fxFor(sim, me, worm && !surfaced, [...players, ...units]),
    score: {
      quota: Math.round(sim.quota), outposts: sim.units.filter((u) => u.kind === "outpost").length,
      wormStage: w.stage, soldiers: w.soldiers, harvesters: w.harvesters, ornithopters: w.ornithopters,
      ride: r1(w.rideTime), fuse: sim.chargeAt > 0 ? r1(sim.chargeAt - sim.time) : 0,
      generatorDown: sim.generatorAt > 0 ? r1(sim.generatorAt - sim.time) : 0,
    },
  };

  if (me.faction === "fremen") snap.ripples = ripples(sim, me);
  if (worm) {
    const max = NOISE.max;
    // The heat map changes slowly, so its rows take turns: all have been sent after 8 ticks.
    const row = (sim.tick % 8) * Math.ceil(ROWS / 8);
    snap.vib = { row, cells: Uint8Array.from(sim.vibration.subarray(row * COLS, (row + Math.ceil(ROWS / 8)) * COLS), (v) => Math.round((v / max) * 255)) };
    snap.emitters = emitters(sim, 16);
    const left = (t: number) => r1(Math.max(0, t - sim.time));
    snap.wormSelf = {
      hp: Math.ceil(w.hp), maxHp: WORM.hp[w.stage - 1], momentum: r2(w.momentum),
      breachCd: r2(Math.max(0, w.breachAt - sim.time)), surgeCd: left(w.surgeAt), vortexCd: left(w.vortexAt), staticCd: left(w.staticAt),
      driven: w.state === "driven" ? r1(w.t) : 0,
    };
  }
  return snap;
}

/** An underground worm hears big events but does not get muzzle flashes that would give away infantry on rock. */
function fxFor(sim: Sim, me: Player, underground: boolean, seen: { x: number; y: number }[]) {
  const deep = new Set(["breach", "telegraph", "emp", "thump", "eat", "surge", "boom", "blow"]);
  return sim.fx
    .filter((f) => (underground ? deep.has(f.k) : true))
    // Someone falls only before the eyes of those who could see them.
    .filter((f) => f.k !== "fall" || visible(sim, me, sim.player(f.id!)!))
    // Healing marks a body, so it is only shown together with that body.
    .filter((f) => f.k !== "heal" || seen.some((o) => Math.hypot(o.x - f.x, o.y - f.y) < 3))
    .filter((f) => f.k === "blow" || Math.hypot(f.x - me.x, f.y - me.y) < 1000)
    .map((f) => ({
      ...f, x: Math.round(f.x), y: Math.round(f.y),
      ...(f.r === undefined ? {} : { r: r1(f.r) }),
      ...(f.z === undefined ? {} : { z: Math.round(f.z) }),
      ...(f.vx === undefined ? {} : { vx: Math.round(f.vx), vy: Math.round(f.vy!) }),
      ...(f.x2 === undefined ? {} : { x2: Math.round(f.x2), y2: Math.round(f.y2!), z2: Math.round(f.z2 ?? 0) }),
    }));
}

function emitters(sim: Sim, count: number) {
  const out: { x: number; y: number; s: number }[] = [];
  sim.vibration.forEach((v, i) => {
    if (v > 0.6) out.push({ x: ((i % COLS) + 0.5) * CELL, y: (Math.floor(i / COLS) + 0.5) * CELL, s: r2(Math.min(1, v / 30)) });
  });
  return out.sort((a, b) => b.s - a.s).slice(0, count);
}

function ripples(sim: Sim, me: Player) {
  return emitters(sim, 12)
    .map((e) => ({ a: r2(Math.atan2(e.y - me.y, e.x - me.x)), s: r2(e.s * Math.max(0, 1 - dist(e, me) / 1300)), d: dist(e, me) }))
    .filter((e) => e.d > 70 && e.s > 0.03)
    .map(({ a, s }) => ({ a, s }));
}
