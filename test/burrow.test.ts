import { expect, test } from "bun:test";
import { Bots } from "../src/server/bots.ts";
import { DT } from "../src/shared/config.ts";
import { angleDiff } from "../src/shared/map.ts";
import { Sim } from "../src/sim/state.ts";
import { stepSim } from "../src/sim/step.ts";

test("the worm glides along rock instead of twitching from side to side", () => {
  const sim = new Sim(2), bots = new Bots(), w = sim.worm;
  let heading = NaN, turn = 0, zigzags = 0;
  for (let i = 0; i < 6000 && !sim.end; i++) {
    const { x, y } = w;
    bots.step(sim);
    stepSim(sim, DT);
    const h = Math.atan2(w.y - y, w.x - x), d = Number.isNaN(heading) ? 0 : angleDiff(heading, h);
    if (d * turn < 0 && Math.min(Math.abs(d), Math.abs(turn)) > 0.15) zigzags++;
    heading = h; turn = d;
  }
  expect(sim.tick).toBeGreaterThan(3000);
  expect(zigzags).toBeLessThan(5);
});
