import * as THREE from "three";
import { WORM } from "../../shared/config.ts";
import { ground } from "../../shared/map.ts";
import type { WormView } from "../../shared/protocol.ts";
import { mesh, pivot, type Kit, type Look } from "./kit.ts";
import { U } from "./terrain.ts";

const SIDES = 28;
/** Rings per armour segment; their radii and shades form one overlapping plate. */
const PLATE = [0.915, 1.0, 1.02, 0.985];
const RINGS = PLATE.length * 60 + 1;
const HIDDEN = -75;

/** Height of the head above the surface over the course of a breach: a long leap and a dive. */
function leap(w: WormView): number {
  switch (w.state) {
    case "telegraph": return HIDDEN + (1 - w.t / 0.5) * 45;
    case "breach": case "recover": {
      const k = w.state === "breach" ? (1.1 - w.t) / 2 : (2 - w.t) / 2;
      return -30 + Math.sin(Math.PI * Math.min(1, k * 1.08)) * (95 + w.momentum * 75);
    }
    case "ridden": return 5;
    default: return HIDDEN;
  }
}

/** The head is modelled ten units wide and scaled to the radius of the worm. */
const SCALE = 10, LIP = 9.4;
const HIDE: Look = { c: 0x6a4e39, r: 0.87 }, GUM: Look = { c: 0x5a1c14, r: 0.35 }, DEEP: Look = { c: 0x240806, r: 0.5 }, TOOTH: Look = { c: 0xcdbf9c, r: 0.3 };

/** Funnel lined with rings of crystal teeth. */
function throat(k: Kit) {
  k.lathe(GUM, [[1.6, -9], [3.2, -7], [5.4, -4.4], [7.4, -2], [8.7, -0.2], [9.3, 1.1], [9.9, 1.3], [10.2, 0.4], [9.8, -1.4]], [0, 0, 0], [0, 0, -Math.PI / 2], [1, 1, 1], 28);
  k.tube({ c: 0x080202, r: 1 }, 1.8, 1.8, 0.2, [-8.8, 0, 0], [0, 0, Math.PI / 2]);
  for (let ring = 0; ring < 5; ring++) {
    const x = 0.2 - ring * 1.55, r = 8.7 - ring * 1.45, n = 30 - ring * 4;
    k.ring(DEEP, r + 0.2, 0.35, [x, 0, 0], [0, 0, Math.PI / 2]);
    for (let i = 0; i < n; i++) {
      const a = ((i + (ring % 2) / 2) / n) * Math.PI * 2, c = Math.cos(a), d = Math.sin(a), long = 2.7 - ring * 0.25;
      k.limb(TOOTH, [x, c * r, d * r], [x + long * 0.55, c * (r - long), d * (r - long)], 0.3, 0.03, 5);
    }
  }
}

/** One of three jaw petals: hinged at the origin, closed it curves forward to the common tip. */
function petal(k: Kit) {
  const LONG = 14, WIDE = 12;
  // Surface point: u runs from hinge to tip, v across, `inset` towards the inside.
  const at = (u: number, v: number, inset: number): [number, number, number] => {
    const b = u * Math.PI * 0.5, r = Math.max(0.05, Math.cos(b) * (LIP - inset)), a = v * (Math.PI / 3) * (1 - 0.04 * u);
    // Ridge along the middle and plates across.
    const ridge = inset ? 0 : 0.5 * Math.exp(-v * v * 12) * Math.sin(Math.PI * Math.min(1, u + 0.15)) + 0.22 * Math.abs(Math.sin(u * Math.PI * 5));
    return [Math.sin(b) * (13.5 - inset * 1.4), Math.cos(a) * (r + ridge) - LIP, Math.sin(a) * (r + ridge)];
  };
  for (const inset of [0, 0.9]) {
    const pos: number[] = [], idx: number[] = [];
    for (let i = 0; i <= LONG; i++) for (let j = 0; j <= WIDE; j++) pos.push(...at(i / LONG, (j / WIDE) * 2 - 1, inset));
    for (let i = 0; i < LONG; i++) for (let j = 0; j < WIDE; j++) { const a = i * (WIDE + 1) + j, b = a + WIDE + 1; if (inset) idx.push(a, b, a + 1, a + 1, b, b + 1); else idx.push(a, a + 1, b, a + 1, b + 1, b); }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx); g.computeVertexNormals();
    k.add(g, inset ? GUM : HIDE);
  }
  // Teeth along both edges and in rows on the inside, all pointing down the throat.
  for (let i = 0; i < 11; i++) {
    const u = 0.04 + i * 0.083, long = 2.3 * (1 - u * 0.6);
    for (const v of [-0.97, -0.6, -0.2, 0.2, 0.6, 0.97]) {
      if (Math.abs(v) < 0.9 && (i % 2 || u > 0.75)) continue;
      const p = at(u, v, 0.8), y = p[1] + LIP, n = Math.hypot(y, p[2]) || 1;
      k.limb(TOOTH, p, [p[0] - long * 0.35, p[1] - (y / n) * long, p[2] - (p[2] / n) * long], 0.3, 0.03, 5);
    }
    k.both((s) => k.ball(HIDE, 0.55, at(u, s * 0.98, 0.4)));
  }
}

