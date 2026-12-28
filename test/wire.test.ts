import { expect, test } from "bun:test";
import { Bots } from "../src/server/bots.ts";
import { snapshotFor } from "../src/server/view.ts";
import { DT } from "../src/shared/config.ts";
import type { Fx, ServerMsg, Snapshot } from "../src/shared/protocol.ts";
import { PACKET, WIRE_VERSION, pack, unpack, type Names } from "../src/shared/wire.ts";
import { Sim } from "../src/sim/state.ts";
import { stepSim } from "../src/sim/step.ts";

const sorted = (s: Snapshot) => ({ ...s, fx: s.fx.map((f) => JSON.stringify(f, Object.keys(f).sort())).sort() });
/** Without negative zeros, which mean nothing. */
const whole = (v: any): any => (typeof v === "number" ? v + 0 : Array.isArray(v) ? v.map(whole) : v && typeof v === "object" && !(v instanceof Uint8Array) ? Object.fromEntries(Object.entries(v).map(([k, o]) => [k, whole(o)])) : v);
const packed = (m: ServerMsg) => pack(m) as Uint8Array;

test("snapshots of a full match arrive unchanged and fit into one packet", () => {
  const sim = new Sim(3, 15), bots = new Bots(), names: Names = new Map(sim.board().map((r) => [r.id, r]));
  const kinds = new Set<string>();
  let largest = 0, cut = 0;
  for (let i = 0; i < 20 * 420 && !sim.end; i++) {
    bots.step(sim);
    stepSim(sim, DT);
    if (i % 3) continue;
    for (const p of sim.players) {
      const s = whole(snapshotFor(sim, p)), raw = packed(s), back = unpack(raw, names) as Snapshot;
      largest = Math.max(largest, raw.length);
      for (const f of s.fx) kinds.add(f.k);
      // Effects may be left out in the wildest moments, nothing else.
      if (back.fx.length < s.fx.length) { cut++; back.fx = s.fx; }
      expect(sorted(back)).toEqual(sorted(s));
    }
  }
  expect(kinds.size).toBeGreaterThan(10);
  expect(largest).toBeLessThanOrEqual(PACKET);
  expect(cut).toBeLessThan(20);
}, 60_000);

test("if a tick has too many effects, shots are left out before anything important", () => {
  const sim = new Sim(1, 15), s = snapshotFor(sim, sim.players[0]);
  const shots: Fx[] = Array.from({ length: 300 }, (_, i) => ({ k: "shot", x: i, y: 5, z: 3, x2: 900, y2: 700, z2: 20 }));
  const raw = packed({ ...s, fx: [...shots, { k: "breach", x: 1, y: 2, r: 40 }] }), back = unpack(raw) as Snapshot;
  expect(raw.length).toBeLessThanOrEqual(PACKET);
  expect(back.fx[0]).toEqual({ k: "breach", x: 1, y: 2, r: 40 });
  expect(back.fx.length).toBeGreaterThan(20);
});

test("the board carries names of any script and fits into one packet", () => {
  const sim = new Sim(1, 15);
  for (const p of sim.players) { p.name = "沙".repeat(18); p.bot = false; }
  const m: ServerMsg = { t: "board", rows: sim.board() }, raw = packed(m);
  expect(raw.length).toBeLessThanOrEqual(PACKET);
  expect(unpack(raw)).toEqual(m);
});

test("the end of a match and rare messages arrive unchanged", () => {
  const sim = new Sim(1);
  sim.finish("worm", "The desert has taken its tribute.");
  for (const m of [{ t: "end", end: sim.end!, restartIn: 20 }, { t: "feed", msg: "Harvester inbound" }, { t: "start" }] as ServerMsg[]) expect(unpack(pack(m))).toEqual(m);
});

test("a page from before a change of the layout notices it, and damaged messages do not hang", () => {
  const raw = packed({ t: "board", rows: new Sim(1).board() });
  expect(unpack(raw.slice().fill(WIRE_VERSION + 1, 0, 1))).toBeNull();
  expect(() => unpack(raw.slice(0, 20))).toThrow();
});
