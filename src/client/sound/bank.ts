import { Kit } from "./kit.ts";

/**
 * Every sound of the game as a recipe. They are rendered once into buffers when the game starts, so a sound may have
 * dozens of layers and still costs next to nothing during play, and there is nothing to download.
 */
interface Recipe { len: number; make: (k: Kit) => void; stereo?: boolean; loop?: boolean; peak?: number }

const r = (from: number, to: number) => from + Math.random() * (to - from);

/** Small impacts scattered over a time span: falling stones, sand, sparks. */
function patter(k: Kit, count: number, from: number, to: number, low: number, high: number, level: number, len = 0.06) {
  for (let i = 0; i < count; i++) {
    const t = from + (to - from) * Math.random() ** 1.6;
    k.play(k.noise("white", t, t + len), k.filter("bandpass", r(low, high), 2.5), k.hit(level * r(0.3, 1) * (1 - ((t - from) / (to - from)) * 0.7), len, t));
  }
}

/** A gunshot: snap, body, and the echo that open desert throws back. */
const gun = (len: number, snap: number, body: number, punch: number, echo: number): Recipe => ({ len, make(k) {
  const d = k.drive(3); d.connect(k.out);
  k.into(d, k.noise("white", 0, 0.05), k.filter("highpass", snap), k.hit(1.5, 0.07));
  k.into(d, k.noise("white", 0, len), k.filter("lowpass", [[0, snap * 2.2], [len * 0.4, 700]]), k.hit(1.1, len * 0.6));
  k.into(d, k.osc("sine", [[0, body * 2.6], [0.05, body], [0.22, body * 0.6]], 0, 0.3), k.hit(punch * 0.62, 0.2));
  if (echo) for (const [t, v] of [[0.13, 1], [0.27, 0.6], [0.46, 0.35]]) k.play(k.noise("white", t, len), k.filter("lowpass", 1100 - t * 1300), k.hit(echo * v, 0.3, t));
} });

/** Struck metal: partials that do not form a chord. */
function metal(k: Kit, base: number, level: number, len: number, from = 0) {
  for (const [n, v] of [[1, 1], [1.47, 0.7], [2.09, 0.6], [2.56, 0.5], [3.38, 0.4], [4.9, 0.25], [6.7, 0.16]]) {
    k.play(k.osc("sine", base * n * r(0.985, 1.015), from, from + len), k.hit(level * v * 0.3, len / Math.sqrt(n), from));
  }
}

/** A vowel over a rough source: what makes a noise sound like a throat. */
function throat(k: Kit, source: AudioNode, vowel: [[number, number][], number, number][], out: AudioNode) {
  for (const [freq, q, level] of vowel) k.into(out, source, k.filter("bandpass", freq, q), k.gain(level));
}

/** The voice of the Maker. */
function roar(k: Kit, at: number, len: number, level: number) {
  const mix = k.gain([[0, 0], [at, 0], [at + 0.07, level], [at + len * 0.35, level * 0.9], [at + len * 0.7, level * 0.5], [at + len, 0]]);
  const crush = k.drive(5), growl = k.throb([[0, 31], [at + len * 0.4, 24], [at + len, 13]], 0.75, "sawtooth");
  mix.connect(k.out);
  k.into(mix, crush);
  const raw = k.gain(0.22);
  raw.connect(growl);
  for (const f of [41, 55.4, 62, 83, 124.6]) {
    const x = r(0.99, 1.01);
    k.osc("sawtooth", [[at, f * x * 0.8], [at + len * 0.18, f * x * 1.45], [at + len * 0.5, f * x * 1.1], [at + len, f * x * 0.55]], at, at + len).connect(raw);
  }
  k.into(raw, k.noise("brown", at, at + len), k.gain(1.6));
  throat(k, growl, [
    [[[at, 180], [at + len * 0.2, 430], [at + len, 170]], 2.2, 2.4],
    [[[at, 600], [at + len * 0.22, 1150], [at + len, 480]], 2.4, 3.4],
    [[[at, 1700], [at + len * 0.25, 2700], [at + len, 1300]], 3, 3],
    [[[at, 90], [at + len, 60]], 0.8, 1.1],
  ], crush);
}

