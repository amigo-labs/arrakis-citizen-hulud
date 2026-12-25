import * as THREE from "three";
import type { Kit, Look, V3 } from "./kit.ts";
import { Clay, noise, ramp } from "./sculpt.ts";

export interface Face {
  skin: number;
  /** Colour of brows, stubble and beard. */
  hair: number;
  eye: number;
  /** Width of jaw and cheeks, 1 is average. */
  jaw?: number;
  /** Heavier brow and nose above 1, softer below. */
  bone?: number;
  /** 0 clean-shaven, up to 1 dense stubble. */
  stubble?: number;
  beard?: number;
  moustache?: boolean;
  /** Short hair on the skull. */
  crop?: boolean;
  /** Furrows, 0 to 1. */
  age?: number;
  lips?: number;
  scar?: boolean;
  /** War paint below the eyes. */
  paint?: number;
}

/** A head with bones, lids and lips; its middle is the origin, it is 2.3 high and looks along +x. */
export function face(k: Kit, f: Face, at: V3) {
  const jaw = f.jaw ?? 1, bone = f.bone ?? 1, age = f.age ?? 0;
  const put = (x: number, y: number, z: number): V3 => [x + at[0], y + at[1], z + at[2]];
  const head = new Clay({ c: f.skin, r: 0.6, skin: true }, 0.066);
  head.ball(put(-0.2, 0.36, 0), [0.94, 0.8, 0.74], 0.1).ball(put(0.2, -0.15, 0), [0.6, 0.86, 0.6], 0.3);
  head.bone(put(-0.25, -0.7, 0), put(-0.45, -1.75, 0), 0.5, 0.56, 0.3);
  head.pair((s) => {
    head.bone(put(-0.12, -0.42, s * 0.55 * jaw), put(0.48, -0.93, s * 0.2 * jaw), 0.17, 0.16, 0.24);
    head.ball(put(0.46, -0.14, s * 0.46), [0.2, 0.13, 0.17], 0.2);
    head.bone(put(0.76, 0.22, s * 0.13), put(0.56, 0.24, s * 0.5), 0.085 * bone, 0.075 * bone, 0.16);
    head.bone(put(-0.25, -0.5, s * 0.5), put(0, -1.75, s * 0.12), 0.13, 0.15, 0.2);
  });
  head.ball(put(0.62, -0.95, 0), [0.16, 0.15, 0.19 * jaw], 0.18);
  head.ball(put(0.62, -0.56, 0), [0.2, 0.24, 0.3], 0.18);
  // Sockets first, then the ball of the eye with its lids, then the gap between them.
  head.carve((c) => c.pair((s) => c.ball(put(0.86, 0.04, s * 0.31), [0.2, 0.15, 0.22], 0.14)));
  head.pair((s) => head.ball(put(0.56, 0.02, s * 0.3), 0.205, 0.05));
  head.carve((c) => c.pair((s) => c.ball(put(0.77, 0.005, s * 0.315), [0.17, 0.052, 0.145], 0.02, [s * 0.1, 0, 0])));
  head.bone(put(0.74, 0.13, 0), put(0.97, -0.24, 0), 0.07 * bone, 0.09 * bone, 0.1);
  head.pair((s) => head.ball(put(0.87, -0.29, s * 0.095), [0.09, 0.07, 0.065], 0.06));
  head.carve((c) => c.pair((s) => c.ball(put(0.92, -0.37, s * 0.075), [0.05, 0.035, 0.03], 0.02)));
  // Lips with a parting line.
  head.pair((s) => {
    head.bone(put(0.835, -0.535, s * 0.03), put(0.73, -0.575, s * 0.2), 0.045, 0.02, 0.05);
    head.bone(put(0.82, -0.645, 0), put(0.73, -0.6, s * 0.18), 0.055, 0.02, 0.05);
  });
  head.carve((c) => c.pair((s) => {
    c.bone(put(0.9, -0.592, 0), put(0.76, -0.592, s * 0.21), 0.014, 0.014, 0.03);
    // Fold from the nose to the corner of the mouth.
    c.bone(put(0.85, -0.3, s * 0.2), put(0.72, -0.62, s * 0.31), 0.014 + 0.02 * age, 0.01, 0.07);
    c.bone(put(0.74, 0.0 - 0.13, s * 0.18), put(0.66, -0.17, s * 0.42), 0.008 + 0.02 * age, 0.008, 0.05);
  }));
  head.pair((s) => { head.ball(put(-0.12, -0.04, s * 0.73), [0.17, 0.27, 0.06], 0.05, [0, s * 0.3, -0.15]); });
  head.carve((c) => c.pair((s) => c.ball(put(-0.06, 0, s * 0.8), [0.09, 0.17, 0.05], 0.05)));
  if (f.scar) head.carve((c) => c.bone(put(0.86, 0.42, 0.36), put(0.62, -0.42, 0.5), 0.02, 0.016, 0.04));
  if (age) head.press((x, y) => (x - at[0] > 0.4 && y - at[1] > 0.36 ? Math.max(0, Math.sin((y - at[1]) * 46)) * 0.014 * age : 0));
  const hair = new THREE.Color(f.hair), lip = new THREE.Color(f.lips ?? 0x7a3a30), red = new THREE.Color(0x7e3426), dark = new THREE.Color(0x1c0e0a), scar = new THREE.Color(0xb06a5c), paint = new THREE.Color(f.paint ?? 0);
  head.paint((x, y, z, c) => {
    x -= at[0]; y -= at[1]; z -= at[2];
    const side = Math.abs(z), front = ramp(0.2, 0.6, x);
    c.lerp(red, 0.16 * front * (ramp(0.35, 0, Math.hypot(y + 0.25, side * 0.8)) + 0.6 * ramp(0.25, 0, Math.hypot(y + 0.2, side - 0.45))));
    c.lerp(dark, 0.42 * front * ramp(0.24, 0.1, Math.hypot((y - 0.0) * 1.3, side - 0.31)));
    if (x > 0.66) c.lerp(lip, 0.7 * ramp(0.09, 0.05, Math.abs(y + 0.59)) * ramp(0.24, 0.16, side));
    const strands = noise(x * 16, y * 16, z * 16), beard = ramp(-0.3, -0.62, y - side * 0.35) * ramp(-0.4, -0.05, x) * (y > -0.52 && side < 0.17 && x > 0.8 ? 0.3 : 1) * ramp(-1.35, -1.05, y);
    if (f.stubble) c.lerp(hair, f.stubble * beard * (0.45 + 0.5 * strands));
    if (f.crop) c.lerp(hair, ramp(0.42, 0.62, y + (0.35 - x) * 0.75) * (0.7 + 0.3 * strands));
    if (f.scar) c.lerp(scar, 0.8 * ramp(0.07, 0.02, Math.abs(z - 0.43 + (y * 0.17))) * front * ramp(-0.5, -0.4, y) * ramp(0.5, 0.4, y));
    if (f.paint) c.lerp(paint, 0.75 * front * ramp(0.075, 0.05, Math.abs(y + 0.2 - (side - 0.4) * 0.25)) * ramp(0.14, 0.2, side) * (0.55 + 0.6 * strands));
  });
  const fur: Look = { c: f.hair, r: 0.95 }, brows = new Clay(fur, 0.055);
  brows.pair((s) => brows.chain([put(0.835, 0.225, s * 0.14), put(0.775, 0.275, s * 0.32), put(0.6, 0.235, s * 0.52)], 0.055 * bone, 0.036, 0.05));
  brows.press((x, y, z) => (noise(x * 9, y * 22, z * 22) - 0.5) * 0.028);
  k.clay(head, brows);
  if (f.beard || f.moustache) {
    const b = new Clay(fur, 0.075);
    if (f.beard) {
      const long = f.beard;
      b.pair((s) => b.chain([put(-0.05, -0.3, s * 0.63 * jaw), put(0.1, -0.7, s * 0.52 * jaw), put(0.52, -0.98, s * 0.2)], 0.09, 0.16, 0.15));
      b.bone(put(0.62, -0.92, 0), put(0.62, -0.95 - long, 0), 0.23, 0.07, 0.2);
    }
    b.pair((s) => b.chain([put(0.86, -0.47, s * 0.04), put(0.8, -0.5, s * 0.2), put(0.66, -0.72, s * 0.33)], 0.062, 0.045, 0.06));
    b.press((x, y, z) => (noise(x * 14, y * 3, z * 14) - 0.5) * 0.12);
    k.clay(b);
  }
  k.both((s) => {
    const z = s * 0.3;
    k.ball({ c: 0xb8b4b4, r: 0.12 }, 0.186, put(0.56, 0.005, z));
    k.ball({ c: f.eye, r: 0.08, glow: f.eye === 0x1d5fd0 ? 0.25 : 0 }, [0.03, 0.076, 0.076], put(0.728, 0.005, z - s * 0.01));
    k.ball({ c: 0x050505, r: 0.05 }, [0.02, 0.034, 0.034], put(0.746, 0.005, z - s * 0.01));
  });
}
