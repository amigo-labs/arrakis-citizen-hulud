import * as THREE from "three";
import type { ClassId, Faction } from "../../shared/config.ts";
import type { DeviceKind, PlayerView, UnitKind, UnitView } from "../../shared/protocol.ts";

const mats = new Map<number, THREE.MeshLambertMaterial>();
const mat = (color: number) => {
  let m = mats.get(color);
  if (!m) mats.set(color, (m = new THREE.MeshLambertMaterial({ color })));
  return m;
};
const glow = (color: number) => new THREE.MeshBasicMaterial({ color });
const box = new THREE.BoxGeometry(1, 1, 1);
const ball = new THREE.SphereGeometry(1, 12, 8);
const tube = new THREE.CylinderGeometry(1, 1, 1, 10);
const hex = new THREE.CylinderGeometry(1, 1, 1, 6);
const cone = new THREE.ConeGeometry(1, 1, 9, 1, true);

/** Adds a scaled primitive. Models look along +x, y is up. */
function part(to: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, size: [number, number, number], at: [number, number, number]) {
  const p = new THREE.Mesh(geo, m);
  p.scale.set(...size); p.position.set(...at);
  p.castShadow = true;
  to.add(p);
  return p;
}
function pivot(to: THREE.Object3D, x: number, y: number, z: number) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  to.add(g);
  return g;
}

const EYES = glow(0x3a9bff), VISOR = glow(0xffa53a), FLAME = glow(0x9fdcff);
const ACCENT: Partial<Record<ClassId, number>> = {
  trooper: 0x9a3a2e, engineer: 0xc07a1e, recon: 0x3d5f7d, incinerator: 0xa33a12, commander: 0xb8a05a,
  fedaykin: 0x5c2b1c, sandrider: 0x8a6a3a, saboteur: 0x40382e, sandwalker: 0xa88a5c, sayyadina: 0x35506e, trapper: 0x5f5a34,
};

export class Soldier {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private torso: THREE.Group;
  private legs: THREE.Group[] = [];
  private arms: THREE.Group;
  private jets: THREE.Mesh[] = [];
  private shield: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private ghost: THREE.MeshLambertMaterial | null = null;
  private solid = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  private walk = 0;
  private faded = false;
  /** Smoothed facing. */
  private yaw = 0;

