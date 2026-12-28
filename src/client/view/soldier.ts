import * as THREE from "three";
import type { ClassId, Faction } from "../../shared/config.ts";
import type { PlayerView } from "../../shared/protocol.ts";
import { face, type Face } from "./face.ts";
import { DISPLAY, uPost } from "./post.ts";
import { Clay, noise, ramp } from "./sculpt.ts";
import { BALL, HIP, SHIN, THIGH, bend, foot, run, sneak, unsteady, type Foot, type Gait } from "./gait.ts";
import { ground, isRock } from "../../shared/map.ts";
import { bone, contact, mesh, pivot, settle, skin, type Kit, type Look, type V3, type Weigh } from "./kit.ts";

// Ten units are about a metre: legs 8.7, shoulders at 14, crown at 17.4.
/** Height of the shoulders above the hip; the arms and the weapon turn around it. */
const SHOULDER = 5.3;
/** Middle of the head above the hip. */
const HEAD = 7.65;
/** Where the back bends, above the hip. */
const CHEST = 2.3;

// ---- The skeleton: where bones meet, the body bends smoothly instead of coming apart ----

const share = (a: number, b: number, v: number) => { const k = Math.max(0, Math.min(1, (v - a) / (b - a))); return k * k * (3 - 2 * k); };
/** Leg around the hip: thigh, shin, foot, toes. */
const KNEE: V3 = [0.05, -THIGH, 0], FOOT: V3 = [0, -THIGH - SHIN, 0], TOES: V3 = [BALL, -THIGH - SHIN - 0.45, 0];
const LEG: Weigh = (x, y) => {
  const foot = share(FOOT[1] + 0.95, FOOT[1] + 0.3, y);
  if (foot > 0) { const toes = share(TOES[0] - 0.3, TOES[0] + 0.3, x) * foot; return [1, 1 - foot, 2, foot - toes, 3, toes]; }
  const shin = share(KNEE[1] + 0.65, KNEE[1] - 0.65, y);
  return [0, 1 - shin, 1, shin];
};
/** Trunk around the hip: pelvis, back, chest, head. */
const TRUNK: Weigh = (_x, y) => {
  const chest = share(CHEST - 1.5, CHEST + 1.3, y), pelvis = share(1.1, -0.9, y), head = share(5.8, 7.4, y) * 0.6;
  return [0, pelvis, 1, (1 - pelvis) * (1 - chest), 2, chest * (1 - pelvis) * (1 - head), 3, chest * (1 - pelvis) * head];
};
const thigh: Weigh = () => [0, 1], shin: Weigh = () => [1, 1], patella: Weigh = () => [0, 0.5, 1, 0.5];
/** Cloak around its collar: four bones from top to hem. */
const CAPE = 4;
const cape = (length: number): Weigh => (_x, y) => {
  const at = Math.max(0, Math.min(CAPE - 1, (-y / length) * CAPE - 0.5)), i = Math.min(CAPE - 2, Math.floor(at));
  return [i, 1 - (at - i), i + 1, at - i];
};
/** Distance of a point from the line between two others. */
function offLine(x: number, y: number, z: number, a: V3, b: V3) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], t = Math.max(0, Math.min(1, ((x - a[0]) * d[0] + (y - a[1]) * d[1] + (z - a[2]) * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2)));
  return Math.hypot(x - a[0] - d[0] * t, y - a[1] - d[1] * t, z - a[2] - d[2] * t);
}
/** Arm around the shoulders: upper arm, forearm and hand, starting at bone `first`. */
const arm = (first: number, shoulder: V3, elbow: V3, wrist: V3): Weigh => {
  const d = new THREE.Vector3(...wrist).sub(new THREE.Vector3(...elbow)).normalize();
  return (x, y, z) => {
    const fore = share(-0.7, 0.7, offLine(x, y, z, shoulder, elbow) - offLine(x, y, z, elbow, wrist));
    const hand = share(-0.35, 0.15, (x - wrist[0]) * d.x + (y - wrist[1]) * d.y + (z - wrist[2]) * d.z) * fore;
    return [first, 1 - fore, first + 1, fore - hand, first + 2, hand];
  };
};

const STEEL: Look = { c: 0x5b5e62, r: 0.36, m: 0.9 }, GUN: Look = { c: 0x1d1f22, r: 0.45, m: 0.7 }, RUBBER: Look = { c: 0x121315, r: 0.72 };
const BRASS: Look = { c: 0x7d6233, r: 0.42, m: 0.9 }, WRAP: Look = { c: 0x7a6547, r: 0.95 }, WOOD: Look = { c: 0x3a281a, r: 0.75 };
const IVORY: Look = { c: 0xb8a985, r: 0.45 }, AMBER: Look = { c: 0xff5200, glow: 0.45 }, RED: Look = { c: 0xff1204, glow: 0.5 };

/** Colour of the class, worn as armour paint by the Harkonnen and as cloth by the Fremen. */
const TRIM: Partial<Record<ClassId, number>> = {
  trooper: 0x40110f, engineer: 0x65411a, recon: 0x1f2f3e, incinerator: 0x56210e, commander: 0x6a5630,
  fedaykin: 0x5f2a1c, sandrider: 0x8d683a, saboteur: 0x37322b, sandwalker: 0x9c8661, sayyadina: 0x2f4660, trapper: 0x565534,
};
/** Build of the class: breadth and height. */
const BUILD: Partial<Record<ClassId, [number, number]>> = {
  trooper: [1.04, 1], engineer: [1.08, 0.95], recon: [0.93, 1.02], incinerator: [1.17, 1.04], commander: [0.96, 1.03],
  fedaykin: [1.03, 1], sandrider: [0.98, 1.01], saboteur: [0.92, 0.94], sandwalker: [0.95, 1.04], sayyadina: [0.9, 1], trapper: [1.08, 0.98],
};
const FACES: Partial<Record<ClassId, Face>> = {
  commander: { skin: 0xb09484, hair: 0x4a4038, eye: 0x5a7078, jaw: 0.96, bone: 1.15, age: 0.7, lips: 0x74423e, scar: true },
  engineer: { skin: 0x9a6a50, hair: 0x35200f, eye: 0x3a2814, jaw: 1.12, bone: 1.1, stubble: 0.75, moustache: true, age: 0.5 },
  fedaykin: { skin: 0x74482f, hair: 0x0d0a08, eye: 0x1d5fd0, jaw: 1.05, bone: 1.05, stubble: 0.6, paint: 0x120d0a, scar: true },
  sandrider: { skin: 0x845638, hair: 0x2a1a0e, eye: 0x1d5fd0, stubble: 0.5 },
  sandwalker: { skin: 0x5a3724, hair: 0x8d857a, eye: 0x1d5fd0, bone: 1.1, age: 1, beard: 0.45, moustache: true },
  sayyadina: { skin: 0x8a5a3e, hair: 0x0e0a0a, eye: 0x1d5fd0, jaw: 0.86, bone: 0.72, lips: 0x6a2a28 },
  trapper: { skin: 0x6e452d, hair: 0x1c120b, eye: 0x1d5fd0, jaw: 1.12, bone: 1.15, age: 0.6, beard: 0.3, moustache: true },
};

/** Creases of cloth that hangs or is drawn together. */
const folds = (depth: number, wide: number, lean = 0.5) => (x: number, y: number, z: number) => {
  const bend = noise(x * 0.8 + 3, y * 0.6, z * 0.8) * 5;
  return (Math.sin((y + z * lean) * wide + bend) * 0.6 + (noise(x * 1.7, y * 1.7, z * 1.7) - 0.5) * 1.4) * depth;
};
/** Folds that run down from the shoulders. */
const drape = (depth: number, count: number) => (x: number, y: number, z: number) =>
  Math.sin(Math.atan2(z, x) * count + noise(x * 0.5, y * 0.5, z * 0.5) * 5) * depth * ramp(6, 3.5, y) + (noise(x * 1.5, y, z * 1.5) - 0.5) * depth;

// ---- House Harkonnen: dark hard plates over a padded suit ----

function harkLeg(k: Kit, armour: Look, trim: Look) {
  const suit = new Clay(RUBBER, 0.25).bone([0, 0.1, 0], [0.05, -THIGH, 0], 1, 0.68).press((_x, y) => Math.sin(y * 7) * 0.05);
  const plate = new Clay(armour, 0.213, 0.5).ball([0.22, -1.5, 0], [0.98, 1.75, 1.02], 0.1);
  plate.carve((c) => c.block([-1.05, -1.6, 0], [1.5, 5, 3], 0.1, 0.1).block([0.5, -0.55, 0], [3, 0.09, 3], 0.02, 0.06, [0, 0, -0.25]));
  const stripe = new Clay(trim, 0.2, 0.6).ball([0.36, -1.75, 0], [0.96, 1.15, 0.5], 0.1).carve((c) => c.block([-0.6, -1.7, 0], [2.6, 4, 3], 0.05, 0.05));
  k.on(LEG).clay(suit.under(plate)).on(thigh).clay(plate, stripe);
}
function harkShin(k: Kit, armour: Look, trim: Look) {
  const suit = new Clay(RUBBER, 0.25).bone([0, 0, 0], [-0.08, -3.4, 0], 0.68, 0.5);
  const cap = new Clay(trim, 0.188, 0.6).ball([0.32, 0.05, 0], [0.55, 0.72, 0.62], 0.1).carve((c) => c.block([-0.4, 0, 0], [1.2, 3, 3], 0.05, 0.05));
  const greave = new Clay(armour, 0.213, 0.5).bone([-0.02, -1.1, 0], [0, -2.95, 0], 0.84, 0.66, 0.1).bone([0.5, -0.8, 0], [0.48, -2.9, 0], 0.2, 0.2, 0.3);
  greave.carve((c) => c.block([0, -0.42, 0], [3, 0.5, 3], 0.1, 0.1, [0, 0, 0.35]).block([0, -2.3, 0], [3, 0.08, 3], 0.02, 0.06));
  k.on(LEG, KNEE).clay(suit.under(greave)).on(patella, KNEE).clay(cap).on(shin, KNEE).clay(greave.under(cap));
}
/** Boot around the ankle: heel, instep, toe cap and a thick tread. */
function harkBoot(k: Kit, armour: Look) {
  const boot = new Clay({ ...RUBBER, r: 0.6 }, 0.2).bone([-0.05, 0.85, 0], [-0.05, -0.05, 0], 0.62, 0.6, 0.25).bone([0.1, 0, 0], [1.25, -0.25, 0], 0.55, 0.42, 0.3);
  boot.carve((c) => c.block([0, -1.3, 0], [6, 1, 4], 0.02, 0.03));
  const sole = new Clay(RUBBER, 0.2).block([0.42, -0.61, 0], [2.35, 0.36, 1], 0.16, 0.05);
  const toe = new Clay(armour, 0.188, 0.7).ball([1.28, -0.3, 0], [0.6, 0.48, 0.62], 0.1).carve((c) => c.block([0.6, -0.25, 0], [0.9, 2, 2], 0.05, 0.05).block([1, -1.25, 0], [3, 1.1, 3], 0.05, 0.05));
  k.on(LEG, FOOT).clay(boot, sole, toe);
}