const step = (sand: boolean, heavy: boolean): Recipe => ({ len: 0.24, peak: 0.6, make(k) {
  if (sand) {
    k.play(k.noise("white"), k.filter("bandpass", [[0, 900], [0.2, 2300]], 0.8), k.gain([[0, 0], [0.03, 0.6], [0.09, 0.25], [0.13, 0.4], [0.23, 0]]));
    k.play(k.osc("sine", [[0, 110], [0.1, 50]]), k.hit(heavy ? 0.7 : 0.3, 0.13));
  } else {
    k.play(k.noise("white"), k.filter("bandpass", 1700, 1.2), k.hit(0.9, 0.06));
    k.play(k.osc("sine", [[0, 170], [0.08, 70]]), k.hit(heavy ? 1 : 0.5, 0.12));
    k.play(k.noise("white", 0.05), k.filter("highpass", 3500), k.hit(0.16, 0.12, 0.05));
  }
  if (heavy) metal(k, 610, 0.25, 0.14, 0.01);
} });

/** Notes from D1 (36.71 Hz). */
export const hz = (semitones: number) => 36.708 * 2 ** (semitones / 12);

function brass(k: Kit, notes: number[], len: number, bright: number, attack: number) {
  const d = k.drive(2.4), f = k.filter("lowpass", [[0, 120], [attack, bright], [len * 0.45, bright * 0.45], [len, 110]], 1.1);
  k.play(d, f, k.gain([[0, 0], [attack * 0.6, 0.9], [len * 0.5, 0.7], [len, 0]]));
  for (const n of notes) for (const x of [0.9965, 1, 1.0042]) k.into(d, k.osc("sawtooth", [[0, hz(n) * x * 0.985], [attack, hz(n) * x], [len, hz(n) * x * 0.99]]), k.gain(0.5 / Math.sqrt(notes.length)));
}