  constructor(readonly cls: ClassId, faction: Faction) {
    const hark = faction === "harkonnen";
    const cloth = mat(hark ? 0x4a515c : 0xb48a58), accent = mat(ACCENT[cls] ?? 0x777777), dark = mat(hark ? 0x2a2e34 : 0x5e452e);
    this.root.add(this.body);
    for (const side of [-1, 1]) {
      const leg = pivot(this.body, 0, 6.6, side * 1.7);
      part(leg, box, cloth, [2.4, 6.4, 2.2], [0, -3, 0]);
      part(leg, box, dark, [3.6, 1.6, 2.4], [0.5, -5.9, 0]);
      this.legs.push(leg);
    }
    this.torso = pivot(this.body, 0, 6.6, 0);
    if (hark) {
      part(this.torso, box, cloth, [4.4, 6, 6.8], [0, 3, 0]);
      part(this.torso, box, accent, [1, 3.4, 4.4], [2.2, 3.6, 0]);
      for (const s of [-1, 1]) part(this.torso, ball, accent, [2, 1.6, 2], [0, 5.6, s * 4]);
      part(this.torso, box, dark, [2.6, 4.6, 4.8], [-3.2, 3.4, 0]);
      part(this.torso, ball, dark, [1.9, 2.1, 1.9], [0.2, 8, 0]);
      part(this.torso, box, VISOR, [0.5, 0.6, 2.4], [2, 8.2, 0]);
      for (const s of [-1, 1]) {
        const j = part(this.torso, cone, FLAME, [1, 5, 1], [-3.4, -1.4, s * 1.7]);
        j.rotation.x = Math.PI; j.castShadow = false; j.visible = false;
        this.jets.push(j);
      }
    } else {
      part(this.torso, box, dark, [3, 5.6, 4.8], [0, 2.8, 0]);
      const cloak = part(this.torso, cone, cloth, [4.6, 11.5, 4.8], [-0.7, 2.4, 0]);
      (cloak.material as THREE.MeshLambertMaterial).side = THREE.DoubleSide;
      part(this.torso, ball, cloth, [2.1, 2.4, 2.1], [-0.3, 8, 0]);
      part(this.torso, ball, dark, [1.4, 1.7, 1.4], [0.8, 7.8, 0]);
      for (const s of [-1, 1]) part(this.torso, ball, EYES, [0.3, 0.35, 0.35], [2, 8.2, s * 0.6]);
      part(this.torso, box, accent, [4.4, 1.3, 5.4], [0, 0.4, 0]);
    }
    this.arms = pivot(this.torso, 0, 5, 0);
    for (const s of [-1, 1]) part(this.arms, box, cloth, [5, 1.7, 1.7], [2.4, -0.3, s * 2.6 - s * 0.6]);
    this.weapon(cls, dark, accent);
    if (cls === "incinerator") for (const s of [-1, 1]) part(this.torso, tube, accent, [1.4, 6, 1.4], [-5, 3.5, s * 1.6]);
    if (cls === "engineer") part(this.torso, box, accent, [2.4, 3, 5.6], [-5, 4.5, 0]);
    if (cls === "commander") part(this.torso, tube, accent, [0.2, 5, 0.2], [-3.6, 9, 2]);
    if (cls === "saboteur") part(this.torso, tube, accent, [1.5, 7, 1.5], [-3.5, 4, 0]).rotation.x = 1.2;
    if (cls === "sandrider") for (const s of [-1, 1]) part(this.torso, box, accent, [0.6, 9, 0.6], [-3, 5, s * 1.8]).rotation.x = s * 0.5;

    this.shield = new THREE.Mesh(new THREE.SphereGeometry(10.5, 18, 12), new THREE.MeshBasicMaterial({
      color: 0x7cc7ff, transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.shield.position.y = 8;
    this.shield.scale.y = 1.05;
    this.root.add(this.shield);
  }

  private weapon(cls: ClassId, dark: THREE.Material, accent: THREE.Material) {
    const g = pivot(this.arms, 4.6, 0, 0.4);
    const blade = mat(0xe8e2d0);
    switch (cls) {
      case "fedaykin": part(g, box, blade, [5, 0.9, 0.3], [2.6, 0.4, 1.4]); part(g, box, dark, [1.6, 1, 0.8], [0, 0.4, 1.4]); break;
      case "recon": case "sandwalker": part(g, box, dark, [13, 1, 0.9], [3.6, 0.4, 0]); part(g, box, accent, [2.6, 0.8, 0.7], [2, 1.5, 0]); break;
      case "incinerator": case "sayyadina": part(g, tube, dark, [0.9, 8, 0.9], [2.6, 0, 0]).rotation.z = Math.PI / 2; part(g, ball, accent, [1.3, 1.3, 1.3], [6, 0, 0]); break;
      case "trapper": part(g, box, dark, [8, 0.8, 0.8], [2, 0, 0]); part(g, box, accent, [0.7, 0.7, 9], [5, 0.2, 0]); break;
      case "saboteur": part(g, hex, accent, [1.6, 1, 1.6], [1, 0.4, 0]); break;
      default: part(g, box, dark, [8, 1.7, 1.2], [2.2, 0, 0]); part(g, box, accent, [1.4, 2.4, 0.9], [0.8, -1.6, 0]);
    }
  }

  update(p: PlayerView, dt: number, time: number, speed: number, moveAngle: number) {
    this.root.position.set(p.x, p.z, p.y);
    const diff = Math.atan2(Math.sin(p.aim - this.yaw), Math.cos(p.aim - this.yaw));
    this.yaw += diff * Math.min(1, dt * 18);
    this.body.rotation.y = -this.yaw;
    this.walk += dt * speed * 0.11;
    const stride = p.air || p.ski || p.riding ? 0 : Math.min(1, speed / 60) * 0.85;
    const back = Math.cos(moveAngle - p.aim) < -0.3 ? -1 : 1;
    this.legs[0].rotation.z = Math.sin(this.walk * back) * stride;
    this.legs[1].rotation.z = -Math.sin(this.walk * back) * stride;
    // Tucked legs on skis, trailing legs in the air, braced on the worm.
    const tuck = p.ski ? 0.9 : p.riding ? 0.5 : p.air ? -0.35 : 0;
    if (tuck) for (const l of this.legs) l.rotation.z = tuck;
    this.body.position.y = p.ski ? -2.4 : Math.abs(Math.sin(this.walk)) * stride * 0.7;
    this.torso.rotation.z = p.ski ? -0.45 : p.air ? -0.16 : -stride * 0.12;
    this.arms.rotation.z = p.pitch - this.torso.rotation.z;
    for (const j of this.jets) { j.visible = p.air; j.scale.y = 4 + Math.sin(time * 50 + j.position.z) * 1.4; }
    this.shield.visible = p.shield;
    if (p.shield) {
      this.shield.material.color.set(p.over ? 0xffc34d : 0x7cc7ff);
      this.shield.material.opacity = (p.over ? 0.34 : 0.17) + 0.05 * Math.sin(time * 14);
    }
    if (p.camo !== this.faded) this.fade(p.camo);
  }

  private fade(on: boolean) {
    this.faded = on;
    this.ghost ??= new THREE.MeshLambertMaterial({ color: 0xd8a868, transparent: true, opacity: 0.22 });
    this.body.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      if (on) { this.solid.set(o, o.material); o.material = this.ghost!; o.castShadow = false; }
      else { o.material = this.solid.get(o) ?? o.material; o.castShadow = true; }
    });
  }

  dispose() {
    this.shield.geometry.dispose();
    this.shield.material.dispose();
    this.ghost?.dispose();
  }
}

export class Machine {
  readonly root = new THREE.Group();
  private head: THREE.Group | null = null;
  private wings: THREE.Group[] = [];
  private spin: THREE.Object3D | null = null;
  private load: THREE.Mesh | null = null;
  private lamp: THREE.Mesh | null = null;
  private carryall: THREE.Group | null = null;