function harkTorso(k: Kit, cls: ClassId, armour: Look, trim: Look) {
  const officer = cls === "commander", stout = cls === "incinerator" || cls === "engineer";
  const suit = new Clay(RUBBER, 0.25).ball([-0.05, 0.1, 0], [1.15, 1.05, 1.55], 0.4).ball([0, 1.9, 0], [stout ? 1.3 : 1.15, 1.6, stout ? 1.65 : 1.48], 0.5).bone([-0.15, 5.1, -1.6], [-0.15, 5.1, 1.6], 0.72, 0.72, 0.5).bone([-0.2, 5.3, 0], [-0.25, 6.7, 0], 0.85, 0.68, 0.4);
  suit.press((_x, y) => (y > 0.9 && y < 3 ? Math.sin(y * 9) * 0.07 : y > 5.8 ? Math.sin(y * 13) * 0.05 : 0));
  // Breastplate: one broad angular shell with a keel and seams, the class colour across its upper part.
  const plate = (look: Look, grow: number, edge: number) => new Clay(look, 0.16, edge).block([0.02, 4, 0], [2.7 + grow, 3 + grow, 3.5 + grow], 0.42, 0.1).bone([1.05 + grow / 2, 4.9, 0], [1.02 + grow / 2, 2.8, 0], 0.32, 0.25, 0.6);
  const neck = (c: Clay) => c.ball([0.1, 6.15, 0], [1.05, 0.95, 1.05], 0.12).pair((s) => c.ball([0, 5.05, s * 2.45], [1.25, 1.35, 1], 0.15).block([0.9, 2.3, s * 1.75], [4, 2.6, 0.9], 0.2, 0.15, [s * -0.35, 0, 0]));
  const chest = plate(armour, 0, 0.45).carve((c) => {
    neck(c).block([0, 2, 0], [5, 0.9, 5], 0.1, 0.15).block([1.4, 3.35, 0], [1.2, 0.07, 3], 0.02, 0.05).block([1.4, 2.95, 0], [1.2, 0.07, 3], 0.02, 0.05);
  });
  const crest = plate(trim, 0.14, 0.5).carve((c) => {
    neck(c).block([-0.95, 4, 0], [2.9, 6, 6], 0.05, 0.05).block([1, 2.7, 0], [4, 2.6, 6], 0.05, 0.05);
    c.pair((s) => c.block([1.2, 3.85, s * 1.2], [3, 0.8, 2.4], 0.05, 0.05, [s * -0.32, 0, 0])).block([1.6, 5, 0], [2, 0.06, 5], 0.01, 0.04);
  });
  // Tassets and belt over the hips.
  const waist = new Clay(armour, 0.213, 0.5).ball([0, 0.15, 0], [1.3, 0.9, 1.65], 0.1);
  waist.carve((c) => c.block([0, -0.95, 0], [4, 1, 1.5], 0.3, 0.25).block([0, 1.2, 0], [5, 0.9, 5], 0.1, 0.1).pair((s) => c.block([0.6, 0, s * 0.8], [4, 4, 0.09], 0.02, 0.05)));
  const belt = new Clay({ c: 0x17130f, r: 0.65 }, 0.188).loop([0, 0.95, 0], 1.28, 1.55, 0.25).block([1.32, 0.95, 0], [0.3, 0.55, 0.8], 0.08, 0.05);
  belt.pair((s) => belt.block([0.95, 0.6, s * 1.25], [0.6, 0.9, 0.8], 0.14, 0.05, [0, -s * 0.65, 0]).block([-0.7, 0.6, s * 1.45], [0.8, 0.85, 0.55], 0.14, 0.05, [0, s * 0.45, 0]));
  k.clay(suit.under(chest, waist), chest.under(crest), crest, waist.under(belt), belt);
  k.box(BRASS, [0.12, 0.3, 0.45], [1.5, 0.95, 0]);
  // Three overlapping plates on each shoulder.
  k.both((s) => {
    const wide = officer ? 0.88 : 1;
    for (let i = 2; i >= 0; i--) {
      const p = new Clay(i ? armour : trim, 0.188, 0.6).ball([-0.08, SHOULDER - 0.2 - i * 0.5, s * (2.05 + i * 0.05)], [(1.12 - i * 0.07) * wide, (1.0 - i * 0.05) * wide, (0.98 - i * 0.05) * wide], 0.1, [s * 0.35, 0, 0]);
      p.carve((c) => c.block([0, SHOULDER - 1.35 - i * 0.6, s * 2], [4, 1.9, 5], 0.1, 0.08, [s * 0.25, 0, 0]).ball([0, 4.6, s * 1.1], [1.1, 1.5, 1], 0.1));
      k.clay(p);
    }
  });
  if (cls === "engineer") {
    const apron = new Clay({ c: 0x3a2717, r: 0.78 }, 0.213).ball([0.2, 2.3, 0], [1.42, 2.7, 1.62], 0.1).carve((c) => c.block([-0.75, 2, 0], [3, 7, 5], 0.05, 0.05)).press(folds(0.05, 2, 0.2));
    k.clay(apron);
    k.both((s) => k.hose({ c: 0x2c1c10, r: 0.8 }, 0.13, [[1.35, 4.2, s * 0.8], [0.9, 5.6, s * 1.05], [-0.6, 5.7, s * 0.9]]));
    for (const [z, h] of [[-0.5, 1], [-0.15, 1.3], [0.3, 0.8]]) k.limb(STEEL, [1.62, 1.9, z], [1.6, 1.9 + h, z], 0.07, 0.07, 6);
    k.clay(new Clay({ c: 0x2c1c10, r: 0.8 }, 0.175).block([1.55, 1.75, -0.1], [0.4, 0.8, 1.4], 0.12, 0.05));
  }
  if (cls === "trooper") k.clay(new Clay({ c: 0x231c14, r: 0.8 }, 0.175).block([1.55, 3.05, 0], [0.45, 0.95, 0.55], 0.1).block([1.45, 3.05, 0.65], [0.45, 0.95, 0.55], 0.1).block([1.45, 3.05, -0.65], [0.45, 0.95, 0.55], 0.1));
  if (cls === "incinerator") {
    // Pressure gauge and feed lines over a scorched chest.
    k.tube(GUN, 0.4, 0.45, 0.3, [1.72, 3.4, 0.5], [0, 0, -Math.PI / 2]); k.ball({ c: 0xc9b58a, r: 0.2, glow: 0.05 }, [0.05, 0.32, 0.32], [1.88, 3.4, 0.5]); k.box(RED, [0.04, 0.25, 0.04], [1.94, 3.48, 0.5], [0.5, 0, 0]);
    k.hose(RUBBER, 0.2, [[-1.4, 4.8, 1], [0.2, 5.7, 1.35], [1.5, 4.9, 1.15], [1.7, 3.7, 0.5]]);
  }
  k.box(cls === "incinerator" ? RED : AMBER, [0.05, 0.07, 0.42], [1.62, 3.62, officer ? 0.9 : -0.75], [0, 0.35, 0]);
  if (!officer) backpack(k, cls, armour, trim);
}

function backpack(k: Kit, cls: ClassId, armour: Look, trim: Look) {
  const burn = cls === "incinerator", fat = burn ? 0.82 : 0.56, tank: Look = burn ? { ...trim, r: 0.45, m: 0.5 } : { c: 0x33373c, r: 0.42, m: 0.75 };
  const pack = new Clay(armour, 0.213, 0.5).block([-1.85, 4.1, 0], [1.1, 3, 2], 0.3).block([-2.3, 4.7, 0], [0.7, 1.1, 1.2], 0.25);
  pack.carve((c) => { for (let i = 0; i < 4; i++) c.block([-2.65, 4.45 + i * 0.2, 0], [0.3, 0.09, 0.9], 0.02, 0.03); });
  k.clay(pack);
  k.both((s) => {
    const z = s * (0.85 + fat * 0.55), b = new Clay(tank, 0.2, 0.5).bone([-2.35, 3, z], [-2.35, 5.1, z], fat, fat, 0.1);
    b.carve((c) => c.block([-2.35, 3.6, z], [3, 0.07, 3], 0.02, 0.05).block([-2.35, 4.6, z], [3, 0.07, 3], 0.02, 0.05));
    k.clay(b);
    k.lathe(GUN, [[0.52, -0.75], [0.3, -0.1], [0.36, 0.4]], [-2.35, 2.05, z]); k.tube(BRASS, 0.13, 0.16, 0.4, [-2.35, 5.1 + fat + 0.1, z]);
    k.hose(RUBBER, 0.11, [[-2.35, 5.4 + fat, z], [-1.9, 5.8 + fat * 0.5, z * 0.8], [-1.2, 5.7, z * 0.6]]);
  });
  if (cls === "engineer") {
    k.clay(new Clay({ c: 0x4c3a22, r: 0.92 }, 0.225).bone([-2.4, 6.1, -1.3], [-2.4, 6.1, 1.3], 0.5, 0.5).press(folds(0.05, 3)));
    k.limb(STEEL, [-2.75, 3.4, 1.7], [-2.6, 6.8, 1.75], 0.13); k.box(STEEL, [0.4, 0.5, 0.9], [-2.6, 6.95, 1.75], [0, 0, 0], 0.1);
  }
  if (cls === "recon") k.limb(GUN, [-2.1, 5.4, -0.9], [-2.6, 10.4, -1.1], 0.05, 0.02, 5);
}

