import * as THREE from "three";
import type { DeviceKind, UnitKind, UnitView } from "../../shared/protocol.ts";
import { ground } from "../../shared/map.ts";
import { contact, mesh, pivot, settle, type Kit, type Look } from "./kit.ts";

const X = Math.PI / 2;
const HULL: Look = { c: 0x5a5f66, r: 0.5, m: 0.65, panel: 7 }, PLATE: Look = { c: 0x7d828a, r: 0.45, m: 0.65, panel: 5 };
const DARK: Look = { c: 0x26282c, r: 0.55, m: 0.6 }, STEEL: Look = { c: 0x8b9097, r: 0.35, m: 0.9 }, RUST: Look = { c: 0x5f3421, r: 0.9, m: 0.25 };
const RUBBER: Look = { c: 0x18191b, r: 0.9 }, HAZARD: Look = { c: 0xb97714, r: 0.6, m: 0.2 }, BRASS: Look = { c: 0xa57c34, r: 0.4, m: 0.9 };
const LIGHT: Look = { c: 0xff6a08, glow: 0.9 }, WINDOW: Look = { c: 0xff6408, glow: 0.7 }, RED: Look = { c: 0xff1204, glow: 0.8 }, BLUE: Look = { c: 0x1878ff, glow: 1 };
const GLASS: Look = { c: 0x24485a, r: 0.08, m: 0.7 }, SPICE: Look = { c: 0x9a3208, r: 1 };

/** Railing along x between two ends. */
function rail(k: Kit, x0: number, x1: number, y: number, z: number, posts = 5) {
  for (let i = 0; i < posts; i++) k.tube(STEEL, 0.22, 0.22, 4, [x0 + ((x1 - x0) * i) / (posts - 1), y + 2, z], [0, 0, 0], 6);
  for (const h of [2, 4]) k.tube(STEEL, 0.22, 0.22, x1 - x0, [(x0 + x1) / 2, y + h, z], [0, 0, X], 6);
}
/** Caterpillar track along x, with road wheels and grousers. */
function track(k: Kit, x: number, z: number, length: number, height: number, width: number) {
  const r = height / 2, half = length / 2 - r, side = Math.sign(z) || 1;
  k.box(DARK, [length - r, height * 0.62, width * 0.72], [x, r, z], [0, 0, 0], 1);
  const step = 3.1, round = Math.PI * r, total = 4 * half + 2 * round;
  for (let d = 0; d < total; d += step) {
    let px: number, py: number, a: number;
    if (d < 2 * half) { px = -half + d; py = height; a = 0; }
    else if (d < 2 * half + round) { a = -(d - 2 * half) / r; px = half - Math.sin(a) * r; py = r + Math.cos(a) * r; }
    else if (d < 4 * half + round) { px = half - (d - 2 * half - round); py = 0; a = 0; }
    else { a = Math.PI - (d - 4 * half - round) / r; px = -half - Math.abs(Math.sin(a)) * r; py = r + Math.cos(a) * r; }
    k.box(RUBBER, [2.6, 1.3, width], [x + px, py, z], [0, 0, a], 0.3);
  }
  for (let i = 0; i < 5; i++) {
    const wx = x - half + (i / 4) * 2 * half;
    k.tube(HULL, r * 0.68, r * 0.68, 1.4, [wx, r, z + side * width * 0.42], [X, 0, 0], 20);
    k.tube(BRASS, r * 0.24, r * 0.24, 2, [wx, r, z + side * width * 0.43], [X, 0, 0], 10);
  }
}

