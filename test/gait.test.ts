import { expect, test } from "bun:test";
import { ANKLE, BALL, HEEL, HIP, SHIN, THIGH, bend, foot, run, sneak, unsteady } from "../src/client/view/gait.ts";

const gaits = [run(70), run(115), sneak(95, 1), sneak(95, 0), sneak(200, 1)];

test("standing feet touch the ground and slide back evenly", () => {
  for (const g of gaits) for (let s = 0; s < 1; s += 0.05) {
    const f = foot(g, s * g.duty);
    expect(f.x).toBeCloseTo(g.front - (g.front + g.back) * s, 5);
    // The lower one of heel and ball rests on the sand.
    const under = (x: number) => ANKLE + f.y + x * Math.sin(f.pitch) - ANKLE * Math.cos(f.pitch);
    expect(Math.min(under(BALL), under(-HEEL))).toBeCloseTo(0, 5);
  }
});

test("steps have no jumps", () => {
  for (const g of gaits) for (let p = 0; p < 1; p += 0.005) {
    const a = foot(g, p), b = foot(g, p + 0.005);
    for (const k of ["x", "y", "out", "pitch", "toe"] as const) expect(Math.abs(a[k] - b[k])).toBeLessThan(0.3);
  }
});

test("knees bend backwards only, and the joints lead to the foot", () => {
  for (const g of gaits) for (let p = 0; p < 1; p += 0.02) {
    const f = foot(g, p), height = HIP - g.drop, j = bend(f, height);
    expect(j.knee).toBeLessThanOrEqual(0);
    const x = THIGH * Math.sin(j.hip) + SHIN * Math.sin(j.hip + j.knee), down = THIGH * Math.cos(j.hip) + SHIN * Math.cos(j.hip + j.knee);
    const want = Math.hypot(f.x, height - ANKLE - f.y);
    if (want < THIGH + SHIN - 0.03) { expect(x).toBeCloseTo(f.x, 4); expect(down).toBeCloseTo(height - ANKLE - f.y, 4); }
    else expect(want).toBeLessThan(THIGH + SHIN + 0.8);
  }
});

test("Fremen keep lower than Harkonnen and walk without rhythm on sand", () => {
  expect(sneak(95, 1).drop).toBeGreaterThan(run(70).drop + 1.5);
  const lengths = (sand: number) => { const out: number[] = []; let last = 0; for (let b = 0, n = 0; out.length < 12; b += 0.002) { const s = Math.floor(unsteady(b, sand) * 2); if (s > n) { n = s; out.push(b - last); last = b; } } return out.slice(1); };
  const spread = (v: number[]) => Math.max(...v) - Math.min(...v);
  expect(spread(lengths(1))).toBeGreaterThan(0.15);
  expect(spread(lengths(0))).toBeLessThan(0.01);
  for (let b = 0; b < 20; b += 0.01) expect(unsteady(b + 0.01, 1)).toBeGreaterThan(unsteady(b, 1));
});
