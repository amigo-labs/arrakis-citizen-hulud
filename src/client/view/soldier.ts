import * as THREE from "three";
import type { ClassId, Faction } from "../../shared/config.ts";
import type { PlayerView } from "../../shared/protocol.ts";
import { DISPLAY, uPost } from "./post.ts";
import { contact, mesh, pivot, settle, type Kit, type Look, type V3 } from "./kit.ts";

const HIP = 7.4;
/** Height of the shoulders above the hip; the arms and the weapon turn around it. */
const SHOULDER = 5.3;

const STEEL: Look = { c: 0x5b616b, r: 0.38, m: 0.9 }, GUN: Look = { c: 0x23262b, r: 0.42, m: 0.75 }, RUBBER: Look = { c: 0x17181b, r: 0.8 };
const BRASS: Look = { c: 0xb08a3e, r: 0.35, m: 0.95 }, WRAP: Look = { c: 0x8a6d46, r: 0.95 }, WOOD: Look = { c: 0x4a3220, r: 0.7 };
const IVORY: Look = { c: 0xd8c8a0, r: 0.35 }, BLUE: Look = { c: 0x0a5cff, glow: 1 }, AMBER: Look = { c: 0xff5200, glow: 0.8 }, RED: Look = { c: 0xff1204, glow: 0.7 };

/** Colour of the class, worn as armour trim by the Harkonnen and as cloth by the Fremen. */
const TRIM: Partial<Record<ClassId, number>> = {
  trooper: 0x6a1a16, engineer: 0x9c5c12, recon: 0x2b4c6b, incinerator: 0x8f3410, commander: 0xa88538,
  fedaykin: 0x7a3420, sandrider: 0xa8783a, saboteur: 0x4b4238, sandwalker: 0xb89a6a, sayyadina: 0x3b5a7c, trapper: 0x6d6a3c,
};

// ---- House Harkonnen: heavy lacquered armour over a rubber suit ----

function harkLeg(k: Kit, armour: Look, trim: Look) {
  k.limb(RUBBER, [0, 0, 0], [0.15, -3.3, 0], 1.25, 1);
  k.box(armour, [2.3, 2.7, 2.4], [0.25, -1.5, 0], [0, 0, 0.06], 0.7);
  k.box(trim, [0.5, 1.6, 1.5], [1.42, -1.4, 0], [0, 0, 0.06], 0.2);
}
function harkShin(k: Kit, armour: Look, trim: Look) {
  k.limb(RUBBER, [0, 0, 0], [0, -2.8, 0], 1, 0.8);
  k.ball(armour, [0.85, 0.95, 0.95], [0.6, 0, 0]);
  k.box(trim, [0.35, 0.7, 0.8], [1.35, 0.05, 0], [0, 0, 0.1], 0.15);
  k.lathe(armour, [[0.95, -3], [1.3, -1.7], [1.15, -0.4]], [0.05, 0, 0]);
  k.box(GUN, [3.4, 1.1, 2], [0.75, -3.45, 0], [0, 0, 0], 0.45);
  k.box(RUBBER, [3.6, 0.4, 2.15], [0.75, -3.95, 0], [0, 0, 0], 0.15);
  k.box(armour, [1.3, 0.7, 1.9], [1.7, -3.1, 0], [0, 0, -0.35], 0.25);
}

function harkTorso(k: Kit, cls: ClassId, armour: Look, trim: Look) {
  // Hips, belt and segmented abdomen.
  k.box(armour, [3.1, 1.9, 4], [0, 0.1, 0], [0, 0, 0], 0.7);
  k.ring(GUN, 1.75, 0.35, [0, 1.05, 0], [0, 0, 0], [1, 1, 1.22]);
  k.box(BRASS, [0.4, 0.9, 1.1], [1.85, 1.05, 0]);
  k.both((s) => k.box(RUBBER, [1.3, 1.3, 0.8], [0.5, 0.7, s * 2.3], [0, s * 0.3, 0], 0.25));
  for (let i = 0; i < 3; i++) k.ring(RUBBER, 1.55 + i * 0.1, 0.42, [0, 1.7 + i * 0.62, 0], [0, 0, 0], [1, 1, 1.25]);
  // Barrel chest with two breast plates and a gorget.
  k.box(armour, [3.7, 3.5, 5.2], [0, 4.6, 0], [0, 0, 0], 1.3);
  // Keel-shaped breastplate with the class colour in its upper half.
  k.plate(armour, [[-2.2, 6.1], [2.2, 6.1], [2.35, 4.6], [1.1, 2.9], [-1.1, 2.9], [-2.35, 4.6]], 0.6, [1.95, 0, 0], [0, Math.PI / 2, 0]);
  k.plate(trim, [[-1.7, 5.85], [1.7, 5.85], [1.85, 5.1], [0, 4.2], [-1.85, 5.1]], 0.35, [2.35, 0, 0], [0, Math.PI / 2, 0]);
  k.box(GUN, [0.3, 1.1, 1.5], [2.35, 3.6, 0], [0, 0, 0], 0.1);
  for (let i = 0; i < 3; i++) k.box(i ? STEEL : AMBER, [0.1, 0.16, 0.9], [2.52, 3.95 - i * 0.32, 0]);
  k.lathe(armour, [[2.3, 0], [2, 0.7], [1.55, 1.2]], [-0.1, 6, 0], [0, 0, 0], [0.9, 1, 1.05]);
  // Layered pauldrons.
  k.both((s) => {
    k.lathe(trim, [[1.75, -0.2], [1.65, 0.5], [1.1, 1.1], [0.05, 1.35]], [0, 5.15, s * 2.85], [s * 0.42, 0, 0], [0.95, 1, 0.85]);
    k.lathe(armour, [[1.85, -0.9], [1.82, -0.1], [1.5, 0.4]], [0, 4.75, s * 3.15], [s * 0.5, 0, 0], [0.9, 1, 0.8]);
    k.ring(STEEL, 1.7, 0.08, [0, 5.02, s * 2.9], [s * 0.42, 0, 0], [0.95, 1, 0.85]);
  });
  helmet(k, cls, armour, trim);
  if (cls !== "commander") backpack(k, cls, armour, trim);
}