/** Head of the class; the origin is the middle of the skull. */
function harkHead(k: Kit, cls: ClassId, armour: Look, trim: Look) {
  const f = FACES[cls], turned = -Math.PI / 2;
  if (cls === "commander") {
    face(k, f!, [0, 0, 0]);
    // High stiff collar, and an eyepiece that reads the battlefield.
    const collar = new Clay({ c: 0x18191c, r: 0.6 }, 0.11).bone([-0.35, -1.9, 0], [-0.3, -0.9, 0], 1.02, 0.86, 0.1);
    collar.carve((c) => c.bone([-0.35, -2, 0], [-0.3, 0, 0], 0.82, 0.76, 0.05).block([0, 0.1, 0], [5, 1.8, 5], 0.1, 0.05, [0, 0, 0.3]).ball([0.9, -1, 0], [0.75, 0.9, 0.32], 0.1).block([0, -3.2, 0], [5, 2, 5], 0.1, 0.05));
    k.clay(collar);
    k.ring(BRASS, 0.2, 0.03, [0.82, 0, -0.32], [0, 0, turned]); k.ball({ c: 0x401008, r: 0.05, glow: 0.25 }, [0.02, 0.18, 0.18], [0.81, 0, -0.32]);
    k.hose(GUN, 0.035, [[0.78, 0.02, -0.52], [0.35, 0.08, -0.78], [-0.1, 0.05, -0.84]]); k.ball(GUN, [0.2, 0.26, 0.1], [-0.12, 0, -0.82]);
    return;
  }
  if (cls === "engineer") {
    face(k, f!, [0, 0, 0]);
    const cap = new Clay({ c: 0x2d1c11, r: 0.7 }, 0.1).ball([-0.2, 0.42, 0], [1.06, 0.86, 0.86], 0.1).carve((c) => c.block([1, -0.3, 0], [1.9, 1.5, 3], 0.1, 0.08, [0, 0, 0.12]).block([0, -0.95, 0], [4, 1.1, 4], 0.1, 0.1));
    cap.pair((s) => cap.block([-0.12, -0.32, s * 0.74], [0.62, 0.95, 0.16], 0.08, 0.1)).press(folds(0.018, 4));
    cap.bone([-0.95, 0.95, 0], [0.55, 1.12, 0], 0.03, 0.03, 0.05);
    k.clay(cap);
    k.clay(new Clay({ c: 0x1a120c, r: 0.7 }, 0.09).loop([-0.2, 0.62, 0], 1.08, 0.88, 0.07, 0.05, [0, 0, 0.12]));
    k.both((s) => { k.tube(BRASS, 0.27, 0.3, 0.26, [0.8, 0.74, s * 0.32], [0, s * -0.25, turned]); k.ball({ c: 0x2a1a08, r: 0.05, m: 0.3 }, [0.07, 0.23, 0.23], [0.92, 0.74, s * 0.34]); });
    k.ball(GUN, [0.25, 0.32, 0.12], [-0.12, 0, 0.87]); k.hose(GUN, 0.035, [[-0.1, -0.2, 0.9], [0.4, -0.55, 0.72], [0.85, -0.68, 0.35]]);
    return;
  }
  // Closed helmets share a hard shell, a recessed face and a breathing mask.
  const shell = new Clay(armour, 0.095, 0.5), dark = new Clay({ c: 0x0b0c0d, r: 0.35 }, 0.1), mask = new Clay(GUN, 0.085, 0.4);
  if (cls === "recon") {
    // Drawn back like the skull of an insect, with one long and two short optics.
    shell.ball([-0.3, 0.22, 0], [1.28, 0.95, 0.88], 0.1, [0, 0, -0.18]).ball([0.45, -0.25, 0], [0.6, 0.62, 0.62], 0.3).bone([-1.2, 0.72, 0], [0.5, 0.95, 0], 0.12, 0.08, 0.25);
    shell.carve((c) => c.ball([1.1, 0.12, 0], [0.55, 0.36, 0.72], 0.08).block([0, -1.4, 0], [4, 1, 4], 0.1, 0.1).pair((s) => c.bone([-0.9, 0.1, s * 0.95], [0.4, 0.45, s * 0.85], 0.05, 0.03, 0.06)));
    dark.ball([0.3, 0.05, 0], [0.62, 0.55, 0.62], 0.1);
    mask.ball([0.7, -0.62, 0], [0.42, 0.34, 0.36], 0.1).bone([0.8, -0.62, 0], [1.14, -0.75, 0], 0.22, 0.17, 0.08);
    for (const [y, z, r, l] of [[0.16, 0.27, 0.25, 0.42], [0.28, -0.24, 0.13, 0.26], [0, -0.3, 0.13, 0.26]]) { k.tube(GUN, r, r * 1.12, l, [0.86 + l / 2, y, z], [0, 0, turned], 14); k.ball({ c: 0x3a0503, r: 0.04, glow: 0.8 }, [0.05, r * 0.75, r * 0.75], [0.86 + l, y, z]); }
    k.both((s) => k.limb(GUN, [-0.7, 0.95, s * 0.35], [-1.7, 1.75, s * 0.45], 0.035, 0.015, 5));
  } else if (cls === "incinerator") {
    // Fire helmet: a heavy drum with a narrow quartz window behind bars.
    shell.bone([-0.1, -0.5, 0], [-0.12, 0.35, 0], 1.02, 1.0, 0.1).loop([-0.1, -0.75, 0], 0.98, 1.0, 0.15, 0.08).bone([-1, 0.7, 0], [0.7, 0.75, 0], 0.12, 0.14, 0.2);
    shell.carve((c) => c.block([0.95, 0.12, 0], [0.8, 0.4, 1.25], 0.1, 0.06).block([0, -1.75, 0], [4, 1, 4], 0.1, 0.05).block([-0.1, 0.55, 0], [4, 0.05, 4], 0.01, 0.05));
    dark.ball([0, 0.1, 0], [0.86, 0.6, 0.86], 0.1);
    k.box({ c: 0xff6a18, glow: 0.35 }, [0.05, 0.22, 1], [0.83, 0.12, 0]); for (let i = 0; i < 4; i++) k.limb(GUN, [0.95 - Math.abs(i - 1.5) * 0.06, -0.12, -0.42 + i * 0.28], [0.95 - Math.abs(i - 1.5) * 0.06, 0.36, -0.42 + i * 0.28], 0.035, 0.035, 5);
    mask.ball([0.78, -0.5, 0], [0.35, 0.3, 0.42], 0.1).pair((s) => mask.bone([0.75, -0.55, s * 0.35], [0.98, -0.66, s * 0.6], 0.22, 0.24, 0.08));
    k.clay(new Clay(trim, 0.11, 0.6).loop([-0.1, -1.05, 0], 1.18, 1.2, 0.16));
  } else {
    // Shock trooper: brow, deep sockets and cheeks make a skull of it.
    shell.ball([-0.18, 0.3, 0], [1.06, 0.95, 0.9], 0.1).ball([0.3, -0.3, 0], [0.72, 0.75, 0.66], 0.25).pair((s) => shell.bone([0.88, 0.32, s * 0.08], [0.6, 0.45, s * 0.6], 0.1, 0.07, 0.188).ball([0.55, -0.22, s * 0.5], [0.3, 0.2, 0.2], 0.15));
    shell.bone([-1.05, 0.85, 0], [0.6, 1.12, 0], 0.1, 0.07, 0.2);
    shell.carve((c) => c.pair((s) => c.ball([0.92, 0.08, s * 0.36], [0.4, 0.2, 0.27], 0.07, [s * -0.25, 0, 0]).block([-0.2, 0, s * 0.95], [0.06, 2, 0.4], 0.01, 0.05)).block([0, -1.5, 0], [4, 1, 4], 0.1, 0.1));
    dark.ball([0.15, 0.05, 0], [0.62, 0.5, 0.62], 0.1);
    k.both((s) => k.ball({ c: 0x6a0a04, r: 0.05, glow: 0.7 }, [0.05, 0.1, 0.16], [0.72, 0.08, s * 0.33], [s * -0.25, s * -0.3, 0]));
    mask.ball([0.78, -0.5, 0], [0.34, 0.34, 0.34], 0.1).pair((s) => mask.bone([0.7, -0.6, s * 0.3], [0.86, -0.75, s * 0.62], 0.2, 0.23, 0.08));
    mask.carve((c) => { for (let i = -2; i <= 2; i++) c.block([1.12, -0.5, i * 0.12], [0.3, 0.36, 0.045], 0.01, 0.03); });
    k.clay(new Clay(trim, 0.09, 0.6).bone([-1.05, 0.9, 0], [0.5, 1.2, 0], 0.1, 0.08));
  }
  k.clay(shell, dark, mask);
  k.both((s) => k.hose(RUBBER, 0.13, [[0.85, -0.72, s * 0.62], [0.55, -1.25, s * 1.0], [-0.4, -1.6, s * 1.05], [-1.35, -1.8, s * 0.7]]));
}

// ---- Fremen: ribbed stillsuit under desert cloth ----

const suitOf = (cls: ClassId): Look => ({ c: cls === "saboteur" ? 0x211d19 : cls === "trapper" ? 0x3b3022 : 0x342a20, r: 0.62 });

/** Padded channels that lead the water through a stillsuit. */
const ribs = (step: number, depth: number) => (x: number, y: number, z: number) => Math.pow(Math.abs(Math.sin((y + Math.abs(z) * 0.45 - x * 0.12) * step)), 0.5) * -depth + depth * 0.5;

