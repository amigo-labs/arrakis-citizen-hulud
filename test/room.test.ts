import { describe, expect, test } from "bun:test";
import { CODE, Directory } from "../src/server/directory.ts";
import type { MatchRecord, ServerMsg, Snapshot } from "../src/shared/protocol.ts";
import { parse, Room, type Client } from "../src/server/room.ts";
import { snapshotFor } from "../src/server/view.ts";
import { moodOf } from "../src/client/sound/music.ts";
import { ground, H, SIETCH, W } from "../src/shared/map.ts";
import { kill } from "../src/sim/combat.ts";
import { Sim } from "../src/sim/state.ts";
import { SIZE, lineup, teams, validSize } from "../src/shared/config.ts";

class Fake implements Client {
  playerId = 0; name = ""; token = ""; log: ServerMsg[] = [];
  send(m: ServerMsg) { this.log.push(m); }
  last<T extends ServerMsg["t"]>(t: T) { return this.log.findLast((m) => m.t === t) as Extract<ServerMsg, { t: T }> | undefined; }
}
const code = (a: object) => (a as { code: string }).code;
const join = (room: Room, faction: string, cls?: string) => {
  const c = new Fake();
  room.add(c);
  room.handle(c, JSON.stringify({ t: "join", name: "Test", faction, cls }));
  return c;
};

