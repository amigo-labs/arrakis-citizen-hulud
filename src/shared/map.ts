/** "Arrakis Sector 7": deterministic 3D terrain shared by server (rules) and client (prediction, rendering). */

export const COLS = 100;
export const ROWS = 62;
export const CELL = 32;
export const W = COLS * CELL;
export const H = ROWS * CELL;

export interface Vec2 { x: number; y: number }
export interface Vec3 extends Vec2 { z: number }

export const FORTRESS = { x: 500, y: 370 };
export const SIETCH = { x: 2690, y: 1610 };
export const CENTER = { x: W / 2, y: H / 2 };
export const FREIGHTER = { x: 2050, y: 790 };
/** Command outposts crawl between these sites, all on rock. The first three are the starting positions. */
export const OUTPOST_SITES: Vec2[] = [
  { x: 1360, y: 410 }, { x: 700, y: 1255 }, { x: 1660, y: 1530 },
  { x: 1870, y: 410 }, { x: 1110, y: 890 }, { x: 1160, y: 1680 },
];

/** x, y, radiusX, radiusY, plateau height */
const ROCKS: [number, number, number, number, number][] = [
  [FORTRESS.x, FORTRESS.y, 420, 280, 62],
  [SIETCH.x, SIETCH.y, 420, 290, 62],
  [1360, 410, 200, 145, 52],
  [700, 1255, 205, 165, 54],
  [1660, 1530, 225, 145, 50],
  [1870, 410, 175, 120, 48],
  [2450, 370, 255, 160, 60],
  [2810, 950, 205, 160, 54],
  [2300, 1030, 160, 120, 46],
  [1110, 890, 145, 120, 46],
  [1160, 1680, 205, 135, 52],
  [280, 1710, 205, 145, 56],
  [2140, 1740, 115, 110, 44],
  [2930, 480, 120, 150, 50],
  [230, 860, 120, 130, 48],
  [FREIGHTER.x, FREIGHTER.y, 82, 40, 20],
];

