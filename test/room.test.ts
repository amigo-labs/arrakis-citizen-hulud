import { describe, expect, test } from "bun:test";
import type { ServerMsg, Snapshot } from "../src/shared/protocol.ts";
import { parse, Room, type Client } from "../src/server/room.ts";
import { snapshotFor } from "../src/server/view.ts";
import { moodOf } from "../src/client/music.ts";
import { Sim } from "../src/sim/state.ts";

class Fake implements Client {
  playerId = 0; name = ""; log: ServerMsg[] = [];
  send(m: ServerMsg) { this.log.push(m); }
  last<T extends ServerMsg["t"]>(t: T) { return this.log.findLast((m) => m.t === t) as Extract<ServerMsg, { t: T }> | undefined; }
}
const join = (room: Room, faction: string, cls?: string) => {
  const c = new Fake();
  room.add(c);
  room.handle(c, JSON.stringify({ t: "join", name: "Test", faction, cls }));
  return c;
};

describe("room", () => {
  test("seats 12 humans, rejects the 13th, returns slots to bots", () => {
    const room = new Room();
    const all = [...Array(5)].map(() => join(room, "harkonnen"))
      .concat([...Array(6)].map(() => join(room, "fremen")), join(room, "worm"));
    expect(new Set(all.map((c) => c.playerId)).size).toBe(12);
    const extra = join(room, "worm");
    expect(extra.playerId).toBe(0);
    expect(extra.last("error")).toBeDefined();
    room.remove(all[11]);
    expect(room.sim.players.find((p) => p.faction === "worm")!.bot).toBe(true);
    expect(extra.last("lobby")!.free.worm).toBe(1);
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
    Object.assign(sim.worm, { x: 1280, y: 960 }); worm.x = 1280; worm.y = 960;
    Object.assign(fremen, { x: 1300, y: 940, vx: 0, vy: 0 });
    expect(sees(snapshotFor(sim, worm), fremen.id)).toBe(false);
    fremen.vx = 90;
    expect(sees(snapshotFor(sim, worm), fremen.id)).toBe(true);
    expect(sees(snapshotFor(sim, worm), hark.id)).toBe(false);
  });
  test("camouflaged Fremen and the vibration field are not leaked to Harkonnen", () => {
    const { sim, fremen, hark } = setup();
    Object.assign(hark, { x: 1280, y: 960 });
    Object.assign(fremen, { x: 1400, y: 960, vx: 0, vy: 0 });
    expect(sees(snapshotFor(sim, hark), fremen.id)).toBe(true);
    fremen.camoUntil = 99;
    const snap = snapshotFor(sim, hark);
    expect(sees(snap, fremen.id)).toBe(false);
    expect(snap.vib).toBeUndefined();
    expect(snap.emitters).toBeUndefined();
  });
  test("tension music plays for a visible stalker but does not betray a camouflaged one", () => {
    const { sim, fremen, hark } = setup();
    sim.addUnit("harvester", 1280, 960, 1400).state = "harvest";
    Object.assign(hark, { x: 1180, y: 960 });
    Object.assign(fremen, { x: 1310, y: 960, vx: 0, vy: 0 });
    expect(moodOf(snapshotFor(sim, hark)).tension).toBe(1);
    fremen.camoUntil = 99;
    expect(moodOf(snapshotFor(sim, hark)).tension).toBe(0);
  });
});
