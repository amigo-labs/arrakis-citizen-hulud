import * as THREE from "three";
import { WORM } from "../../shared/config.ts";
import { ground } from "../../shared/map.ts";
import type { WormView } from "../../shared/protocol.ts";
import { mesh, pivot, type Kit, type Look, type V3 } from "./kit.ts";
import { Clay, noise, ramp } from "./sculpt.ts";
import { U } from "./terrain.ts";

const SIDES = 44, SEGMENTS = 68;
/** Outline of one armour ring from its front edge backwards: it rises out of the fold and overhangs the next one. */
const PLATE = [0.9, 0.965, 0.995, 1.012, 1.03, 1.035];
const RINGS = PLATE.length * SEGMENTS + 1;
/** Horn plates around the body; every ring has its own number and offset. */
const plates = (segment: number) => ({ count: 9 + Math.floor(noise(segment * 3.1, 1.5, 0.5) * 6), turn: noise(segment * 5.7, 8.5, 2.5) * 3 });
const COS = Array.from({ length: SIDES }, (_, s) => Math.cos((s / SIDES) * Math.PI * 2)), SIN = COS.map((_, s) => Math.sin((s / SIDES) * Math.PI * 2));
const HIDDEN = -75, NECK = 9, MID = new THREE.Vector3();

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
const SCALE = 10, LIP = 8.2, MOUTH = 5.2, COMBS = 14, GAPE = 0.85;
const HIDE: Look = { c: 0x6e6153, r: 0.86 }, GUM: Look = { c: 0x4b1d17, r: 0.42 }, TOOTH: Look = { c: 0xffffff, r: 0.28 };
const ROOT = new THREE.Color(0x2a1a12), HORN = new THREE.Color(0x8a765a), TIP = new THREE.Color(0xd8ccb0);