describe("room", () => {
  test("seats 12 humans, rejects the 13th, frees a seat when someone leaves", () => {
    const room = new Room();
    const all = [...Array(5)].map(() => join(room, "harkonnen"))
      .concat([...Array(6)].map(() => join(room, "fremen")), join(room, "worm"));
    expect(new Set(all.map((c) => c.playerId)).size).toBe(12);
    const extra = join(room, "worm");
    expect(extra.playerId).toBe(0);
    expect(extra.last("error")).toBeDefined();
    room.handle(all[11], '{"t":"leave"}');
    expect(room.sim.players.find((p) => p.faction === "worm")!.bot).toBe(true);
    expect(extra.last("lobby")!.free.worm).toBe(1);
  });
  test("a room holds 5 to 15, keeps its size over rounds and storage, and cannot change while someone plays", () => {
    for (let size = SIZE.min; size <= SIZE.max; size++) {
      let now = 1000;
      const room = new Room(() => now);
      room.resize(size);
      const team = teams(size), all = (Object.keys(team) as (keyof typeof team)[]).flatMap((f) => Array.from({ length: team[f] }, () => join(room, f)));
      expect(all.length).toBe(size);
      expect(new Set(all.map((c) => c.playerId)).size).toBe(size);
      expect(join(room, "fremen").last("error")).toBeDefined();
      expect(all[0].last("lobby")).toMatchObject({ size, humans: size });
      room.resize(size === SIZE.min ? SIZE.max : SIZE.min);
      const next = new Room(() => now);
      expect(next.load(room.save())).toBe(true);
      for (const r of [room, next]) {
        r.sim.finish("worm", "The desert has taken its tribute.");
        r.tick(); now += 60_000; r.tick();
        expect(r.sim.end).toBeNull();
        expect(r.sim.players.length).toBe(size);
      }
    }
  });
  test("small matches bring the classes that can reach the goals, large ones every class", () => {
    expect(lineup("fremen", 5)).toEqual(["fedaykin", "saboteur"]);
    expect(lineup("harkonnen", 5)).toEqual(["trooper", "engineer"]);
    expect(new Set(lineup("fremen", 12)).size).toBe(6);
    expect(lineup("fremen", 14).length).toBe(7);
    expect(teams(15)).toEqual({ harkonnen: 7, fremen: 7, worm: 1 });
    expect(lineup("harkonnen", 15).length).toBe(7);
    expect(["4", "16", "x", null, "7", 15].map(validSize)).toEqual([12, 12, 12, 12, 7, 15]);
  });
  test("without bots empty places stay empty, only the worm plays by itself", () => {
    let now = 1000;
    const room = new Room(() => now);
    const run = (ticks: number) => { for (let i = 0; i < ticks; i++) { now += 50; room.tick(); } };
    room.resize(7, false);
    const a = join(room, "harkonnen"), b = join(room, "fremen"), body = room.sim.player(b.playerId)!;
    expect(a.last("lobby")).toMatchObject({ bots: false, humans: 2, free: { harkonnen: 2, fremen: 2, worm: 1 } });
    // Looked at on the way: later the worm may well pass its starting point again.
    run(200);
    expect(Math.hypot(room.sim.worm.x - W / 2, room.sim.worm.y - H / 2 - 100)).toBeGreaterThan(50);
    run(200);
    const present = () => room.sim.players.filter((p) => p.alive).map((p) => p.id).sort();
    const worm = room.sim.players.find((p) => p.faction === "worm")!;
    expect(room.sim.board().map((r) => r.id).sort()).toEqual([a.playerId, b.playerId, worm.id].sort());
    for (const id of present()) expect([a.playerId, b.playerId, worm.id]).toContain(id);

    // A lost connection leaves the body standing for a minute, also across a restart of the server.
    room.sim.spawn(body);
    const { x, y } = body;
    room.remove(b);
    run(20);
    expect(body).toMatchObject({ alive: true, x, y });
    const next = new Room(() => now);
    expect(next.load(room.save())).toBe(true);
    expect(next.filled).toBe(false);
    expect(next.sim.player(b.playerId)!.alive).toBe(true);
    run(1300);
    expect(body).toMatchObject({ alive: false, out: true });
    expect(room.free().fremen).toBe(3);

    // Whoever leaves is gone at once, and the next round starts without bots as well.
    const c = join(room, "fremen");
    run(300);
    expect(room.sim.player(c.playerId)!.out).toBe(false);
    room.handle(c, '{"t":"leave"}');
    room.sim.finish("worm", "The desert has taken its tribute.");
    run(500);
    expect(room.sim.end).toBeNull();
    expect(room.sim.players.filter((p) => !p.out && p.faction !== "worm").map((p) => p.id)).toEqual([a.playerId]);
  });
  test("a dropped player keeps the seat for a minute and can resume", () => {
    let now = 1000;
    const room = new Room(() => now);
    const keeper = join(room, "harkonnen"), c = join(room, "worm");
    const token = c.last("joined")!.token, id = c.playerId;
    room.remove(c);
    room.tick();
    expect(room.sim.player(id)!.bot).toBe(true);
    expect(keeper.last("lobby")!.free.worm).toBe(0);
    const back = new Fake();
    room.add(back);
    room.handle(back, JSON.stringify({ t: "resume", token }));
    expect(back.last("joined")!.id).toBe(id);
    expect(room.sim.player(id)!.bot).toBe(false);

    room.remove(back);
    now += 61_000;
    room.tick();
    expect(keeper.last("lobby")!.free.worm).toBe(1);
    const late = new Fake();
    room.add(late);
    room.handle(late, JSON.stringify({ t: "resume", token }));
    expect(late.last("expired")).toBeDefined();
  });
  test("a second connection with the same token replaces the first", () => {
    const room = new Room();
    const a = join(room, "fremen"), b = new Fake();
    room.add(b);
    room.handle(b, JSON.stringify({ t: "resume", token: a.last("joined")!.token }));
    expect(a.last("expired")!.why).toBe("replaced");
    room.remove(a);
    expect(room.humans).toBe(1);
    expect(room.sim.player(b.playerId)!.bot).toBe(false);
  });
  test("applies one input per tick in order and acknowledges it", () => {
    const room = new Room();
    const c = join(room, "harkonnen");
    for (const seq of [1, 2, 3]) room.handle(c, JSON.stringify({ t: "input", i: { mx: 1, seq } }));
    for (const seq of [1, 2, 3, 3]) {
      room.tick();
      expect(c.last("snap")!.you.ack).toBe(seq);
    }
  });
  test("frees the seat of someone who has walked away from the keyboard", () => {
    let now = 1000;
    const room = new Room(() => now);
    const c = join(room, "worm");
    const input = (seq: number, mx: number) => room.handle(c, JSON.stringify({ t: "input", i: { mx, seq } }));
    input(1, 1);
    now += 200_000; input(2, 0); room.tick();
    now += 200_000; input(3, 0); room.tick();
    expect(room.humans).toBe(1);
    now += 200_000; input(4, 0); room.tick();
    expect(room.humans).toBe(0);
    expect(c.last("expired")).toBeDefined();
  });
  test("a body that bots kill again and again does not count as somebody at the keyboard, a worm steered by mouse does", () => {
    let now = 1000;
    const room = new Room(() => now), soldier = join(room, "fremen"), worm = join(room, "worm");
    // After every respawn the crosshair of an idle player rests on another spot, so aim, pitch and reach differ.
    for (let seq = 1; seq <= 6; seq++) {
      now += 60_000;
      for (const c of [soldier, worm]) room.handle(c, JSON.stringify({ t: "input", i: { aim: seq / 10, pitch: seq / 100, reach: seq * 40, seq } }));
      room.tick();
    }
    expect(soldier.last("expired")).toMatchObject({ why: "idle" });
    expect(worm.last("expired")).toBeUndefined();
    expect(room.humans).toBe(1);
  });
  test("survives messages with hostile values", () => {
    for (const name of ['{"toString":1,"valueOf":1}', "[[]]", "null", "7"]) {
      expect(parse(`{"t":"join","faction":"worm","name":${name}}`)).toMatchObject({ name: "Stranger" });
    }
  });
  test("leaving and joining again does not beat the respawn timer", () => {
    const room = new Room();
    join(room, "harkonnen");
    const c = join(room, "worm");
    room.handle(c, '{"t":"leave"}');
    for (const p of room.sim.players) if (p.faction === "fremen") { p.alive = false; p.respawnAt = 9; }
    room.handle(c, '{"t":"join","faction":"fremen","name":"x"}');
    expect(room.sim.player(c.playerId)!.alive).toBe(false);
  });
  test("a waiting host keeps a private room listed, until they have clearly gone", () => {
    let now = 0;
    const d = new Directory(5, () => now), room = new Room(() => now);
    const id = code(d.create(false));
    room.onChange = () => d.report(id, room.free(), room.humans);
    const c = new Fake();
    room.add(c);
    for (; now < 900_000; now += 60_000) room.upkeep();
    expect(d.has(id)).toBe(true);
    for (; now < 2_400_000; now += 60_000) room.upkeep();
    expect(c.last("expired")).toBeDefined();
    expect(room.inUse).toBe(false);
    expect(d.has(id)).toBe(false);
  });
  test("drops floods of messages", () => {
    const room = new Room(() => 1000);
    const c = join(room, "harkonnen");
    for (let i = 0; i < 500; i++) room.handle(c, '{"t":"class","cls":"engineer"}');
    room.handle(c, '{"t":"class","cls":"recon"}');
    expect(room.sim.player(c.playerId)!.nextCls).toBe("engineer");
  });
  test("idles without humans and sends snapshots with them", () => {
    const room = new Room();
    room.tick();
    expect(room.sim.tick).toBe(0);
    const c = join(room, "fremen", "trapper");
    room.tick();
    expect(c.last("snap")!.you.cls).toBe("trapper");
  });
  test("announces the end, then restarts and keeps seats", () => {
    let now = 1000;
    const room = new Room(() => now);
    const c = join(room, "harkonnen");
    room.sim.time = 1e6;
    room.tick();
    expect(c.last("end")!.end.winner).toBe("worm");
    now += 60_000;
    room.tick(); room.tick();
    expect(room.sim.end).toBeNull();
    expect(room.sim.player(c.playerId)!.bot).toBe(false);
  });
  test("records a finished match without names", () => {
    const room = new Room();
    const records: MatchRecord[] = [];
    room.onRecord = (r) => records.push(r);
    join(room, "fremen");
    room.sim.time = 1e6;
    room.tick();
    expect(records.length).toBe(1);
    expect(records[0].humans).toEqual({ harkonnen: 0, fremen: 1, worm: 0 });
    expect(JSON.stringify(records)).not.toContain("Test");
  });
});

