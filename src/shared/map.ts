/** "Arrakis Sector 7": deterministic terrain shared by server (rules) and client (rendering). */

export const COLS = 80;
export const ROWS = 50;
export const CELL = 32;
export const W = COLS * CELL;
export const H = ROWS * CELL;

export interface Vec2 { x: number; y: number }

export const FORTRESS = { x: 400, y: 300 };
export const SIETCH = { x: 2170, y: 1300 };
export const CENTER = { x: W / 2, y: H / 2 };
export const FREIGHTER = { x: 1640, y: 640 };
export const OUTPOSTS: Vec2[] = [{ x: 1090, y: 330 }, { x: 560, y: 1010 }, { x: 1330, y: 1230 }];

/** x, y, radiusX, radiusY */
const ROCKS: [number, number, number, number][] = [
  [FORTRESS.x, FORTRESS.y, 340, 225],
  [SIETCH.x, SIETCH.y, 320, 215],
  [1090, 330, 170, 120],
  [560, 1010, 170, 140],
  [1330, 1230, 190, 120],
  [1500, 330, 140, 95],
  [1960, 300, 210, 130],
  [2250, 760, 170, 130],
  [1840, 830, 130, 95],
  [890, 720, 110, 90],
  [930, 1350, 170, 110],
  [230, 1370, 170, 120],
  [1720, 1390, 90, 90],
  [FREIGHTER.x, FREIGHTER.y, 62, 24],
];

function computeRock(x: number, y: number): boolean {
  for (const [cx, cy, rx, ry] of ROCKS) {
    const dx = (x - cx) / rx, dy = (y - cy) / ry;
    const d = dx * dx + dy * dy;
    if (d > 1.5) continue;
    const a = Math.atan2(dy, dx);
    const jag = 1 + 0.1 * Math.sin(a * 5 + cx) + 0.06 * Math.sin(a * 11 + cy) + 0.03 * Math.sin(a * 23);
    if (Math.sqrt(d) < jag) return true;
  }
  return false;
}

const RES = 4;
const RW = W / RES;
const RH = H / RES;
const rockGrid = new Uint8Array(RW * RH);
for (let j = 0; j < RH; j++) {
  for (let i = 0; i < RW; i++) {
    rockGrid[j * RW + i] = computeRock((i + 0.5) * RES, (j + 0.5) * RES) ? 1 : 0;
  }
}

export function isRock(x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= W || y >= H) return false;
  return rockGrid[Math.floor(y / RES) * RW + Math.floor(x / RES)] === 1;
}

/** Vector to the closest sand (or rock) sample around a point, or null if none within `max`. */
export function nearest(want: "rock" | "sand", x: number, y: number, max = 700): Vec2 | null {
  const wantRock = want === "rock";
  for (let r = 0; r <= max; r += 24) {
    const steps = r === 0 ? 1 : 16;
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
      if (px < 0 || py < 0 || px >= W || py >= H) continue;
      if (isRock(px, py) === wantRock) return { x: px, y: py };
    }
  }
  return null;
}

/** Dune height. Fremen ski along -gradient. */
export function height(x: number, y: number): number {
  const warp = 40 * Math.sin(y / 170);
  return 16 * Math.sin((x + warp) / 55 + y / 160)
    + 9 * Math.sin(y / 75 - x / 210)
    + 4 * Math.sin((x + y) / 31);
}

export function slope(x: number, y: number): Vec2 {
  const e = 4;
  return {
    x: (height(x + e, y) - height(x - e, y)) / (2 * e),
    y: (height(x, y + e) - height(x, y - e)) / (2 * e),
  };
}

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);

export function angleDiff(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}