  constructor(readonly kind: UnitKind) {
    const g = this.root;
    const steel = mat(0x4a4f58), light = mat(0x787f8a), rust = mat(0x9a5530), black = mat(0x26282c);
    if (kind === "harvester") {
      for (const s of [-1, 1]) {
        part(g, box, black, [60, 11, 10], [0, 4, s * 17]);
        for (let i = -2; i <= 2; i++) part(g, tube, light, [5, 11, 5], [i * 12, 5, s * 17]).rotation.x = Math.PI / 2;
      }
      part(g, box, steel, [54, 16, 30], [-2, 17, 0]);
      part(g, box, light, [18, 12, 22], [-18, 30, 0]);
      this.load = part(g, box, mat(0xb8480f), [26, 1, 20], [8, 25, 0]);
      this.spin = pivot(g, 33, 6, 0);
      for (let i = 0; i < 6; i++) {
        const b = part(this.spin, box, rust, [2, 17, 34], [0, 0, 0]);
        b.rotation.z = (i / 6) * Math.PI;
      }
      for (const s of [-1, 1]) part(g, tube, rust, [2, 16, 2], [-24, 40, s * 7]);
    } else if (kind === "outpost") {
      part(g, box, black, [66, 8, 60], [0, 4, 0]);
      part(g, hex, steel, [30, 22, 30], [0, 18, 0]);
      part(g, hex, light, [20, 10, 20], [0, 33, 0]);
      part(g, tube, steel, [1.2, 34, 1.2], [-10, 52, 8]);
      this.lamp = part(g, ball, new THREE.MeshBasicMaterial({ color: 0xff4a2a }), [2.4, 2.4, 2.4], [-10, 70, 8]);
      this.head = pivot(g, 0, 42, 0);
      part(this.head, ball, steel, [9, 6, 9], [0, 0, 0]);
      for (const s of [-1, 1]) part(this.head, box, black, [22, 2.4, 2.4], [13, 1, s * 3.4]);
    } else if (kind === "turret") {
      part(g, hex, steel, [9, 9, 9], [0, 3, 0]);
      this.head = pivot(g, 0, 12, 0);
      part(this.head, box, light, [9, 6, 8], [0, 0, 0]);
      for (const s of [-1, 1]) part(this.head, box, black, [13, 1.6, 1.6], [8, 0.4, s * 2.4]);
    } else if (kind === "generator") {
      part(g, tube, steel, [26, 7, 26], [0, 2, 0]);
      part(g, tube, light, [5, 40, 5], [0, 22, 0]);
      this.spin = pivot(g, 0, 28, 0);
      for (let i = 0; i < 3; i++) {
        const r = new THREE.Mesh(new THREE.TorusGeometry(13 + i * 4, 1.3, 6, 28), glow(0x7cc7ff));
        r.rotation.x = Math.PI / 2 + (i - 1) * 0.5;
        this.spin.add(r);
      }
    } else {
      part(g, ball, steel, [17, 6, 6], [0, 0, 0]);
      part(g, ball, glow(0x6fa8c8), [6, 4, 4], [11, 2, 0]);
      part(g, box, steel, [20, 1.6, 1.6], [-20, 2, 0]);
      part(g, box, rust, [6, 8, 0.8], [-29, 5, 0]);
      for (const s of [-1, 1]) {
        for (const x of [4, -5]) {
          const w = pivot(g, x, 4, s * 4);
          part(w, box, mat(0xb9a88a), [6, 0.4, 34], [0, 0, s * 18]);
          this.wings.push(w);
        }
        part(g, box, black, [10, 1.4, 1.4], [8, -5, s * 3]);
      }
    }
    g.traverse((o) => { if (o instanceof THREE.Mesh) o.receiveShadow = true; });
  }