export const RECIPES = {
  // ---- Shai-Hulud
  breach: { len: 7, stereo: true, make(k) {
    // The ground gives way …
    k.play(k.noise("white", 0, 0.14), k.filter("highpass", 500), k.hit(1.1, 0.13));
    k.play(k.osc("sine", [[0, 125], [0.18, 52], [1.2, 27], [3, 21]], 0, 3), k.drive(2.6), k.hit(1.5, 3));
    k.play(k.osc("triangle", [[0, 62], [0.6, 33], [2, 24]], 0, 2.4), k.drive(5), k.filter("lowpass", 260), k.hit(0.9, 2.3));
    k.play(k.noise("brown", 0, 5), k.filter("lowpass", [[0, 900], [4.5, 70]]), k.drive(2), k.gain([[0, 0], [0.04, 1], [0.9, 0.5], [4.8, 0]]));
    // … the Maker screams …
    roar(k, 0.1, 3.7, 1.15);
    k.play(k.osc("triangle", [[0.25, 340], [0.7, 610], [1.6, 420], [2.8, 150]], 0.25, 2.8), k.throb(38, 0.9, "square"), k.filter("bandpass", 700, 1), k.gain([[0, 0], [0.25, 0], [0.6, 0.3], [1.5, 0.2], [2.8, 0]]));
    // … and tons of sand come back down.
    const left = k.ctx.createStereoPanner(), right = k.ctx.createStereoPanner();
    left.pan.value = -0.75; right.pan.value = 0.75; left.connect(k.out); right.connect(k.out);
    for (const side of [left, right]) {
      k.into(side, k.noise("white", 0, 2), k.filter("bandpass", [[0, 2600], [1.8, 500]], 0.5), k.gain([[0, 0], [0.03, 1.2], [0.5, 0.7], [2, 0]]));
      k.into(side, k.noise("white", 0.8, 7), k.filter("highpass", [[0, 1500], [3, 2600], [7, 4200]]), k.throb(r(5, 8), 0.5), k.gain([[0, 0], [0.8, 0], [r(1.7, 2.2), 0.6], [3.6, 0.3], [6.9, 0]]));
    }
    patter(k, 70, 0.7, 5.6, 120, 900, 0.8, 0.12);
    patter(k, 90, 1.2, 6.6, 1800, 6000, 0.25, 0.04);
  } },
  /** Half a second in which the desert holds its breath. */
  inhale: { len: 0.62, make(k) {
    k.play(k.noise(), k.filter("bandpass", [[0, 160], [0.46, 2600]], 1.6), k.gain([[0, 0], [0.3, 0.22], [0.47, 1], [0.5, 0]]));
    k.play(k.osc("sine", [[0, 24], [0.48, 66]]), k.drive(2), k.gain([[0, 0], [0.45, 0.9], [0.5, 0]]));
  } },
  groan: { len: 4.2, peak: 0.8, make(k) {
    roar(k, 0, 4.2, 0.7);
    k.play(k.osc("sine", [[0, 46], [1.4, 69], [4.2, 31]]), k.throb(6.5, 0.4), k.drive(2), k.gain([[0, 0], [0.8, 0.8], [2.6, 0.5], [4.2, 0]]));
  } },
  dive: { len: 2.6, make(k) {
    k.play(k.noise("white"), k.filter("lowpass", [[0, 4200], [2.4, 130]]), k.gain([[0, 0], [0.25, 0.8], [1, 0.4], [2.6, 0]]));
    k.play(k.osc("sine", [[0, 70], [2, 25]]), k.drive(2), k.gain([[0, 0], [0.2, 0.9], [2.5, 0]]));
    patter(k, 40, 0.2, 2.3, 200, 1500, 0.4, 0.08);
  } },
  gulp: { len: 0.9, make(k) {
    patter(k, 14, 0, 0.35, 300, 1500, 1.1, 0.07);
    k.play(k.osc("sine", [[0.1, 210], [0.35, 60], [0.6, 95], [0.8, 38]], 0.1), k.drive(2), k.gain([[0, 0], [0.1, 0], [0.2, 1], [0.85, 0]]));
    k.play(k.noise("brown"), k.filter("lowpass", 600), k.hit(0.8, 0.5));
  } },
  /** A harvester between the teeth. */
  crush: { len: 3, make(k) {
    for (const [t, f] of [[0, 92], [0.24, 131], [0.55, 74], [0.95, 108]]) {
      metal(k, f, 1, 1.6, t);
      k.play(k.noise("white", t, t + 0.3), k.filter("bandpass", 900, 0.8), k.drive(4), k.hit(0.8, 0.28, t));
    }
    k.play(k.osc("sawtooth", [[0.1, 420], [0.8, 180], [1.4, 260], [2.4, 70]], 0.1, 2.5), k.throb(47, 1, "square"), k.filter("bandpass", 1300, 2), k.gain([[0, 0], [0.1, 0.6], [1.4, 0.35], [2.5, 0]]));
    k.play(k.osc("sine", [[0, 90], [1, 28]], 0, 1.4), k.drive(3), k.hit(1, 1.3));
    patter(k, 40, 0.4, 2.8, 1500, 5000, 0.4, 0.05);
  } },
  surge: { len: 3.2, make(k) {
    k.play(k.noise("brown"), k.filter("lowpass", [[0, 200], [0.7, 1000], [3, 120]]), k.drive(2.5), k.gain([[0, 0], [0.5, 1.2], [3.1, 0]]));
    k.play(k.noise("white"), k.filter("bandpass", [[0, 400], [0.9, 2400], [3, 600]], 0.7), k.gain([[0, 0], [0.8, 0.6], [3.1, 0]]));
    k.play(k.osc("sine", [[0, 38], [0.6, 58], [2.6, 26]]), k.drive(3), k.gain([[0, 0], [0.3, 1], [2.8, 0]]));
  } },
  emp: { len: 1.6, make(k) {
    k.play(k.osc("sawtooth", [[0, 2400], [0.5, 90], [1.4, 45]]), k.throb([[0, 90], [1.4, 24]], 1, "square"), k.filter("lowpass", 5000), k.hit(0.7, 1.4));
    patter(k, 60, 0, 1.4, 2500, 8000, 0.9, 0.02);
    k.play(k.osc("sine", [[0, 160], [0.5, 34]], 0, 0.9), k.drive(3), k.hit(1, 0.8));
  } },

  // ---- Weapons and explosions
  repeater: gun(0.34, 1500, 88, 1.1, 0.16),
  smg: gun(0.24, 2300, 125, 0.7, 0.1),
  shotgun: gun(0.7, 850, 62, 1.5, 0.3),
  rifle: gun(1.1, 1700, 74, 1.4, 0.42),
  gatling: gun(0.26, 1100, 66, 1.3, 0.14),
  maula: gun(0.6, 1000, 80, 1.2, 0.2),
  needle: { len: 0.4, peak: 0.7, make(k) {
    k.play(k.osc("sine", [[0, 5200], [0.07, 900], [0.2, 420]], 0, 0.25), k.hit(0.6, 0.2));
    k.play(k.noise("white"), k.filter("bandpass", [[0, 5000], [0.3, 1100]], 1.4), k.hit(0.8, 0.26));
    k.play(k.osc("sine", [[0, 190], [0.08, 80]], 0, 0.15), k.hit(0.6, 0.12));
  } },
  launch: { len: 0.5, peak: 0.7, make(k) {
    k.play(k.osc("sine", [[0, 260], [0.09, 85]], 0, 0.2), k.drive(2), k.hit(1, 0.18));
    k.play(k.noise("white"), k.filter("bandpass", [[0, 700], [0.4, 2400]], 1), k.hit(0.6, 0.4));
  } },
  blade: { len: 0.55, peak: 0.6, make(k) {
    k.play(k.noise("white", 0, 0.22), k.filter("bandpass", [[0, 1100], [0.09, 5200], [0.2, 1900]], 1.8), k.gain([[0, 0], [0.07, 1], [0.21, 0]]));
    metal(k, 1720, 0.6, 0.45, 0.06);
  } },
  flame: { len: 0.4, peak: 0.6, make(k) {
    k.play(k.noise("brown"), k.filter("bandpass", [[0, 380], [0.35, 900]], 0.6), k.throb(27, 0.6), k.drive(2.5), k.gain([[0, 0], [0.06, 1], [0.39, 0]]));
    k.play(k.noise("white"), k.filter("highpass", 2600), k.throb(19, 0.8), k.gain([[0, 0], [0.08, 0.16], [0.39, 0]]));
  } },
  hiss: { len: 0.4, peak: 0.4, make(k) {
    k.play(k.noise("white"), k.filter("bandpass", 4300, 0.9), k.throb(33, 0.5), k.gain([[0, 0], [0.05, 1], [0.39, 0]]));
  } },
  boom: { len: 3.6, stereo: true, make(k) {
    k.play(k.noise("white", 0, 0.1), k.filter("highpass", 900), k.hit(1, 0.09));
    k.play(k.osc("sine", [[0, 145], [0.12, 58], [1, 26]], 0, 1.6), k.drive(3), k.hit(1.4, 1.5));
    k.play(k.noise("white", 0, 2.2), k.filter("lowpass", [[0, 5200], [0.35, 900], [2, 130]]), k.drive(3), k.hit(1.3, 2.1));
    k.play(k.noise("brown", 0.05), k.filter("lowpass", 240), k.throb(7, 0.5), k.gain([[0, 0], [0.2, 0.9], [3.5, 0]]));
    patter(k, 55, 0.25, 3.3, 500, 4500, 0.5, 0.07);
  } },
  hurt: { len: 0.4, peak: 0.8, make(k) {
    k.play(k.osc("sine", [[0, 150], [0.12, 48]], 0, 0.3), k.drive(4), k.hit(1, 0.28));
    k.play(k.noise("white"), k.filter("lowpass", 1300), k.hit(0.8, 0.1));
  } },
  death: { len: 4.5, make(k) {
    k.play(k.osc("sine", [[0, 74], [4, 27]]), k.drive(3), k.hit(1, 4.2));
    metal(k, 98, 0.6, 4);
    k.play(k.noise("white"), k.filter("bandpass", [[0, 1800], [4, 250]], 0.8), k.gain([[0, 0], [0.4, 0.3], [4.4, 0]]));
  } },

  // ---- Machines and gadgets
  thumper: { len: 0.7, make(k) {
    k.play(k.osc("sine", [[0, 150], [0.07, 62], [0.4, 40]], 0, 0.6), k.drive(3), k.hit(1.3, 0.55));
    k.play(k.osc("triangle", [[0, 215], [0.3, 180]], 0, 0.35), k.hit(0.35, 0.3));
    k.play(k.noise("white", 0, 0.05), k.filter("bandpass", 1300, 1), k.hit(0.7, 0.04));
    k.play(k.noise("white", 0.03), k.filter("bandpass", 2600, 0.6), k.hit(0.2, 0.5, 0.03));
  } },
  blow: { len: 5.5, stereo: true, make(k) {
    k.play(k.osc("sine", [[0, 34], [1.1, 62], [5, 24]]), k.drive(3), k.gain([[0, 0], [1, 1.1], [5.4, 0]]));
    k.play(k.noise("white"), k.filter("bandpass", [[0, 220], [1.2, 1900], [5, 500]], 0.5), k.throb(9, 0.35), k.gain([[0, 0], [0.9, 0.3], [1.2, 1], [5.4, 0]]));
    k.play(k.noise("brown"), k.drive(2.5), k.gain([[0, 0], [1.1, 0.9], [4, 0]]));
    for (let i = 0; i < 46; i++) { const t = r(1, 4.8); k.play(k.osc("sine", r(2200, 6400), t, t + 0.3), k.hit(0.07, 0.28, t)); }
  } },
  ping: { len: 1.8, peak: 0.6, make(k) {
    for (const [t, v] of [[0, 1], [0.32, 0.4], [0.64, 0.16]]) k.play(k.osc("sine", [[t, 1250], [t + 0.5, 1180]], t, t + 1), k.hit(v, 0.9, t));
    k.play(k.osc("sine", [[0, 60], [0.3, 180]], 0, 0.4), k.hit(0.5, 0.35));
  } },
  mend: { len: 1.2, peak: 0.5, make(k) {
    [24, 31, 36, 40].forEach((n, i) => k.play(k.osc("sine", hz(n + 12), i * 0.07), k.hit(0.5, 0.9, i * 0.07)));
  } },
  spark: { len: 0.35, peak: 0.6, make(k) {
    k.play(k.osc("sawtooth", [[0, 210], [0.3, 150]]), k.throb(120, 0.9, "square"), k.filter("bandpass", 1500, 1), k.hit(0.8, 0.25));
    patter(k, 9, 0, 0.2, 4000, 9000, 0.9, 0.02);
  } },
  shieldUp: { len: 0.9, peak: 0.6, make(k) {
    k.play(k.osc("sawtooth", [[0, 55], [0.35, 220], [0.8, 165]]), k.throb([[0, 14], [0.4, 60]], 0.7), k.filter("lowpass", [[0, 200], [0.4, 1900], [0.9, 400]], 3), k.gain([[0, 0], [0.2, 1], [0.88, 0]]));
  } },
  shieldDown: { len: 0.8, peak: 0.6, make(k) {
    k.play(k.osc("sawtooth", [[0, 230], [0.7, 42]]), k.throb([[0, 60], [0.7, 11]], 0.7), k.filter("lowpass", [[0, 1900], [0.7, 180]], 3), k.hit(1, 0.75));
  } },
  whoosh: { len: 0.7, peak: 0.6, make(k) {
    k.play(k.noise("white"), k.filter("bandpass", [[0, 500], [0.2, 2600], [0.65, 700]], 1), k.gain([[0, 0], [0.12, 1], [0.68, 0]]));
    k.play(k.osc("sine", [[0, 60], [0.15, 130], [0.6, 45]]), k.gain([[0, 0], [0.1, 0.7], [0.65, 0]]));
  } },
  alarm: { len: 0.5, peak: 0.5, make(k) {
    k.play(k.osc("square", 932), k.filter("lowpass", 2600), k.gain([[0, 0], [0.01, 1], [0.13, 1], [0.15, 0]]));
    k.play(k.osc("square", 740), k.filter("lowpass", 2600), k.gain([[0, 0], [0.17, 0], [0.18, 1], [0.3, 1], [0.33, 0]]));
  } },
  stepSand: step(true, false), stepRock: step(false, false), stepSandHeavy: step(true, true), stepRockHeavy: step(false, true),

  // ---- Endless sounds
  wind: { len: 11, stereo: true, loop: true, peak: 0.7, make(k) {
    for (const [side, f, gust] of [[-0.8, 380, 0.17], [0.8, 460, 0.23], [0, 240, 0.11]]) {
      const pan = k.ctx.createStereoPanner(); pan.pan.value = side; pan.connect(k.out);
      k.into(pan, k.noise("white"), k.filter("bandpass", [[0, f], [3, f * 1.7], [6, f * 0.8], [9, f * 1.4], [13, f]], 1.4), k.throb(gust, 0.8), k.gain(0.9));
      k.into(pan, k.noise("white"), k.filter("highpass", 5200), k.throb(gust * 1.7, 0.9), k.gain(0.05));
    }
  } },
  storm: { len: 8, stereo: true, loop: true, make(k) {
    k.play(k.noise("brown"), k.filter("lowpass", 420), k.throb(0.4, 0.5), k.drive(2.5), k.gain(1));
    for (const f of [560, 910, 1480]) k.play(k.noise("white"), k.filter("bandpass", [[0, f], [2.6, f * 1.5], [5, f * 0.75], [10, f]], 5), k.throb(r(0.3, 0.7), 0.8), k.gain(0.9));
    k.play(k.noise("white"), k.filter("highpass", 3800), k.throb(11, 0.5), k.gain(0.16));
  } },
  /** Something enormous grinds through the sand below. */
  grind: { len: 6, loop: true, make(k) {
    k.play(k.osc("sine", 31), k.throb(1.5, 0.6), k.drive(3), k.gain(0.9));
    k.play(k.osc("sine", 43.7), k.throb(2.3, 0.7), k.drive(2), k.gain(0.5));
    k.play(k.noise("brown"), k.filter("lowpass", 190), k.throb(3.7, 0.6), k.drive(3), k.gain(1.2));
    k.play(k.noise("white"), k.filter("bandpass", 700, 0.7), k.throb(13, 0.9, "sawtooth"), k.throb(1.1, 0.7), k.gain(0.22));
  } },
  jet: { len: 2.4, loop: true, peak: 0.7, make(k) {
    k.play(k.noise("white"), k.filter("bandpass", 950, 0.6), k.throb(31, 0.35), k.gain(0.8));
    k.play(k.noise("brown"), k.filter("lowpass", 300), k.drive(3), k.gain(0.9));
    k.play(k.osc("sawtooth", 92), k.throb(23, 0.5), k.filter("lowpass", 500), k.gain(0.3));
  } },
  harvester: { len: 3.2, loop: true, make(k) {
    for (let i = 0; i < 4; i++) {
      const t = i * 0.8 + 0.02;
      k.play(k.osc("sine", [[t, 120], [t + 0.12, 44]], t, t + 0.5), k.drive(4), k.hit(1.1, 0.45, t));
      metal(k, i % 2 ? 233 : 196, 0.35, 0.5, t + 0.02);
      k.play(k.noise("white", t + 0.4, t + 0.75), k.filter("bandpass", 2300, 1), k.gain([[0, 0], [t + 0.4, 0], [t + 0.5, 0.28], [t + 0.74, 0]]));
    }
    k.play(k.osc("sawtooth", 49), k.throb(7.5, 0.6), k.filter("lowpass", 260), k.drive(2), k.gain(0.4));
  } },
  wings: { len: 2, loop: true, peak: 0.8, make(k) {
    k.play(k.noise("white"), k.filter("bandpass", 480, 0.8), k.throb(22, 1, "triangle"), k.gain(1.3));
    k.play(k.osc("sawtooth", 88), k.throb(22, 0.9), k.filter("lowpass", 620), k.gain(0.5));
    k.play(k.osc("sawtooth", 351), k.filter("bandpass", 1500, 2), k.throb(11, 0.4), k.gain(0.14));
  } },
  field: { len: 2, loop: true, peak: 0.5, make(k) {
    for (const f of [55, 110.5, 165, 221]) k.play(k.osc("sawtooth", f), k.throb(f / 27, 0.4), k.filter("lowpass", 700, 2), k.gain(0.3));
  } },
  glide: { len: 2, loop: true, peak: 0.5, make(k) {
    k.play(k.noise("white"), k.filter("bandpass", 3100, 0.5), k.throb(9, 0.3), k.gain(0.7));
    k.play(k.noise("white"), k.filter("bandpass", 700, 0.8), k.gain(0.4));
  } },

  // ---- Instruments
  taiko: { len: 1.6, stereo: true, make(k) {
    k.play(k.osc("sine", [[0, 165], [0.05, 82], [0.6, 61]], 0, 1.3), k.drive(2.6), k.hit(1.3, 1.2));
    k.play(k.osc("sine", [[0, 250], [0.2, 131]], 0, 0.4), k.hit(0.35, 0.35));
    k.play(k.noise("white", 0, 0.12), k.filter("bandpass", 950, 0.8), k.hit(0.8, 0.1));
    k.play(k.noise("brown", 0.02), k.filter("lowpass", 500), k.hit(0.4, 1.3, 0.02));
  } },
  warDrum: { len: 2.8, stereo: true, make(k) {
    k.play(k.osc("sine", [[0, 105], [0.08, 46], [1.6, 31]], 0, 2.4), k.drive(3.4), k.hit(1.4, 2.2));
    k.play(k.noise("white", 0, 0.2), k.filter("lowpass", 900), k.hit(0.7, 0.18));
    k.play(k.noise("brown"), k.filter("lowpass", 300), k.gain([[0, 0], [0.02, 0.6], [2.7, 0]]));
  } },
  tek: { len: 0.3, peak: 0.6, make(k) {
    k.play(k.noise("white", 0, 0.1), k.filter("bandpass", 2400, 1.6), k.hit(1, 0.08));
    k.play(k.osc("triangle", [[0, 520], [0.05, 390]], 0, 0.2), k.hit(0.6, 0.15));
  } },
  shaker: { len: 0.14, peak: 0.4, make(k) { k.play(k.noise("white"), k.filter("highpass", 6000), k.gain([[0, 0], [0.03, 1], [0.13, 0]])); } },
  anvil: { len: 2, peak: 0.7, make(k) {
    metal(k, 392, 1.1, 1.8);
    k.play(k.noise("white", 0, 0.06), k.filter("highpass", 2000), k.hit(0.8, 0.05));
    k.play(k.osc("sine", [[0, 120], [0.1, 50]], 0, 0.4), k.drive(3), k.hit(0.8, 0.35));
  } },
  /** The great horn blast. */
  braam: { len: 6.5, stereo: true, make(k) {
    brass(k, [0, 12, 19, 24, 31], 6.4, 2600, 0.16);
    k.play(k.osc("sine", [[0, hz(0) * 1.6], [0.25, hz(0)]]), k.drive(2), k.gain([[0, 0], [0.05, 0.6], [2.5, 0.3], [6.4, 0]]));
    metal(k, 73, 0.5, 5);
    k.play(k.noise("white", 0, 0.5), k.filter("lowpass", 1400), k.hit(0.6, 0.45));
  } },
  horn: { len: 1.1, make(k) { brass(k, [0, 12, 24], 1.05, 1500, 0.05); } },
  strings: { len: 0.42, peak: 0.6, make(k) {
    for (const x of [0.994, 1, 1.007, 2.003]) k.play(k.osc("sawtooth", hz(24) * x), k.filter("lowpass", [[0, 2600], [0.38, 600]]), k.gain([[0, 0], [0.012, x > 2 ? 0.2 : 0.5], [0.12, x > 2 ? 0.08 : 0.24], [0.4, 0]]));
    k.play(k.noise("white", 0, 0.04), k.filter("bandpass", 3000, 1), k.hit(0.25, 0.035));
  } },
  choir: { len: 8, stereo: true, peak: 0.8, make(k) {
    const src = k.gain(0.2), out = k.gain([[0, 0], [2.4, 1], [5, 0.9], [7.9, 0]]);
    out.connect(k.out);
    for (const n of [24, 31, 36, 40]) for (const x of [0.992, 0.997, 1.004, 1.009]) {
      const o = k.osc("sawtooth", hz(n) * x), v = k.gain(hz(n) * 0.006);
      k.osc("sine", r(4.4, 5.8)).connect(v).connect(o.frequency); o.connect(src);
    }
    k.into(src, k.noise("white"), k.gain(0.06));
    throat(k, src, [[[[0, 420], [3, 730], [8, 420]], 5, 2.2], [[[0, 900], [3, 1150], [8, 880]], 7, 1.4], [[[0, 2500], [8, 2600]], 9, 0.5]], out);
  } },
  /** Overtone singing in the depths. */
  drone: { len: 10, stereo: true, loop: true, peak: 0.7, make(k) {
    const src = k.gain(0.25);
    for (const [n, x] of [[0, 1], [0, 1.004], [12, 0.998], [7, 1.001]]) k.osc("sawtooth", hz(n) * x).connect(src);
    throat(k, src, [[[[0, 220], [5, 300], [12, 220]], 3, 1.6], [[[0, 590], [3, 880], [6, 660], [9, 1020], [12, 590]], 14, 1.2], [[[0, 80], [12, 80]], 0.7, 1]], k.out);
  } },
  duduk: { len: 3.6, peak: 0.7, make(k) {
    const f = hz(36), o = k.osc("sawtooth", [[0, f * 0.93], [0.16, f], [3.6, f * 0.995]]), o2 = k.osc("square", [[0, f * 0.93], [0.16, f * 1.002], [3.6, f]]);
    const vib = k.gain([[0, 0], [0.9, 0], [1.6, f * 0.012], [3.6, f * 0.016]]);
    k.osc("sine", 5.2).connect(vib); vib.connect(o.frequency); vib.connect(o2.frequency);
    const src = k.gain(0.4); o.connect(src); k.into(src, o2, k.gain(0.5)); k.into(src, k.noise("white"), k.gain(0.12));
    const out = k.gain([[0, 0], [0.14, 0.8], [0.5, 1], [2.3, 0.75], [3.55, 0]]); out.connect(k.out);
    throat(k, src, [[[[0, 430], [3.6, 460]], 3, 1.5], [[[0, 980], [3.6, 940]], 4, 1], [[[0, 2100], [3.6, 2000]], 6, 0.25]], out);
  } },
} satisfies Record<string, Recipe>;
export type SoundName = keyof typeof RECIPES;