/** Smooth bulbous helmet with a glowing slit and a breathing mask fed by hoses. */
function helmet(k: Kit, cls: ClassId, armour: Look, trim: Look) {
  const y = 8.55;
  k.tube(RUBBER, 1, 1.2, 1.4, [0, 6.9, 0]);
  k.ball(armour, [1.7, 1.85, 1.5], [-0.05, y, 0]);
  k.box(trim, [2.6, 0.4, 0.45], [-0.45, y + 1.66, 0], [0, 0, 0.16], 0.18);
  k.ball(RUBBER, [1.1, 0.75, 1.15], [0.75, y + 0.12, 0]);
  if (cls === "recon") {
    // Three lenses instead of a slit.
    k.tube(GUN, 0.62, 0.7, 0.8, [1.6, y + 0.35, 0.55], [0, 0, -Math.PI / 2]); k.ball(RED, [0.18, 0.48, 0.48], [1.98, y + 0.35, 0.55]);
    k.tube(GUN, 0.38, 0.4, 0.6, [1.6, y + 0.5, -0.5], [0, 0, -Math.PI / 2]); k.ball(RED, [0.12, 0.28, 0.28], [1.9, y + 0.5, -0.5]);
  } else if (cls === "engineer") {
    // Welding visor.
    k.box(GUN, [0.5, 1.7, 2.3], [1.6, y + 0.1, 0], [0, 0, 0.12], 0.2); k.box(AMBER, [0.2, 0.42, 1.5], [1.88, y + 0.35, 0], [0, 0, 0.12]);
    k.box(BRASS, [0.7, 0.6, 0.6], [0.6, y + 1.7, 1]); k.ball({ c: 0xfff0c8, glow: 2 }, [0.15, 0.26, 0.26], [0.98, y + 1.7, 1]);
  } else k.ring(AMBER, 1.42, 0.17, [0.2, y + 0.3, 0], [0, 0, 0], [1.08, 1, 1], 1.9, 0.95);
  k.lathe(GUN, [[0.75, 0], [0.7, 0.5], [0.45, 0.8]], [1.05, y - 0.75, 0], [0, 0, -Math.PI / 2 - 0.25]);
  k.both((s) => {
    k.tube(STEEL, 0.4, 0.4, 0.7, [1.15, y - 0.85, s * 0.75], [0, -s * 0.7, -Math.PI / 2]);
    k.hose(RUBBER, 0.22, [[1, y - 1, s * 0.9], [0.6, y - 1.7, s * 1.6], [-0.8, y - 1.9, s * 1.7], [-1.9, y - 2.6, s * 1.2]]);
  });
  if (cls === "commander") {
    k.plate(BRASS, [[-1.6, 0], [1.1, 0], [0.6, 1], [-0.4, 2.1], [-1.9, 2.4]], 0.18, [-0.2, y + 1.3, 0]);
    k.limb(GUN, [-1.2, y + 0.4, -1.2], [-1.9, y + 4, -1.35], 0.07, 0.04, 6);
  }
}

function backpack(k: Kit, cls: ClassId, armour: Look, trim: Look) {
  k.box(armour, [1.5, 3.6, 3.2], [-2.4, 4.6, 0], [0, 0, 0], 0.45);
  k.box(GUN, [0.4, 1.4, 1.8], [-3.2, 5.1, 0]);
  for (let i = 0; i < 3; i++) k.box(cls === "incinerator" ? RED : AMBER, [0.12, 0.14, 1.1], [-3.42, 4.75 + i * 0.36, 0]);
  const tank: Look = cls === "incinerator" ? { ...trim, r: 0.35, m: 0.6 } : STEEL, fat = cls === "incinerator" ? 1.15 : 0.8;
  k.both((s) => {
    const z = s * (1.5 + fat * 0.35);
    k.limb(tank, [-2.9, 3.1, z], [-2.9, 6.1, z], fat, fat, 16);
    k.ring(GUN, fat + 0.03, 0.12, [-2.9, 3.9, z]); k.ring(GUN, fat + 0.03, 0.12, [-2.9, 5.4, z]);
    k.lathe(GUN, [[0.85, -1.2], [0.5, -0.2], [0.55, 0.4]], [-2.9, 2, z]);
    k.ring(BRASS, 0.82, 0.08, [-2.9, 0.85, z]);
  });
  if (cls === "engineer") {
    k.box(trim, [1.9, 2, 3.8], [-4.1, 5.4, 0], [0, 0, 0], 0.3);
    k.limb(STEEL, [-4, 6.3, 1.5], [-3.6, 9, 1.5], 0.28); k.ring(STEEL, 0.55, 0.2, [-3.55, 9.4, 1.5], [Math.PI / 2, 0, 0], [1, 1, 1], 4.8);
    k.limb(BRASS, [-4, 6.3, -1.3], [-4, 8.2, -1.3], 0.35, 0.2);
  }
  if (cls === "recon") k.limb(GUN, [-2.6, 6, -1.6], [-3.4, 11.5, -1.9], 0.09, 0.04, 6);
}

