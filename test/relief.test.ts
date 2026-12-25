import { expect, test } from "bun:test";
import { RELIEF, relief } from "../src/client/view/relief.ts";
import { H, OUTPOST_SITES, W, WALLS, isRock } from "../src/shared/map.ts";

test("the drawn rock stays close to the ground of the rules, and flat where things stand", () => {
  let carved = 0;
  for (let x = 0; x < W; x += 7) for (let y = 0; y < H; y += 7) {
    const r = relief(x, y);
    expect(r >= RELIEF.min && r <= RELIEF.max).toBe(true);
    if (r === 0) continue;
    carved++;
    expect(isRock(x, y)).toBe(true);
  }
  expect(carved).toBeGreaterThan(1000);
  for (const w of WALLS) expect(relief(w.x1, w.y1)).toBe(0);
  for (const s of OUTPOST_SITES) for (const d of [-30, 0, 30]) expect(relief(s.x + d, s.y)).toBe(0);
});