/** Weathered hide: plates split across the body, cracks along it, sand running off the back. */
function hide(): THREE.Material {
  const mat = new THREE.MeshStandardMaterial({ color: 0x7c5a42, roughness: 0.92, side: THREE.DoubleSide });
  mat.customProgramCacheKey = () => "hide";
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 skin; varying vec3 vK; varying float vUp;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvK = skin; vUp = normal.y;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vK; varying float vUp;
        float h3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
        float n3(vec3 p) {
          vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + 1.0), f.x), f.y), f.z);
        }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        float phase = fract(vK.x), id = floor(vK.x);
        vec3 q = vec3(vK.x * 1.5, vK.yz * 5.0);
        float big = n3(q + 40.0), fine = n3(q * vec3(5.0, 4.0, 4.0) + 80.0), run = n3(vec3(vK.x * 0.7, vK.yz * 13.0) + 60.0);
        // Dark fold where one plate slides under the next, pale worn edge behind it.
        float fold = smoothstep(0.0, 0.16, phase) * smoothstep(1.0, 0.9, phase);
        float edge = smoothstep(0.2, 0.4, phase) * smoothstep(0.75, 0.5, phase);
        float angle = atan(vK.z, vK.y) * 2.2282 + h3(vec3(id, 3.0, 5.0)) * 0.8;
        float split = smoothstep(0.0, 0.07, abs(fract(angle) - 0.5 + (fine - 0.5) * 0.12));
        diffuseColor.rgb *= (0.62 + 0.5 * big) * (0.78 + 0.4 * fine) * (0.84 + 0.28 * run) * mix(0.28, 1.0, fold) * mix(0.55, 1.0, split) * (1.0 + 0.28 * edge);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.42, 0.23), smoothstep(0.45, 1.0, vUp) * smoothstep(0.4, 0.7, big * 0.6 + fine * 0.4) * 0.5);`);
  };
  return mat;
}

export class WormMesh {
  readonly root = new THREE.Group();
  private geo = new THREE.BufferGeometry();
  private pos = new Float32Array(RINGS * SIDES * 3);
  private head = new THREE.Group();
  private lift = HIDDEN;
  private trace: { t: number; lift: number }[] = [];
  private path = Array.from({ length: RINGS }, () => new THREE.Vector3());
  private jaws = new THREE.Group();
  private lips: THREE.Group[] = [];
  private skin: THREE.Material;
  private xray: THREE.MeshBasicMaterial;
  private body: THREE.Mesh;
  /** Where the camera looks when the player is the worm. */
  readonly focus = new THREE.Vector3();

  constructor() {
    const skin = new Float32Array(RINGS * SIDES * 3), idx: number[] = [];
    for (let i = 0; i < RINGS; i++) {
      for (let s = 0; s < SIDES; s++) {
        const a = (s / SIDES) * Math.PI * 2;
        skin.set([i / PLATE.length, Math.cos(a), Math.sin(a)], (i * SIDES + s) * 3);
        if (i === RINGS - 1) continue;
        const c = i * SIDES + s, d = i * SIDES + ((s + 1) % SIDES);
        idx.push(c, d, c + SIDES, d, d + SIDES, c + SIDES);
      }
    }
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(this.pos.length), 3));
    this.geo.setAttribute("skin", new THREE.BufferAttribute(skin, 3));
    this.geo.setIndex(idx);
    this.skin = hide();
    this.xray = new THREE.MeshBasicMaterial({ color: 0xd9a441, transparent: true, opacity: 0.55, depthTest: false });
    this.body = new THREE.Mesh(this.geo, this.skin);
    this.body.frustumCulled = false;
    this.body.castShadow = this.body.receiveShadow = true;
    this.root.add(this.body, this.head);

    this.head.add(this.jaws);
    const gullet = mesh(this.jaws, "gullet", throat);
    gullet.castShadow = false;
    for (let i = 0; i < 3; i++) {
      const third = pivot(this.jaws, 0, 0, 0);
      third.rotation.x = (i / 3) * Math.PI * 2;
      const lip = pivot(third, 0, LIP, 0);
      mesh(lip, "petal", petal);
      this.lips.push(lip);
    }
    this.jaws.scale.setScalar(1 / SCALE);
  }

  update(w: WormView | null, dt: number, time: number, own: boolean) {
    this.root.visible = !!w;
    if (!w) { this.lift = HIDDEN; this.trace = []; U.uWorm.value.z = 0; return; }
    const target = leap(w);
    const leaping = w.state === "breach" || w.state === "recover";
    this.lift += (target - this.lift) * Math.min(1, dt * (leaping ? 16 : 6));
    this.trace.unshift({ t: time, lift: this.lift });
    while (this.trace.length > 2 && time - this.trace[this.trace.length - 1].t > 5) this.trace.pop();

    const underground = !leaping && w.state !== "ridden";
    // Bow wave above the travelling worm.
    U.uWorm.value.set(w.x, w.y, underground && w.state !== "driven" ? (w.state === "telegraph" ? 20 : w.surging ? 30 : 9) : 0, 0);

    this.body.visible = w.body.length > 0;
    this.head.visible = this.body.visible;
    this.focus.set(w.x, ground(w.x, w.y) + Math.max(0, this.lift), w.y);
    if (!this.body.visible) return;

    const radius = WORM.radius[w.stage - 1];
    const speed = 150;
    const points: { x: number; y: number }[] = [{ x: w.x, y: w.y }];
    for (let i = 0; i < w.body.length; i += 2) points.push({ x: w.body[i], y: w.body[i + 1] });
    let travelled = 0;
    for (let i = 0; i < RINGS; i++) {
      const f = (i / (RINGS - 1)) * (points.length - 1), a = Math.min(points.length - 2, Math.floor(f)), k = f - a;
      const x = points[a].x + (points[a + 1].x - points[a].x) * k, y = points[a].y + (points[a + 1].y - points[a].y) * k;
      if (i > 0) travelled += Math.hypot(x - this.path[i - 1].x, y - this.path[i - 1].z);
      // Each part follows the arc the head has flown a moment ago.
      const z = own && underground ? -14 : this.liftAt(time - travelled / speed);
      this.path[i].set(x, ground(x, y) + z, y);
    }
    this.skinTube(radius);
    const dir = this.path[0].clone().sub(this.path[2]);
    if (dir.lengthSq() < 0.01) dir.set(Math.cos(w.angle), 0, Math.sin(w.angle));
    dir.normalize();
    this.head.position.copy(this.path[0]);
    this.head.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir);
    this.head.scale.setScalar(radius);
    // The petals gape in a leap and breathe otherwise.
    const open = w.state === "breach" ? 0.95 : w.state === "telegraph" ? 0.7 : 0.1 + 0.05 * Math.sin(time * 1.7);
    this.lips.forEach((l, i) => { l.rotation.z += (open + 0.05 * Math.sin(time * 9 + i * 2) * open - l.rotation.z) * Math.min(1, dt * 9); });
    const sonar = own && U.uSonar.value > 0.5;
    this.body.material = sonar ? this.xray : this.skin;
    this.head.visible = !sonar;
  }

  private liftAt(t: number): number {
    for (let i = 0; i < this.trace.length - 1; i++) {
      const a = this.trace[i], b = this.trace[i + 1];
      if (t >= b.t) return b.lift + (a.lift - b.lift) * Math.max(0, Math.min(1, (t - b.t) / Math.max(1e-4, a.t - b.t)));
    }
    return this.trace[this.trace.length - 1].lift;
  }

  private skinTube(radius: number) {
    const dir = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3(), world = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < RINGS; i++) {
      const p = this.path[i];
      dir.copy(this.path[Math.max(0, i - 1)]).sub(this.path[Math.min(RINGS - 1, i + 1)]);
      if (dir.lengthSq() < 1e-4) dir.set(1, 0, 0);
      dir.normalize();
      side.crossVectors(dir, world);
      if (side.lengthSq() < 1e-3) side.set(0, 0, 1);
      side.normalize();
      up.crossVectors(side, dir);
      const f = i / (RINGS - 1);
      const r = radius * (1 - 0.8 * f ** 2.2) * PLATE[i % PLATE.length];
      for (let s = 0; s < SIDES; s++) {
        const a = (s / SIDES) * Math.PI * 2, c = Math.cos(a) * r, d = Math.sin(a) * r;
        this.pos.set([p.x + side.x * c + up.x * d, p.y + side.y * c + up.y * d, p.z + side.z * c + up.z * d], (i * SIDES + s) * 3);
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.computeVertexNormals();
  }
}
