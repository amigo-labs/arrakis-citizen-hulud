import * as THREE from "three";
import type { Look, V3 } from "./kit.ts";

/** Distance to a surface: negative inside, positive outside. */
type Field = (x: number, y: number, z: number) => number;
/** Changes the distance so far into the next one. */
type Step = (d: number, x: number, y: number, z: number) => number;

const hash = (x: number, y: number, z: number) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const ramp = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Smooth noise from 0 to 1. */
export function noise(x: number, y: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), u = ramp(0, 1, x - i), v = ramp(0, 1, y - j), w = ramp(0, 1, z - k);
  const row = (b: number, c: number) => mix(hash(i, b, c), hash(i + 1, b, c), u);
  return mix(mix(row(j, k), row(j + 1, k), v), mix(row(j, k + 1), row(j + 1, k + 1), v), w);
}

/**
 * Sculpts organic shapes. Simple volumes melt into one another over the distance `k`, others are carved out, and the
 * result becomes one seamless mesh with soft shade in its hollows and worn edges.
 */
export class Clay {
  private steps: Step[] = [];
  private lo = new THREE.Vector3(1e9, 1e9, 1e9);
  private hi = new THREE.Vector3(-1e9, -1e9, -1e9);
  private carving = false;
  private tint: ((x: number, y: number, z: number, c: THREE.Color) => void) | null = null;
  private shade: Clay[] = [];

  /** `cell` is the mesh size, `edge` how much paint has worn off the edges. */
  constructor(readonly look: Look, readonly cell: number, readonly edge = 0) {}