/** Width of the walkable slope from sand up to a plateau. */
const EDGE = 46;
const RES = 8;
const GW = W / RES + 1;
const GH = H / RES + 1;

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export function angleDiff(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

/** Share of a dune's length on which the wind pushes sand uphill; behind the crest it slides down at once. */
const STOSS = 0.7;
/** One dune from trough to trough, -1 to 1: a long windward side, a rounded crest and a steep slip face. */
function barchan(turns: number): number {
  const t = turns - Math.floor(turns);
  const rise = t / STOSS, fall = (1 - t) / (1 - STOSS);
  // The smaller of both sides, blended around the crest so that the 8 m grid can follow it.
  const a = rise * (0.45 + 0.55 * rise), b = fall * (1.35 - 0.35 * fall), k = 0.22, h = clamp(0.5 + (b - a) / (2 * k), 0, 1);
  return 2.3 * (b + (a - b) * h - k * h * (1 - h)) - 1;
}

/** Dune height without rock; defined everywhere, so the client can draw desert beyond the map. The wind blows to +x, +y. */
export function dune(x: number, y: number): number {
  const warp = 40 * Math.sin(y / 170) + 17 * Math.sin(y / 63 + x / 400);
  return 16 * barchan(((x + warp) / 55 + y / 160) / (2 * Math.PI))
    + 8 * Math.sin(y / 75 - x / 210)
    + 2.5 * Math.sin((x + y) / 31);
}

const depthGrid = new Float32Array(GW * GH);
const groundGrid = new Float32Array(GW * GH);
for (let j = 0; j < GH; j++) {
  for (let i = 0; i < GW; i++) {
    const x = i * RES, y = j * RES;
    let depth = -200, top = 0, rough = 1;
    for (const [cx, cy, rx, ry, h] of ROCKS) {
      const dx = (x - cx) / rx, dy = (y - cy) / ry;
      const r = Math.hypot(dx, dy);
      if (r > 1.9) continue;
      const a = Math.atan2(dy, dx);
      const jag = 1 + 0.1 * Math.sin(a * 5 + cx) + 0.06 * Math.sin(a * 11 + cy) + 0.03 * Math.sin(a * 23);
      const d = (jag - r) * Math.min(rx, ry);
      if (d > depth) { depth = d; top = h; }
    }
    for (const s of [FORTRESS, SIETCH]) rough = Math.min(rough, smooth(210, 290, dist(s, { x, y })));
    for (const s of OUTPOST_SITES) rough = Math.min(rough, smooth(45, 90, dist(s, { x, y })));
    // Ridges on the plateaus are the natural cover of the rock islands.
    const ridge = Math.max(0, Math.sin(x / 34 + Math.sin(y / 47) * 1.4) * Math.sin(y / 41 - x / 120)) * 24 * rough;
    const k = smooth(0, EDGE, depth);
    depthGrid[j * GW + i] = depth;
    groundGrid[j * GW + i] = dune(x, y) * (1 - k) + (top + ridge * smooth(EDGE, EDGE + 30, depth)) * k;
  }
}

function sample(grid: Float32Array, x: number, y: number): number {
  const gx = clamp(x / RES, 0, GW - 1.001), gy = clamp(y / RES, 0, GH - 1.001);
  const i = Math.floor(gx), j = Math.floor(gy), fx = gx - i, fy = gy - j, o = j * GW + i;
  return (grid[o] * (1 - fx) + grid[o + 1] * fx) * (1 - fy) + (grid[o + GW] * (1 - fx) + grid[o + GW + 1] * fx) * fy;
}

/** Height of the surface (dune or rock). */
export const ground = (x: number, y: number) => sample(groundGrid, x, y);
/** Distance into the rock; negative on sand. */
export const rockDepth = (x: number, y: number) => sample(depthGrid, x, y);

export function isRock(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < W && y < H && rockDepth(x, y) > 0;
}

export function slope(x: number, y: number): Vec2 {
  const e = 6;
  return { x: (ground(x + e, y) - ground(x - e, y)) / (2 * e), y: (ground(x, y + e) - ground(x, y - e)) / (2 * e) };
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

// ---- Walls: the Sietch labyrinth and the fortress ----

export interface Wall { x1: number; y1: number; x2: number; y2: number; fortress: boolean }
export const WALL_HEIGHT = 46;
export const WALL_HALF = 6;
export const SIETCH_RADIUS = 195;
export const WALLS: Wall[] = [];

function ring(r: number, gaps: number[], gapWidth: number) {
  const steps = Math.round((Math.PI * 2 * r) / 26);
  const at = (i: number) => (i / steps) * Math.PI * 2;
  for (let i = 0; i < steps; i++) {
    const mid = at(i + 0.5);
    if (gaps.some((g) => Math.abs(angleDiff(g, mid)) * r < gapWidth / 2)) continue;
    WALLS.push({
      x1: SIETCH.x + Math.cos(at(i)) * r, y1: SIETCH.y + Math.sin(at(i)) * r,
      x2: SIETCH.x + Math.cos(at(i + 1)) * r, y2: SIETCH.y + Math.sin(at(i + 1)) * r, fortress: false,
    });
  }
}
function spoke(a: number, from: number, to: number) {
  WALLS.push({
    x1: SIETCH.x + Math.cos(a) * from, y1: SIETCH.y + Math.sin(a) * from,
    x2: SIETCH.x + Math.cos(a) * to, y2: SIETCH.y + Math.sin(a) * to, fortress: false,
  });
}
ring(72, [0.4, 2.6, 4.6], 46);
ring(130, [1.5, 3.6, 5.6], 48);
ring(SIETCH_RADIUS, [0.2, 2.3, 3.3, 4.7], 56);
for (const a of [1.0, 3.1, 5.1]) spoke(a, 72, 130);
for (const a of [0.8, 2.8, 4.1, 5.9]) spoke(a, 130, SIETCH_RADIUS);

/** Fortress: rectangular curtain wall with a gate on each side. */
export const FORT = { hw: 165, hh: 120, gate: 38 };
{
  const { x, y } = FORTRESS, { hw, hh, gate } = FORT;
  const add = (x1: number, y1: number, x2: number, y2: number) =>
    WALLS.push({ x1: x + x1, y1: y + y1, x2: x + x2, y2: y + y2, fortress: true });
  for (const s of [-1, 1]) {
    add(-hw, s * hh, -gate, s * hh); add(gate, s * hh, hw, s * hh);
    add(s * hw, -hh, s * hw, -gate); add(s * hw, gate, s * hw, hh);
  }
}

export const nearWalls = (x: number, y: number, pad: number) =>
  Math.abs(x - SIETCH.x) < SIETCH_RADIUS + pad && Math.abs(y - SIETCH.y) < SIETCH_RADIUS + pad
  || Math.abs(x - FORTRESS.x) < FORT.hw + pad && Math.abs(y - FORTRESS.y) < FORT.hh + pad;

/** The labyrinth is roofed over: no flying inside. */
export const inSietch = (x: number, y: number) => Math.hypot(x - SIETCH.x, y - SIETCH.y) < SIETCH_RADIUS;

function closestOnWall(w: Wall, x: number, y: number): Vec2 {
  const dx = w.x2 - w.x1, dy = w.y2 - w.y1;
  const t = clamp(((x - w.x1) * dx + (y - w.y1) * dy) / (dx * dx + dy * dy), 0, 1);
  return { x: w.x1 + dx * t, y: w.y1 + dy * t };
}

/** Pushes a body of radius r out of all walls it overlaps, unless it is above them. */
export function collideWalls(p: Vec3, r: number) {
  if (!nearWalls(p.x, p.y, r + WALL_HALF)) return;
  const min = r + WALL_HALF;
  for (let pass = 0; pass < 2; pass++) {
    for (const w of WALLS) {
      const c = closestOnWall(w, p.x, p.y);
      const d = Math.hypot(p.x - c.x, p.y - c.y);
      if (d >= min || (w.fortress && p.z > ground(c.x, c.y) + WALL_HEIGHT)) continue;
      if (d < 0.01) { p.x += min; continue; }
      p.x = c.x + ((p.x - c.x) / d) * min;
      p.y = c.y + ((p.y - c.y) / d) * min;
    }
  }
}

/** Parameter 0..1 where segment a-b first crosses a wall below its top, or 1 if it does not. */
function wallHit(a: Vec3, b: Vec3): number {
  const loX = Math.min(a.x, b.x), hiX = Math.max(a.x, b.x), loY = Math.min(a.y, b.y), hiY = Math.max(a.y, b.y);
  const touches = (c: Vec2, hw: number, hh: number) => hiX > c.x - hw && loX < c.x + hw && hiY > c.y - hh && loY < c.y + hh;
  const sietch = touches(SIETCH, SIETCH_RADIUS + 9, SIETCH_RADIUS + 9);
  const fort = touches(FORTRESS, FORT.hw + 9, FORT.hh + 9);
  if (!sietch && !fort) return 1;
  const rx = b.x - a.x, ry = b.y - a.y;
  let best = 1;
  for (const w of WALLS) {
    if (w.fortress ? !fort : !sietch) continue;
    const sx = w.x2 - w.x1, sy = w.y2 - w.y1;
    const den = rx * sy - ry * sx;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((w.x1 - a.x) * sy - (w.y1 - a.y) * sx) / den;
    const u = ((w.x1 - a.x) * ry - (w.y1 - a.y) * rx) / den;
    if (t < 0 || t >= best || u < 0 || u > 1) continue;
    if (a.z + (b.z - a.z) * t < ground(a.x + rx * t, a.y + ry * t) + WALL_HEIGHT) best = t;
  }
  return best;
}

/** How far (0..1) a straight line gets before terrain or a wall stops it. */
export function traceWorld(a: Vec3, b: Vec3): number {
  const end = wallHit(a, b);
  const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / 12);
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    if (t > end) break;
    if (a.z + (b.z - a.z) * t < ground(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)) return Math.max(0, (i - 0.5) / n);
  }
  return end;
}

/** Is the straight ground path between two points free of walls? */
export function wallBetween(a: Vec2, b: Vec2): boolean {
  return wallHit({ ...a, z: -1e6 }, { ...b, z: -1e6 }) < 1;
}

/** Distance a walking body needs to a wall's centre line. */
export const GEAR_CLEARANCE = WALL_HALF + 8;

export function wallDistance(p: Vec2, walls: Wall[]): number {
  let d = Infinity;
  for (const w of walls) {
    const c = closestOnWall(w, p.x, p.y);
    d = Math.min(d, Math.hypot(p.x - c.x, p.y - c.y));
  }
  return d;
}
