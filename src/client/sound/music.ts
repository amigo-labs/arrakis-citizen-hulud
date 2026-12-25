import { WORM } from "../../shared/config.ts";
import { isRock } from "../../shared/map.ts";
import type { Snapshot } from "../../shared/protocol.ts";
import type { Bank, SoundName } from "./bank.ts";

export interface Mood { explore: number; tension: number; worm: number; fight: number; ride: number; endgame: number }

/** What the music should feel like, 0..1 each. Uses only the player's own snapshot, so it never reveals hidden information. */
export function moodOf(s: Snapshot): Mood {
  const { you } = s;
  const endgame = s.time < 180 || s.score.wormStage === 3 || (s.score.fuse > 0 && you.faction !== "worm") ? 1 : 0;
  const stalked = s.units.some((u) => u.kind === "harvester" && u.state !== "drop"
    && s.players.some((p) => p.faction === "fremen" && Math.hypot(p.x - u.x, p.y - u.y) < 30 + 34));
  let worm = 0;
  if (you.faction !== "worm" && you.alive && s.worm && !isRock(you.x, you.y)) {
    worm = Math.max(0, Math.min(1, (WORM.wormsign - Math.hypot(s.worm.x - you.x, s.worm.y - you.y)) / 330));
  }
  const near = s.fx.filter((f) => ["shot", "melee", "flame", "acid", "boom", "eat"].includes(f.k) && Math.hypot(f.x - you.x, f.y - you.y) < 380).length;
  const fight = Math.min(1, near / 3), ride = you.riding || s.worm?.state === "ridden" ? 1 : 0;
  return { explore: 1 - Math.max(worm, fight, endgame * 0.6), tension: stalked ? 1 : 0, worm, fight, ride, endgame };
}

/** Phrygian dominant, the classic "desert" scale. */
const SCALE = [-12, -8, -7, -5, 0, 1, 4, 5, 7, 8, 10, 12];
const RIFF = [0, 0, 12, 0, 1, 0, 12, 1, 0, 0, 12, 0, 4, 1, 0, -2];
/** One sixteenth at 96 beats per minute. */
const STEP = 60 / 96 / 4;
const CALM: Mood = { explore: 1, tension: 0, worm: 0, fight: 0, ride: 0, endgame: 0 };

/** War drums, horns, choir and a lonely duduk, layered by how much is going on. */
export class Music {
  private next = 0;
  private step = 0;
  private note = 5;
  /** Battle heat: rises at once, cools down over about ten seconds. */
  private heat = 0;
  private stalk = 0;
  private drone: { gain: GainNode } | null = null;

  constructor(private ctx: BaseAudioContext, private out: AudioNode, private bank: Bank) {}

  /** `side` null: the theme of the menu. */
  update(side: Snapshot["you"]["faction"] | null, mood: Mood = CALM) {
    const now = this.ctx.currentTime;
    if (!this.drone) {
      const buffer = this.bank.get("drone");
      if (buffer) {
        const src = this.ctx.createBufferSource(), gain = this.ctx.createGain();
        src.buffer = buffer; src.loop = true; gain.gain.value = 0;
        src.connect(gain).connect(this.out); src.start();
        this.drone = { gain };
      }
    }
    this.drone?.gain.gain.setTargetAtTime(side === null ? 0.24 : side === "worm" ? 0.26 : 0.12 + mood.worm * 0.2, now, 1.2);
    const heat = Math.max(mood.fight, mood.ride, mood.endgame * 0.75);
    if (heat > this.heat) this.heat += (heat - this.heat) * 0.25;
    // Schedule slightly ahead; after a hidden tab or pause, skip what was missed.
    if (this.next < now) this.next = now + 0.05;
    while (this.next < now + 0.25) {
      this.heat = Math.max(heat * 0.98, this.heat - STEP * 0.09);
      this.beat(this.next, side, mood);
      this.next += STEP;
      this.step++;
    }
  }

