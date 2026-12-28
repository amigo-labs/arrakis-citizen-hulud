import { expect, test } from "bun:test";
import { BlackBox, onTarget, TROUBLE, type Trouble } from "../src/client/blackbox.ts";
import { legalPage } from "../src/server/legal.ts";
import { parseReport } from "../src/server/reports.ts";
import { snapshotFor } from "../src/server/view.ts";
import { WORM } from "../src/shared/config.ts";
import type { Snapshot } from "../src/shared/protocol.ts";
import { Sim } from "../src/sim/state.ts";

function snapshot(hit: Snapshot["you"]["hit"] = 0): Snapshot {
  const sim = new Sim(3), me = sim.players.find((p) => p.cls === "trooper")!;
  Object.assign(sim.worm, { x: me.x + 150, y: me.y, state: "breach", t: WORM.breach });
  me.name = "Duncan";
  const s = snapshotFor(sim, me);
  s.you.hit = hit;
  return s;
}

/** Plays `seconds` at 60 pictures and 20 snapshots per second. */
function play(box: BlackBox, seconds: number, { from = 0, s = snapshot(), target = "", ms = 1000 / 60 } = {}) {
  let snap = from;
  for (let t = from; t < from + seconds * 1000; t += ms) {
    box.frame(t, ms);
    for (; snap <= t; snap += 50) box.snapshot(s, snap, target);
  }
}

test("a smooth match reports nothing and keeps the last 30 seconds without names", () => {
  const seen: Trouble[] = [], box = new BlackBox((w) => seen.push(w));
  play(box, 60);
  expect(seen).toEqual([]);
  const lines = box.log().split("\n");
  expect(lines.length).toBe(30);
  expect(lines[0]).toContain("trooper");
  expect(box.log()).not.toContain("Duncan");
});

test("trouble is noticed: stutters, low frame rates, gaps, jumps, lost connections and shots without effect", () => {
  const run = (f: (box: BlackBox) => void) => { const seen: Trouble[] = [], box = new BlackBox((w) => seen.push(w)); play(box, 2); f(box); return seen; };
  expect(run((b) => { b.frame(2100, 300); b.frame(2500, 300); })).toEqual([]);
  expect(run((b) => { b.frame(2100, 300); b.frame(2500, 300); b.frame(3000, 300); })).toEqual([TROUBLE.stutter]);
  expect(run((b) => play(b, 30, { from: 2000, ms: 50 }))).toEqual([TROUBLE.slow]);
  expect(run((b) => { for (const at of [3000, 4000, 5000]) { b.frame(at - 10, 17); b.snapshot(snapshot(), at, ""); } })).toEqual([TROUBLE.late]);
  // The page stood still, so the network is not to blame.
  expect(run((b) => { for (const at of [3000, 4000, 5000]) b.snapshot(snapshot(), at, ""); })).toEqual([]);
  expect(run((b) => { for (let i = 0; i < 4; i++) b.jump(60, 2000 + i * 1000); })).toEqual([TROUBLE.back]);
  expect(run((b) => b.lost(2000))).toEqual([TROUBLE.lost]);
  expect(run((b) => play(b, 4, { from: 2000, target: "worm" }))).toEqual([TROUBLE.blunt]);
  expect(run((b) => play(b, 9, { from: 2000, target: "worm", s: snapshot(1) }))).toEqual([]);
});

test("a break or a hidden tab is no stutter and no gap", () => {
  const seen: Trouble[] = [], box = new BlackBox((w) => seen.push(w));
  for (let i = 0; i < 5; i++) { play(box, 2, { from: i * 20_000 }); box.rest(); }
  expect(seen).toEqual([]);
});

test("shots count as aimed only at an enemy in reach who can be hurt", () => {
  const s = snapshot(), { worm } = s;
  expect(onTarget(s, worm!)).toBe("worm");
  expect(onTarget(s, { x: worm!.x, y: worm!.y + 200 })).toBe("");
  expect(onTarget({ ...s, worm: { ...worm!, state: "under" } }, worm!)).toBe("");
  expect(onTarget({ ...s, you: { ...s.you, faction: "worm" } }, worm!)).toBe("");
});

test("a full report fits through the server's limits", () => {
  const box = new BlackBox(() => {});
  for (let i = 0; i < 35; i++) { play(box, 1, { from: i * 1000 }); for (let k = 0; k < 6; k++) box.note("The server moves the player back"); }
  const detail = box.log().slice(-4000);
  const r = parseReport(JSON.stringify({ kind: "error", message: TROUBLE.back, detail }));
  expect(r && r.kind === "error" && r.detail).toBe(detail);
});

test("a server that passes reports on says so in its privacy notice, others do not", () => {
  for (const [lang, words] of [["en", "passes feedback and reports on"], ["de", "gibt Rückmeldungen und Berichte"]] as const) {
    expect(legalPage("privacy", lang, { host: "own", forwards: true })).toContain(words);
    expect(legalPage("privacy", lang, { host: "own" })).not.toContain(words);
  }
});