const RATE = 32000;
/** A loop overlaps its end with its beginning for this long, so nobody hears the seam. */
const SEAM = 0.7;

export async function bake(name: SoundName): Promise<AudioBuffer> {
  const { len, make, stereo, loop, peak = 0.95 }: Recipe = RECIPES[name];
  const seam = loop ? Math.min(SEAM, len / 4) : 0;
  const ctx = new OfflineAudioContext(stereo ? 2 : 1, Math.ceil((len + seam) * RATE), RATE);
  make(new Kit(ctx, ctx.destination, len + seam));
  const raw = await ctx.startRendering(), n = Math.floor(len * RATE), s = Math.floor(seam * RATE);
  const out = new AudioBuffer({ numberOfChannels: raw.numberOfChannels, length: n, sampleRate: RATE });
  let top = 0;
  for (let c = 0; c < raw.numberOfChannels; c++) {
    const a = raw.getChannelData(c), b = out.getChannelData(c);
    b.set(a.subarray(0, n));
    for (let i = 0; i < s; i++) b[i] = a[i] * Math.sqrt(i / s) + a[n + i] * Math.sqrt(1 - i / s);
    for (const v of b) top = Math.max(top, Math.abs(v));
  }
  for (let c = 0; c < out.numberOfChannels; c++) { const b = out.getChannelData(c); for (let i = 0; i < n; i++) b[i] *= peak / (top || 1); }
  return out;
}

/** Fills up in the background, the most important sounds first. A sound that is not ready yet stays silent. */
export class Bank {
  private ready: Partial<Record<SoundName, AudioBuffer>> = {};
  readonly done: Promise<void>;
  constructor(private bakeOne = bake) {
    const names = Object.keys(RECIPES) as SoundName[];
    const first: SoundName[] = ["wind", "drone", "warDrum", "braam", "grind", "inhale", "breach"];
    const queue = [...first, ...names.filter((n) => !first.includes(n))];
    const work = async () => { for (let n; (n = queue.shift());) this.ready[n] = await this.bakeOne(n); };
    this.done = Promise.all([work(), work()]).then(() => {});
  }
  get(name: SoundName) { return this.ready[name]; }
}
