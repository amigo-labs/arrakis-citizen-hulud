import { FORT, FORTRESS, GEAR_CLEARANCE, SIETCH, SIETCH_RADIUS, WALLS, clamp, wallBetween, wallDistance, type Vec2 } from "../shared/map.ts";

const STEP = 12;

/** Walkability grid around a walled area; open sand everywhere else needs no path finding. */
class Region {
  readonly n: number;
  readonly m: number;
  private blocked: Uint8Array;
  constructor(private cx: number, private cy: number, private hw: number, private hh: number, fortress: boolean) {
    this.n = Math.ceil((2 * hw) / STEP);
    this.m = Math.ceil((2 * hh) / STEP);
    const walls = WALLS.filter((w) => w.fortress === fortress);
    this.blocked = Uint8Array.from({ length: this.n * this.m }, (_, i) => (wallDistance(this.centre(i), walls) < GEAR_CLEARANCE ? 1 : 0));
  }
  centre(i: number): Vec2 {
    return { x: this.cx - this.hw + ((i % this.n) + 0.5) * STEP, y: this.cy - this.hh + (Math.floor(i / this.n) + 0.5) * STEP };
  }
  touches(a: Vec2, b: Vec2): boolean {
    return Math.max(a.x, b.x) > this.cx - this.hw && Math.min(a.x, b.x) < this.cx + this.hw
      && Math.max(a.y, b.y) > this.cy - this.hh && Math.min(a.y, b.y) < this.cy + this.hh;
  }
  private cell(p: Vec2): number {
    const i = clamp(Math.floor((p.x - this.cx + this.hw) / STEP), 0, this.n - 1);
    const j = clamp(Math.floor((p.y - this.cy + this.hh) / STEP), 0, this.m - 1);
    return j * this.n + i;
  }
  /** Next waypoint from a towards b, by breadth-first search from the goal. */
  path(a: Vec2, b: Vec2): Vec2 {
    const { n, blocked } = this;
    const start = this.cell(a), end = this.cell(b);
    if (start === end) return b;
    const next = new Int32Array(blocked.length).fill(-1);
    const queue = [end];
    next[end] = end;
    for (let q = 0; q < queue.length && next[start] < 0; q++) {
      const c = queue[q], x = c % n;
      for (const o of [x > 0 ? c - 1 : -1, x < n - 1 ? c + 1 : -1, c - n, c + n]) {
        if (o < 0 || o >= next.length || next[o] >= 0 || (blocked[o] && o !== start)) continue;
        next[o] = c;
        queue.push(o);
      }
    }
    if (next[start] < 0) return b;
    // A few cells ahead smooths the staircase without cutting corners.
    let c = start;
    for (let i = 0; i < 3 && c !== end; i++) {
      if (i > 0 && blocked[next[c]]) break;
      c = next[c];
    }
    const p = this.centre(c);
    return wallBetween(a, p) ? this.centre(next[start]) : p;
  }
}

const REGIONS = [
  new Region(SIETCH.x, SIETCH.y, SIETCH_RADIUS + 40, SIETCH_RADIUS + 40, false),
  new Region(FORTRESS.x, FORTRESS.y, FORT.hw + 40, FORT.hh + 40, true),
];

export function navigate(from: Vec2, to: Vec2): Vec2 {
  if (!wallBetween(from, to)) return to;
  for (const r of REGIONS) if (r.touches(from, to)) return r.path(from, to);
  return to;
}