function harvesterHull(k: Kit) {
  k.both((s) => {
    track(k, -13, s * 18, 30, 11, 10); track(k, 17, s * 18, 26, 11, 10);
    // Sloped skirts over the tracks.
    k.box(HULL, [62, 2.4, 13], [0, 13, s * 18], [s * 0.12, 0, 0], 0.8);
    k.box(HAZARD, [60, 1.2, 0.8], [0, 12.4, s * 24.2]);
    k.both((e) => k.limb(STEEL, [e * 27, 13, s * 12], [e * 30, 5, s * 17], 1.3));
  });
  k.box(HULL, [56, 11, 27], [-2, 17, 0], [0, 0, 0], 2.4);
  k.box(PLATE, [44, 5, 30], [-4, 22.5, 0], [0, 0, 0], 1.6);
  // Open hopper; the spice in it is a separate, growing mesh.
  k.both((s) => k.box(HULL, [28, 11, 1.8], [9, 29, s * 11], [s * 0.1, 0, 0], 0.6));
  k.box(HULL, [1.8, 11, 22], [22.6, 29, 0], [0, 0, -0.14], 0.6);
  k.both((s) => { for (let i = 0; i < 5; i++) k.box(DARK, [1.2, 11.5, 0.9], [-2 + i * 5.6, 29, s * 12.2], [s * 0.1, 0, 0], 0.3); });
  // Bridge with lit windows.
  k.box(PLATE, [17, 9, 21], [-17, 29, 0], [0, 0, 0], 1.6); k.box(HULL, [13, 5, 16], [-18, 36, 0], [0, 0, 0], 1.4);
  k.box(DARK, [0.8, 2.8, 14], [-11.4, 36.4, 0], [0, 0, 0], 0.3);
  for (let i = 0; i < 4; i++) k.box(WINDOW, [0.5, 1.7, 2.6], [-11, 36.4, -4.8 + i * 3.2], [0, 0, 0], 0.2);
  k.both((s) => { for (let i = 0; i < 3; i++) k.box(WINDOW, [2.2, 1.4, 0.4], [-22 + i * 4.4, 30.5, s * 10.6], [0, 0, 0], 0.15); });
  rail(k, -25, -10, 38.4, 7.4, 4); rail(k, -25, -10, 38.4, -7.4, 4);
  // Exhausts, sieve pipes and masts.
  k.both((s) => {
    k.tube(RUST, 1.7, 2.1, 17, [-26, 40, s * 6.5]); k.ring(DARK, 1.9, 0.5, [-26, 48.4, s * 6.5]); k.ring(BRASS, 2.05, 0.25, [-26, 41, s * 6.5]);
    k.hose(RUST, 1.1, [[-24, 26, s * 13], [-10, 27.5, s * 15.4], [4, 26, s * 15.4], [16, 25.5, s * 14.4], [25, 19, s * 12]]);
    k.box(DARK, [5, 3.4, 3], [28.5, 21, s * 9]); k.ball({ c: 0xffe2a0, glow: 1.8 }, [0.7, 1.2, 1.2], [31, 21, s * 9]);
  });
  k.tube(STEEL, 0.25, 0.35, 14, [-20, 45, 3], [0, 0, 0], 6); k.ball(RED, 0.8, [-20, 52, 3]);
  // Arms that carry the intake drum.
  k.both((s) => k.box(HULL, [18, 4, 2.4], [27, 10, s * 19.4], [0, 0, 0.32], 0.8));
  k.box(HAZARD, [3, 6, 34], [27.5, 15.4, 0], [0, 0, 0.5], 0.8);
}
function harvesterDrum(k: Kit) {
  k.tube(DARK, 4.4, 4.4, 37, [0, 0, 0], [X, 0, 0]);
  for (let ring = 0; ring < 9; ring++) for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + ring * 0.42, z = -16 + ring * 4;
    k.box(RUST, [2.2, 5, 1.6], [Math.cos(a) * 5.6, Math.sin(a) * 5.6, z], [0, 0, a - X], 0.4);
    k.tube(STEEL, 0.05, 0.75, 2.6, [Math.cos(a) * 8.6, Math.sin(a) * 8.6, z], [0, 0, a - X], 6);
  }
  k.both((s) => k.tube(BRASS, 2.6, 2.6, 1.6, [0, 0, s * 19.4], [X, 0, 0]));
}

