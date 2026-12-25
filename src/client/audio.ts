import { Music } from "./music.ts";
import type { Fx, Snapshot } from "../shared/protocol.ts";

/** Fully synthesised sound: no assets to load, which keeps LAN joins instant. */
export class Audio {
  private ctx: AudioContext | null = null;
  private world!: BiquadFilterNode;
  private vacuum!: GainNode;
  private rumble!: GainNode;
  private noise!: AudioBuffer;
  private music!: Music;
  /** 0..1, from the settings. */
  volume = 0.7;
  muted = false;
  /** Where the current sound sits between left and right. */
  private out: AudioNode | null = null;

  /** Must be called from a user gesture. */
  start() {
    if (this.ctx) return void this.ctx.resume();
    const ctx = (this.ctx = new AudioContext());
    this.world = ctx.createBiquadFilter();
    this.world.type = "lowpass"; this.world.frequency.value = 16000;
    this.vacuum = ctx.createGain(); this.vacuum.gain.value = 0.5;
    this.world.connect(this.vacuum).connect(ctx.destination);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    this.loop(420, 0.035).connect(this.world); // desert wind
    this.rumble = this.loop(75, 0);
    this.rumble.connect(this.world);
    // Behind the vacuum, so music also falls silent before a breach, but outside the shield's muffling.
    this.music = new Music(ctx, this.vacuum);
  }

  private loop(cutoff: number, level: number): GainNode {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = cutoff;
    const g = ctx.createGain(); g.gain.value = level;
    src.connect(f).connect(g); src.start();
    return g;
  }

  private burst(vol: number, cutoff: number, len: number, delay = 0) {
    const ctx = this.ctx!, t = ctx.currentTime + delay;
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = "lowpass";
    f.frequency.setValueAtTime(cutoff, t); f.frequency.exponentialRampToValueAtTime(60, t + len);
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + len);
    src.connect(f).connect(g).connect(this.out ?? this.world); src.start(t, Math.random()); src.stop(t + len);
  }

  private tone(vol: number, from: number, to: number, len: number, type: OscillatorType = "sine") {
    const ctx = this.ctx!, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + len);
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + len);
    o.connect(g).connect(this.out ?? this.world); o.start(t); o.stop(t + len);
  }

  update(s: Snapshot) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    // The Holtzman field muffles the outside world.
    this.world.frequency.setTargetAtTime(s.you.shieldOn ? 480 : 16000, t, 0.08);
    const d = s.worm ? Math.hypot(s.worm.x - s.you.x, s.worm.y - s.you.y) : Infinity;
    this.rumble.gain.setTargetAtTime(s.you.faction === "worm" ? 0.3 : 0.9 * Math.max(0, 1 - d / 420), t, 0.15);
    this.music.update(s);
    // Half a second of near-silence before the maw breaks through.
    const hush = s.worm?.state === "telegraph" && d < 450;
    this.vacuum.gain.setTargetAtTime(this.muted ? 0 : (hush ? 0.05 : 0.8) * this.volume, t, hush ? 0.04 : 0.02);
  }

  /** Silence outside a match. */
  quiet() {
    if (this.ctx) this.vacuum.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
  }

  /** Two short notes for a call from the team; falling for danger. */
  call(alarm: boolean) {
    if (!this.ctx) return;
    this.out = this.vacuum;
    this.tone(0.12, alarm ? 880 : 520, alarm ? 520 : 780, 0.16, "triangle");
    this.out = null;
  }

  play(fx: Fx[], s: Snapshot, yaw: number) {
    if (!this.ctx) return;
    // Fremen hear twice as far.
    const range = s.you.faction === "fremen" ? 900 : 450;
    let shots = 0;
    for (const f of fx) {
      const d = Math.hypot(f.x - s.you.x, f.y - s.you.y);
      const v = Math.max(0, 1 - d / (f.k === "breach" || f.k === "blow" ? 1400 : range));
      if (v <= 0) continue;
      const pan = this.ctx.createStereoPanner();
      pan.pan.value = d < 8 ? 0 : Math.sin(Math.atan2(f.y - s.you.y, f.x - s.you.x) - yaw) * 0.8;
      pan.connect(this.world);
      this.out = pan;
      switch (f.k) {
        case "shot": if (shots++ < 4) this.burst(0.16 * v, 3200, 0.09); break;
        case "flame": case "acid": this.burst(0.09 * v, 1300, 0.16); break;
        case "melee": this.tone(0.1 * v, 2600, 1500, 0.12, "triangle"); break;
        case "boom": this.burst(0.7 * v, 900, 0.7); break;
        case "breach": this.burst(1.3 * v, 2400, 2.2); this.tone(0.8 * v, 95, 28, 1.8, "sawtooth"); break;
        case "blow": this.burst(0.5 * v, 700, 1.8); break;
        case "surge": this.burst(0.6 * v, 1100, 1.3); break;
        case "thump": this.tone(0.6 * v, 85, 38, 0.25); break;
        case "emp": this.tone(0.3 * v, 1800, 70, 0.5, "sawtooth"); break;
        case "scan": this.tone(0.12 * v, 900, 1800, 0.35); break;
        case "heal": this.tone(0.07 * v, 520, 780, 0.25); break;
        case "shield": this.tone(0.06 * v, 300, 220, 0.1, "square"); break;
      }
    }
    this.out = null;
  }
}
