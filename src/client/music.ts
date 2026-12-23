import { isRock } from "../shared/map.ts";
import type { Snapshot } from "../shared/protocol.ts";

export interface Mood { explore: number; tension: number; worm: number; endgame: number }

/** Layer levels 0..1. Uses only the player's own snapshot, so music never reveals hidden information. */
export function moodOf(s: Snapshot): Mood {
  const { you } = s;
  const endgame = s.time < 180 || s.score.wormStage === 3 ? 1 : 0;
  const stalked = s.units.some((u) => u.kind === "harvester" && u.state !== "drop"
    && s.players.some((p) => p.faction === "fremen" && Math.hypot(p.x - u.x, p.y - u.y) < 30 + 34));
  let worm = 0;
  if (you.faction !== "worm" && you.alive && s.worm && !isRock(you.x, you.y)) {
    worm = Math.max(0, Math.min(1, (160 - Math.hypot(s.worm.x - you.x, s.worm.y - you.y)) / 100));
  }
  return { explore: 1 - Math.max(worm, endgame * 0.6), tension: stalked ? 1 : 0, worm, endgame };
}

const hz = (semitones: number) => 73.42 * 2 ** (semitones / 12); // from D2
/** Phrygian dominant, the classic "desert" scale. */
const SCALE = [24, 25, 28, 29, 31, 32, 34, 36];
const BEAT = 0.5;

export class Music {
  private brass: GainNode;
  private noise: AudioBuffer;
  private nextBeat = 0;
  private beat = 0;
  private note = 3;

  constructor(private ctx: AudioContext, private out: AudioNode) {
    this.noise = ctx.createBuffer(1, ctx.sampleRate / 4, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    // Worm proximity: detuned low brass that swells continuously.
    this.brass = ctx.createGain();
    this.brass.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass"; filter.frequency.value = 340;
    for (const f of [hz(-12), hz(-12) * 1.012, hz(-11), hz(-5)]) {
      const o = ctx.createOscillator();
      o.type = "sawtooth"; o.frequency.value = f;
      o.connect(filter); o.start();
    }
    filter.connect(this.brass).connect(out);
  }

  update(s: Snapshot) {
    const mood = moodOf(s), now = this.ctx.currentTime;
    this.brass.gain.setTargetAtTime(mood.worm * 0.22, now, 0.25);
    // Schedule slightly ahead; after a hidden tab or pause, skip what was missed.
    if (this.nextBeat < now) this.nextBeat = now + 0.05;
    while (this.nextBeat < now + 0.2) {
      this.play(this.nextBeat, mood, s);
      this.nextBeat += BEAT;
      this.beat++;
    }
  }

  private play(t: number, m: Mood, s: Snapshot) {
    const b = this.beat % 16;
    if (s.you.faction === "fremen") {
      if (b % 4 === 0 && Math.random() < 0.55) this.flute(t, 0.05 * m.explore);
    } else if (b === 0) {
      this.pad(t, s.you.faction === "worm" ? -12 : 0, 0.05 * m.explore);
    }
    // Irregular heartbeat.
    if (m.tension > 0 && this.beat % 2 === 0) {
      const late = Math.random() * 0.12;
      this.drum(t + late, 0.3, 58); this.drum(t + late + 0.17, 0.2, 52);
    }
    if (m.endgame > 0) {
      if ([0, 3, 6, 8, 11, 14].includes(b)) this.drum(t, b === 0 ? 0.32 : 0.2, 88);
      if (b % 2 === 1) this.rattle(t, 0.05);
      if (b === 0) this.choir(t, 0.035);
    }
  }

  private envelope(t: number, attack: number, len: number, vol: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.linearRampToValueAtTime(0, t + len);
    g.connect(this.out);
    return g;
  }

  private osc(type: OscillatorType, freq: number, t: number, len: number, to: AudioNode) {
    const o = this.ctx.createOscillator();
    o.type = type; o.frequency.value = freq;
    o.connect(to); o.start(t); o.stop(t + len);
    return o;
  }

  /** Duduk-like reed: soft triangle plus slow vibrato, wandering through the scale. */
  private flute(t: number, vol: number) {
    if (vol < 0.004) return;
    this.note = Math.max(0, Math.min(SCALE.length - 1, this.note + Math.floor(Math.random() * 5) - 2));
    const len = 1.6 + Math.random() * 1.4;
    const o = this.osc("triangle", hz(SCALE[this.note] - 12), t, len, this.envelope(t, 0.25, len, vol));
    const depth = this.ctx.createGain();
    depth.gain.value = 3;
    depth.connect(o.frequency);
    this.osc("sine", 5, t, len, depth);
  }

  private pad(t: number, base: number, vol: number) {
    if (vol < 0.004) return;
    for (const n of [0, 7, 12.08]) this.osc("sawtooth", hz(base + n), t, 8, this.soft(t, 8, vol / 2, 420));
  }

  private choir(t: number, vol: number) {
    for (const n of [12, 13, 19]) this.osc("sawtooth", hz(n), t, 6, this.soft(t, 6, vol, 900));
  }

  private soft(t: number, len: number, vol: number, cutoff: number): AudioNode {
    const f = this.ctx.createBiquadFilter();
    f.type = "lowpass"; f.frequency.value = cutoff;
    f.connect(this.envelope(t, len * 0.35, len, vol));
    return f;
  }

  private drum(t: number, vol: number, freq: number) {
    const o = this.osc("sine", freq, t, 0.3, this.envelope(t, 0.005, 0.28, vol));
    o.frequency.setValueAtTime(freq * 1.6, t);
    o.frequency.exponentialRampToValueAtTime(freq * 0.6, t + 0.2);
  }

  private rattle(t: number, vol: number) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.connect(this.envelope(t, 0.005, 0.07, vol));
    src.start(t); src.stop(t + 0.08);
  }
}