// ---- Fremen: ribbed stillsuit under a hooded cloak ----

const suitOf = (cls: ClassId): Look => ({ c: cls === "saboteur" ? 0x3a332c : 0x5d4a36, r: 0.72 });

function fremenLeg(k: Kit, suit: Look, cloth: Look) {
  k.limb(suit, [0, 0, 0], [0.1, -3.3, 0], 1.05, 0.8);
  for (let i = 0; i < 3; i++) k.ring({ ...suit, c: 0x3c2f22 }, 0.98 - i * 0.07, 0.1, [0.05, -0.9 - i * 0.7, 0]);
  k.box(cloth, [1.7, 1.2, 0.35], [0, -1.3, 0.95], [0.08, 0, 0], 0.12);
}
function fremenShin(k: Kit, suit: Look) {
  k.limb(suit, [0, 0, 0], [0, -3, 0], 0.8, 0.62);
  k.ball({ ...suit, c: 0x3c2f22 }, [0.6, 0.75, 0.7], [0.4, 0, 0]);
  for (let i = 0; i < 9; i++) k.ring(WRAP, 0.76 - i * 0.02, 0.17, [0, -0.75 - i * 0.27, 0], [0.07 * (i % 2 ? 1 : -1), 0, 0.05]);
  k.box(WOOD, [2.7, 0.9, 1.4], [0.55, -3.55, 0], [0, 0, 0], 0.4);
  k.box(RUBBER, [2.85, 0.3, 1.5], [0.55, -3.95, 0], [0, 0, 0], 0.12);
}

function fremenTorso(k: Kit, cls: ClassId, suit: Look, trim: Look) {
  const seam: Look = { ...suit, c: 0x3c2f22 };
  k.box(suit, [2.2, 1.7, 3], [0, 0.2, 0], [0, 0, 0], 0.6);
  k.ring(WOOD, 1.42, 0.3, [0, 1.05, 0], [0, 0, 0], [1, 1, 1.2]);
  k.box(BRASS, [0.3, 0.6, 0.7], [1.5, 1.05, 0]);
  k.both((s) => k.box(WRAP, [1.1, 1.2, 0.8], [0.4, 0.5, s * 1.9], [0, s * 0.3, 0], 0.3));
  k.lathe(suit, [[1.25, 0], [1.3, 1.4], [1.75, 3.2], [1.6, 4.6], [0.7, 5.3]], [0, 1, 0], [0, 0, 0], [0.92, 1, 1.18]);
  // Water channels over the chest, and the tube that brings it to the mouth.
  for (let i = 0; i < 4; i++) k.ring(seam, 1.42 + i * 0.12, 0.1, [0.05, 2 + i * 0.62, 0], [0, 0, 0], [0.92, 1, 1.18]);
  k.both((s) => k.hose(seam, 0.13, [[1.25, 1.6, s * 0.4], [1.62, 3.2, s * 0.7], [1.5, 4.8, s * 0.9], [0.6, 5.9, s * 1.1]]));
  k.hose(RUBBER, 0.15, [[1.62, 3.6, -0.2], [1.9, 5.4, -0.7], [1.75, 6.9, -0.55], [1.35, 7.75, -0.2]]);
  k.hose(WOOD, 0.24, [[1.1, 1.6, 1.5], [1.7, 3.6, 0.4], [1.1, 5.7, -1.4]]);
  // Head: dark skin of the mask, blue-in-blue eyes, scarf and hood.
  const y = 8.35;
  k.tube(suit, 0.75, 0.9, 1.4, [0, 6.6, 0]);
  k.ball({ c: 0x6b4630, r: 0.7 }, [1.12, 1.38, 1.02], [0.15, y, 0]);
  k.ball(seam, [0.95, 0.72, 0.92], [0.42, y - 0.62, 0]);
  k.lathe(seam, [[0.75, -1.5], [1.02, -0.9], [1.05, -0.25], [0.98, -0.1]], [0.24, y, 0], [0, 0, -0.08], [1.12, 1, 1]);
  k.box(RUBBER, [0.5, 0.42, 0.5], [1.35, y - 0.5, 0], [0, 0, 0.15], 0.15);
  k.box({ c: 0x4a2f20 }, [0.4, 0.2, 1.5], [1.06, y + 0.5, 0], [0, 0, -0.2], 0.08);
  k.both((s) => k.ball(BLUE, [0.1, 0.12, 0.2], [1.2, y + 0.24, s * 0.4]));
  k.ring(trim, 1.25, 0.55, [0, 6.75, 0], [0, 0, 0.12], [1, 1, 1.12]);
  // Mantle over the shoulders, so that hood, arms and cloak belong together.
  k.lathe(trim, smooth([[3.15, 4.15], [3.05, 4.9], [2.4, 5.85], [1.3, 6.5]]), [-0.1, 0, 0], [0, 0, 0], [0.72, 1, 1], 36);
  hood(k, cls, trim, y);
  gear(k, cls, trim);
}