  update(u: UnitView, dt: number, time: number) {
    this.root.position.set(u.x, u.z, u.y);
    if (this.head) this.head.rotation.y = -u.angle;
    if (this.lamp) this.lamp.visible = !u.alarm || Math.sin(time * 14) > 0;
    if (u.kind === "ornithopter") {
      this.root.rotation.y = -u.angle;
      this.wings.forEach((w, i) => { w.rotation.x = Math.sin(time * 38 + (i % 2) * 1.6) * 0.42 * (i < 2 ? -1 : 1); });
    }
    if (u.kind === "generator" && this.spin) { this.spin.rotation.y += dt * 1.4; this.spin.position.y = 28 + Math.sin(time * 2) * 3; }
    if (u.kind === "harvester") {
      if (this.spin && u.state === "harvest") this.spin.rotation.z -= dt * 5;
      if (this.load) { const h = 1 + (u.load / 1250) * 11; this.load.scale.y = h; this.load.position.y = 24 + h / 2; }
      if (u.state === "drop") this.root.position.y += u.timer * 40;
      const hang = u.state === "drop" ? 60 : u.state === "evac" ? 60 + Math.max(0, u.timer - 3) * 14 : -1;
      if (hang > 0) this.showCarryall(hang, time);
      else if (this.carryall) this.carryall.visible = false;
    }
  }

  /** The carryall that brings the harvester and slowly descends to fetch it. */
  private showCarryall(height: number, time: number) {
    if (!this.carryall) {
      this.carryall = new THREE.Group();
      part(this.carryall, ball, mat(0x3c4046), [46, 11, 18], [0, 0, 0]);
      for (const s of [-1, 1]) {
        part(this.carryall, box, mat(0x2c2f35), [22, 2, 60], [-4, 4, s * 38]);
        part(this.carryall, tube, glow(0x9fdcff), [6, 1, 6], [-4, 0, s * 58]);
      }
      this.root.add(this.carryall);
    }
    this.carryall.visible = true;
    this.carryall.position.y = height + Math.sin(time * 1.5) * 2;
  }

  /** Only what is unique to this machine; primitives and tinted materials are shared. */
  dispose() {
    this.root.traverse((o) => { if (o instanceof THREE.Mesh && o.geometry instanceof THREE.TorusGeometry) o.geometry.dispose(); });
  }
}

export function buildDevice(kind: DeviceKind): THREE.Group {
  const g = new THREE.Group();
  if (kind === "thumper") {
    part(g, tube, mat(0x4a4038), [1.6, 22, 1.6], [0, 8, 0]);
    part(g, tube, mat(0xa07a3a), [3.4, 6, 3.4], [0, 15, 0]).name = "hammer";
  } else if (kind === "tripwire") {
    part(g, ball, mat(0x3a2c1c), [2, 1.4, 2], [0, 0.6, 0]);
  } else if (kind === "charge" || kind === "satchel") {
    part(g, box, mat(0x4a4436), [5, 3, 4], [0, 1.5, 0]);
    part(g, ball, glow(0xff3a20), [0.9, 0.9, 0.9], [0, 3.6, 0]).name = "blink";
  }
  return g;
}
