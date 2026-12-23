import * as THREE from "three";
import { WORM } from "../../shared/config.ts";
import { ground } from "../../shared/map.ts";
import type { WormView } from "../../shared/protocol.ts";
import { U } from "./terrain.ts";

const RINGS = 90, SIDES = 18;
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

export class WormMesh {
  readonly root = new THREE.Group();
  private geo = new THREE.BufferGeometry();
  private pos = new Float32Array(RINGS * SIDES * 3);
  private head = new THREE.Group();
  private lift = HIDDEN;
  private trace: { t: number; lift: number }[] = [];
  private path = Array.from({ length: RINGS }, () => new THREE.Vector3());
  private skin: THREE.MeshLambertMaterial;
  private xray: THREE.MeshBasicMaterial;
  private body: THREE.Mesh;
  /** Where the camera looks when the player is the worm. */
  readonly focus = new THREE.Vector3();

  constructor() {
    const color = new Float32Array(RINGS * SIDES * 3), idx: number[] = [];
    for (let i = 0; i < RINGS; i++) {
      for (let s = 0; s < SIDES; s++) {
        // Dark grooves between armoured segments, paler scars along some plates.
        const c = (i % 2 ? 1 : 0.42) * (0.86 + 0.14 * Math.sin(s * 5.1 + i * 2.7));
        color.set([c, c * 0.95, c * 0.9], (i * SIDES + s) * 3);
        if (i === RINGS - 1) continue;
        const a = i * SIDES + s, b = i * SIDES + ((s + 1) % SIDES);
        idx.push(a, b, a + SIDES, b, b + SIDES, a + SIDES);
      }
    }
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(this.pos.length), 3));
    this.geo.setAttribute("color", new THREE.BufferAttribute(color, 3));
    this.geo.setIndex(idx);
    this.skin = new THREE.MeshLambertMaterial({ color: 0xb98652, side: THREE.DoubleSide, vertexColors: true });
    const lipSkin = new THREE.MeshLambertMaterial({ color: 0x9a6c40, side: THREE.DoubleSide });
    this.xray = new THREE.MeshBasicMaterial({ color: 0xd9a441, transparent: true, opacity: 0.55, depthTest: false });
    this.body = new THREE.Mesh(this.geo, this.skin);
    this.body.frustumCulled = false;
    this.body.castShadow = this.body.receiveShadow = true;
    this.root.add(this.body, this.head);

    // The maw: a dark throat behind rings of crystal teeth and three opening lips.
    const throat = new THREE.Mesh(new THREE.CircleGeometry(0.94, 24), new THREE.MeshBasicMaterial({ color: 0x1c0604, side: THREE.DoubleSide }));
    throat.rotation.y = Math.PI / 2;
    this.head.add(throat);
    const tooth = new THREE.ConeGeometry(0.055, 0.5, 5);
    const ivory = new THREE.MeshLambertMaterial({ color: 0xf2e6c8 });
    const teeth = new THREE.InstancedMesh(tooth, ivory, 60);
    const o = new THREE.Object3D();
    for (let i = 0; i < 60; i++) {
      const ring = Math.floor(i / 20), a = ((i % 20) / 20) * Math.PI * 2 + ring * 0.16, r = 0.92 - ring * 0.2;
      o.position.set(0.12 - ring * 0.02, Math.cos(a) * r, Math.sin(a) * r);
      o.rotation.set(0, 0, 0);
      o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0.75, -Math.cos(a) * 0.65, -Math.sin(a) * 0.65).normalize());
      o.updateMatrix();
      teeth.setMatrixAt(i, o.matrix);
    }
    this.head.add(teeth);
    const lip = new THREE.SphereGeometry(1, 12, 8, 0, Math.PI * 0.62, 0.35, 1.5);
    for (let i = 0; i < 3; i++) {
      const hinge = new THREE.Group();
      hinge.rotation.x = (i / 3) * Math.PI * 2;
      const l = new THREE.Mesh(lip, lipSkin);
      l.scale.set(0.9, 1.06, 1.06);
      l.position.y = 0.1; l.castShadow = true;
      l.name = "lip";
      hinge.add(l);
      this.head.add(hinge);
    }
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
    const open = w.state === "breach" ? 1 : w.state === "telegraph" ? 0.6 : 0.15;
    this.head.traverse((o) => { if (o.name === "lip") o.rotation.z += (open * 1.1 - 0.15 - o.rotation.z) * Math.min(1, dt * 9); });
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
      // Armoured segments: a sawtooth profile that tapers to the tail.
      const r = radius * (1 - 0.72 * f ** 1.8) * (0.93 + 0.09 * ((i * 0.5) % 1) * 2);
      for (let s = 0; s < SIDES; s++) {
        const a = (s / SIDES) * Math.PI * 2, c = Math.cos(a) * r, d = Math.sin(a) * r;
        this.pos.set([p.x + side.x * c + up.x * d, p.y + side.y * c + up.y * d, p.z + side.z * c + up.z * d], (i * SIDES + s) * 3);
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.computeVertexNormals();
  }
}