const smooth = (outline: [number, number][]) =>
  new THREE.SplineCurve(outline.map(([r, h]) => new THREE.Vector2(r, h))).getPoints(16).map((v): [number, number] => [Math.max(0.01, v.x), v.y]);

function hood(k: Kit, cls: ClassId, trim: Look, y: number) {
  if (cls === "fedaykin" || cls === "sandrider") {
    // Turban wraps leave the face free.
    for (let i = 0; i < 4; i++) k.ring(trim, 1.18 - i * 0.2, 0.42, [-0.1 - i * 0.06, y + 0.72 + i * 0.32, 0], [0.16 * (i % 2 ? 1 : -1), 0, 0.14], [1.06, 1, 1]);
    k.plate({ ...trim, sway: 0.7 }, [[0, 0], [-1.1, -0.3], [-1.9, -3.6], [-1, -3.9], [-0.2, -1.6]], 0.16, [-0.8, y + 0.8, 0.5]);
    if (cls === "sandrider") k.both((s) => { k.tube(BRASS, 0.5, 0.5, 0.3, [1.1, y + 1.05, s * 0.52], [0, 0, -Math.PI / 2]); k.ball({ c: 0x1b2a33, r: 0.1, m: 0.6 }, [0.14, 0.36, 0.36], [1.24, y + 1.05, s * 0.52]); });
    return;
  }
  // Open at the front: three quarters of a turned shape that comes to a soft point.
  k.lathe(trim, smooth([[1.85, -1.8], [1.62, -0.6], [1.55, 0.5], [1.25, 1.35], [0.7, 1.95], [0.02, 2.2]]), [-0.3, y, 0], [0, 0, 0.14], [1.08, 1, 0.95], 22, Math.PI / 2 + 0.85, Math.PI * 2 - 1.7);
  if (cls === "sayyadina") k.ring(BRASS, 1.5, 0.12, [0, y + 0.75, 0], [0, 0, 0.14], [1.05, 1, 0.98]);
}

function gear(k: Kit, cls: ClassId, trim: Look) {
  switch (cls) {
    case "sandrider":
      // Maker hooks, crossed on the back.
      k.both((s) => {
        k.limb(STEEL, [-1.9, -0.6, s * 2.2], [-2.3, 8.6, -s * 1.9], 0.17);
        k.hose(STEEL, 0.17, [[-2.3, 8.6, -s * 1.9], [-2.4, 9.7, -s * 2.2], [-1.6, 10.1, -s * 2.4], [-0.9, 9.4, -s * 2.5]]);
      });
      break;
    case "saboteur":
      k.box(WRAP, [1.6, 3.2, 2.7], [-1.9, 3.8, 0], [0, 0, 0], 0.5);
      k.limb(BRASS, [-2.9, 1.8, 0], [-2.9, 7, 0], 0.55, 0.55); k.ring(RUBBER, 0.6, 0.13, [-2.9, 3, 0]); k.ring(RUBBER, 0.6, 0.13, [-2.9, 5.6, 0]);
      k.both((s) => k.tube(GUN, 0.62, 0.62, 0.45, [0.9, 1.6, s * 1.7], [Math.PI / 2, 0, 0], 10));
      break;
    case "trapper":
      k.tube(WOOD, 0.75, 0.6, 3.8, [-1.9, 4.6, 0.8], [0.35, 0, 0.1]);
      for (let i = 0; i < 4; i++) k.limb(IVORY, [-1.8 - (i % 2) * 0.35, 6.2, 0.9 + i * 0.22], [-1.9 - (i % 2) * 0.35, 8.1, 1.5 + i * 0.22], 0.08, 0.08, 5);
      k.ring(STEEL, 1.1, 0.13, [-0.2, 0.7, -2], [Math.PI / 2, 0, 0]);
      break;
    case "sayyadina":
      k.both((s) => k.limb({ c: 0xa8c84a, r: 0.15, glow: 0.35 }, [-1.8, 3, s * 0.85], [-1.8, 5.4, s * 0.85], 0.62, 0.62));
      k.both((s) => { k.tube(BRASS, 0.7, 0.7, 0.4, [-1.8, 2.7, s * 0.85]); k.tube(BRASS, 0.7, 0.7, 0.4, [-1.8, 5.7, s * 0.85]); });
      break;
    case "sandwalker":
      k.limb(WRAP, [-1.8, 5.7, -2], [-1.8, 5.7, 2], 0.7, 0.7);
      k.box(WOOD, [0.9, 1.4, 1], [1.2, 2, 1.3], [0, 0.3, 0], 0.2);
      break;
    case "fedaykin":
      for (let i = 0; i < 4; i++) k.limb(BRASS, [1.55 - i * 0.12, 2.6 + i * 0.6, 0.85 - i * 0.5], [1.7 - i * 0.12, 3.15 + i * 0.6, 0.7 - i * 0.5], 0.13, 0.05, 6);
      k.limb(trim, [-1.2, 5.4, 1.9], [-0.9, 5.4, 2.4], 0.9, 0.7);
  }
}