function outpostHull(k: Kit) {
  // A walking fort: four track units below a stepped hexagonal keep.
  k.both((s) => { for (const x of [-20, 20]) track(k, x, s * 23, 25, 9, 11); });
  k.box(DARK, [58, 5, 34], [0, 7, 0], [0, 0, 0], 1.5);
  k.tube(HULL, 27, 31, 14, [0, 16, 0], [0, 0, 0], 6); k.tube(PLATE, 27.6, 27.6, 1.6, [0, 23.4, 0], [0, 0, 0], 6);
  k.tube(HULL, 18, 21, 11, [0, 29, 0], [0, 0, 0], 6); k.tube(PLATE, 18.8, 18.8, 1.4, [0, 35, 0], [0, 0, 0], 6);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2, n = a + Math.PI / 6, c = Math.cos, d = Math.sin;
    k.box(DARK, [4, 17, 4], [c(a) * 27.5, 15, d(a) * 27.5], [0, -a, 0.13], 1);
    k.ball(i % 2 ? LIGHT : RED, 0.8, [c(a) * 27.3, 24.8, d(a) * 27.3]);
    for (const t of [-1, 0, 1]) k.box(WINDOW, [0.5, 1.8, 3], [c(n) * 17.5 - d(n) * t * 4.6, 29.5, d(n) * 17.5 + c(n) * t * 4.6], [0, -n, 0.24], 0.2);
    k.box(PLATE, [1.6, 7, 11], [c(n) * 25.8, 15.5, d(n) * 25.8], [0, -n, 0.28], 0.6);
  }
  // House banner side, dish and mast.
  k.tube(DARK, 0.8, 1.6, 30, [-12, 49, 9], [0, 0, 0], 8);
  for (const y of [44, 52, 59]) k.box(STEEL, [0.5, 0.5, 6], [-12, y, 9]);
  k.lathe(PLATE, [[0.2, 0], [3, 0.6], [5.4, 2.4]], [-9, 40, -9], [0.4, 0, -0.9]); k.tube(STEEL, 0.2, 0.2, 4, [-7.6, 41.4, -9.6], [0.4, 0, -0.9], 6);
  k.plate({ c: 0x6a1a16, r: 1, sway: 1.4 }, [[0, 0], [-9, 0], [-9, -15], [-4.5, -12], [0, -15]], 0.25, [-12.6, 62, 9]);
}
function gunHead(k: Kit, big: boolean) {
  const n = big ? 1 : 0.5;
  k.lathe(HULL, [[9 * n, 0], [8.6 * n, 3 * n], [5.5 * n, 6.5 * n], [0.1, 7 * n]], [0, big ? -3 : 0, 0], [0, 0, 0], [1.1, 1, 1], 8);
  k.box(DARK, [5 * n, 4.5 * n, 11 * n], [6 * n, 0.8 * n + (big ? -0.8 : 1), 0], [0, 0, 0], 0.8 * n);
  k.both((s) => {
    const y = big ? 0.4 : 1.6, z = s * 3.5 * n;
    k.tube(STEEL, 0.9 * n, 1.1 * n, 20 * n, [17 * n, y, z], [0, 0, X]); k.tube(DARK, 1.5 * n, 1.5 * n, 5 * n, [10 * n, y, z], [0, 0, X]); k.tube(DARK, 1.35 * n, 1.35 * n, 3 * n, [26.5 * n, y, z], [0, 0, X]);
  });
  k.box(PLATE, [6 * n, 3 * n, 6 * n], [-6.5 * n, big ? 0 : 1.6, 0], [0, 0, 0], 0.7 * n);
  k.ball(RED, 0.9 * n, [7.8 * n, big ? 2.6 : 3.2, 0]);
}

