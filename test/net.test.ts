import { describe, expect, test } from "bun:test";
import { Prediction, Timeline } from "../src/client/net.ts";
import { Room, type Client } from "../src/server/room.ts";
import { emptyInput, type Input, type ServerMsg, type Snapshot } from "../src/shared/protocol.ts";

const TICK = 50;

/** Plays one Fremen or Harkonnen through a line with the given delay per direction, in ticks. */
function play(faction: "harkonnen" | "fremen", delay: number, ticks: number, steer: (i: number) => Partial<Input>) {
  let now = 0;
  const room = new Room(() => now);
  const down: { at: number; s: Snapshot }[] = [], up: { at: number; raw: string }[] = [];
  const client: Client = {
    playerId: 0, name: "", token: "",
    send: (m: ServerMsg) => { if (m.t === "snap") down.push({ at: now + delay * TICK, s: JSON.parse(JSON.stringify(m)) }); },
  };
  room.add(client);
  room.handle(client, JSON.stringify({ t: "join", name: "A", faction }));
  const me = room.sim.player(client.playerId)!;
  // Leave only this player, so nobody pushes or shoots them.
  room.sim.players = room.sim.players.filter((p) => p === me || p.faction === "worm");
  room.sim.units = [];
  Object.assign(me, { x: 1600, y: 1150 });
  const prediction = new Prediction(), timeline = new Timeline();
  const shown: { x: number; y: number }[] = [], truth: { x: number; y: number }[] = [];
  for (let i = 1; i <= ticks; i++) {
    now = i * TICK;
    room.sim.worm.x = 100; room.sim.worm.y = 100;
    me.hp = 1000;
    while (up[0]?.at <= now) room.handle(client, up.shift()!.raw);
    room.tick();
    truth.push({ x: me.x, y: me.y });
    while (down[0]?.at <= now) { const { s } = down.shift()!; timeline.push(s, now); prediction.reconcile(s); }
    const input: Input = { ...emptyInput(), ...steer(i), seq: i };
    up.push({ at: now + delay * TICK, raw: JSON.stringify({ t: "input", i: input }) });
    prediction.step(input, now);
    const s = timeline.at(now + TICK);
    if (s) { prediction.apply(s, now + TICK, TICK / 1000); shown.push({ x: s.you.x, y: s.you.y }); } else shown.push(truth.at(-1)!);
  }
  return { shown, truth, timeline };
}

describe("client prediction", () => {
  for (const [faction, steer] of [
    ["fremen", (i: number) => ({ mx: Math.cos(i / 9), my: Math.sin(i / 9), shift: i % 60 > 30 })],
    ["harkonnen", (i: number) => ({ mx: Math.cos(i / 15), my: Math.sin(i / 7), jump: i % 50 > 25, shift: true })],
  ] as const) {
    test(`${faction}: shows today what the server will confirm after 200 ms of latency`, () => {
      const lead = 2, { shown, truth } = play(faction, 2, 200, steer);
      let worst = 0;
      for (let i = 20; i + lead < shown.length; i++) worst = Math.max(worst, Math.hypot(shown[i].x - truth[i + lead].x, shown[i].y - truth[i + lead].y));
      expect(worst).toBeLessThan(1.5);
    });
  }
  test("worm: turns, breaches and moves at once, exactly as the server will confirm", () => {
    let now = 0;
    const delay = 2, room = new Room(() => now), down: { at: number; s: Snapshot }[] = [], up: { at: number; raw: string }[] = [];
    const client: Client = { playerId: 0, name: "", token: "", send: (m) => { if (m.t === "snap") down.push({ at: now + delay * TICK, s: JSON.parse(JSON.stringify(m)) }); } };
    room.add(client);
    room.handle(client, JSON.stringify({ t: "join", name: "A", faction: "worm" }));
    room.sim.players = room.sim.players.filter((p) => p.faction === "worm");
    room.sim.units = [];
    const w = room.sim.worm;
    const prediction = new Prediction(), timeline = new Timeline();
    const shown: Snapshot["worm"][] = [], truth: { x: number; y: number; angle: number; state: string }[] = [];
    for (let i = 1; i <= 500; i++) {
      now = i * TICK;
      while (up[0]?.at <= now) room.handle(client, up.shift()!.raw);
      room.tick();
      truth.push({ x: w.x, y: w.y, angle: w.angle, state: w.state });
      while (down[0]?.at <= now) { const { s } = down.shift()!; timeline.push(s, now); prediction.reconcile(s); }
      const input: Input = { ...emptyInput(), mx: Math.floor(i / 40) % 2 ? 1 : -1, fire: i % 150 > 140, jump: i % 90 > 60, seq: i };
      up.push({ at: now + delay * TICK, raw: JSON.stringify({ t: "input", i: input }) });
      prediction.step(input, now);
      const s = timeline.at(now + TICK);
      if (s) prediction.apply(s, now + TICK, TICK / 1000);
      shown.push(s?.worm ?? null);
    }
    let worst = 0, turned = 0, breaches = 0;
    for (let i = 20; i + delay < truth.length; i++) {
      const s = shown[i]!, r = truth[i + delay];
      worst = Math.max(worst, Math.hypot(s.x - r.x, s.y - r.y));
      turned = Math.max(turned, Math.abs(Math.atan2(Math.sin(s.angle - r.angle), Math.cos(s.angle - r.angle))));
      expect(s.state).toBe(r.state as never);
      if (s.state === "breach") breaches++;
    }
    expect(worst).toBeLessThan(2);
    expect(turned).toBeLessThan(0.03);
    expect(breaches).toBeGreaterThan(20);
  });
  test("others are shown slightly in the past, and the server is told which tick that was", () => {
    const { timeline } = play("fremen", 1, 40, () => ({}));
    expect(timeline.latest!.tick - timeline.seen).toBeGreaterThanOrEqual(1);
    expect(timeline.latest!.tick - timeline.seen).toBeLessThanOrEqual(3);
  });
});