/** Shoulder cloak: a flared shell that is open at the front, with folds. */
function cloak(k: Kit, cloth: Look, length: number, flare: number, sway: number) {
  const g = new THREE.CylinderGeometry(1.95, flare, length, 48, 12, true, Math.PI / 2 + 0.95, Math.PI * 2 - 1.9), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), down = 0.5 - p.getY(i) / length, a = Math.atan2(z, x);
    const fold = 1 + (0.09 * Math.sin(a * 11) + 0.05 * Math.sin(a * 19 + 1)) * down;
    p.setX(i, x * fold * 0.86); p.setZ(i, z * fold);
    p.setY(i, p.getY(i) + 0.28 * Math.sin(a * 7) * down);
  }
  g.computeVertexNormals();
  k.add(g, { ...cloth, sway }, [0, -length / 2, 0]);
  // A thick rolled collar hides the upper edge.
  k.ring(cloth, 1.85, 0.42, [0, 0, 0], [0, 0, 0.08], [0.86, 1, 1.05]);
}

// ---- Weapons; the grip lies at the origin and the muzzle points along +x ----

function weapon(k: Kit, cls: ClassId, trim: Look) {
  const x = Math.PI / 2;
  const barrel = (from: number, to: number, r: number, y = 0.35, look = GUN) => k.tube(look, r, r, to - from, [(from + to) / 2, y, 0], [0, 0, x], 12);
  const grip = () => k.box(RUBBER, [0.7, 1.5, 0.55], [0, -0.55, 0], [0, 0, -0.25], 0.2);
  switch (cls) {
    case "trooper":
      grip(); k.box(GUN, [4.4, 1.25, 0.95], [1, 0.45, 0]); k.box(trim, [2.4, 0.5, 1.05], [0.7, 0.95, 0]); k.box(GUN, [2.2, 1.2, 0.7], [-2, 0.2, 0], [0, 0, 0.1]);
      k.tube(STEEL, 0.75, 0.75, 1, [1.7, -0.5, 0], [x, 0, 0]); k.box(RUBBER, [2.6, 0.8, 0.85], [4, 0.35, 0]);
      for (const [y, z] of [[0.65, 0], [0.2, 0.26], [0.2, -0.26]]) k.tube(STEEL, 0.17, 0.17, 3.2, [6, y, z], [0, 0, x], 8);
      k.ring(GUN, 0.5, 0.13, [7.2, 0.35, 0], [0, 0, x]); k.box(AMBER, [0.5, 0.12, 0.2], [0.2, 1.25, 0]);
      break;
    case "engineer":
      grip(); k.box(GUN, [3, 1.3, 1.1], [0.6, 0.4, 0]); k.box(WOOD, [2.4, 1.2, 0.8], [-1.8, 0, 0], [0, 0, 0.18]); barrel(1.8, 6.4, 0.34, 0.65, STEEL); barrel(1.8, 6, 0.3, 0.05);
      k.box(trim, [1.8, 0.85, 1.1], [3.8, 0, 0]); for (let i = 0; i < 4; i++) k.tube(RED, 0.14, 0.14, 0.7, [0.1 + i * 0.42, 0.55, 0.68], [0, 0, 0], 8);
      break;
    case "recon":
      grip(); k.box(GUN, [4.6, 1, 0.8], [0.8, 0.35, 0]); k.box(GUN, [2.8, 1.1, 0.65], [-2.6, 0.05, 0], [0, 0, 0.12]); k.box(trim, [1.5, 0.35, 0.7], [-2.6, 0.75, 0], [0, 0, 0.12]);
      barrel(3, 10.4, 0.22, 0.45, STEEL); barrel(9.6, 11, 0.36, 0.45); k.tube(GUN, 0.42, 0.42, 2.6, [1, 1.4, 0], [0, 0, x]); k.tube(GUN, 0.6, 0.42, 0.7, [2.6, 1.4, 0], [0, 0, x]);
      k.ball(RED, [0.1, 0.42, 0.42], [2.95, 1.4, 0]); k.box(GUN, [0.4, 0.5, 0.3], [1, 0.95, 0]); k.both((s) => k.limb(STEEL, [6.4, 0.2, s * 0.15], [5.2, -0.5, s * 0.35], 0.1, 0.1, 6));
      break;
    case "incinerator":
      grip(); k.tube(GUN, 0.75, 0.75, 4, [1.2, 0.3, 0], [0, 0, x]); k.tube(trim, 0.85, 0.85, 1.2, [1.6, 0.3, 0], [0, 0, x]); barrel(3, 6.4, 0.38, 0.3, STEEL);
      k.lathe(GUN, [[0.4, 0], [0.75, 0.9], [0.7, 1.3]], [6.2, 0.3, 0], [0, 0, -x]); k.limb(BRASS, [3, 1, 0], [6.7, 1.05, 0], 0.13); k.ball({ c: 0x6fc4ff, glow: 3 }, [0.45, 0.24, 0.24], [7.2, 1.05, 0]);
      k.hose(RUBBER, 0.3, [[-0.6, 0.2, 0], [-2.2, -1.2, 0.6], [-4.6, -1.8, 1], [-6.6, -1.4, 0.6]]);
      break;
    case "commander":
      grip(); k.box(GUN, [2.8, 1.1, 0.8], [0.6, 0.45, 0]); k.box(BRASS, [2, 0.3, 0.86], [0.6, 0.9, 0]); k.box(GUN, [0.6, 2, 0.5], [1, -0.8, 0], [0, 0, 0.12]); barrel(2, 4, 0.24, 0.5, STEEL);
      k.box(GUN, [1, 0.5, 0.5], [1, 1.3, 0]); k.ball(RED, [0.1, 0.18, 0.18], [1.52, 1.3, 0]);
      break;
    case "fedaykin": blade(k, 5); break;
    case "sandrider":
      k.box(WOOD, [2.2, 0.9, 0.6], [-0.9, -0.1, 0], [0, 0, 0.35], 0.25); k.box(BRASS, [1.2, 0.8, 0.85], [0.4, 0.35, 0]);
      k.both((s) => k.tube(STEEL, 0.3, 0.3, 3.2, [2.5, 0.45, s * 0.3], [0, 0, x], 10)); k.box(WRAP, [1.4, 0.7, 1], [2, 0.15, 0]);
      break;
    case "saboteur":
      k.tube(GUN, 1.15, 1.25, 0.55, [1.1, 0.5, 0], [0, 0, 0], 10); k.tube(BRASS, 0.75, 0.75, 0.3, [1.1, 0.9, 0]); k.ball(RED, 0.24, [1.1, 1.1, 0]);
      for (let i = 0; i < 4; i++) k.box(STEEL, [0.6, 0.25, 0.4], [1.1 + Math.cos(i * x) * 1.3, 0.35, Math.sin(i * x) * 1.3], [0, -i * x, 0]);
      break;
    case "sandwalker":
      grip(); k.limb(WOOD, [-3.2, -0.5, 0], [1.6, 0.3, 0], 0.55, 0.45); barrel(1, 10, 0.17, 0.5, STEEL); k.box(GUN, [2, 0.8, 0.6], [0.8, 0.5, 0]);
      for (const at of [2.6, 3.1, 3.6, 5.6, 6]) k.ring(WRAP, 0.27, 0.15, [at, 0.45, 0], [0, 0, x]); k.tube(BRASS, 0.3, 0.3, 2, [1, 1.25, 0], [0, 0, x]); k.ball(BLUE, [0.08, 0.22, 0.22], [2, 1.25, 0]);
      break;
    case "sayyadina":
      grip(); k.tube(BRASS, 0.55, 0.55, 2.6, [0.9, 0.3, 0], [0, 0, x]); barrel(2, 5.4, 0.22, 0.3, STEEL); k.lathe(BRASS, [[0.2, 0], [0.62, 0.8], [0.5, 1]], [5.2, 0.3, 0], [0, 0, -x]);
      k.ball({ c: 0xa8c84a, r: 0.15, glow: 0.6 }, 0.7, [0.6, 1.2, 0]); k.hose(RUBBER, 0.2, [[-0.4, 0.2, 0], [-2, -1, 0.5], [-4, -1.4, 0.4], [-5.6, -0.6, 0.2]]);
      break;
    case "trapper":
      grip(); k.limb(WOOD, [-2.6, -0.2, 0], [4.6, 0.35, 0], 0.5, 0.35); k.box(BRASS, [0.7, 0.7, 0.9], [4, 0.4, 0]);
      k.both((s) => { k.hose(STEEL, 0.2, [[4.3, 0.45, 0], [4.5, 0.45, s * 1.8], [3.7, 0.45, s * 3.4], [2.9, 0.45, s * 4.1]]); k.limb(IVORY, [2.9, 0.45, s * 4.1], [0.7, 0.6, 0], 0.05, 0.05, 5); });
      k.limb(IVORY, [0.7, 0.75, 0], [5.8, 0.75, 0], 0.1); k.ball(RED, 0.32, [6, 0.75, 0]);
  }
}