/** Curved bristle from its root to its point, bent towards `bend`; dark where it leaves the gum. */
function tooth(k: Kit, from: V3, to: V3, thick: number, bend: V3) {
  const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to), d = b.clone().sub(a), side = new THREE.Vector3(...bend);
  const u = new THREE.Vector3().crossVectors(d, side).normalize(), v = new THREE.Vector3().crossVectors(u, d).normalize();
  const n = 4, rows = [0, 0.2, 0.45, 0.72, 1], pos: number[] = [], col: number[] = [], idx: number[] = [], p = new THREE.Vector3(), c = new THREE.Color();
  rows.forEach((t, i) => {
    const r = thick * (1 - t) ** 0.75 * (i ? 1 : 1.25);
    c.copy(ROOT).lerp(HORN, ramp(0.02, 0.3, t)).lerp(TIP, ramp(0.35, 0.95, t));
    for (let j = 0; j < n; j++) {
      const w = (j / n) * Math.PI * 2;
      p.copy(a).addScaledVector(d, t).addScaledVector(side, Math.sin(t * Math.PI * 0.5) * t).addScaledVector(u, Math.cos(w) * r).addScaledVector(v, Math.sin(w) * r * 0.75);
      pos.push(p.x, p.y, p.z); col.push(c.r, c.g, c.b);
      if (i < rows.length - 1) { const e = i * n + j, f = i * n + ((j + 1) % n); idx.push(e, f, e + n, f, f + n, e + n); }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  k.add(g, TOOTH);
}

const FLESH = new THREE.Color(0x4a241c), CRUST = new THREE.Color(0xa08a70), CRACK = new THREE.Color(0x1d120c);

/** Cracks between irregular plates: 0 on a crack, growing towards the middle of a plate. */
function cells(x: number, y: number): number {
  const i = Math.floor(x), j = Math.floor(y);
  let one = 9, two = 9;
  for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) {
    const d = Math.hypot(a + 0.15 + 0.7 * noise(a * 7.3 + 0.5, b * 3.1 + 0.5, 0.5) - x, b + 0.15 + 0.7 * noise(a * 2.9 + 0.5, b * 8.7 + 0.5, 4.5) - y);
    if (d < one) { two = one; one = d; } else if (d < two) two = d;
  }
  return two - one;
}

/** Blunt snout: rolls of hide that narrow towards a round mouth, and the dark gullet behind it. */
function snout(k: Kit) {
  const flat: V3 = [0, 0, Math.PI / 2], c = new Clay(HIDE, 0.36, 0.1);
  for (const [x, r, thick] of [[-1.2, 8.3, 1], [0.4, 8.95, 1.05], [2.1, 8.95, 1.05], [3.7, 8.75, 1], [MOUTH, 8.5, 0.85]]) c.loop([x, 0, 0], r, r, thick, 0.7, flat);
  // Furrows gather towards the mouth, cracks run across the rolls.
  const crack = (x: number, y: number, z: number) => cells(x * 0.42 + 9, Math.atan2(z, y) * 3.6 + 20);
  c.press((x, y, z) => {
    const a = Math.atan2(z, y), front = ramp(1.5, 5.5, x);
    return (0.05 + 0.09 * front) * Math.sin(a * COMBS * 4 + (noise(x * 0.35, y * 0.4, z * 0.4) - 0.5) * 9) + 0.12 * front * Math.cos(a * COMBS) ** 4 + 0.14 * ramp(0.16, 0, crack(x, y, z)) + (noise(x * 0.9, y * 0.9, z * 0.9) - 0.5) * 0.4;
  });
  c.paint((x, y, z, t) => {
    t.multiplyScalar(0.55 + 0.75 * noise(x * 0.5, y * 0.5, z * 0.5)).lerp(CRUST, 0.4 * noise(x * 1.6, y * 1.6, z * 1.6)).lerp(CRACK, 0.75 * ramp(0.15, 0, crack(x, y, z)));
    t.lerp(FLESH, 0.8 * ramp(8.6, 7.9, Math.hypot(y, z)));
  });
  k.clay(c);
  const wall: THREE.Vector2[] = [];
  for (let i = 0; i <= 40; i++) { const t = i / 40; wall.push(new THREE.Vector2(3 + 5.2 * t ** 0.5 + 0.15 * Math.sin(t * 40), -6 + (6 + MOUTH) * t)); }
  const g = new THREE.LatheGeometry(wall, 56), p = g.attributes.position, col = new Float32Array(p.count * 3), tone = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), f = 1 + 0.03 * Math.sin(Math.atan2(z, x) * COMBS);
    p.setX(i, x * f); p.setZ(i, z * f);
    tone.setHex(GUM.c).multiplyScalar(0.01 + 0.6 * ramp(-3, 5, y) ** 2);
    col.set([tone.r, tone.g, tone.b], i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
  k.add(g, { ...GUM, r: 1 }, [0, 0, 0], [0, 0, -Math.PI / 2]);
  k.tube({ c: 0x020101, r: 1 }, 3.3, 3.3, 0.2, [-5.9, 0, 0], [0, 0, Math.PI / 2]);
}

/** One comb of baleen, hinged at the rim: upright the bristles meet in the middle, folded back they line the gullet. */
function baleen(k: Kit) {
  const half = Math.PI / COMBS;
  for (let row = 0; row < 8; row++) {
    const n = 9 - (row >> 1), back = row * 0.6;
    for (let i = 0; i < n; i++) {
      const wild = noise(i * 3.7 + 0.5, row * 5.3 + 0.5, 2.5), more = noise(i * 7.9 + 0.5, row * 2.7 + 0.5, 6.5);
      const a = (((i + 0.5 + (row % 2) * 0.4 - 0.2 + (wild - 0.5) * 0.7) / n) * 2 - 1) * half;
      // Roots of the rear rows sit where they touch the wall once the comb is folded back.
      const x = -back * Math.cos(GAPE), r = LIP - back * Math.sin(GAPE), long = (r - 0.4) * (0.72 + 0.32 * more), sway = (more - 0.5) * 0.7;
      // Bristles fan in towards the axis of the body, which lies LIP below the hinge.
      const at = (d: number): [number, number] => [Math.cos(a) * d - LIP, Math.sin(a) * d];
      const root = at(r + 0.1), end = at(r - long);
      // The tips spread as wide as the gap they have to fill when folded back.
      end[1] = Math.sin(a) * (r - long * (0.05 + 0.95 * Math.cos(GAPE)) + 0.25);
      tooth(k, [x, ...root], [x + 0.9 - 0.5 * wild, end[0], end[1] + sway], 0.12 + 0.09 * wild, [-1.1 - wild, 0, sway * 0.6]);
    }
  }
}

/** Weathered hide: horn plates with dried-out cracks and wrinkles, pale worn edges and sand on the back. */
function hide(): THREE.Material {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide });
  mat.customProgramCacheKey = () => "hide";
  mat.onBeforeCompile = (s) => {
    s.uniforms.uFine = U.uFine;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 skin; attribute vec3 axis; varying vec4 vK; varying float vUp; varying vec3 vAxis;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvK = skin; vUp = normal.y; vAxis = normalMatrix * axis;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
        uniform float uFine; varying vec4 vK; varying float vUp; varying vec3 vAxis;
        float h3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
        float n3(vec3 p) {
          vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + 1.0), f.x), f.y), f.z);
        }
        // Distance to the nearest crack of a dried-out surface.
        float dry(vec3 p) {
          p += (n3(p * 1.7) - 0.5) * 0.5;
          vec3 i = floor(p); float one = 9.0, two = 9.0;
          for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++) for (int c = -1; c <= 1; c++) {
            vec3 o = i + vec3(a, b, c); vec3 q = o + 0.15 + 0.7 * vec3(h3(o), h3(o + 17.0), h3(o + 41.0)) - p;
            float d = dot(q, q);
            if (d < one) { two = one; one = d; } else two = min(two, d);
          }
          return sqrt(two) - sqrt(one);
        }
        vec3 at(float along, float turn) { return vec3(along * 1.15, cos(turn) * 1.9, sin(turn) * 1.9); }
        // Height of the hide without the cracks: wrinkles across the plates, scars along them, grain.
        float relief(float along, float turn) {
          vec3 q = at(along, turn);
          float wrinkle = n3(vec3(q.x * 13.0 + n3(q * 2.0) * 3.0, q.yz * 2.2)), groove = n3(vec3(q.x * 0.9, q.yz * 6.5) + 60.0);
          return wrinkle * 0.042 + groove * 0.04 + n3(q * 7.0 + 20.0) * 0.022 + n3(q * 2.2) * 0.05;
        }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        float phase = fract(vK.x), turn = atan(vK.z, vK.y);
        vec3 q = at(vK.x, turn);
        float big = n3(q * 0.9 + 40.0), fine = n3(q * 7.0 + 20.0), run = n3(vec3(q.x * 0.9, q.yz * 6.5) + 60.0);
        float crack = 1.0;
        if (uFine > 0.5) {
          // Cracks open and close along their way, so they never form a closed net.
          float some = smoothstep(0.35, 0.65, n3(q * 1.3 + 11.0));
          crack = mix(1.0, smoothstep(0.0, 0.075, dry(q * vec3(1.1, 2.1, 2.1))), 0.25 + 0.75 * some);
        }
        float wrinkle = n3(vec3(q.x * 13.0 + n3(q * 2.0) * 3.0, q.yz * 2.2)), grain = n3(q * 21.0);
        float fold = smoothstep(0.0, 0.14, phase), edge = smoothstep(0.62, 0.95, phase) * (1.0 - smoothstep(0.97, 1.0, phase));
        vec3 horn = mix(vec3(0.105, 0.066, 0.043), vec3(0.285, 0.198, 0.132), clamp(big * 0.75 + run * 0.5 - 0.12, 0.0, 1.0));
        horn = mix(horn, vec3(0.42, 0.325, 0.235), edge * (0.25 + 0.6 * fine));
        horn *= (0.66 + 0.5 * fine) * (0.62 + 0.6 * wrinkle) * (0.75 + 0.45 * grain) * mix(0.4, 1.0, crack) * mix(0.16, 1.0, fold) * mix(0.35, 1.0, smoothstep(0.0, 0.08, vK.w));
        // The belly stays dark, sand gathers on the back and in every hollow there.
        horn *= 0.72 + 0.28 * smoothstep(-0.8, 0.3, vUp);
        float sand = smoothstep(0.25, 0.95, vUp) * smoothstep(0.35, 0.7, big * 0.6 + (1.0 - wrinkle) * 0.3 + (1.0 - fine) * 0.2 + (1.0 - fold) * 0.4);
        diffuseColor.rgb = mix(horn, vec3(0.60, 0.42, 0.24), sand * 0.5);`)
      .replace("#include <normal_fragment_maps>", `
        float near = 1.0 - smoothstep(0.02, 0.09, fwidth(vK.x));
        if (uFine > 0.5 && near > 0.0) {
          vec3 along = normalize(vAxis), around = normalize(cross(normal, along));
          const float e = 0.012;
          float h = relief(vK.x, turn);
          normal = normalize(normal - near * (along * (relief(vK.x - e, turn) - h) / e * 0.75 + around * (relief(vK.x, turn + e * 0.7) - h) / e * 0.75) * 0.9);
        }`);
  };
  return mat;
}

export class WormMesh {
  readonly root = new THREE.Group();
  private geo = new THREE.BufferGeometry();
  private pos = new Float32Array(RINGS * SIDES * 3);
  private nor = new Float32Array(RINGS * SIDES * 3);
  private axis = new Float32Array(RINGS * SIDES * 3);
  /** Height of the hide relative to the radius, worked out once. */
  private shape = new Float32Array(RINGS * SIDES);
  private head = new THREE.Group();
  private lift = HIDDEN;
  private trace: { t: number; lift: number }[] = [];
  private path = Array.from({ length: RINGS }, () => new THREE.Vector3());
  private jaws = new THREE.Group();
  private lips: THREE.Group[] = [];
  private skin: THREE.Material;
  readonly xray: THREE.MeshBasicMaterial;
  private body: THREE.Mesh;
  /** Where the camera looks when the player is the worm. */
  readonly focus = new THREE.Vector3();

  constructor() {
    const skin = new Float32Array(RINGS * SIDES * 4), idx: number[] = [];
    for (let i = 0; i < RINGS; i++) {
      for (let s = 0; s < SIDES; s++) {
        const a = (s / SIDES) * Math.PI * 2;
        const segment = Math.floor(i / PLATE.length), step = i % PLATE.length, { count, turn } = plates(segment);
        // Gaps between the horn plates of a ring, and plates that stand up unevenly.
        const spot = (a / (Math.PI * 2)) * count + turn, gap = Math.min(spot - Math.floor(spot), Math.ceil(spot) - spot), which = Math.floor(spot) % count;
        const lump = noise(segment * 4.3 + 0.5, which * 6.1 + 0.5, 2.5) - 0.5, wave = noise(i * 0.35, Math.cos(a) * 3 + 9, Math.sin(a) * 3 + 9) - 0.5;
        this.shape[i * SIDES + s] = PLATE[step] * (0.985 + 0.05 * noise(segment * 2.7, 4.5, 7.5)) + (step ? lump * 0.07 * (step / 5) + wave * 0.06 - 0.03 * ramp(0.16, 0, gap) : 0);
        skin.set([i / PLATE.length, Math.cos(a), Math.sin(a), gap + 0.12 * (noise(i * 0.9, a * 5, 1.5) - 0.3)], (i * SIDES + s) * 4);
        if (i === RINGS - 1) continue;
        const c = i * SIDES + s, d = i * SIDES + ((s + 1) % SIDES);
        idx.push(c, d, c + SIDES, d, d + SIDES, c + SIDES);
      }
    }
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("normal", new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("axis", new THREE.BufferAttribute(this.axis, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("skin", new THREE.BufferAttribute(skin, 4));
    this.geo.setIndex(idx);
    this.skin = hide();
    this.xray = new THREE.MeshBasicMaterial({ color: 0xd9a441, transparent: true, opacity: 0.55, depthTest: false });
    this.body = new THREE.Mesh(this.geo, this.skin);
    this.body.frustumCulled = false;
    this.body.castShadow = this.body.receiveShadow = true;
    this.root.add(this.body, this.head);

    this.head.add(this.jaws);
    mesh(this.jaws, "snout", snout);
    for (let i = 0; i < COMBS; i++) {
      const part = pivot(this.jaws, 0, 0, 0);
      part.rotation.x = (i / COMBS) * Math.PI * 2;
      const lip = pivot(part, MOUTH, LIP, 0);
      mesh(lip, "baleen", baleen).castShadow = false;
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
    for (let i = 0; i < w.body.length; i += 2) {
      // The trail may begin right at the head; rings without distance between them would have no direction.
      if (i || Math.hypot(w.body[0] - w.x, w.body[1] - w.y) > 4) points.push({ x: w.body[i], y: w.body[i + 1] });
    }
    let travelled = 0;
    for (let i = 0; i < RINGS; i++) {
      const f = (i / (RINGS - 1)) * (points.length - 1), a = Math.min(points.length - 2, Math.floor(f)), k = f - a;
      const x = points[a].x + (points[a + 1].x - points[a].x) * k, y = points[a].y + (points[a + 1].y - points[a].y) * k;
      if (i > 0) travelled += Math.hypot(x - this.path[i - 1].x, y - this.path[i - 1].z);
      // Each part follows the arc the head has flown a moment ago.
      const z = own && underground ? -14 : this.liftAt(time - travelled / speed);
      this.path[i].set(x, ground(x, y) + z, y);
    }
    // The neck stays straight behind the head and bends are rounded, or the plates would cut into each other.
    for (let i = 1; i < NECK; i++) this.path[i].lerpVectors(this.path[0], this.path[NECK], i / NECK);
    for (let pass = 0; pass < 6; pass++) for (let i = 2; i < RINGS - 2; i++) this.path[i].lerp(MID.addVectors(this.path[i - 2], this.path[i + 2]).multiplyScalar(0.5), 0.6);
    this.skinTube(radius);
    const dir = this.path[0].clone().sub(this.path[NECK - 3]);
    if (dir.lengthSq() < 0.01) dir.set(Math.cos(w.angle), 0, Math.sin(w.angle));
    dir.normalize();
    this.head.position.copy(this.path[0]);
    this.head.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir);
    this.head.scale.setScalar(radius);
    // The baleen folds back in a leap; otherwise it closes the mouth and breathes.
    const open = w.state === "breach" ? GAPE : w.state === "telegraph" ? GAPE * 0.7 : 0.14 + 0.06 * Math.sin(time * 1.7);
    this.lips.forEach((l, i) => { l.rotation.z -= (open + 0.06 * Math.sin(time * 7 + i * 1.35) * open + l.rotation.z) * Math.min(1, dt * 9); });
    const sonar = own && U.uSonar.value > 0.5;
    this.body.material = sonar ? this.xray : this.skin;
    this.head.visible = !sonar;
  }

  /** A point on the side of the body, both numbers from 0 to 1; null while there is none. */
  flank(along: number, around: number): THREE.Vector3 | null {
    if (!this.body.visible) return null;
    const n = (Math.floor(along * (RINGS - 1)) * SIDES + Math.floor(around * SIDES) % SIDES) * 3;
    return new THREE.Vector3(this.pos[n], this.pos[n + 1], this.pos[n + 2]);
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
      const f = i / (RINGS - 1), r = radius * (1 - 0.8 * f ** 2.2);
      const fore = Math.max(0, i - 1) * SIDES, aft = Math.min(RINGS - 1, i + 1) * SIDES, gap = Math.max(0.5, this.path[Math.max(0, i - 1)].distanceTo(this.path[Math.min(RINGS - 1, i + 1)]));
      for (let s = 0; s < SIDES; s++) {
        const o = i * SIDES + s, h = this.shape[o] * r, c = COS[s], d = SIN[s], n = o * 3;
        const ox = side.x * c + up.x * d, oy = side.y * c + up.y * d, oz = side.z * c + up.z * d;
        this.pos[n] = p.x + ox * h; this.pos[n + 1] = p.y + oy * h; this.pos[n + 2] = p.z + oz * h;
        // Normal from the slope of the hide along and around the body.
        const l = -Math.max(-1.6, Math.min(1.6, ((this.shape[fore + s] - this.shape[aft + s]) * r) / gap));
        const w = -((this.shape[i * SIDES + ((s + 1) % SIDES)] - this.shape[i * SIDES + ((s + SIDES - 1) % SIDES)]) / ((4 * Math.PI) / SIDES));
        const tx = up.x * c - side.x * d, ty = up.y * c - side.y * d, tz = up.z * c - side.z * d;
        const x = ox + dir.x * l + tx * w, y = oy + dir.y * l + ty * w, z = oz + dir.z * l + tz * w, q = 1 / Math.hypot(x, y, z);
        this.nor[n] = x * q; this.nor[n + 1] = y * q; this.nor[n + 2] = z * q;
        this.axis[n] = dir.x; this.axis[n + 1] = dir.y; this.axis[n + 2] = dir.z;
      }
    }
    this.geo.attributes.position.needsUpdate = this.geo.attributes.normal.needsUpdate = this.geo.attributes.axis.needsUpdate = true;
  }
}