function fremenLeg(k: Kit, suit: Look, cloth: Look, robed: boolean) {
  const leg = new Clay(suit, 0.2).bone([0, 0.2, 0], [0.12, -1.9, 0], 0.98, 0.84, 0.3).bone([0.12, -1.9, 0], [0.05, -THIGH, 0], 0.84, 0.62, 0.3).press(ribs(4.2, 0.07));
  k.on(LEG).clay(leg).on(thigh);
  if (robed) k.clay(new Clay(cloth, 0.25).bone([0, 0, 0], [0.1, -3.3, 0], 1.08, 1.12, 0.2).press(drape(0.09, 7)).carve((c) => c.block([0, -4.4, 0], [5, 2.2, 5], 0.05, 0.05)));
  else {
    const strap: Look = { c: 0x1f1610, r: 0.7 };
    k.clay(new Clay(strap, 0.163).loop([0.05, -1.35, 0], 0.93, 0.93, 0.08).block([0.1, -1.7, 0.95], [0.7, 1.1, 0.35], 0.1, 0.05));
  }
}
function fremenShin(k: Kit, suit: Look) {
  const calf = new Clay(suit, 0.2).bone([0, 0, 0], [0, -3.4, 0], 0.62, 0.42, 0.25).ball([-0.2, -1.1, 0], [0.55, 1.1, 0.58], 0.3);
  const knee = new Clay({ c: 0x211a13, r: 0.7 }, 0.163).ball([0.3, 0, 0], [0.42, 0.6, 0.5], 0.1).press((_x, y) => Math.sin(y * 11) * 0.03);
  const wraps = new Clay({ ...WRAP, c: 0x6d5b41 }, 0.163).bone([-0.08, -1.2, 0], [0, -3.3, 0], 0.68, 0.5, 0.1).press((x, y, z) => Math.abs(Math.sin((y + z * 0.25 + noise(x, y, z) * 0.25) * 6.5)) * -0.09 + 0.04);
  k.on(LEG, KNEE).clay(calf.under(knee, wraps), wraps).on(patella, KNEE).clay(knee);
}
function fremenBoot(k: Kit) {
  const boot = new Clay({ c: 0x2f2217, r: 0.82 }, 0.175).bone([-0.02, 0.65, 0], [-0.05, -0.2, 0], 0.5, 0.48, 0.188).bone([0.05, -0.2, 0], [1.05, -0.37, 0], 0.46, 0.34, 0.25).press(folds(0.03, 6));
  boot.carve((c) => c.block([0, -1.23, 0], [6, 1, 4], 0.02, 0.03));
  k.on(LEG, FOOT).clay(boot, new Clay({ c: 0x15110d, r: 0.85 }, 0.175).block([0.38, -0.63, 0], [1.9, 0.3, 0.8], 0.14));
}

function fremenTorso(k: Kit, cls: ClassId, suit: Look, trim: Look) {
  const woman = cls === "sayyadina", robed = woman || cls === "sandwalker" || cls === "trapper", leather: Look = { c: 0x2a1c12, r: 0.72 };
  const body = new Clay(suit, 0.213).ball([-0.05, 0.1, 0], [1.05, 1, woman ? 1.55 : 1.42], 0.4).ball([0, 1.9, 0], [0.88, 1.5, woman ? 1.05 : 1.18], 0.6).ball([-0.05, 3.85, 0], [1.12, 1.8, 1.6], 0.6).ball([0.35, 4.15, 0], [0.9, 0.95, 1.25], 0.5);
  body.bone([-0.12, SHOULDER - 0.3, -1.4], [-0.12, SHOULDER - 0.3, 1.4], 0.6, 0.6, 0.6).bone([-0.2, 5.4, 0], [-0.25, 6.4, 0], 0.75, 0.6, 0.4).press(ribs(3.3, 0.1));
  // Water lines and the pump on the breast.
  const rig = new Clay({ c: 0x1e1812, r: 0.55 }, 0.175);
  rig.pair((s) => rig.chain([[1.0, 5.2, s * 0.8], [1.32, 4.2, s * 0.62], [1.02, 2.4, s * 0.5]], 0.13, 0.1));
  rig.block([1.36, 4.1, 0], [0.3, 0.6, 0.7], 0.1, 0.08).ball([1.5, 4.1, 0], [0.12, 0.18, 0.18], 0.04);
  if (!robed) k.clay(body.under(rig), rig);
  else {
    k.clay(body);
    // Wrapped tunic that falls over the hips and stays open in front.
    const tunic = new Clay({ ...trim, c: new THREE.Color(trim.c).lerp(new THREE.Color(0x6b5a41), 0.4).getHex() }, 0.225).ball([0.06, 3.7, 0], [1.56, 2.35, 1.86], 0.1).bone([0, 2.4, 0], [0, -1.6, 0], 1.25, 1.75, 0.5).press(drape(0.1, 9)).press((_x, y) => (Math.abs(y - 1.05) < 0.6 ? 0.12 * ramp(0.6, 0, Math.abs(y - 1.05)) : 0));
    tunic.carve((c) => c.block([0, -2.7, 0], [6, 2.6, 6], 0.05, 0.05).block([1.6, -0.6, 0.1], [2, 3.6, 0.5], 0.25, 0.15).pair((s) => c.ball([0.1, 4.8, s * 2.5], [0.95, 1.1, 1], 0.1)));
    k.clay(tunic);
  }
  const girth = robed ? 1.42 : 1.12, belt = new Clay(leather, 0.163).loop([0, 1, 0], girth, girth * 1.2, 0.213).loop([0, 0.72, 0], girth * 1.02, girth * 1.24, 0.09, 0.05, [0.12, 0, 0]);
  belt.block([girth * 0.8, 0.55, 1.05], [0.5, 0.85, 0.65], 0.14, 0.05, [0, -0.7, 0]).block([girth * 0.8, 0.6, -1.1], [0.45, 0.7, 0.6], 0.14, 0.05, [0, 0.7, 0]).block([-0.5, 0.5, girth * 1.2], [0.8, 0.9, 0.45], 0.16, 0.05);
  k.clay(belt);
  k.box(BRASS, [0.08, 0.34, 0.4], [girth + 0.17, 1, 0], [0, 0, 0], 0.03);
  if (!robed) k.clay(new Clay(leather, 0.15).chain([[0.75, 1.3, 1.1], [1.28, 3.2, 0.35], [1.02, 4.9, -0.75], [0, 5.85, -1.25], [-1.1, 4.6, -0.8], [-1.05, 1.6, 0.9]], 0.13, 0.13, 0.06));
  // Mantle and scarf, drawn close around neck and shoulders.
  const mantle = new Clay(trim, 0.2).ball([-0.15, 4.75, 0], [1.5, 1.6, 2.2], 0.1).bone([-0.2, 5.4, 0], [-0.2, 6.3, 0], 1.1, 0.8, 0.5).press(drape(0.09, 11));
  mantle.carve((c) => c.block([0.4, 3.35, 0], [6, 2.4, 7], 0.1, 0.05, [0, 0, 0.2]).ball([-0.1, 6.7, 0], [0.8, 0.8, 0.75], 0.1).ball([1.9, 4.1, 0.2], [1, 1.3, 0.7], 0.2));
  const scarf = new Clay({ ...trim, c: new THREE.Color(trim.c).lerp(new THREE.Color(0x8a7656), 0.18).getHex() }, 0.163);
  scarf.loop([0, 5.85, 0], 1.02, 1.05, 0.33, 0.12, [0.1, 0, 0.18]).loop([0.02, 6.2, 0], 0.86, 0.9, 0.3, 0.12, [-0.14, 0, 0.08]).loop([0.12, 5.55, 0], 1.12, 1.22, 0.24, 0.12, [0.06, 0, 0.32]);
  scarf.press((x, y, z) => Math.sin(Math.atan2(z, x) * 3 + y * 15 + noise(x * 2, y * 2, z * 2) * 5) * 0.045);
  k.clay(mantle.under(scarf), scarf);
  gear(k, cls, trim);
}

/** Cloth hood over the back of the head, open in front. */
function hood(trim: Look, deep: number, wide = 1) {
  const h = new Clay(trim, 0.115).ball([-0.3, 0.38, 0], [1.22, 1.12, 1.02 * wide], 0.1).bone([-0.4, 0.1, 0], [-0.45, -1.5, 0], 1.02, 1.18, 0.4).bone([-0.7, 0.95, 0], [0.5 + deep * 0.5, 1.12, 0], 0.32, 0.225, 0.5).ball([-1.1, 0.35, 0], [0.55, 0.7, 0.6], 0.4);
  h.press((x, y, z) => Math.sin((x * 0.9 + y * 0.5) * 6 + noise(x * 1.2, y * 1.2, z * 1.2) * 6) * 0.045 + (noise(x * 2.6, y * 2.6, z * 2.6) - 0.5) * 0.06);
  return h.carve((c) => c.ball([1.15 + deep * 0.35, -0.05, 0], [1.15, 1.12, 0.74 * wide], 0.15).block([0, -2.5, 0], [5, 2, 5], 0.05, 0.05).block([1.5, -1.3, 0], [2, 1.5, 1.2], 0.2, 0.2));
}
/** Wound headcloth. */
function turban(trim: Look) {
  const t = new Clay(trim, 0.105).ball([-0.25, 0.72, 0], [0.98, 0.62, 0.82], 0.1);
  for (const [y, r, x, z] of [[0.5, 1, 0.16, 0.12], [0.66, 0.98, -0.2, 0.2], [0.86, 0.88, 0.14, 0.02], [1.05, 0.7, -0.12, 0.16]]) t.loop([-0.22, y, 0], r * 1.02, r * 0.86, 0.2, 0.1, [x, 0, z]);
  t.chain([[-1.05, 0.5, 0.35], [-1.35, -0.5, 0.45], [-1.3, -1.5, 0.35]], 0.22, 0.3, 0.15);
  return t.press((x, y, z) => Math.sin(Math.atan2(z, x) * 2.5 + y * 21 + noise(x * 2, y * 2, z * 2) * 4) * 0.03);
}
/** Cloth drawn over nose and mouth. */
const veil = (cloth: Look) => new Clay(cloth, 0.1).ball([0.1, -0.68, 0], [0.98, 0.78, 0.82], 0.1).bone([0.1, -0.9, 0], [-0.1, -1.6, 0], 0.8, 0.95, 0.3).ball([0.75, -0.3, 0], [0.32, 0.26, 0.2], 0.2)
  .carve((c) => c.block([0.4, 0.35, 0], [5, 0.9, 5], 0.05, 0.08, [0, 0, -0.12])).press((x, y, z) => Math.sin((y - x * 0.5) * 11 + noise(x * 2, y * 2, z * 2) * 5) * 0.032);