/** Crysknife: a milky curved tooth of the worm. */
function blade(k: Kit, length: number) {
  k.limb(WRAP, [-0.7, 0, 0], [0.9, 0.1, 0], 0.32, 0.3); k.box(BRASS, [0.3, 1.1, 0.7], [1, 0.12, 0]);
  k.plate({ ...IVORY, glow: 0.12 }, [[1, -0.35], [length * 0.55, -0.4], [length + 0.8, 0.7], [length * 0.6, 0.3], [1, 0.3]], 0.13, [0, 0.1, 0]);
}

/** Where the hands hold the weapon, relative to the shoulders. */
function hold(cls: ClassId): { grip: V3; left: V3 } {
  switch (cls) {
    case "fedaykin": return { grip: [4, -1, 1.7], left: [3.4, -2, -1.5] };
    case "saboteur": return { grip: [3.4, -1.6, 1], left: [4, -1.9, -0.8] };
    case "sandrider": case "commander": return { grip: [4.6, -0.6, 0.8], left: [4.1, -1.3, 0] };
    case "recon": case "sandwalker": return { grip: [2.7, -1, 1.1], left: [6.8, -0.9, 0.7] };
    case "incinerator": return { grip: [2.6, -2, 1.3], left: [6, -1.9, 0.9] };
    default: return { grip: [2.8, -1.3, 1.1], left: [6.2, -1.2, 0.7] };
  }
}

