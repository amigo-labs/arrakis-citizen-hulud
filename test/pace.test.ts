import { expect, test } from "bun:test";
import { Pace, STAGES } from "../src/client/pace.ts";

/** Plays for some seconds on a machine that needs `cost(stage)` ms for a frame, in front of a display with `hz`. */
function play(cost: (stage: number) => number, seconds = 40, hz = 60, ratio = 2) {
  const p = new Pace(ratio), beat = 1000 / hz;
  for (let now = 0; now < seconds * 1000; now += Math.max(1, Math.ceil(cost(p.stage) / beat - 1e-9)) * beat) p.frame(now);
  return p.stage;
}

test("a machine that holds 60 frames per second keeps the finest picture", () => {
  expect(play(() => 12)).toBe(0);
  expect(play(() => 6, 40, 144)).toBe(0);
});
test("a slower one goes down just as far as it has to", () => {
  expect(play((s) => 30 * (STAGES[s].ratio / 1.75) ** 2)).toBe(1);
  expect(play((s) => [60, 45, 38, 24, 18, 12, 8][s])).toBeGreaterThanOrEqual(5);
  // Between two beats of the display nothing seems to change at first.
  expect(play((s) => [32, 28, 24, 20, 14, 9, 5][s])).toBe(4);
  expect(play(() => 500, 200)).toBeLessThan(STAGES.length);
});
test("if a display or a battery saver sets the pace, the picture stays fine", () => {
  expect(play(() => 5, 40, 30)).toBe(0);
  expect(play(() => 5, 40, 50)).toBe(0);
  expect(play((s) => [35, 30, 25, 15, 9, 6, 5][s], 60, 50)).toBe(4); // Stage 3 is skipped at 25 frames per second.
});
test("a single hiccup changes nothing, and stages without effect on a display are skipped", () => {
  let hit = false;
  expect(play(() => { if (!hit) { hit = true; return 900; } return 10; })).toBe(0);
  const p = new Pace(1);
  let now = 0;
  while (!p.frame(now)) now += 25;
  expect(STAGES[p.stage]).toEqual({ level: 1, ratio: 1 });
});