  private push(f: Field, k: number, at: V3, reach: number) {
    if (this.carving) this.steps.push((d, x, y, z) => { const o = -f(x, y, z), h = Math.max(k - Math.abs(d - o), 0) / k; return Math.max(d, o) + h * h * k * 0.25; });
    else {
      this.steps.push((d, x, y, z) => { const o = f(x, y, z), h = Math.max(k - Math.abs(d - o), 0) / k; return Math.min(d, o) - h * h * k * 0.25; });
      this.lo.min(new THREE.Vector3(...at).subScalar(reach)); this.hi.max(new THREE.Vector3(...at).addScalar(reach));
    }
    return this;
  }
  private local(at: V3, turn: V3 | undefined, f: Field): Field {
    if (!turn) return (x, y, z) => f(x - at[0], y - at[1], z - at[2]);
    const e = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn)).transpose().elements;
    return (x, y, z) => {
      x -= at[0]; y -= at[1]; z -= at[2];
      return f(e[0] * x + e[4] * y + e[8] * z, e[1] * x + e[5] * y + e[9] * z, e[2] * x + e[6] * y + e[10] * z);
    };
  }

  ball(at: V3, r: V3 | number, k = 0.15, turn?: V3) {
    const [a, b, c] = typeof r === "number" ? [r, r, r] : r;
    return this.push(this.local(at, turn, (x, y, z) => {
      const p = Math.hypot(x / a, y / b, z / c), q = Math.hypot(x / (a * a), y / (b * b), z / (c * c));
      return q < 1e-6 ? -Math.min(a, b, c) : (p * (p - 1)) / q;
    }), k, at, Math.max(a, b, c));
  }
  /** Tapered rod with round ends. */
  bone(a: V3, b: V3, ra: number, rb = ra, k = 0.15) {
    const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], len = dx * dx + dy * dy + dz * dz;
    const f: Field = (x, y, z) => {
      x -= a[0]; y -= a[1]; z -= a[2];
      const t = Math.max(0, Math.min(1, (x * dx + y * dy + z * dz) / len));
      return Math.hypot(x - dx * t, y - dy * t, z - dz * t) - mix(ra, rb, t);
    };
    this.push(f, k, a, ra);
    if (!this.carving) { this.lo.min(new THREE.Vector3(...b).subScalar(rb)); this.hi.max(new THREE.Vector3(...b).addScalar(rb)); }
    return this;
  }
  /** Rods through several points. */
  chain(points: V3[], ra: number, rb = ra, k = 0.1) {
    const n = points.length - 1;
    for (let i = 0; i < n; i++) this.bone(points[i], points[i + 1], mix(ra, rb, i / n), mix(ra, rb, (i + 1) / n), k);
    return this;
  }
  /** Block of full `size` with edges rounded by `round`. */
  block(at: V3, size: V3, round: number, k = 0.1, turn?: V3) {
    const [a, b, c] = size.map((s) => s / 2 - round);
    return this.push(this.local(at, turn, (x, y, z) => {
      x = Math.abs(x) - a; y = Math.abs(y) - b; z = Math.abs(z) - c;
      return Math.hypot(Math.max(x, 0), Math.max(y, 0), Math.max(z, 0)) + Math.min(Math.max(x, y, z), 0) - round;
    }), k, at, Math.hypot(...size) / 2);
  }
  /** Oval ring lying flat, `rx` by `rz`. */
  loop(at: V3, rx: number, rz: number, thick: number, k = 0.1, turn?: V3) {
    return this.push(this.local(at, turn, (x, y, z) => {
      const q = Math.hypot(x / rx, z / rz) || 1e-6, away = Math.hypot(x, z);
      return Math.hypot(away - away / q, y) - thick;
    }), k, at, Math.max(rx, rz) + thick);
  }
  /** Everything built inside the callback is taken away. */
  carve(build: (c: Clay) => void) { this.carving = true; build(this); this.carving = false; return this; }
  /** Pushes the surface in and out: folds, ribs, dents. */
  press(f: Field) { this.steps.push((d, x, y, z) => (d > 0.8 ? d : d + f(x, y, z))); return this; }
  pair(build: (side: number) => void) { build(-1); build(1); return this; }
  paint(tint: NonNullable<Clay["tint"]>) { this.tint = tint; return this; }
  /** Other pieces that cast soft shade on this one. */
  under(...others: Clay[]) { this.shade.push(...others); return this; }

  private at(x: number, y: number, z: number) { let d = 1e3; for (const s of this.steps) d = s(d, x, y, z); return d; }

  /** Surface nets: one vertex for every grid cell the surface runs through. Pauses often, so the work can be spread over many frames. */
  *build(coarse: boolean): Generator<void, THREE.BufferGeometry> {
    const c = coarse ? this.cell * 2.3 : this.cell, lo = this.lo.clone().subScalar(c * 2 + 0.12), n = this.hi.clone().sub(lo).addScalar(c * 2 + 0.12).divideScalar(c).ceil();
    const nx = n.x + 1, ny = n.y + 1, nz = n.z + 1, sy = nx, sz = nx * ny, grid = new Float32Array(sz * nz);
    const B = 5, half = (B * c) / 2, skip = half * Math.sqrt(3) * 1.35 + 0.15;
    for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) {
      yield;
      for (let i = 0; i < nx; i += B) {
      // Blocks far from the surface need no closer look.
      const mid = this.at(lo.x + i * c + half, lo.y + j * c + half, lo.z + k * c + half), far = Math.abs(mid) > skip;
      for (let w = k; w < Math.min(nz, k + B); w++) for (let v = j; v < Math.min(ny, j + B); v++) for (let u = i; u < Math.min(nx, i + B); u++)
        grid[u + v * sy + w * sz] = far ? mid : this.at(lo.x + u * c, lo.y + v * c, lo.z + w * c);
      }
    }
    const id = new Int32Array(grid.length).fill(-1), pos: number[] = [], nor: number[] = [], col: number[] = [], index: number[] = [];
    const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
    const corner = [0, 1, sy, sy + 1, sz, sz + 1, sz + sy, sz + sy + 1], base = new THREE.Color(this.look.c), tone = new THREE.Color(), e = c * 0.35;
    for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) {
      if (j % 6 === 0) yield;
      for (let i = 0; i < nx - 1; i++) {
      const o = i + j * sy + k * sz;
      let inside = 0;
      for (const q of corner) if (grid[o + q] < 0) inside++;
      if (!inside || inside === 8) continue;
      let x = 0, y = 0, z = 0, count = 0;
      for (const [a, b] of edges) {
        const da = grid[o + corner[a]], db = grid[o + corner[b]];
        if (da < 0 === db < 0) continue;
        const t = da / (da - db);
        x += mix(a & 1, b & 1, t); y += mix((a >> 1) & 1, (b >> 1) & 1, t); z += mix(a >> 2, b >> 2, t); count++;
      }
      x = lo.x + (i + x / count) * c; y = lo.y + (j + y / count) * c; z = lo.z + (k + z / count) * c;
      const d = this.at(x, y, z);
      let gx = this.at(x + e, y, z) - this.at(x - e, y, z), gy = this.at(x, y + e, z) - this.at(x, y - e, z), gz = this.at(x, y, z + e) - this.at(x, y, z - e);
      const g = Math.hypot(gx, gy, gz) || 1, pull = Math.max(-c, Math.min(c, d)) * 0.8;
      gx /= g; gy /= g; gz /= g; x -= gx * pull; y -= gy * pull; z -= gz * pull;
      let open = 1;
      for (const r of [0.18, 0.5]) {
        let room = this.at(x + gx * r, y + gy * r, z + gz * r);
        for (const s of this.shade) room = Math.min(room, s.at(x + gx * r, y + gy * r, z + gz * r) + r * 0.3);
        open -= 0.42 * (1 - Math.max(0, Math.min(1, room / r)));
      }
      tone.copy(base);
      this.tint?.(x, y, z, tone);
      if (this.edge) {
        const deep = this.at(x - gx * 0.16, y - gy * 0.16, z - gz * 0.16), sharp = ramp(0.045, 0.11, 0.16 + deep) * ramp(0.42, 0.75, noise(x * 2.3 + 9, y * 2.3, z * 2.3));
        tone.lerp(BARE, sharp * this.edge);
      }
      id[o] = pos.length / 3;
      pos.push(x, y, z); nor.push(gx, gy, gz);
      const s = 0.25 + 0.75 * Math.max(0, open);
      col.push(tone.r * s, tone.g * s, tone.b * s);
      }
    }
    const quad = (a: number, b: number, d: number, f: number, flip: boolean) => { if (a < 0 || b < 0 || d < 0 || f < 0) return; if (flip) index.push(a, d, b, a, f, d); else index.push(a, b, d, a, d, f); };
    for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const o = i + j * sy + k * sz, s = grid[o] < 0;
      if (s !== grid[o + 1] < 0) quad(id[o - sy - sz], id[o - sz], id[o], id[o - sy], !s);
      if (s !== grid[o + sy] < 0) quad(id[o - 1 - sz], id[o - 1], id[o], id[o - sz], !s);
      if (s !== grid[o + sz] < 0) quad(id[o - 1 - sy], id[o - sy], id[o], id[o - 1], !s);
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    out.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    out.setIndex(index);
    return out;
  }
}
const BARE = new THREE.Color(0x6f6c68);