function fremenHead(k: Kit, cls: ClassId, trim: Look) {
  face(k, FACES[cls] ?? { ...FACES.sandrider!, skin: 0x5e3b28 }, [0, 0, 0]);
  const dark: Look = { ...trim, c: new THREE.Color(trim.c).multiplyScalar(0.6).getHex() };
  switch (cls) {
    case "fedaykin": k.clay(turban(trim)); break;
    case "sandrider":
      k.clay(turban(trim), veil(dark));
      k.clay(new Clay({ c: 0x20160f, r: 0.75 }, 0.09).loop([-0.2, 0.55, 0], 1.17, 1.02, 0.07, 0.05, [0, 0, 0.1]));
      k.both((s) => { k.tube(BRASS, 0.28, 0.3, 0.24, [0.86, 0.68, s * 0.33], [0, s * -0.3, -Math.PI / 2]); k.ball({ c: 0x0d1418, r: 0.05, m: 0.4 }, [0.06, 0.24, 0.24], [0.97, 0.68, s * 0.36]); });
      break;
    case "saboteur": k.clay(hood(trim, 0.5), veil({ ...trim, c: 0x16130f }), new Clay({ c: 0x16130f, r: 0.95 }, 0.09).ball([0, 0.62, 0], [0.9, 0.62, 0.76], 0.1).carve((c) => c.block([0.6, 0, 0], [3, 0.75, 3], 0.05, 0.05))); break;
    case "sandwalker": k.clay(hood(trim, 0.35)); break;
    case "sayyadina":
      k.clay(hood(trim, 0.15, 1.02));
      // Under-scarf at the hairline, a chain of coins and a slim crescent on the hood.
      k.clay(new Clay({ c: 0x14100f, r: 0.92 }, 0.09).ball([-0.22, 0.42, 0], [1, 0.82, 0.8], 0.1).carve((c) => c.ball([0.95, -0.15, 0], [0.95, 0.85, 0.72], 0.08).block([0, -0.9, 0], [4, 1, 4], 0.05, 0.05)));
      for (let i = -3; i <= 3; i++) k.ball(BRASS, [0.03, i ? 0.055 : 0.09, i ? 0.055 : 0.07], [0.78 - i * i * 0.028, 0.47 - (3 - Math.abs(i)) * 0.028, i * 0.15]);
      k.ring(BRASS, 1.55, 0.045, [-0.55, 0.45, 0], [0, 0, Math.PI / 2], [1, 1, 1], 3.5, -Math.PI / 2 - 0.18);
      k.both((s) => k.hose(BRASS, 0.025, [[0.55, 0.36, s * 0.55], [0.5, -0.1, s * 0.78], [0.2, -0.7, s * 0.8]]));
      break;
    default: {
      // Trapper: sun-bleached leather hat over a neck cloth.
      const hat = new Clay({ c: 0x4a3520, r: 0.82 }, 0.15).ball([-0.2, 0.68, 0], [2.2, 0.16, 1.95], 0.1, [0.04, 0, 0.05]).ball([-0.22, 1.05, 0], [0.96, 0.75, 0.84], 0.225);
      hat.carve((c) => c.bone([-0.8, 1.85, 0], [0.5, 1.8, 0], 0.16, 0.15, 0.2).ball([-0.2, 0.42, 0], [0.88, 0.5, 0.76], 0.05));
      hat.press((x, _y, z) => -0.05 * Math.sin(Math.atan2(z, x) * 2 + 1) * ramp(1, 2, Math.hypot(x, z)) + (noise(x * 3, 1, z * 3) - 0.5) * 0.06);
      k.clay(hat, new Clay(trim, 0.1).loop([-0.22, 0.82, 0], 0.95, 0.84, 0.09, 0.05, [0.04, 0, 0.05]));
      k.clay(new Clay(trim, 0.15).bone([-0.55, 0.3, 0], [-0.75, -1.4, 0], 0.8, 1, 0.2).press(folds(0.05, 3)).carve((c) => c.block([0.6, 0, 0], [2, 5, 4], 0.1, 0.05)));
      for (let i = 0; i < 3; i++) k.limb(IVORY, [0.4 - i * 0.28, 0.88, 0.84 + i * 0.03], [0.44 - i * 0.3, 1.16, 0.9 + i * 0.03], 0.05, 0.015, 5);
     
    }
  }
}

function gear(k: Kit, cls: ClassId, trim: Look) {
  switch (cls) {
    case "sandrider": // Maker hooks, crossed on the back.
      k.both((s) => {
        k.limb(STEEL, [-1.6, 0.4, s * 1.7], [-1.95, 7.6, -s * 1.3], 0.09);
        k.hose(STEEL, 0.09, [[-1.95, 7.6, -s * 1.3], [-2, 8.4, -s * 1.5], [-1.45, 8.75, -s * 1.65], [-0.95, 8.25, -s * 1.7]]);
        k.limb(WRAP, [-1.62, 0.8, s * 1.54], [-1.7, 2, s * 1.05], 0.14, 0.14);
      });
      break;
    case "saboteur":
      k.clay(new Clay(WRAP, 0.2).block([-1.7, 3.6, 0], [1.1, 2.4, 1.9], 0.35).bone([-1.75, 5.2, -0.9], [-1.75, 5.2, 0.9], 0.42).press(folds(0.05, 3)));
      k.both((s) => k.tube(GUN, 0.4, 0.4, 0.3, [0.7, 0.5, s * 1.42], [Math.PI / 2, 0, 0], 10));
      break;
    case "trapper":
      k.clay(new Clay(WOOD, 0.175).bone([-1.75, 2.8, 0.3], [-1.9, 5.6, 1], 0.42, 0.48).carve((c) => c.ball([-1.95, 6.2, 1.12], [0.4, 0.8, 0.4], 0.05)));
      for (let i = 0; i < 4; i++) k.limb(IVORY, [-1.9 - (i % 2) * 0.2, 5.4, 0.85 + i * 0.12], [-1.98 - (i % 2) * 0.2, 7, 1.25 + i * 0.12], 0.04, 0.04, 5);
      k.ring(STEEL, 0.7, 0.07, [-0.2, 0, -1.85], [Math.PI / 2, 0, 0]);
      break;
    case "sayyadina":
      k.both((s) => { k.limb({ c: 0x6f8436, r: 0.12, glow: 0.08 }, [-1.75, 2.9, s * 0.55], [-1.75, 4.5, s * 0.55], 0.38, 0.38); for (const y of [2.7, 3.7, 4.7]) k.tube(BRASS, 0.42, 0.42, 0.16, [-1.75, y, s * 0.55]); });
      break;
    case "sandwalker":
      k.clay(new Clay({ c: 0x6b5638, r: 0.94 }, 0.2).bone([-1.7, 5.1, -1.5], [-1.7, 5.1, 1.5], 0.5, 0.5).press(folds(0.05, 2, 3)));
      break;
    case "fedaykin":
      k.clay(new Clay({ c: 0x241a12, r: 0.7 }, 0.163).bone([-1.35, 0.6, 1.1], [-1.7, 4.4, 0.2], 0.24, 0.2));
      for (let i = 0; i < 4; i++) k.limb(BRASS, [1.12 + i * 0.05, 2.2 + i * 0.5, 0.85 - i * 0.2], [1.24 + i * 0.05, 2.55 + i * 0.5, 0.72 - i * 0.2], 0.065, 0.03, 6);
  }
}

/** Shoulder cloak: a flared shell that is open at the front, with folds. */
function cloak(k: Kit, cloth: Look, length: number, flare: number, sway: number) {
  const g = new THREE.CylinderGeometry(1.75, flare, length, 72, 18, true, Math.PI / 2 + 1.05, Math.PI * 2 - 2.1), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), down = 0.5 - p.getY(i) / length, a = Math.atan2(z, x);
    const fold = 1 + (0.1 * Math.sin(a * 9 + down) + 0.06 * Math.sin(a * 17 + 1 - down * 2) + 0.03 * Math.sin(a * 31 + down * 3)) * Math.sqrt(down);
    p.setX(i, x * fold * 0.8 - Math.max(0, -x) * 0.12); p.setZ(i, z * fold);
    p.setY(i, p.getY(i) + (0.25 * Math.sin(a * 7) + 0.12 * Math.sin(a * 23)) * down);
  }
  g.computeVertexNormals();
  k.on(cape(length)).add(g, { ...cloth, sway }, [0, -length / 2, 0]);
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
      k.ball({ c: 0x2a0806, r: 0.05, glow: 0.3 }, [0.1, 0.42, 0.42], [2.95, 1.4, 0]); k.box(GUN, [0.4, 0.5, 0.3], [1, 0.95, 0]); k.both((s) => k.limb(STEEL, [6.4, 0.2, s * 0.15], [5.2, -0.5, s * 0.35], 0.1, 0.1, 6));
      break;
    case "incinerator":
      grip(); k.tube(GUN, 0.75, 0.75, 4, [1.2, 0.3, 0], [0, 0, x]); k.tube(trim, 0.85, 0.85, 1.2, [1.6, 0.3, 0], [0, 0, x]); barrel(3, 6.4, 0.38, 0.3, STEEL);
      k.lathe(GUN, [[0.4, 0], [0.75, 0.9], [0.7, 1.3]], [6.2, 0.3, 0], [0, 0, -x]); k.limb(BRASS, [3, 1, 0], [6.7, 1.05, 0], 0.13); k.ball({ c: 0x6fc4ff, glow: 1.6 }, [0.45, 0.24, 0.24], [7.2, 1.05, 0]);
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
      for (const at of [2.6, 3.1, 3.6, 5.6, 6]) k.ring(WRAP, 0.27, 0.15, [at, 0.45, 0], [0, 0, x]); k.tube(BRASS, 0.3, 0.3, 2, [1, 1.25, 0], [0, 0, x]); k.ball({ c: 0x0a1c34, r: 0.05, m: 0.3 }, [0.08, 0.26, 0.26], [2, 1.25, 0]);
      break;
    case "sayyadina":
      grip(); k.tube(BRASS, 0.55, 0.55, 2.6, [0.9, 0.3, 0], [0, 0, x]); barrel(2, 5.4, 0.22, 0.3, STEEL); k.lathe(BRASS, [[0.2, 0], [0.62, 0.8], [0.5, 1]], [5.2, 0.3, 0], [0, 0, -x]);
      k.ball({ c: 0x7c923c, r: 0.12, glow: 0.04 }, [0.62, 0.36, 0.36], [0.6, 1.05, 0]); k.hose(RUBBER, 0.2, [[-0.4, 0.2, 0], [-2, -1, 0.5], [-4, -1.4, 0.4], [-5.6, -0.6, 0.2]]);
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
    case "fedaykin": return { grip: [3.5, -1.2, 1.3], left: [2.9, -1.9, -1.2] };
    case "saboteur": return { grip: [3, -1.9, 0.8], left: [3.5, -2.1, -0.5] };
    case "sandrider": case "commander": return { grip: [3.9, -0.7, 0.7], left: [3.6, -1.1, 0.3] };
    case "recon": case "sandwalker": return { grip: [2.1, -0.8, 1], left: [5, -0.75, 0.75] };
    case "incinerator": return { grip: [1.9, -2, 1.3], left: [4.6, -1.95, 0.95] };
    default: return { grip: [2.2, -1.1, 1], left: [4.7, -1, 0.75] };
  }
}

