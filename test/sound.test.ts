import { describe, expect, test } from "bun:test";
import { CLASSES } from "../src/shared/config.ts";
import { snapshotFor } from "../src/server/view.ts";
import { Sim } from "../src/sim/state.ts";
import { RECIPES } from "../src/client/sound/bank.ts";
import { shotSound } from "../src/client/sound/audio.ts";
import { moodOf } from "../src/client/sound/music.ts";

const setup = () => {
  const sim = new Sim(3), hark = sim.players.find((p) => p.faction === "harkonnen")!, fremen = sim.players.find((p) => p.faction === "fremen")!;
  const s = snapshotFor(sim, hark);
  Object.assign(s, { players: [], units: [], fx: [], worm: null, time: 900 });
  Object.assign(s.you, { x: 1550, y: 1150, alive: true, riding: false, cls: "trooper" });
  return { s, fremen };
};

describe("sound", () => {
  test("a shot sounds like the weapon only if its shooter is in sight", () => {
    const { s, fremen } = setup();
    const f = { k: "shot", x: 1700, y: 1150 } as const;
    const player = { ...fremen, x: 1700, y: 1150, cls: "sandrider", faction: "fremen" };
    expect(shotSound(f, s)).toBe("repeater");
    s.players = [player as never];
    expect(shotSound(f, s)).toBe("maula");
    s.you.cls = "engineer";
    expect(shotSound({ ...f, x: s.you.x }, s)).toBe("shotgun");
    for (const cls of Object.keys(CLASSES)) {
      s.you.cls = cls as never;
      expect(RECIPES[shotSound({ ...f, x: s.you.x }, s)]).toBeDefined();
    }
  });
  test("the music heats up in a fight, and calms down without one", () => {
    const { s } = setup();
    expect(moodOf(s)).toMatchObject({ fight: 0, worm: 0, ride: 0, endgame: 0 });
    s.fx = [0, 1, 2].map(() => ({ k: "shot", x: s.you.x + 50, y: s.you.y }) as const);
    expect(moodOf(s).fight).toBe(1);
    s.fx = [{ k: "shot", x: s.you.x + 900, y: s.you.y }];
    expect(moodOf(s).fight).toBe(0);
  });
});