  private beat(t: number, side: Snapshot["you"]["faction"] | null, m: Mood) {
    const i = this.step % 16, bar = Math.floor(this.step / 16), h = this.heat;
    const human = () => t + Math.random() * 0.008;

    // Calm: a voice in the emptiness, a drum far away.
    if (h < 0.35 && m.worm < 0.4) {
      const often = side === "fremen" || side === null ? 0.5 : 0.22;
      if (i % 8 === 0 && Math.random() < often) {
        this.note = Math.max(1, Math.min(SCALE.length - 1, this.note + Math.floor(Math.random() * 5) - 2));
        this.play("duduk", t, 0.2 * m.explore, SCALE[this.note] - (side === "worm" ? 12 : 0), Math.random() * 0.8 - 0.4);
      }
      if (i === 0 && bar % 2 === 0) this.play("warDrum", t, side === null ? 0.42 : 0.2);
      if (i === 6 && bar % 2 === 0) this.play("warDrum", t, side === null ? 0.24 : 0.12);
      if ((side === "fremen" || side === null) && [3, 6, 10, 11, 14].includes(i)) this.play("tek", human(), 0.035 + Math.random() * 0.03, -5, 0.4);
      if (side === "harkonnen" && i === 12 && bar % 4 === 3) this.play("anvil", t, 0.07, -12, -0.4);
    }
    // The menu is an overture: it builds up and breaks every eight bars.
    if (side === null) {
      if (bar % 8 === 0 && i === 0) { this.play("braam", t, 0.5); this.play("warDrum", t, 0.7); }
      if (bar % 8 === 4 && i === 0) this.play("choir", t, 0.2);
      if (bar % 8 >= 4 && [0, 3, 6, 8, 11, 14].includes(i)) this.play("taiko", human(), i % 8 ? 0.14 : 0.24, 0, i % 3 ? 0.3 : -0.3);
      if (bar % 8 === 7 && i >= 8) this.play("taiko", human(), 0.1 + (i - 8) * 0.045, (i % 3) * 2, (i - 12) / 8);
    }

    // The worm is near: two notes, closer and closer together.
    if (m.worm > 0.08 && t >= this.stalk) {
      const gap = 1.15 - m.worm * 0.85;
      this.play("horn", t, 0.12 + m.worm * 0.4, 0);
      this.play("horn", t + gap * 0.42, 0.1 + m.worm * 0.36, 1);
      this.play("warDrum", t, 0.15 + m.worm * 0.35);
      this.stalk = t + gap;
    }
    // Irregular heartbeat while somebody sneaks up on a harvester.
    if (m.tension > 0 && i % 8 === 0) {
      const late = Math.random() * 0.12;
      this.play("taiko", t + late, 0.28, -9); this.play("taiko", t + late + 0.19, 0.18, -11);
    }

    // Battle: every layer waits for its share of heat.
    if (h > 0.18 && i % 2 === 0) this.play("shaker", human(), i % 4 === 2 ? 0.12 : 0.06, 0, 0.35);
    if (h > 0.25) {
      if (i === 0 || i === 10) this.play("warDrum", t, 0.6 * h + 0.1);
      if ([0, 3, 6, 8, 11, 14].includes(i)) this.play("taiko", human(), (i === 0 || i === 8 ? 0.5 : 0.32) * (0.4 + h * 0.6), 0, i % 3 ? 0.35 : -0.35);
      if (bar % 4 === 3 && i >= 10) this.play("taiko", human(), 0.18 + (i - 10) * 0.06, 5 - (i - 10), (i - 12) / 6);
    }
    if (h > 0.4) this.play("strings", human(), 0.17 * h * (i % 4 === 0 ? 1.4 : 1), RIFF[i] + (bar % 4 === 2 ? 1 : 0) - (side === "worm" ? 12 : 0), -0.3);
    if (h > 0.55 && (i === 4 || i === 12)) this.play(side === "fremen" ? "tek" : "anvil", t, side === "fremen" ? 0.2 : 0.16, side === "fremen" ? -7 : -5, 0.3);
    if (h > 0.6 && bar % 2 === 0 && i === 0) this.play("horn", t, 0.4 * h, bar % 4 === 2 ? 1 : 0);
    if ((h > 0.72 || m.ride) && bar % 2 === 0 && i === 0) this.play("choir", t, 0.32 * h, bar % 4 === 2 ? 1 : 0);
    if ((m.ride || (m.endgame && h > 0.8)) && bar % 4 === 0 && i === 0) this.play("braam", t, 0.4);
  }

  private play(name: SoundName, t: number, vol: number, semitones = 0, pan = 0) {
    const buffer = this.bank.get(name);
    if (!buffer || vol < 0.004) return;
    const src = this.ctx.createBufferSource(), g = this.ctx.createGain(), p = this.ctx.createStereoPanner();
    src.buffer = buffer; src.playbackRate.value = 2 ** (semitones / 12);
    g.gain.value = vol; p.pan.value = pan;
    src.connect(g).connect(p).connect(this.out);
    src.start(Math.max(t, this.ctx.currentTime));
  }

  /** The horn blast as the maw breaks through, on top of whatever plays. */
  hit(vol: number, semitones = 0, delay = 0) { this.play("braam", this.ctx.currentTime + delay, vol, semitones); }

  /** The last word of a match. */
  finale(won: boolean) {
    const t = this.ctx.currentTime + 0.1;
    this.heat = 0;
    this.play("warDrum", t, 0.9); this.play("braam", t, 0.8, won ? 0 : -5);
    if (!won) return this.play("choir", t + 1.2, 0.35, -11);
    this.play("choir", t + 0.4, 0.5);
    [0.9, 1.2, 1.5, 1.65, 1.8].forEach((d, i) => this.play("taiko", t + d, 0.4 + i * 0.1, i, i % 2 ? 0.4 : -0.4));
    this.play("braam", t + 2.1, 0.8, 5); this.play("warDrum", t + 2.1, 0.9);
  }
}
