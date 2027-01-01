import { afterEach, beforeEach, expect, mock, setSystemTime, test } from "bun:test";

mock.module("cloudflare:workers", () => ({
  DurableObject: class { constructor(public ctx: unknown, public env: unknown) {} },
}));
// Not a literal: the worker has a type check of its own, with Cloudflare's types instead of Bun's.
const worker: string = "../src/server/worker.ts";
const { RoomObject } = await import(worker);

const MIN = 60_000;
const START = Date.UTC(2027, 0, 1);

/** What outlives the object: its storage and the alarm. */
function disk() {
  const kv = new Map<string, unknown>();
  const d = {
    kv, alarm: 0, alarmsSet: 0,
    ctx: {
      waitUntil: () => {},
      storage: {
        kv: { get: (k: string) => kv.get(k), put: (k: string, v: unknown) => void kv.set(k, v), delete: (k: string) => kv.delete(k) },
        setAlarm: async (at: number) => { d.alarm = at; d.alarmsSet++; },
      },
    },
    /** A new object on the same storage, as after a deployment. */
    wake: () => new RoomObject(d.ctx, { LOBBY: { idFromName: () => "", get: () => ({ report: async () => {}, record: async () => {} }) } }),
  };
  return d;
}

/** Somebody plays in `object` and it saves the match. */
function play(object: any) {
  const c = { playerId: 0, name: "", token: "", send: () => {} };
  object.room.add(c);
  object.room.handle(c, JSON.stringify({ t: "join", name: "Chani", faction: "fremen", cls: "fedaykin" }));
  object.room.tick();
  return c;
}

beforeEach(() => { setSystemTime(START); });
afterEach(() => { setSystemTime(); });

test("a match nobody returns to after a restart is deleted ten minutes later", async () => {
  const d = disk();
  play(d.wake());
  expect(d.kv.get("match")).toContain("Chani");
  expect(d.alarm).toBe(START + 10 * MIN);

  setSystemTime(d.alarm);
  await d.wake().alarm();
  expect(d.kv.has("match")).toBe(false);
  expect(d.alarmsSet).toBe(1);
});

test("the alarm also deletes it in an object that had loaded the match", async () => {
  const d = disk();
  play(d.wake());
  setSystemTime(START + 5 * MIN);
  const object = d.wake();
  expect(object.room.humans).toBe(1);
  setSystemTime(d.alarm);
  await object.alarm();
  expect(d.kv.has("match")).toBe(false);
  expect(object.room.humans).toBe(0);
});

test("a running match keeps its storage and gets one alarm every ten minutes", async () => {
  const d = disk();
  const object = d.wake();
  play(object);
  for (let t = 0; t < 9 * MIN; t += 5000) {
    setSystemTime(START + t);
    for (const s of object.room.seats.values()) s.activeAt = Date.now();
    object.room.tick();
  }
  expect(d.alarmsSet).toBe(1);
  const savedAt = JSON.parse(d.kv.get("match") as string).at;
  setSystemTime(d.alarm);
  await object.alarm();
  expect(d.kv.has("match")).toBe(true);
  expect(d.alarm).toBe(savedAt + 10 * MIN);
  expect(d.alarmsSet).toBe(2);
});

test("after everybody has left, the alarm finds nothing and is not set again", async () => {
  const d = disk();
  const object = d.wake();
  const c = play(object);
  object.room.handle(c, JSON.stringify({ t: "leave" }));
  expect(d.kv.has("match")).toBe(false);
  setSystemTime(d.alarm);
  await object.alarm();
  expect(d.alarmsSet).toBe(1);
});
