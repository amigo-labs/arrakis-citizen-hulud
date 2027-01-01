import { expect, test } from "bun:test";
import { Coach } from "../src/client/coach.ts";
import { snapshotFor } from "../src/server/view.ts";
import { Sim } from "../src/sim/state.ts";

test("a lesson that waits for time to pass goes on after a new round has begun", () => {
  const el = { hidden: true, innerHTML: "" } as HTMLElement, coach = new Coach(el), sim = new Sim(1);
  const me = sim.players.find((p) => p.faction === "worm")!;
  const at = (time: number, now: number, x = 500) => {
    Object.assign(sim, { time, tick: Math.round(time * 20) });
    me.x = x;
    coach.update(snapshotFor(sim, me), now);
  };
  coach.begin("worm");
  // The first lesson is done by moving; the second one only takes eight seconds.
  at(1490, 0);
  at(1494, 4000, 900);
  expect(el.innerHTML).toContain("2 / 6");
  // The round ends and the next one starts with a full clock.
  at(1, 25_000);
  at(6, 30_000);
  expect(el.innerHTML).toContain("2 / 6");
  at(10, 34_000);
  expect(el.innerHTML).toContain("3 / 6");
});