function arms(k: Kit, hark: boolean, cls: ClassId, main: Look, trim: Look) {
  const { grip, left } = hold(cls), glove: Look = hark ? GUN : WOOD, width = hark ? 2.7 : 1.95;
  for (const [s, hand] of [[1, grip], [-1, left]] as const) {
    const shoulder: V3 = [0, -0.4, s * width], wrist: V3 = [hand[0] - 0.5, hand[1] - 0.45, hand[2]];
    const elbow: V3 = [(shoulder[0] + wrist[0]) / 2 - 0.5, (shoulder[1] + wrist[1]) / 2 - 1.5, (shoulder[2] + wrist[2]) / 2 + s * 0.8];
    k.limb(hark ? RUBBER : main, shoulder, elbow, hark ? 1.05 : 0.82, hark ? 0.8 : 0.62);
    k.limb(hark ? main : WRAP, elbow, wrist, hark ? 0.98 : 0.66, hark ? 0.72 : 0.5);
    if (hark) k.ball(trim, 0.92, elbow);
    k.ball(glove, [0.72, 0.62, 0.6], hand[0] === grip[0] ? [grip[0], grip[1] - 0.45, grip[2]] : [left[0], left[1] - 0.25, left[2]]);
  }
  if (cls === "fedaykin") k.limb(GUN, [left[0], left[1], left[2]], [left[0] + 1.8, left[1] + 0.3, left[2]], 0.24, 0.16);
}

const BARREL: Partial<Record<ClassId, number>> = { trooper: 7.6, engineer: 6.6, recon: 11, incinerator: 7.6, commander: 4.2, sandrider: 4.2, sandwalker: 10, sayyadina: 6.2 };

export class Soldier {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private torso: THREE.Group;
  private legs: { hip: THREE.Group; knee: THREE.Group }[] = [];
  private arms: THREE.Group;
  private gun: THREE.Group;
  private cloak: THREE.Group | null = null;
  private jets: THREE.Mesh[] = [];
  private shield: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private shade: THREE.Mesh;
  private walk = Math.random() * 6;
  private faded = false;
  private lean = 0;
  /** 1 right after an attack, fading to 0. */
  private kick = 0;
  /** Smoothed facing. */
  private yaw = 0;

  constructor(readonly cls: ClassId, faction: Faction) {
    const hark = faction === "harkonnen", tint = TRIM[cls] ?? 0x777777;
    const armour: Look = { c: cls === "commander" ? 0x24262c : 0x3a4049, r: 0.46, m: 0.6 };
    const trim: Look = hark ? { c: tint, r: 0.5, m: cls === "commander" ? 0.9 : 0.35 } : { c: tint, r: 0.95 };
    const suit = suitOf(cls), main = hark ? armour : suit;
    this.root.add(this.body);
    this.shade = contact(this.root, 7);
    for (const side of [-1, 1]) {
      const hip = pivot(this.body, 0, HIP, side * (hark ? 1.35 : 1));
      mesh(hip, `${cls}-thigh`, (k) => (hark ? harkLeg(k, armour, trim) : fremenLeg(k, suit, trim)));
      const knee = pivot(hip, 0.1, -3.25, 0);
      mesh(knee, `${cls}-shin`, (k) => (hark ? harkShin(k, armour, trim) : fremenShin(k, suit)));
      this.legs.push({ hip, knee });
    }
    this.torso = pivot(this.body, 0, HIP, 0);
    mesh(this.torso, `${cls}-torso`, (k) => (hark ? harkTorso(k, cls, armour, trim) : fremenTorso(k, cls, suit, trim)));
    this.arms = pivot(this.torso, 0, SHOULDER, 0);
    mesh(this.arms, `${cls}-arms`, (k) => arms(k, hark, cls, main, trim));
    const g = hold(cls).grip;
    this.gun = pivot(this.arms, ...g);
    mesh(this.gun, `${cls}-weapon`, (k) => weapon(k, cls, trim));
    if (!hark || cls === "commander") {
      this.cloak = pivot(this.torso, -0.35, 5.9, 0);
      const long = cls === "sayyadina" ? 11.4 : cls === "saboteur" || cls === "sandrider" ? 6.6 : 9.8;
      const cloth: Look = cls === "commander" ? { c: 0x5a1512, r: 0.9 } : { c: new THREE.Color(tint).lerp(new THREE.Color(0xa98a5c), 0.45).getHex(), r: 1 };
      mesh(this.cloak, `${cls}-cloak`, (k) => cloak(k, cloth, long, cls === "commander" ? 3.8 : 3.2, 0.8));
    }
    if (hark) for (const s of [-1, 1]) {
      const j = new THREE.Mesh(FLAME_SHAPE, FLAME);
      j.position.set(-2.9, 0.8, s * 1.75); j.visible = false;
      this.torso.add(j);
      this.jets.push(j);
    }
    this.shield = new THREE.Mesh(BUBBLE, SHIELD.clone());
    this.shield.material.uniforms.uPost = uPost;
    this.shield.position.y = 8.4;
    this.shield.renderOrder = 4;
    this.root.add(this.shield);
  }

  attack() { this.kick = 1; }
  /** Where the barrel ends, in world space. */
  muzzle(): THREE.Vector3 { return this.gun.localToWorld(new THREE.Vector3(BARREL[this.cls] ?? 5, 0.4, 0)); }