function craft(k: Kit) {
  // Dragonfly: glazed head, humped engine bay, thin tail.
  k.ball(HULL, [13, 5.6, 5.2], [1, 0, 0]); k.ball(PLATE, [9, 4.2, 4.6], [-3, 3, 0]);
  k.ball(GLASS, [6.6, 4.5, 4.4], [11.5, 1.2, 0]);
  for (const a of [-0.75, 0, 0.75]) k.ring(DARK, 4.62, 0.28, [11.5, 1.2, 0], [X + a, 0, 0], [1.46, 1, 1], Math.PI, X);
  k.ring(DARK, 4.6, 0.36, [9.4, 1.2, 0], [0, 0, X], [1, 1, 0.98]);
  k.limb(HULL, [-9, 1, 0], [-34, 3.4, 0], 2.7, 0.8, 14);
  for (let i = 0; i < 5; i++) k.ring(DARK, 2.35 - i * 0.36, 0.3, [-13 - i * 4.4, 1.5 + i * 0.42, 0], [0, 0, X]);
  k.both((s) => k.plate(RUST, [[0, 0], [-7, 1], [-9, 7], [-5.4, 7.4]], 0.4, [-27, 3, 0], [s * 0.75, 0, 0]));
  k.plate(PLATE, [[0, 0], [-6, 0], [-9, -6], [-6, -6]], 0.45, [-28, 3, 0]);
  k.both((s) => {
    k.tube(DARK, 2, 1.6, 7, [-6, 5, s * 3.4], [0, 0, X]); k.ring(HULL, 1.5, 0.4, [-9.4, 5, s * 3.4], [0, 0, X]); k.ball(LIGHT, [0.3, 0.7, 0.7], [-9.4, 5, s * 3.4]);
    // Chin guns, rocket pods and folded landing legs.
    k.tube(DARK, 0.45, 0.45, 9, [13, -4, s * 1.6], [0, 0, X], 8);
    k.tube(HULL, 1.7, 1.7, 7, [2, -4.6, s * 6], [0, 0, X], 12); for (const [y, z] of [[0.6, 0], [-0.5, 0.6], [-0.5, -0.6]]) k.ball(RED, [0.2, 0.42, 0.42], [5.6, -4.6 + y, s * 6 + z]);
    k.box(HULL, [3, 0.7, 5], [2, -3.4, s * 4.4], [s * 0.4, 0, 0], 0.2);
    for (const x of [7, -7]) { k.limb(STEEL, [x, -3, s * 3], [x - 2, -6.5, s * 7], 0.45, 0.35); k.limb(STEEL, [x - 2, -6.5, s * 7], [x + 1, -8.4, s * 8], 0.35, 0.3); }
  });
  k.ball(RED, 0.5, [-35, 3.4, 0]);
}
/** Membrane wing along +z with veins, hinged at its root. */
function wing(k: Kit) {
  const film: Look = { c: 0xb79a6c, r: 0.3, m: 0.25 };
  k.plate(film, [[0, 0], [3.4, 6], [3.8, 24], [2, 34], [-0.6, 36], [-3.6, 26], [-3.6, 8]], 0.16, [0, 0, 0], [X, 0, 0]);
  k.limb(DARK, [0.6, 0, 0], [2.6, 0.1, 20], 0.62, 0.4); k.limb(DARK, [2.6, 0.1, 20], [-0.4, 0.1, 36], 0.4, 0.14);
  for (const [x, z] of [[-3.4, 9], [-3.6, 17], [-3.4, 25]]) k.limb(DARK, [1.6, 0.1, z - 3], [x, 0.1, z], 0.2, 0.1, 6);
  k.ball(STEEL, [1.6, 1.4, 2], [0, 0, 0]);
}

function carryall(k: Kit) {
  k.ball({ ...HULL, panel: 9 }, [47, 10, 17], [0, 3, 0]); k.ball(DARK, [34, 5, 13], [2, -4, 0]);
  k.ball(GLASS, [9, 4, 7], [38, 5, 0]); k.box(PLATE, [26, 3, 24], [-2, 11, 0], [0, 0, 0], 1.2);
  k.both((s) => {
    k.plate({ ...HULL, panel: 9 }, [[14, 0], [6, 46], [-14, 46], [-20, 0]], 3, [-4, 4, s * 12], [s * X, 0, 0]);
    k.lathe(DARK, [[9, -5], [10.5, 0], [9, 6], [7.4, 6.6]], [-8, 3, s * 58]); k.tube(BLUE, 7.6, 7.6, 0.6, [-8, -2.4, s * 58]);
    k.plate(RUST, [[0, 0], [-10, 14], [-17, 14], [-14, 0]], 1.2, [-28, 6, s * 9], [s * 0.3, 0, 0]);
    // Grapple cables down to the load.
    for (const x of [-16, 18]) { k.tube(STEEL, 0.35, 0.35, 34, [x, -22, s * 9], [s * 0.06, 0, 0], 6); k.box(HAZARD, [4, 3, 3], [x, -7, s * 8]); }
  });
}