describe("directory", () => {
  test("quick play fills the busiest open room and skips private and full ones", () => {
    const d = new Directory();
    const hidden = code(d.create(false)), a = code(d.quick("fremen"));
    expect(a).not.toBe(hidden);
    const b = code(d.create(true));
    d.report(b, { harkonnen: 1, fremen: 6, worm: 0 }, 5);
    expect(code(d.quick("fremen"))).toBe(b);
    expect(d.quick("worm")).toEqual({ offer: { code: b, free: { harkonnen: 1, fremen: 6, worm: 0 }, humans: 5 } });
    expect(code(d.quick("worm", "", true))).toBe(a);
    d.report(b, { harkonnen: 0, fremen: 0, worm: 0 }, 12);
    expect(code(d.quick("fremen"))).toBe(a);
  });
  test("knows the size of a room, however many places are taken", () => {
    const d = new Directory(), c = code(d.create(false, "", 7));
    expect(d.size(c)).toBe(7);
    expect(d.bots(c)).toBe(true);
    expect(d.bots(code(d.create(false, "", 7, false)))).toBe(false);
    d.report(c, { harkonnen: 1, fremen: 3, worm: 0 }, 3);
    expect(d.size(c)).toBe(7);
    expect(d.size(code(d.quick("worm")))).toBe(12);
    expect(d.size("BCDFG")).toBe(0);
  });
  test("forgets abandoned rooms and refuses more than the limit", () => {
    let now = 0;
    const d = new Directory(2, () => now);
    const id = code(d.create(false));
    d.create(false);
    expect(CODE.test(id)).toBe(true);
    expect(d.create(false)).toEqual({ refused: "full" });
    now = 700_000;
    expect(d.has(id)).toBe(false);
    expect(d.create(false)).toHaveProperty("code");
  });
});