const along = new THREE.Vector3(), pole = new THREE.Vector3();
/** Elbow of an arm with the given bone lengths; it points down and outwards. */
function elbow(a: THREE.Vector3, b: THREE.Vector3, side: number, to: THREE.Vector3, upper = 2.95, lower = 2.75) {
  const len = Math.max(0.5, Math.min(along.copy(b).sub(a).length(), upper + lower - 0.05));
  along.normalize();
  const on = (upper * upper - lower * lower + len * len) / (2 * len), out = Math.sqrt(Math.max(0, upper * upper - on * on));
  pole.set(-0.35, -1, side * 0.55); pole.addScaledVector(along, -pole.dot(along)).normalize();
  return to.copy(a).addScaledVector(along, on).addScaledVector(pole, out);
}

interface Limb { side: number; at: V3; shoulder: V3; elbow: V3; wrist: V3 }
/** Both arms as they hold the weapon at rest, right one first, around the point between the shoulders. */
function reach(hark: boolean, cls: ClassId): Limb[] {
  const { grip, left } = hold(cls);
  return ([[1, [grip[0], grip[1] - 0.55, grip[2]]], [-1, left]] as [number, V3][]).map(([side, at]) => {
    const shoulder: V3 = [side < 0 ? 0.15 : -0.2, -0.15, side * (hark ? 1.9 : 1.62)], wrist: V3 = [at[0] - 0.75, at[1] - 0.12, at[2] + side * 0.32];
    return { side, at, shoulder, elbow: elbow(new THREE.Vector3(...shoulder), new THREE.Vector3(...wrist), side, new THREE.Vector3()).toArray(), wrist };
  });
}

/** A hand closed around a handle that stands at `at`. */
function hand(look: Look, at: V3, side: number, wrist: V3) {
  const [x, y, z] = at, h = new Clay(look, 0.1).ball([x - 0.28, y, z + side * 0.2], [0.42, 0.42, 0.24], 0.1).bone([x - 0.35, y - 0.05, z + side * 0.2], wrist, 0.27, 0.3, 0.25);
  for (let i = 0; i < 4; i++) {
    const v = y + 0.3 - i * 0.2;
    h.chain([[x - 0.05, v, z + side * 0.34], [x + 0.32, v - 0.03, z + side * 0.24], [x + 0.36, v - 0.05, z - side * 0.12], [x + 0.08, v - 0.05, z - side * 0.28]], 0.115, 0.095, 0.05);
  }
  return h.chain([[x - 0.4, y + 0.25, z], [x - 0.1, y + 0.42, z - side * 0.22], [x + 0.25, y + 0.38, z - side * 0.28]], 0.13, 0.1, 0.08);
}

function arms(k: Kit, hark: boolean, cls: ClassId, main: Look, trim: Look) {
  const { left } = hold(cls), robed = cls === "sandwalker" || cls === "sayyadina" || cls === "trapper";
  for (const { side: s, at, shoulder, elbow, wrist } of reach(hark, cls)) {
    k.on(arm(s > 0 ? 0 : 3, shoulder, elbow, wrist));
    const mid: V3 = [(elbow[0] + wrist[0]) / 2, (elbow[1] + wrist[1]) / 2, (elbow[2] + wrist[2]) / 2];
    if (hark) {
      const sleeve = new Clay(RUBBER, 0.213).bone(shoulder, elbow, 0.7, 0.52, 0.25).bone(elbow, wrist, 0.52, 0.38, 0.2).press((x, y, z) => Math.sin((x + y + z) * 6) * 0.035);
      const guard = new Clay(main, 0.175, 0.5).bone([mid[0] * 0.65 + elbow[0] * 0.35, mid[1] * 0.65 + elbow[1] * 0.35, mid[2] * 0.65 + elbow[2] * 0.35], [mid[0] * 0.3 + wrist[0] * 0.7, mid[1] * 0.3 + wrist[1] * 0.7, mid[2] * 0.3 + wrist[2] * 0.7], 0.66, 0.5);
      k.clay(sleeve.under(guard), guard, new Clay(trim, 0.175, 0.6).ball([elbow[0] - 0.12, elbow[1] - 0.1, elbow[2] + s * 0.12], 0.6));
    } else {
      const cloth = robed ? trim : main, sleeve = new Clay(cloth, 0.2).bone(shoulder, elbow, robed ? 0.68 : 0.56, robed ? 0.66 : 0.44, 0.25).bone(elbow, mid, robed ? 0.66 : 0.44, robed ? 0.72 : 0.4, 0.2).press(robed ? folds(0.08, 4, 0.6) : ribs(4.5, 0.06));
      const wraps = new Clay({ ...WRAP, c: 0x6d5b41 }, 0.15).bone(mid, wrist, 0.42, 0.31).press((x, y, z) => Math.abs(Math.sin((x * 1.1 + y * 0.4 + noise(x, y, z) * 0.3) * 7)) * -0.07 + 0.03);
      k.clay(sleeve, wraps.under(sleeve));
    }
    k.clay(hand(hark ? { c: 0x141516, r: 0.6 } : { c: 0x33251a, r: 0.8 }, at, s, wrist));
  }
  if (cls === "fedaykin") { k.on(() => [5, 1]).limb(GUN, [left[0] - 0.3, left[1] + 0.35, left[2]], [left[0] + 1.3, left[1] + 0.45, left[2]], 0.15, 0.11); k.limb(WOOD, [left[0], left[1] + 0.3, left[2]], [left[0] - 0.15, left[1] - 0.5, left[2]], 0.18); }
}

/** How far a shot throws the weapon up, in radians. */
const RECOIL: Partial<Record<ClassId, number>> = { trooper: 0.07, engineer: 0.3, recon: 0.24, commander: 0.06, incinerator: 0.02, sandrider: 0.34, sandwalker: 0.16, sayyadina: 0.02, trapper: 0.14, saboteur: 0.16, fedaykin: -0.5 };
const BARREL: Partial<Record<ClassId, number>> = { trooper: 7.6, engineer: 6.6, recon: 11, incinerator: 7.6, commander: 4.2, sandrider: 4.2, sandwalker: 10, sayyadina: 6.2 };

/** Every class once, so that their models can be made before they are needed. */
export function rehearse(cls: ClassId, faction: Faction) { new Soldier(cls, faction).dispose(); }

export class Soldier {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private torso: THREE.Bone;
  private chest: THREE.Bone;
  private head: THREE.Bone;
  /** Turns the legs into the direction of movement while the upper body aims. */
  private hips: THREE.Bone;
  private legs: { hip: THREE.Bone; knee: THREE.Bone; ankle: THREE.Bone; toes: THREE.Bone }[] = [];
  /** Carries the weapon and turns with the aim; the arms reach for it. */
  private arms: THREE.Group;
  private limbs: (Limb & { bones: THREE.Bone[] })[] = [];
  private gun: THREE.Group;
  private cloak: { bone: THREE.Bone; angle: number; speed: number }[] = [];
  private skins: THREE.SkinnedMesh[] = [];
  private jets: THREE.Mesh[] = [];
  private shield: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private shade: THREE.Mesh;
  /** Steps taken so far. */
  private beat = Math.random() * 6;
  private phase = 0;
  private turn = 0;
  private stride = 0;
  private sand = 1;
  private tilt = 0;
  private pose = "";
  /** 0 right after a change of pose, 1 once the figure has settled into it. */
  private flow = 0;
  /** 1 while the weapon is raised; runners lower it between shots. */
  private ready = 1;
  /** The foot that touched down in this frame, -1 or 1. */
  planted: -1 | 0 | 1 = 0;
  private faded = false;
  private lean = 0;
  /** 1 right after an attack, fading to 0. */
  private kick = 0;
  /** Weight of the body: how hard it speeds up or brakes, a landing that still pushes the knees down, a hit that jerks the shoulders. */
  private surge = 0;
  private pace = 0;
  private squat = 0;
  private flinch = 0;
  private hp = 0;
  /** Smoothed facing. */
  private yaw = 0;
  get facing() { return this.yaw; }