const UP = new THREE.Vector3(0, 1, 0), up = new THREE.Vector3(), lurch = new THREE.Euler(), shiver = new THREE.Quaternion();
export class Machine {
  readonly root = new THREE.Group();
  private head: THREE.Group | null = null;
  private wings: THREE.Group[] = [];
  private spin: THREE.Object3D | null = null;
  private load: THREE.Mesh | null = null;
  private lamp: THREE.Object3D | null = null;
  private carryall: THREE.Group | null = null;
  private rings: THREE.Mesh[] = [];
  private shade: THREE.Mesh;
  private size: number;
  private was = { x: 0, y: 0, vx: 0, vy: 0 };
  private slope = new THREE.Quaternion();

  constructor(readonly kind: UnitKind) {
    const g = this.root;
    this.size = { harvester: 46, outpost: 50, turret: 13, generator: 38, ornithopter: 24 }[kind];
    this.shade = contact(g, this.size);
    if (kind === "harvester") {
      mesh(g, "harvester", harvesterHull);
      this.load = mesh(g, "spice", (k) => {
        k.box(SPICE, [26, 1, 20], [0, 0, 0], [0, 0, 0], 0.3);
        for (let i = 0; i < 14; i++) k.ball(SPICE, [5 + (i % 3) * 1.5, 0.35, 4 + (i % 4)], [-9 + ((i * 7) % 19), 0.45, -7 + ((i * 5) % 15)]);
      });
      this.load.position.x = 9;
      this.spin = pivot(g, 35, 7, 0);
      mesh(this.spin, "drum", harvesterDrum);
    } else if (kind === "outpost") {
      mesh(g, "outpost", outpostHull);
      this.lamp = mesh(g, "beacon", (k) => k.ball({ c: 0xff1204, glow: 1.2 }, 2.2, [-12, 66, 9]));
      this.head = pivot(g, 0, 41, 0);
      mesh(this.head, "heavy-gun", (k) => gunHead(k, true));
    } else if (kind === "turret") {
      mesh(g, "turret", (k) => {
        for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; k.limb(STEEL, [0, 7, 0], [Math.cos(a) * 9, 0.6, Math.sin(a) * 9], 1, 0.7); k.box(DARK, [4, 1, 3], [Math.cos(a) * 9, 0.5, Math.sin(a) * 9], [0, -a, 0]); }
        k.tube(HULL, 3, 4.2, 7, [0, 7, 0], [0, 0, 0], 8); k.ring(HAZARD, 3.5, 0.5, [0, 9.4, 0]); k.tube(DARK, 2.4, 2.6, 4, [0, 11.5, 0]);
      });
      this.head = pivot(g, 0, 11.4, 0);
      mesh(this.head, "light-gun", (k) => gunHead(k, false));
    } else if (kind === "generator") {
      mesh(g, "generator", (k) => {
        k.lathe({ ...HULL, panel: 8 }, [[29, -14], [28, 3], [22, 5.5], [13, 6.5], [9, 12], [6, 13]], [0, 0, 0], [0, 0, 0], [1, 1, 1], 24);
        k.tube(DARK, 3.6, 4.6, 34, [0, 24, 0]); k.lathe(PLATE, [[4, 0], [8, 2], [7, 6], [2, 10], [0.4, 15]], [0, 40, 0]);
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          k.hose(RUST, 1.5, [[Math.cos(a) * 21, 3, Math.sin(a) * 21], [Math.cos(a) * 18, 13, Math.sin(a) * 18], [Math.cos(a) * 9, 15, Math.sin(a) * 9], [Math.cos(a) * 4, 12, Math.sin(a) * 4]]);
          k.ring(BLUE, 4.6, 0.35, [0, 14 + i * 4.4, 0]); k.box(LIGHT, [0.6, 1.4, 3], [Math.cos(a + 0.5) * 27.8, 1, Math.sin(a + 0.5) * 27.8], [0, -a - 0.5, 0]);
        }
      });
      this.spin = pivot(g, 0, 28, 0);
      for (let i = 0; i < 3; i++) {
        const r = mesh(this.spin, `halo${i}`, (k) => { k.ring(STEEL, 13 + i * 4, 1, [0, 0, 0]); k.ring(BLUE, 13 + i * 4 - 0.9, 0.45, [0, 0, 0]); for (let j = 0; j < 4; j++) k.box(DARK, [3, 2.6, 4], [Math.cos(j * X) * (13 + i * 4), 0, Math.sin(j * X) * (13 + i * 4)], [0, -j * X, 0]); });
        r.rotation.x = (i - 1) * 0.5;
        this.rings.push(r);
      }
    } else {
      mesh(g, "ornithopter", craft);
      for (const s of [-1, 1]) for (const x of [4, -5]) {
        const w = pivot(g, x, 6, s * 3.6);
        const m = mesh(w, "wing", wing);
        if (s < 0) m.rotation.y = Math.PI;
        // Fore wings sweep forward, hind wings back.
        w.rotation.y = s * (x > 0 ? -0.22 : 0.3);
        this.wings.push(w);
      }
    }
  }

  update(u: UnitView, dt: number, time: number) {
    this.root.position.set(u.x, u.z, u.y);
    settle(this.shade, u.x, u.y, u.z, this.size);
    if (u.kind === "harvester" || u.kind === "turret") this.seat(u, dt, time);
    if (this.head) this.head.rotation.y = -u.angle;
    if (this.lamp) this.lamp.visible = !u.alarm || Math.sin(time * 14) > 0;
    if (u.kind === "outpost" && u.state === "moving") this.root.position.y += Math.sin(time * 7) * 0.35;
    if (u.kind === "ornithopter") {
      const turn = Math.atan2(Math.sin(-u.angle - this.root.rotation.y), Math.cos(-u.angle - this.root.rotation.y));
      this.root.rotation.order = "YXZ";
      this.root.rotation.y += turn * Math.min(1, dt * 14);
      // It banks into its turns.
      this.root.rotation.x += (Math.max(-0.5, Math.min(0.5, -turn * 2.2)) - this.root.rotation.x) * Math.min(1, dt * 5);
      // The nose goes down to speed up and comes up to brake; hovering it rocks a little on its own wind.
      const v = this.was, step = Math.max(dt, 0.001), vx = (u.x - v.x) / step, vy = (u.y - v.y) / step;
      if (Math.hypot(vx, vy) < 400) { v.vx += (vx - v.vx) * Math.min(1, dt * 6); v.vy += (vy - v.vy) * Math.min(1, dt * 6); }
      v.x = u.x; v.y = u.y;
      const ahead = v.vx * Math.cos(u.angle) + v.vy * Math.sin(u.angle), aside = v.vy * Math.cos(u.angle) - v.vx * Math.sin(u.angle);
      this.root.rotation.z += (-ahead * 0.0016 + Math.sin(time * 1.7) * 0.02 - this.root.rotation.z) * Math.min(1, dt * 4);
      this.root.rotation.x += (aside * 0.0019 + Math.sin(time * 1.3 + 1) * 0.02) * Math.min(1, dt * 5);
      this.root.position.y += Math.sin(time * 2.1) * 0.5;
      this.wings.forEach((w, i) => { w.rotation.x = Math.sin(time * 38 + (i % 2) * 1.6) * 0.42 * (i < 2 ? -1 : 1); });
    }
    if (u.kind === "generator" && this.spin) {
      this.spin.rotation.y += dt * 1.4; this.spin.position.y = 28 + Math.sin(time * 2) * 3;
      this.rings.forEach((r, i) => { r.rotation.x = (i - 1) * 0.5 + Math.sin(time * 0.8 + i * 2) * 0.35; });
    }
    if (u.kind === "harvester") {
      if (this.spin && u.state === "harvest") this.spin.rotation.z -= dt * 5;
      if (this.load) { const h = 1 + (u.load / 1250) * 9; this.load.scale.y = h; this.load.position.y = 24.4 + h / 2; }
      if (u.state === "drop") this.root.position.y += u.timer * 40;
      const hang = u.state === "drop" ? 60 : u.state === "evac" ? 60 + Math.max(0, u.timer - 3) * 14 : -1;
      if (hang > 0) this.showCarryall(hang, time);
      else if (this.carryall) this.carryall.visible = false;
    }
  }

  /** Heavy machines stand on the slope they were put on, and shake while they work. */
  private seat(u: UnitView, dt: number, time: number) {
    const r = u.kind === "harvester" ? 24 : 7;
    const e = ground(u.x + r, u.y), w = ground(u.x - r, u.y), s = ground(u.x, u.y + r), n = ground(u.x, u.y - r);
    const flat = u.state === "drop" || u.state === "evac" && u.timer < 3;
    up.set((w - e) / (2 * r), 1, (n - s) / (2 * r)).normalize();
    this.slope.setFromUnitVectors(UP, flat ? UP : up);
    if (u.state === "harvest") {
      shiver.setFromEuler(lurch.set(Math.sin(time * 31) * 0.0022 + Math.sin(time * 0.9) * 0.006, 0, Math.sin(time * 27 + 1) * 0.0022 + Math.sin(time * 0.7 + 2) * 0.006));
      this.slope.multiply(shiver);
    }
    this.root.quaternion.slerp(this.slope, Math.min(1, dt * 6));
    if (!flat) this.root.position.y = Math.max(u.z, (e + w + s + n) / 4) - 0.4;
  }

  /** The carryall that brings the harvester and slowly descends to fetch it. */
  private showCarryall(height: number, time: number) {
    if (!this.carryall) { this.carryall = pivot(this.root, 0, 0, 0); mesh(this.carryall, "carryall", carryall); }
    this.carryall.visible = true;
    this.carryall.position.y = height + Math.sin(time * 1.5) * 2;
  }
}

