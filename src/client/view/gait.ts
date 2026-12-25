/** How people move: paths of the feet, and the joints that follow from them. No drawing here. */

/** Heights of the standing figure: hip, thigh, knee to ankle, ankle to sole. */
export const HIP = 8.7, THIGH = 4.2, SHIN = 3.75, ANKLE = 0.76;

/** Ball of the foot ahead of the ankle, and heel behind it. */
export const BALL = 0.95, HEEL = 0.7;

/** A foot relative to the point below the hip: forward, up, outwards; pitch above 0 lifts the toes, `toe` bends them up. */
export interface Foot { x: number; y: number; out: number; pitch: number; toe: number }
export interface Joints { hip: number; knee: number; ankle: number }
export interface Gait {
  /** Steps of one foot per second. */
  rate: number;
  /** Share of a step during which the foot stands on the ground. */
  duty: number;
  /** Reach of the foot to the front and to the back. */
  front: number; back: number;
  /** How high the foot is pulled up on its way forward, and how far it swings outwards. */
  lift: number; wide: number;
  /** Pitch of the foot when it touches down and when it leaves the ground. */
  land: number; push: number;
  /** Lowering of the hip, up and down with every step, and forward lean of the upper body. */
  drop: number; bounce: number; lean: number;
}

const ease = (a: number, b: number, v: number) => { const k = Math.max(0, Math.min(1, (v - a) / (b - a))); return k * k * (3 - 2 * k); };
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** House Harkonnen: a heavy run, leaning into it, with the heels coming up behind. */
export function run(speed: number): Gait {
  const k = ease(55, 115, speed);
  return {
    rate: mix(1.7, 2.25, k), duty: mix(0.42, 0.34, k), front: mix(2.7, 3.2, k), back: mix(4, 4.9, k),
    lift: mix(2.4, 3.5, k), wide: 0, land: 0.22, push: -0.95, drop: mix(0.4, 0.55, k), bounce: mix(0.4, 0.6, k), lean: mix(0.3, 0.46, k),
  };
}

/**
 * Fremen: low on bent knees. On sand they walk as the worm does not expect it, with sweeping, sliding steps;
 * on rock they only sneak.
 */
export function sneak(speed: number, sand: number): Gait {
  const k = ease(60, 190, speed);
  return {
    rate: mix(1.75, 2.5, k), duty: mix(0.56, 0.4, k), front: mix(3.9, 4.2, k), back: mix(3.7, 4.8, k),
    lift: mix(1.1, 2.4, k), wide: 1.7 * sand * (1 - k * 0.7), land: -0.22, push: -0.6, drop: mix(2.4, 1.9, k), bounce: 0.14, lean: mix(0.56, 0.62, k),
  };
}

/** Steps taken so far, bent out of any even beat. It never runs backwards. */
export const unsteady = (beat: number, sand: number) => beat + sand * (0.1 * Math.sin(beat * Math.PI) + 0.05 * Math.sin(beat * 8.3 + 1));

/** How high the ankle has to be for a tilted foot to touch the ground with its heel or its ball. */
export const tiptoe = (pitch: number) => ANKLE * (Math.cos(pitch) - 1) + (pitch < 0 ? BALL * Math.sin(-pitch) : HEEL * Math.sin(pitch));

/** Where the foot is at a phase from 0 to 1; it touches down at 0. */
export function foot(g: Gait, phase: number): Foot {
  const p = phase - Math.floor(phase);
  if (p < g.duty) {
    const s = p / g.duty, pitch = g.land * (1 - ease(0, 0.3, s)) + g.push * ease(0.5, 1, s);
    return { x: mix(g.front, -g.back, s), y: tiptoe(pitch), out: 0, pitch, toe: Math.max(0, -pitch) };
  }
  const q = (p - g.duty) / (1 - g.duty), pitch = mix(g.push * (1 + 0.25 * Math.sin(Math.PI * Math.min(1, q * 2))), g.land, ease(0.15, 1, q));
  return {
    x: mix(-g.back, g.front, ease(0, 1, q)), y: tiptoe(pitch) + g.lift * Math.sin(Math.PI * Math.pow(q, 0.8)),
    out: g.wide * Math.sin(Math.PI * q), pitch, toe: Math.max(0, -pitch) * (1 - ease(0, 0.35, q)) + Math.max(0, -g.land) * ease(0.8, 1, q),
  };
}

/** Bends hip and knee so that the ankle stands over the foot; `height` is the hip above the ground. */
export function bend(f: Foot, height: number): Joints {
  const down = height - ANKLE - f.y, far = Math.max(1.5, Math.min(THIGH + SHIN - 0.03, Math.hypot(f.x, down)));
  const knee = -Math.acos(Math.max(-1, Math.min(1, (far * far - THIGH * THIGH - SHIN * SHIN) / (2 * THIGH * SHIN))));
  const hip = Math.atan2(f.x, down) + Math.acos(Math.max(-1, Math.min(1, (THIGH * THIGH + far * far - SHIN * SHIN) / (2 * THIGH * far))));
  return { hip, knee, ankle: f.pitch - hip - knee };
}