  update(p: PlayerView, dt: number, time: number, speed: number, moveAngle: number) {
    this.root.position.set(p.x, p.z, p.y);
    settle(this.shade, p.x, p.y, p.z, 7);
    if (p.camo || p.riding) this.shade.visible = false;
    const diff = Math.atan2(Math.sin(p.aim - this.yaw), Math.cos(p.aim - this.yaw));
    this.yaw += diff * Math.min(1, dt * 18);
    this.body.rotation.y = -this.yaw;
    this.walk += dt * Math.min(speed, 130) * 0.105;
    const free = p.air || p.ski || p.riding;
    const stride = free ? 0 : Math.min(1, speed / 60);
    const ahead = Math.cos(moveAngle - p.aim), way = ahead < -0.3 ? -1 : 1;
    this.legs.forEach(({ hip, knee }, i) => {
      const a = this.walk * way + i * Math.PI;
      // Skis: both knees bent; in the air the legs trail; on the worm they brace.
      const h = p.ski ? 1.05 - i * 0.5 : p.riding ? 0.7 - i * 0.9 : p.air ? 0.15 - i * 0.55 : Math.sin(a) * stride * 0.72 + stride * 0.12;
      const n = p.ski ? -1.35 + i * 0.35 : p.riding ? -0.75 : p.air ? -0.55 - i * 0.35 : -Math.max(0, Math.cos(a)) * stride * 1.15 - 0.06;
      const k = Math.min(1, dt * (free ? 9 : 22));
      hip.rotation.z += (h - hip.rotation.z) * k;
      knee.rotation.z += (n - knee.rotation.z) * k;
    });
    const breath = Math.sin(time * 1.9 + this.root.id);
    this.body.position.y = p.ski ? -1.9 : p.riding ? -0.8 : Math.abs(Math.cos(this.walk)) * stride * 0.55 - stride * 0.35;
    const lean = p.ski ? -0.5 : p.air ? -0.22 : -stride * 0.13 * way;
    this.lean += (lean - this.lean) * Math.min(1, dt * 9);
    this.torso.rotation.z = this.lean;
    this.torso.rotation.y = Math.sin(this.walk) * stride * 0.09;
    this.torso.scale.y = 1 + breath * 0.006;
    this.kick *= Math.exp(-11 * dt);
    const stab = this.cls === "fedaykin";
    this.arms.rotation.z = p.pitch - this.lean + (stab ? -0.5 : 0.09) * this.kick + breath * 0.012;
    this.arms.position.x = (stab ? 2.2 : -0.75) * this.kick;
    if (this.cloak) this.cloak.rotation.z = -Math.min(0.75, speed * 0.0042) * Math.max(0.15, ahead) - (p.air ? 0.3 : 0) + Math.sin(time * 5 + this.walk) * 0.03 - this.lean * 0.6;
    for (const j of this.jets) { j.visible = p.air; j.scale.set(1, 1 + Math.sin(time * 50 + j.position.z) * 0.25 + Math.random() * 0.2, 1); }
    this.shield.visible = p.shield;
    if (p.shield) {
      const u = this.shield.material.uniforms;
      u.uTime.value = time;
      u.uColor.value.set(p.over ? 0xffb03a : 0x2f8fff);
      u.uPower.value = p.over ? 1.6 : 1;
    }
    if (p.camo !== this.faded) this.fade(p.camo);
  }

  private fade(on: boolean) {
    this.faded = on;
    this.body.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o.material === FLAME) return;
      o.material = on ? GHOST : o.userData.solid ?? o.material;
      o.castShadow = !on;
    });
  }

  dispose() { this.shield.material.dispose(); }
}

const GHOST = new THREE.MeshStandardMaterial({ color: 0xd8a868, transparent: true, opacity: 0.2, roughness: 1 });
const FLAME_SHAPE = new THREE.ConeGeometry(0.75, 5.5, 12, 1, true).rotateX(Math.PI).translate(0, -2.7, 0);
const FLAME = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  uniforms: { uPost },
  vertexShader: "varying float h; void main() { h = -position.y / 5.5; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
  fragmentShader: "varying float h;" + DISPLAY + "void main() { gl_FragColor = vec4(display(mix(vec3(0.7, 1.3, 2.4), vec3(2.0, 0.7, 0.15), smoothstep(0.1, 0.7, h))), (1.0 - h) * 0.85); }",
});
const BUBBLE = new THREE.SphereGeometry(10.5, 40, 28);
/** Holtzman shield: bright at the rim, with hexagon cells and waves running over it. */
const SHIELD = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: { uPost, uTime: { value: 0 }, uPower: { value: 1 }, uColor: { value: new THREE.Color(0x2f8fff) } },
  vertexShader: `varying vec3 vN, vV, vP;
    void main() { vP = position; vec4 m = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -m.xyz; gl_Position = projectionMatrix * m; }`,
  fragmentShader: `varying vec3 vN, vV, vP; uniform float uTime, uPower; uniform vec3 uColor; ${DISPLAY}
    float cell(vec2 p) {
      vec2 r = vec2(1.0, 1.732), a = mod(p, r) - r * 0.5, b = mod(p - r * 0.5, r) - r * 0.5, g = abs(dot(a, a) < dot(b, b) ? a : b);
      return 0.5 - max(dot(g, normalize(r)), g.x);
    }
    void main() {
      float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.6);
      vec2 q = vec2(atan(vP.z, vP.x) * 3.82, vP.y * 0.48);
      float edge = 1.0 - smoothstep(0.0, 0.07, cell(q));
      float wave = 0.5 + 0.5 * sin(vP.y * 0.9 - uTime * 5.0 + sin(vP.x * 0.6 + uTime));
      gl_FragColor = vec4(display(uColor * (1.0 + 0.5 * rim)), min(0.9, (rim * 0.85 + edge * (0.12 + 0.25 * wave) + 0.06) * uPower));
      #include <colorspace_fragment>
    }`,
});
