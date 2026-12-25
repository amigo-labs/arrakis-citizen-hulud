import { clamp, ground, rockDepth, smooth } from "../../shared/map.ts";

/**
 * Ledges and clefts in the rock faces. They exist only in the picture: rules, prediction and lines of sight use the
 * smooth `ground()`, so the relief stays within a few units of it and figures are drawn standing on it.
 */

const hash = (x: number, y: number) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
function noise(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, fx = u * u * (3 - 2 * u), fy = v * v * (3 - 2 * v);
  const a = hash(i, j), b = hash(i, j + 1);
  return (a + (hash(i + 1, j) - a) * fx) * (1 - fy) + (b + (hash(i + 1, j + 1) - b) * fx) * fy;
}

/** 1 on steep rock, 0 on sand and on the plateaus. */
function steep(x: number, y: number) {
  const d = rockDepth(x, y);
  if (d < 3) return 0;
  const s = Math.hypot(ground(x + 5, y) - ground(x - 5, y), ground(x, y + 5) - ground(x, y - 5)) / 10;
  return smooth(0.5, 1, s) * smooth(3, 12, d);
}

/** Lowest and highest value of `relief`. */
export const RELIEF = { min: -4.5, max: 2.4 };

/** Height of the drawn rock above (or below) the ground of the rules. */
export function relief(x: number, y: number): number {
  const k = steep(x, y);
  if (k === 0) return 0;
  const z = ground(x, y);
  // Hard layers stand out as ledges, soft ones fall back; their thickness changes along the cliff.
  const t = z / 8.5 + noise(x * 0.012, y * 0.012) * 3 + noise(x * 0.05, y * 0.05) * 0.5, f = t - Math.floor(t);
  const ledge = (smooth(0.5, 0.8, f) - f) * 8.5 * (0.55 + 0.45 * hash(Math.floor(t), 7));
  // Upright clefts where the noise passes its middle.
  const cleft = 1 - Math.abs(noise(x * 0.055 + 40, y * 0.055) * 2 - 1) * 5;
  const rough = (noise(x * 0.21, y * 0.21) - 0.5) * 1.3;
  return k * clamp(ledge + rough - 3 * Math.max(0, cleft), RELIEF.min, RELIEF.max);
}

/** Height of the ground as it is drawn. */
export const surface = (x: number, y: number) => ground(x, y) + relief(x, y);