export function buildDevice(kind: DeviceKind): THREE.Group {
  const g = new THREE.Group();
  if (kind === "thumper") {
    mesh(g, "thumper", (k) => {
      k.tube(DARK, 1, 1.3, 22, [0, 8, 0]); k.ring(BRASS, 1.5, 0.35, [0, 19, 0]); k.ring(BRASS, 1.6, 0.35, [0, 8, 0]);
      for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; k.limb(STEEL, [0, 7, 0], [Math.cos(a) * 5.5, 0, Math.sin(a) * 5.5], 0.4, 0.3, 8); }
    });
    mesh(g, "hammer", (k) => { k.lathe(BRASS, [[1.4, -3], [3.2, -2.4], [3.4, 1.6], [2.2, 3], [1.4, 3]], [0, 0, 0]); k.ring(LIGHT, 3.38, 0.18, [0, 0, 0]); }).name = "hammer";
  } else if (kind === "tripwire") {
    mesh(g, "tripwire", (k) => { k.lathe({ c: 0x4a3a26, r: 0.9 }, [[2.2, 0], [2, 0.9], [1, 1.4], [0.05, 1.5]], [0, 0, 0]); for (let i = 0; i < 4; i++) k.limb(DARK, [Math.cos(i * X) * 1.2, 1, Math.sin(i * X) * 1.2], [Math.cos(i * X) * 2.2, 2, Math.sin(i * X) * 2.2], 0.12, 0.05, 6); });
  } else if (kind === "charge" || kind === "satchel") {
    mesh(g, "charge", (k) => {
      k.box({ c: 0x4f4634, r: 0.9 }, [5, 2.8, 4], [0, 1.5, 0], [0, 0, 0], 0.7);
      for (const x of [-1.4, 1.4]) k.box(DARK, [0.6, 3, 4.2], [x, 1.5, 0], [0, 0, 0], 0.2);
      k.box(DARK, [1.8, 0.7, 1.6], [0, 3, 0], [0, 0, 0], 0.2); k.hose(RUBBER, 0.14, [[0.8, 3.1, 0.6], [2, 3.6, 1.2], [2.4, 2, 2]]);
    });
    mesh(g, "blink", (k) => k.ball({ c: 0xff1204, glow: 1.2 }, 0.55, [0, 3.6, 0])).name = "blink";
  }
  return g;
}