  constructor(readonly cls: ClassId, private readonly faction: Faction) {
    const hark = faction === "harkonnen", tint = TRIM[cls] ?? 0x777777;
    const armour: Look = { c: cls === "commander" ? 0x141518 : 0x25282c, r: 0.56, m: 0.5 };
    const trim: Look = hark ? { c: tint, r: 0.55, m: cls === "commander" ? 0.8 : 0.3 } : { c: tint, r: 0.95 };
    const suit = suitOf(cls), main = hark ? armour : suit;
    const [wide, tall] = BUILD[cls] ?? [1, 1], robed = cls === "sandwalker" || cls === "sayyadina" || cls === "trapper";
    this.body.scale.set(wide, tall, wide);
    this.root.add(this.body);
    this.shade = contact(this.root, 7);
    this.hips = bone(this.body, 0, HIP, 0);
    for (const side of [-1, 1]) {
      const hip = bone(this.hips, 0, 0, side * (hark ? 0.98 : 0.9)), knee = bone(hip, ...KNEE);
      const ankle = bone(knee, FOOT[0] - KNEE[0], FOOT[1] - KNEE[1], 0), toes = bone(ankle, TOES[0] - FOOT[0], TOES[1] - FOOT[1], 0);
      this.legs.push({ hip, knee, ankle, toes });
      this.skins.push(skin(this.body, `${cls}-leg`, [hip, knee, ankle, toes], [[0, 0, 0], KNEE, FOOT, TOES], (k) => {
        if (hark) { harkLeg(k, armour, trim); harkShin(k, armour, trim); harkBoot(k, armour); }
        else { fremenLeg(k, suit, trim, robed); fremenShin(k, suit); fremenBoot(k); }
      }));
    }
    this.torso = bone(this.body, 0, HIP, 0);
    this.chest = bone(this.torso, 0, CHEST, 0);
    this.head = bone(this.chest, 0.1, HEAD - CHEST, 0);
    this.skins.push(skin(this.body, `${cls}-torso`, [this.hips, this.torso, this.chest, this.head], [[0, 0, 0], [0, 0, 0], [0, CHEST, 0], [0.1, HEAD, 0]], (k) => {
      k.on(TRUNK);
      if (hark) harkTorso(k, cls, armour, trim); else fremenTorso(k, cls, suit, trim);
    }));
    mesh(this.head, `${cls}-head`, (k) => (hark ? harkHead(k, cls, armour, trim) : fremenHead(k, cls, trim)));
    this.arms = pivot(this.chest, 0, SHOULDER - CHEST, 0);
    this.limbs = reach(hark, cls).map((l) => ({ ...l, bones: [l.shoulder, l.elbow, l.wrist].map(([x, y, z]) => bone(this.chest, x, y + SHOULDER - CHEST, z)) }));
    this.skins.push(skin(this.body, `${cls}-arms`, this.limbs.flatMap((l) => l.bones), this.limbs.flatMap((l) => [l.shoulder, l.elbow, l.wrist]), (k) => arms(k, hark, cls, main, trim)));
    const g = hold(cls).grip;
    this.gun = pivot(this.arms, ...g);
    mesh(this.gun, `${cls}-weapon`, (k) => weapon(k, cls, trim)).scale.setScalar(0.84);
    if (!hark || cls === "commander") {
      const long = cls === "sayyadina" ? 12 : cls === "saboteur" || cls === "sandrider" ? 7 : 10.4;
      const cloth: Look = cls === "commander" ? { c: 0x3a0f0d, r: 0.92 } : { c: new THREE.Color(tint).lerp(new THREE.Color(0x7d6747), 0.4).getHex(), r: 1 };
      let from: THREE.Object3D = this.chest;
      for (let i = 0; i < CAPE; i++) {
        const b = bone(from, i ? 0 : -0.35, i ? -long / CAPE : 5.5 - CHEST, 0);
        this.cloak.push({ bone: b, angle: 0, speed: 0 });
        from = b;
      }
      this.skins.push(skin(this.body, `${cls}-cloak`, this.cloak.map((c) => c.bone), this.cloak.map((_, i): V3 => [0, (-long / CAPE) * i, 0]), (k) => cloak(k, cloth, long, cls === "commander" ? 3.1 : 2.7, 0.7)));
    }
    if (hark) for (const s of [-1, 1]) {
      const j = new THREE.Mesh(FLAME_SHAPE, FLAME);
      j.position.set(-2.35, 1.3 - CHEST, s * 1.2); j.scale.setScalar(0.7); j.visible = false;
      this.chest.add(j);
      this.jets.push(j);
    }
    this.shield = new THREE.Mesh(BUBBLE, SHIELD.clone());
    this.shield.material.uniforms.uPost = uPost;
    this.shield.position.y = 8.4;
    this.shield.renderOrder = 4;
    this.root.add(this.shield);
  }

  attack() {
    this.kick = 1;
    if (this.ready > 0.9) { this.ready = 2; return; }
    // The first shot already leaves from the raised weapon.
    this.ready = 2;
    this.arms.rotation.set(0, 0, -this.lean);
    this.arms.updateWorldMatrix(true, true);
  }
  /** Where the barrel ends, in world space. */
  muzzle(): THREE.Vector3 { return this.gun.localToWorld(new THREE.Vector3((BARREL[this.cls] ?? 5) * 0.84, 0.34, 0)); }

  update(p: PlayerView, dt: number, time: number, speed: number, moveAngle: number) {
    this.root.position.set(p.x, p.z, p.y);
    settle(this.shade, p.x, p.y, p.z, 7);
    if (p.camo || p.riding) this.shade.visible = false;
    const diff = Math.atan2(Math.sin(p.aim - this.yaw), Math.cos(p.aim - this.yaw));
    this.yaw += diff * Math.min(1, dt * 18);
    this.body.rotation.y = -this.yaw;
    this.move(p, dt, time, speed, moveAngle);
    this.shield.visible = p.shield;
    if (p.shield) {
      const u = this.shield.material.uniforms;
      u.uTime.value = time;
      u.uColor.value.set(p.over ? 0xffb03a : 0x2f8fff);
      u.uPower.value = p.over ? 1.6 : 1;
    }
    if (p.camo !== this.faded) this.fade(p.camo);
  }