describe("parse", () => {
  test("rejects junk", () => {
    for (const raw of ["", "null", "[]", "{", '{"t":"x"}', '{"t":"join","faction":"toString"}', '{"t":"class","cls":"constructor"}', '{"t":"input"}']) {
      expect(parse(raw)).toBeNull();
    }
  });
  test("clamps numbers so a client cannot speed-hack", () => {
    const m = parse('{"t":"input","i":{"mx":99,"my":"5","aim":1e999,"fire":1}}');
    expect(m).toMatchObject({ t: "input", i: { mx: 1, my: 0, aim: 0, fire: false } });
  });
});

describe("fog of war", () => {
  const setup = () => {
    const sim = new Sim(3);
    const at = (cls: string) => sim.players.find((p) => p.cls === cls)!;
    return { sim, hark: at("trooper"), fremen: at("sandwalker"), worm: at("worm") };
  };
  const sees = (s: Snapshot, id: number) => s.players.some((p) => p.id === id);

  test("the worm does not receive still or rock-bound infantry", () => {
    const { sim, fremen, hark, worm } = setup();
    Object.assign(sim.worm, { x: 1600, y: 1150 }); worm.x = 1600; worm.y = 1150;
    Object.assign(fremen, { x: 1620, y: 1130, z: ground(1620, 1130), vx: 0, vy: 0 });
    expect(sees(snapshotFor(sim, worm), fremen.id)).toBe(false);
    fremen.vx = 90;
    expect(sees(snapshotFor(sim, worm), fremen.id)).toBe(true);
    expect(sees(snapshotFor(sim, worm), hark.id)).toBe(false);
  });
  test("camouflaged Fremen and the vibration field are not leaked to Harkonnen", () => {
    const { sim, fremen, hark } = setup();
    Object.assign(hark, { x: 1600, y: 1150, z: ground(1600, 1150) });
    Object.assign(fremen, { x: 1660, y: 1150, z: ground(1660, 1150), vx: 0, vy: 0 });
    expect(sees(snapshotFor(sim, hark), fremen.id)).toBe(true);
    fremen.camoUntil = 99;
    const snap = snapshotFor(sim, hark);
    expect(sees(snap, fremen.id)).toBe(false);
    expect(snap.vib).toBeUndefined();
    expect(snap.emitters).toBeUndefined();
  });
  test("tension music plays for a visible stalker but does not betray a camouflaged one", () => {
    const { sim, fremen, hark } = setup();
    sim.addUnit("harvester", 1600, 1150, 1400).state = "harvest";
    Object.assign(hark, { x: 1550, y: 1150, z: ground(1550, 1150) });
    Object.assign(fremen, { x: 1625, y: 1150, z: ground(1625, 1150), vx: 0, vy: 0 });
    expect(moodOf(snapshotFor(sim, hark)).tension).toBe(1);
    fremen.camoUntil = 99;
    expect(moodOf(snapshotFor(sim, hark)).tension).toBe(0);
  });
  test("projectiles do not betray a shooter to the underground worm", () => {
    const { sim, worm, fremen } = setup();
    Object.assign(sim.worm, { x: 1600, y: 1150 });
    sim.shots.push({ x: 1620, y: 1150, z: 30, vx: 0, vy: 0, vz: 0, ttl: 1, blast: 0, owner: fremen.id } as never);
    expect(snapshotFor(sim, worm).shots).toEqual([]);
  });
  test("healing is only shown together with the healed body", () => {
    const { sim, fremen, hark } = setup();
    Object.assign(hark, { x: SIETCH.x + 260, y: SIETCH.y - 60, z: ground(SIETCH.x + 260, SIETCH.y - 60) });
    Object.assign(fremen, { x: SIETCH.x, y: SIETCH.y, z: ground(SIETCH.x, SIETCH.y) });
    sim.fx = [{ k: "heal", x: fremen.x, y: fremen.y }];
    expect(snapshotFor(sim, hark).fx).toEqual([]);
    expect(snapshotFor(sim, fremen).fx.length).toBe(1);
  });
  test("the hit marker belongs to the shooter, and says nothing about bodies out of sight", () => {
    const { sim, fremen, hark, worm } = setup();
    Object.assign(hark, { x: 1600, y: 1150, z: ground(1600, 1150) });
    Object.assign(fremen, { x: 1660, y: 1150, z: ground(1660, 1150) });
    const hit = (p: typeof hark) => snapshotFor(sim, p).you.hit;
    sim.hits = [{ by: hark.id, what: 1, body: fremen }, { by: hark.id, what: 2, body: fremen }];
    expect([hit(hark), hit(fremen), hit(worm)]).toEqual([2, 0, 0]);
    fremen.camoUntil = 99;
    expect(hit(hark)).toBe(0);
    // A death is announced to everybody.
    sim.hits.push({ by: hark.id, what: 3, body: fremen });
    expect(hit(hark)).toBe(3);
  });
  test("a fall is shown only to those who could see the fallen", () => {
    const { sim, fremen, hark, worm } = setup();
    Object.assign(sim.worm, { x: 1600, y: 1150 }); worm.x = 1600; worm.y = 1150;
    Object.assign(hark, { x: 1600, y: 1150, z: ground(1600, 1150) });
    Object.assign(fremen, { x: 1660, y: 1150, z: ground(1660, 1150), vx: 0, vy: 0 });
    const falls = (p: typeof hark) => snapshotFor(sim, p).fx.filter((f) => f.k === "fall").map((f) => f.id);
    kill(sim, fremen, hark);
    expect(falls(hark)).toEqual([fremen.id]);
    expect(falls(fremen)).toEqual([fremen.id]);
    expect(falls(worm)).toEqual([]);
    fremen.camoUntil = 99;
    expect(falls(hark)).toEqual([]);
    fremen.camoUntil = 0;
    Object.assign(hark, { x: SIETCH.x, y: SIETCH.y, z: ground(SIETCH.x, SIETCH.y) });
    expect(falls(hark)).toEqual([]);
  });
  test("enemies behind a labyrinth wall are not sent", () => {
    const { sim, fremen, hark } = setup();
    Object.assign(hark, { x: SIETCH.x + 260, y: SIETCH.y - 60, z: ground(SIETCH.x + 260, SIETCH.y - 60) });
    Object.assign(fremen, { x: SIETCH.x, y: SIETCH.y, z: ground(SIETCH.x, SIETCH.y), vx: 0, vy: 0 });
    expect(sees(snapshotFor(sim, hark), fremen.id)).toBe(false);
  });
});