  /**
   * Called instead of `update` once the owner has died, `t` seconds after it: the knees give way, the body tips over and
   * comes to rest on the slope. `push` is the speed along the view; whoever was hit from the front falls on the back.
   */
  collapse(t: number, dt: number, x: number, y: number, z: number, push: number) {
    if (this.faded) this.fade(false);
    this.shield.visible = this.shade.visible = false;
    for (const j of this.jets) j.visible = false;
    const back = push < -20 ? 1 : -1, near = Math.min(1, dt * 13), side = this.root.id % 2 ? 1 : -1;
    const buckle = ramp(0, 0.38, t), tip = Math.min(1, Math.max(0, (t - 0.16) / 0.62)) ** 2.1, rest = Math.max(0, 1 - Math.abs(t - 0.88) / 0.1);
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw), rise = (ground(x + c * 8, y + s * 8) - ground(x - c * 8, y - s * 8)) / 16;
    // Knees that give way let the body sink before it falls, so it ends up around the spot and not a body's length away.
    this.root.position.set(x + c * back * 5 * tip, z, y + s * back * 5 * tip);
    this.body.rotation.z = back * (Math.PI / 2 * tip - rest * 0.05) + Math.atan(rise) * tip;
    const low = 3.4 * buckle * (1 - tip);
    this.body.position.y = -low + 1.75 * tip;
    this.hips.position.x = this.torso.position.x = -0.8 * buckle * (1 - tip);
    this.legs.forEach(({ hip, knee, ankle, toes }, i) => {
      const lame = i === (side > 0 ? 1 : 0), j = bend({ x: 0, y: 0, out: 0, pitch: 0, toe: 0 }, HIP - low - tip * (lame ? 1.9 : 0.25));
      hip.rotation.z += (j.hip * (lame && back > 0 ? 1.4 : 0.8) - hip.rotation.z) * near;
      knee.rotation.z += (j.knee - knee.rotation.z) * near;
      ankle.rotation.z += (j.ankle * (1 - tip) - 0.75 * tip - ankle.rotation.z) * near;
      toes.rotation.z += (0 - toes.rotation.z) * near;
      hip.rotation.x += ((i ? 1 : -1) * -(0.05 + 0.2 * tip) - hip.rotation.x) * near;
      hip.rotation.y += ((i ? -1 : 1) * 0.5 * tip - hip.rotation.y) * near;
    });
    const curl = -0.42 * buckle * (1 - tip);
    for (const [b, x0, y0, z0] of [[this.torso, 0.1 * side * tip, 0.12 * side * tip, curl], [this.chest, 0, 0.18 * side * tip, curl], [this.head, 0.12 * side, 1.0 * side * tip, -0.5 * buckle * (1 - tip) + back * 0.1 * tip]] as const) {
      b.rotation.x += (x0 - b.rotation.x) * near; b.rotation.y += (y0 - b.rotation.y) * near; b.rotation.z += (z0 - b.rotation.z) * near;
    }
    // The weapon comes down across the belly, or lies ahead of someone who has fallen on the face.
    const arm = back > 0 ? -1.05 * buckle : -0.9 * buckle * (1 - tip) + 1.3 * tip;
    this.arms.rotation.z += (arm - this.arms.rotation.z) * near;
    this.arms.rotation.y += (side * 0.35 * tip - this.arms.rotation.y) * near;
    this.arms.position.x += (0 - this.arms.position.x) * near;
    this.grasp();
    for (const [i, k] of this.cloak.entries()) { k.angle *= 1 - near * 0.6; k.bone.rotation.z += ((i ? 0 : 0.05) - k.bone.rotation.z) * near * 0.6; }
  }

  private move(p: PlayerView, dt: number, time: number, speed: number, moveAngle: number) {
    const hark = this.faction === "harkonnen", near = (rate: number) => Math.min(1, dt * rate);
    const pose = p.riding ? "ride" : p.ski ? "ski" : p.air ? "air" : "walk";
    if (pose !== this.pose) { if (this.pose === "air") this.squat = 1; this.pose = pose; this.flow = 0; }
    this.squat *= Math.exp(-5.5 * dt);
    if (p.hp < this.hp - 2) this.flinch = this.flinch > 0 ? -1 : 1;
    this.hp = p.hp;
    this.flinch *= Math.exp(-9 * dt);
    this.flow = Math.min(1, this.flow + dt * 3.5);
    this.stride += ((pose === "walk" ? Math.min(1, speed / 45) : 0) - this.stride) * near(12);
    const stride = this.stride;
    this.sand += ((isRock(p.x, p.y) ? 0.15 : 1) - this.sand) * near(4);

    // Walking backwards starts well behind the shoulder; up to there the hips turn along.
    let rel = Math.atan2(Math.sin(moveAngle - this.yaw), Math.cos(moveAngle - this.yaw));
    const way = Math.abs(rel) > 1.9 ? -1 : 1;
    if (way < 0) rel -= Math.sign(rel) * Math.PI;
    this.turn += (Math.max(-1.25, Math.min(1.25, rel)) * stride - this.turn) * near(10);
    this.hips.rotation.y = -this.turn;

    // Whoever starts to run leans into it, whoever stops leans back.
    const push = dt > 0 ? Math.max(-400, Math.min(400, ((speed - this.pace) / dt) * way)) : 0;
    this.pace = speed;
    this.surge += (push * Math.cos(rel) * 0.0011 - this.surge) * near(7);

    const g: Gait = hark ? run(speed) : sneak(speed, this.sand);
    this.beat += dt * g.rate * way * Math.min(1, speed / 25);
    const step = hark ? this.beat : unsteady(this.beat, this.sand), before = this.phase;
    this.phase = step;
    this.planted = pose !== "walk" || stride < 0.5 ? 0 : Math.floor(step) !== Math.floor(before) ? -1 : Math.floor(step + 0.5) !== Math.floor(before + 0.5) ? 1 : 0;

    const wave = Math.sin(step * Math.PI * 2), breath = Math.sin(time * 1.9 + this.root.id);
    // Lowest while a foot carries the weight, highest between two steps.
    const hop = -Math.cos((step - g.duty / 2) * Math.PI * 4);
    // Fremen never quite stand up straight.
    const rest = hark ? 0.06 : 0.95, restLean = hark ? 0 : 0.16;
    let drop = rest + (g.drop - rest) * stride - hop * g.bounce * stride, lean = restLean + ((way > 0 ? g.lean : 0.06) - restLean) * stride;
    if (pose === "ski") { drop = 2.5 + Math.sin(time * 3.1) * 0.12; lean = 0.55; }
    if (pose === "ride") { drop = 2 + Math.sin(time * 4.3) * 0.2; lean = 0.3; }
    if (pose === "air") { drop = 0; lean = hark ? 0.24 : 0.1; }
    if (pose === "walk") { drop += this.squat * 2.4; lean += this.surge + this.squat * 0.22; }
    const settling = this.flow < 1 ? Math.min(1, dt * 9 + this.flow * this.flow) : 1;
    this.lean += (-lean - this.lean) * near(9);
    const low = -this.body.position.y + (drop - -this.body.position.y) * settling;
    this.body.position.y = -low;
    // Bending forward moves the hips back, or the figure would fall over.
    const back = this.lean * 1.9;
    this.hips.position.x = this.torso.position.x = back;

    // On a slope the feet reach up and down to the ground.
    const c = Math.cos(moveAngle), s = Math.sin(moveAngle);
    const rise = pose === "air" || pose === "ride" ? 0 : Math.max(-0.6, Math.min(0.6, (ground(p.x + c * 5, p.y + s * 5) - ground(p.x - c * 5, p.y - s * 5)) / 10)) * way;
    this.tilt += (rise - this.tilt) * near(12);

    this.legs.forEach(({ hip, knee, ankle, toes }, i) => {
      const side = i ? 1 : -1;
      let f: Foot;
      if (pose === "ski") f = { x: i ? -2.1 : 2.3, y: 0, out: 0.5, pitch: 0, toe: 0 };
      else if (pose === "ride") f = { x: i ? -2.8 : 2.8, y: 0, out: 0.9, pitch: 0, toe: 0 };
      else if (pose === "air") f = { x: (i ? -2.6 : -0.4) + Math.sin(time * 2.6 + i * 2) * 0.5, y: (i ? 1.9 : 1) + Math.sin(time * 3.3 + i) * 0.25, out: 0.2, pitch: -0.7, toe: 0 };
      else {
        f = foot(g, step + i * 0.5);
        const still: Foot = hark ? { x: i ? 0.8 : -0.5, y: 0, out: 0.55, pitch: 0, toe: 0 } : { x: i ? 2 : -1.7, y: 0, out: 0.45, pitch: 0, toe: 0 };
        f = { x: still.x + (f.x - still.x) * stride, y: f.y * stride, out: still.out * (1 - stride) + f.out * stride, pitch: f.pitch * stride, toe: f.toe * stride };
        // Every third or so step of the sandwalk reaches further.
        if (!hark) { const far = Math.sin(this.beat * 2.1) * 0.22 * this.sand * stride; f.x *= 1 + far; f.out *= 1 + side * 0.5; }
      }
      if (pose !== "air" && pose !== "ride") { f.y += f.x * this.tilt; f.pitch += Math.atan(this.tilt); }
      f.x -= back * Math.cos(this.turn);
      const j = bend(f, HIP - low), k = settling, out = -side * Math.atan2(f.out, HIP - low);
      hip.rotation.z += (j.hip - hip.rotation.z) * k;
      knee.rotation.z += (j.knee - knee.rotation.z) * k;
      ankle.rotation.z += (j.ankle - ankle.rotation.z) * k;
      toes.rotation.z += (f.toe - toes.rotation.z) * k;
      hip.rotation.x += (out - hip.rotation.x) * k;
      ankle.rotation.x = -hip.rotation.x * 0.8;
      // At rest the feet turn outwards; knees of a crouched figure point outwards, too.
      hip.rotation.y = -side * (hark ? 0.22 * (1 - stride) : 0.26 - 0.1 * stride);
    });

    // The back bends: one half in the loins, one half below the shoulders.
    const jolt = this.kick * (RECOIL[this.cls] ?? 0.09);
    this.torso.rotation.z = this.lean * 0.5 + Math.max(0, jolt) * 0.12;
    this.chest.rotation.z = this.lean * 0.5 + Math.max(0, jolt) * 0.3;
    // Shoulders turn against the hips; Fremen sway with their sliding steps.
    const twist = hark ? 0.15 : 0.1 + 0.12 * this.sand;
    const yaw = -wave * twist * stride - this.turn * 0.2, roll = Math.cos(step * Math.PI * 2) * stride * (hark ? 0.05 : 0.04 + 0.07 * this.sand);
    this.torso.rotation.y = yaw * 0.4 - this.turn * 0.25;
    this.chest.rotation.y = yaw * 0.6 + this.turn * 0.25 + this.flinch * 0.3;
    this.torso.rotation.x = roll + this.flinch * 0.1;
    this.chest.rotation.x = -roll * 0.4;
    this.torso.scale.y = 1 + breath * 0.006;
    // The head stays level and looks around while its owner waits.
    this.head.rotation.z = -this.lean * 0.85 + p.pitch * 0.45;
    this.head.rotation.x = -roll * 0.5;
    this.head.rotation.y = -yaw + Math.sin(time * 0.6 + this.root.id) * Math.sin(time * 0.23) * 0.22 * (1 - stride);

    this.kick *= Math.exp(-11 * dt);
    this.ready = Math.max(0, this.ready - dt);
    const stab = this.cls === "fedaykin", carry = (1 - Math.min(1, this.ready * 1.6)) * stride;
    this.arms.rotation.z = p.pitch * (1 - carry * 0.6) - this.lean + jolt + breath * 0.012 - carry * (hark ? 0.3 : 0.38) + hop * 0.05 * stride;
    this.arms.rotation.y = -yaw * (1 - carry * 0.7) + carry * (hark ? 0.42 : 0.3);
    this.arms.position.x = (stab ? 2.2 : -0.45 - Math.max(0, jolt) * 2.6) * this.kick;
    this.arms.position.y = SHOULDER - CHEST + Math.sin((step - g.duty / 2) * Math.PI * 4 - 2.2) * (hark ? 0.16 : 0.07) * stride;
    const ahead = Math.cos(moveAngle - p.aim);
    this.grasp();
    // Cloth hangs down and streams back; every part follows the one above it a little later.
    const hang = -this.lean * 0.75 - Math.min(0.8, speed * 0.0045) * Math.max(0.15, ahead) - (p.air ? 0.3 : 0) + hop * 0.05 * stride;
    let above = 0;
    this.cloak.forEach((c, i) => {
      const goal = hang * (1 + i * 0.12) + Math.sin(time * 4.6 + step * 6 - i * 0.9) * (0.02 + i * 0.012 + stride * 0.02), t = Math.min(dt, 0.04);
      c.speed += ((goal - c.angle) * (150 - i * 28) - c.speed * (15 - i * 2)) * t;
      c.angle += c.speed * t;
      c.bone.rotation.z = c.angle - above;
      above = c.angle;
      if (!i) c.bone.rotation.x = -roll * 0.6 + Math.sin(time * 2.3 + this.root.id) * 0.03;
    });
    for (const j of this.jets) { j.visible = p.air; j.scale.set(0.62, 0.9 + Math.sin(time * 50 + j.position.z) * 0.25 + Math.random() * 0.2, 0.62); }
  }

  /** Arms reach for the weapon wherever it is: shoulder and hand are given, the elbow follows. */
  private grasp() {
    this.arms.updateMatrix();
    for (const { side, shoulder, elbow: rest, wrist, bones } of this.limbs) {
      const [upper, fore, hand] = bones, lift = SHOULDER - CHEST;
      hand.position.set(...wrist).applyMatrix4(this.arms.matrix);
      hand.quaternion.copy(this.arms.quaternion);
      // The shoulder gives way a little towards the hand.
      upper.position.set(shoulder[0], shoulder[1] + lift, shoulder[2]).addScaledVector(was.set(wrist[0], wrist[1] + lift, wrist[2]).sub(hand.position), -0.12);
      elbow(upper.position, hand.position, side, fore.position);
      was.set(rest[0] - shoulder[0], rest[1] - shoulder[1], rest[2] - shoulder[2]).normalize();
      upper.quaternion.setFromUnitVectors(was, is.copy(fore.position).sub(upper.position).normalize());
      was.set(wrist[0] - rest[0], wrist[1] - rest[1], wrist[2] - rest[2]).normalize();
      fore.quaternion.setFromUnitVectors(was, is.copy(hand.position).sub(fore.position).normalize());
    }
  }

  /** Camouflaged: a shimmer instead of a figure. */
  fade(on: boolean) {
    this.faded = on;
    this.body.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o.material === FLAME) return;
      o.material = on ? GHOST : o.userData.solid ?? o.material;
      o.castShadow = !on;
    });
  }

  dispose() { this.shield.material.dispose(); for (const m of this.skins) m.skeleton.dispose(); }
}

const was = new THREE.Vector3(), is = new THREE.Vector3();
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
