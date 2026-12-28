import { CLASSES, type ClassId } from "../../shared/config.ts";
import { SIETCH, ground, isRock } from "../../shared/map.ts";
import type { Fx, Snapshot } from "../../shared/protocol.ts";
import { Bank, type SoundName } from "./bank.ts";
import { Music, moodOf } from "./music.ts";

/** Hitscan weapons; everything that flies sounds like a launch. */
const GUN: Partial<Record<ClassId, SoundName>> = {
  trooper: "repeater", engineer: "shotgun", recon: "rifle", commander: "smg", sandrider: "maula", sandwalker: "needle",
};
/** The sound of a shot. Only looks at what the player sees anyway; an unseen shooter stays an unknown gun. */
export function shotSound(f: Fx, s: Snapshot): SoundName {
  const at = (p: { x: number; y: number }, d: number) => Math.hypot(p.x - f.x, p.y - f.y) < d;
  if (s.units.some((u) => (u.kind === "turret" || u.kind === "ornithopter") && at(u, 14))) return "gatling";
  const cls = at(s.you, 5) ? s.you.cls : s.players.find((p) => at(p, 5))?.cls;
  return (cls && GUN[cls]) || "repeater";
}

/**
 * How close a shot passes the ear, or Infinity for one that ends before it gets here, starts beside it or flies away from it.
 * Uses only what the shot shows anyway.
 */
export function nearMiss(f: Fx, you: { x: number; y: number; z: number }): number {
  const dx = f.x2! - f.x, dy = f.y2! - f.y, dz = (f.z2 ?? 0) - (f.z ?? 0), len = Math.hypot(dx, dy, dz) || 1;
  const t = ((you.x - f.x) * dx + (you.y - f.y) * dy + (you.z + 15 - (f.z ?? 0)) * dz) / len;
  if (t < 45 || t > len) return Infinity;
  return Math.hypot(f.x + dx * t / len - you.x, f.y + dy * t / len - you.y, (f.z ?? 0) + dz * t / len - you.z - 15);
}

/** World units per second. Slow enough that a distant breach is seen first and heard after. */
const SOUND_SPEED = 900;
const LOOPS = ["wind", "storm", "grind", "jet", "harvester", "wings", "field", "glide"] as const;
type LoopName = (typeof LOOPS)[number];
interface Voice { vol: number; x?: number; y?: number; range?: number; rate?: number; echo?: number; delay?: number }

/** The mixer: places sounds around the player, muffles, ducks and echoes. */
export class Audio {
  private ctx: BaseAudioContext | null = null;
  private world!: BiquadFilterNode;
  private worldGain!: GainNode;
  private echo!: GainNode;
  private near!: GainNode;
  private musicDuck!: GainNode;
  private musicGain!: GainNode;
  private bank!: Bank;
  private tune!: Music;
  private loops = new Map<LoopName, { gain: GainNode; pan: StereoPannerNode; src: AudioBufferSourceNode }>();
  private last: Snapshot | null = null;
  private yaw = 0;
  private voices = 0;
  private steps = new Map<number, { x: number; y: number; d: number; n: number }>();
  private nextGroan = 0; private nextBeat = 0; private nextAlarm = 0; private nextIdle = 0; private hushed = false;
  /** 0..1, from the settings. */
  volume = 0.7;
  music = 0.8;
  muted = false;

  /** Must be called from a user gesture. Tests and recordings pass their own context. */
  start(given?: BaseAudioContext): Promise<void> {
    if (this.ctx) { if (this.ctx instanceof AudioContext && this.ctx.state !== "running") this.ctx.resume().catch(() => {}); return this.bank.done; }
    const ctx = (this.ctx = given ?? new AudioContext());
    const gain = (v: number) => { const g = ctx.createGain(); g.gain.value = v; return g; };

    // Glue, then a soft ceiling: a breach may be brutal, but it never crackles.
    const glue = ctx.createDynamicsCompressor(), ceiling = ctx.createWaveShaper(), curve = new Float32Array(2049);
    glue.threshold.value = -15; glue.knee.value = 14; glue.ratio.value = 4; glue.attack.value = 0.004; glue.release.value = 0.22;
    for (let i = 0; i < curve.length; i++) { const x = i / 1024 - 1; curve[i] = Math.abs(x) < 0.6 ? x : Math.sign(x) * (0.6 + 0.38 * Math.tanh((Math.abs(x) - 0.6) / 0.38)); }
    ceiling.curve = curve;
    glue.connect(ceiling).connect(ctx.destination);

    this.world = ctx.createBiquadFilter(); this.world.type = "lowpass"; this.world.frequency.value = 18000;
    this.worldGain = gain(0);
    this.world.connect(this.worldGain).connect(glue);
    // Your own body and calls from the team: not muffled by the shield.
    this.near = gain(0); this.near.connect(glue);
    this.musicDuck = gain(1); this.musicGain = gain(0);
    this.musicDuck.connect(this.musicGain).connect(glue);

    // The open desert answers late and softly, the stone of the Sietch at once.
    const room = ctx.createConvolver(), len = 2.6 * ctx.sampleRate, ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c); let low = 0;
      for (let i = 0; i < len; i++) { const t = i / ctx.sampleRate; low += ((Math.random() * 2 - 1) - low) * Math.max(0.05, 0.5 - t * 0.25); d[i] = low * Math.exp(-t * 2.3) * Math.min(1, t * 40); }
    }
    room.buffer = ir;
    this.echo = gain(0.5);
    this.echo.connect(room).connect(this.world);

    this.bank = new Bank();
    this.tune = new Music(ctx, this.musicDuck, this.bank);
    return this.bank.done;
  }

  /** How a place sounds from here. Fremen hear twice as far. */
  private hear(s: Snapshot, x: number, y: number, range: number) {
    const dx = x - s.you.x, dy = y - s.you.y, d = Math.hypot(dx, dy), a = Math.atan2(dy, dx) - this.yaw;
    const v = Math.max(0, 1 - d / range);
    return { d, v: v * v * 0.7 + v * 0.3, pan: d < 8 ? 0 : Math.sin(a) * 0.85 * Math.min(1, d / 40), cut: 700 + 17000 * v ** 1.6 * (Math.cos(a) < 0 && d > 20 ? 0.6 : 1) };
  }

  private shot(name: SoundName, { vol, x, y, range = 450, rate = 1, echo = 0.2, delay = 0 }: Voice, bus: AudioNode = this.world) {
    const ctx = this.ctx!, buffer = this.bank.get(name), s = this.last;
    // Loud sounds always get through; small ones wait until the crowd thins out.
    if (!buffer || (this.voices > 44 && vol < 0.8)) return;
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = buffer; src.playbackRate.value = rate * (0.95 + Math.random() * 0.1);
    let end: AudioNode = src;
    if (s && x !== undefined && y !== undefined) {
      const h = this.hear(s, x, y, range);
      if (h.v < 0.01) return;
      vol *= h.v; delay += h.d / SOUND_SPEED; echo += (1 - h.v) * 0.25;
      const pan = ctx.createStereoPanner(), air = ctx.createBiquadFilter();
      pan.pan.value = h.pan; air.type = "lowpass"; air.frequency.value = h.cut;
      end = src.connect(air).connect(pan);
    }
    g.gain.value = vol;
    end.connect(g).connect(bus);
    if (echo > 0.02) { const e = ctx.createGain(); e.gain.value = echo; g.connect(e).connect(this.echo); }
    this.voices++;
    src.onended = () => { this.voices--; g.disconnect(); };
    src.start(ctx.currentTime + delay);
  }

  private loop(name: LoopName, vol: number, pan = 0, rate = 1) {
    const ctx = this.ctx!;
    let l = this.loops.get(name);
    if (!l) {
      const buffer = vol > 0 ? this.bank.get(name) : undefined;
      if (!buffer) return;
      l = { src: ctx.createBufferSource(), gain: ctx.createGain(), pan: ctx.createStereoPanner() };
      l.src.buffer = buffer; l.src.loop = true; l.gain.gain.value = 0;
      l.src.connect(l.gain).connect(l.pan).connect(this.world); l.src.start(ctx.currentTime, Math.random() * buffer.duration);
      this.loops.set(name, l);
    }
    const t = ctx.currentTime;
    l.gain.gain.setTargetAtTime(vol, t, 0.12); l.pan.pan.setTargetAtTime(pan, t, 0.1); l.src.playbackRate.setTargetAtTime(rate, t, 0.15);
  }
  private closest<T extends { x: number; y: number }>(name: LoopName, s: Snapshot, list: T[], vol: number, range: number, rate = 1) {
    const h = list.map((p) => this.hear(s, p.x, p.y, range)).sort((a, b) => b.v - a.v)[0];
    this.loop(name, h ? vol * h.v : 0, h?.pan ?? 0, rate);
  }

  private levels(hush: boolean) {
    const t = this.ctx!.currentTime, on = this.muted ? 0 : this.volume, quick = hush ? 0.035 : 0.015;
    this.worldGain.gain.setTargetAtTime(on * (hush ? 0.04 : 1), t, quick);
    this.near.gain.setTargetAtTime(on, t, 0.02);
    this.musicGain.gain.setTargetAtTime(on * this.music * (hush ? 0.03 : 1), t, quick);
  }

  /** Nobody listens to the theme of a menu in the background. */
  rest(hidden: boolean) {
    if (!(this.ctx instanceof AudioContext)) return;
    (hidden ? this.ctx.suspend() : this.ctx.resume()).catch(() => {});
  }

  /** Every frame while no match runs: the theme of the menu. */
  idle() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (t < this.nextIdle) return;
    this.nextIdle = t + 0.1;
    if (this.last) this.quiet();
    this.near.gain.setTargetAtTime(this.muted ? 0 : this.volume, t, 0.02);
    this.musicGain.gain.setTargetAtTime(this.muted ? 0 : this.volume * this.music * 0.8, t, 0.4);
    this.tune.update(null);
  }

  /** The desert falls silent, the menu theme may go on. */
  quiet() {
    if (!this.ctx) return;
    this.worldGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
    this.last = null; this.steps.clear();
  }

  /** Tells the ear what the own shot has done; quiet, because it may come ten times a second. */
  hit(what: Snapshot["you"]["hit"]) {
    if (!this.ctx || !what) return;
    if (what === 3) this.shot("anvil", { vol: 0.3, rate: 1.5, echo: 0 }, this.near);
    else this.shot(what === 2 ? "tek" : "spark", { vol: 0.22, rate: what === 2 ? 1.7 : 1.2, echo: 0 }, this.near);
  }

  update(s: Snapshot, yaw: number) {
    if (!this.ctx) return;
    this.yaw = yaw;
    const { you } = s, t = this.ctx.currentTime, before = this.last, ear = you.faction === "fremen" ? 2 : 1;
    this.last = s;
    const isWorm = you.faction === "worm", w = s.worm, d = w ? Math.hypot(w.x - you.x, w.y - you.y) : Infinity;
    const under = isWorm && (w?.state === "under" || w?.state === "telegraph" || w?.state === "driven");
    // The Holtzman field and the sand muffle the outside world.
    this.world.frequency.setTargetAtTime(under ? 950 : you.shieldOn ? 620 : !you.alive && !isWorm ? 420 : 18000, t, under ? 0.2 : 0.05);
    const inside = Math.hypot(you.x - SIETCH.x, you.y - SIETCH.y) < 300;
    this.echo.gain.setTargetAtTime(inside ? 1.1 : 0.5, t, 0.3);

    // Half a second in which the desert holds its breath before the maw breaks through.
    const hush = w?.state === "telegraph" && d < 480;
    if (hush && !this.hushed) this.shot("inhale", { vol: 0.32 * (1 - d / 600), echo: 0 }, this.near);
    this.hushed = hush;
    this.levels(hush);

    // ---- What goes on and on
    const speed = Math.hypot(you.vx, you.vy);
    // The faster you go, the more air streams past the ears.
    const rush = isWorm || inside ? 0 : Math.min(0.14, Math.hypot(speed, you.vz) / 1600);
    this.loop("wind", you.storm ? 0.4 : inside ? 0.04 : 0.09 + rush, 0, you.storm ? 1.5 : 1 + rush);
    const sd = s.storm ? Math.hypot(s.storm.x - you.x, s.storm.y - you.y) - s.storm.r : Infinity;
    this.loop("storm", s.storm ? 0.75 * Math.max(0, Math.min(1, 1 - sd / 500)) : 0, s.storm && sd > 0 ? this.hear(s, s.storm.x, s.storm.y, 9999).pan : 0);
    if (isWorm) this.loop("grind", w?.state === "recover" || w?.state === "breach" ? 0.15 : 0.42 + (s.wormSelf?.momentum ?? 0) * 0.3, 0, 0.85 + (s.wormSelf?.momentum ?? 0) * 0.5);
    else if (w && w.state !== "driven") { const h = this.hear(s, w.x, w.y, 520); this.loop("grind", you.riding ? 0.55 : 1.1 * h.v, h.pan, 0.9 + h.v * 0.35); }
    else this.loop("grind", 0);
    const flying = s.players.filter((p) => p.air && p.id !== you.id);
    if (you.air && !you.mount && you.vz > -8) this.loop("jet", 0.3, 0, 1 + you.vz / 200); else this.closest("jet", s, flying, 0.4, 260 * ear);
    this.closest("harvester", s, s.units.filter((u) => u.kind === "harvester" && u.state === "harvest"), 0.68, 420 * ear);
    if (you.mount) this.loop("wings", 0.4, 0, 1 + speed / 900); else this.closest("wings", s, s.units.filter((u) => u.kind === "ornithopter"), 0.7, 420 * ear);
    this.loop("field", you.shieldOn ? 0.12 : 0);
    const ski = s.players.some((p) => p.id === you.id && p.ski);
    this.loop("glide", ski ? Math.min(0.3, speed / 700) : 0, 0, 0.7 + speed / 400);
    this.walk(s, ear);

    // ---- What has just changed
    if (before && before.you.id === you.id) this.changes(s, before);
    if (you.alive && !isWorm && you.hp < you.maxHp * 0.3 && t > this.nextBeat) {
      this.nextBeat = t + 0.95;
      this.shot("taiko", { vol: 0.3, rate: 0.55, echo: 0 }, this.near); this.shot("taiko", { vol: 0.2, rate: 0.5, echo: 0, delay: 0.21 }, this.near);
    }
    if (s.score.fuse > 0 && !isWorm && t > this.nextAlarm) { this.nextAlarm = t + (s.score.fuse > 10 ? 1 : 0.5); this.shot("alarm", { vol: 0.16, echo: 0.4 }, this.near); }
    // Somewhere below, something answers.
    if (w && !isWorm && (w.state === "under") && d < 420 && t > this.nextGroan) {
      if (this.nextGroan) this.shot("groan", { vol: 0.55, x: w.x, y: w.y, range: 620, rate: 0.75, echo: 0.6 });
      this.nextGroan = t + 7 + Math.random() * 7;
    }
    this.tune.update(you.faction, moodOf(s));
  }

  private changes(s: Snapshot, before: Snapshot) {
    const { you } = s, was = before.you, own = (name: SoundName, vol: number, rate = 1) => this.shot(name, { vol, rate, echo: 0.1 }, this.near);
    if (you.shieldOn !== was.shieldOn) own(you.shieldOn ? "shieldUp" : "shieldDown", 0.3);
    if (you.faction !== "worm") {
      if (was.alive && !you.alive) own("death", 0.7);
      else if (you.alive && was.alive && you.hp < was.hp - 1) own("hurt", Math.min(0.7, 0.2 + (was.hp - you.hp) / 60));
      const def = CLASSES[you.cls], used = (i: 0 | 1 | 2) => you.alive && you.cd[i] > was.cd[i] + 0.08;
      if (!you.mount) {
        if (used(0) && def.primary.kind === "projectile") own("launch", 0.4);
        if (used(1)) { if (def.secondary.kind === "projectile") own("launch", 0.4, 0.9); else if (def.secondary.kind !== "melee" && def.secondary.kind !== "heal") own("tek", 0.35, 0.8); }
        if (used(2)) own(you.cls === "incinerator" ? "shieldUp" : "whoosh", 0.4);
      } else if (used(1)) own("launch", 0.6, 0.7);
      if (!was.riding && you.riding) this.tune.hit(0.7);
    }
    const w = s.worm, old = before.worm;
    if (w && old && old.state === "recover" && w.state === "under") this.shot("dive", { vol: 0.8, x: w.x, y: w.y, range: 700 });
    if (s.score.wormStage > before.score.wormStage) { this.shot("groan", { vol: 0.9, rate: 0.65, echo: 0.7 }); this.tune.hit(0.6, -2); }
    if (s.fx.some((f) => f.k === "breach")) {
      for (const u of before.units) if (u.kind === "harvester" && w && Math.hypot(u.x - w.x, u.y - w.y) < 90 && !s.units.some((o) => o.id === u.id)) this.shot("crush", { vol: 1, x: u.x, y: u.y, range: 900, delay: 0.25 });
    }
  }

  /** Footsteps of everybody in sight, by the distance they cover. */
  private walk(s: Snapshot, ear: number) {
    const seen = new Set<number>();
    for (const p of s.players) {
      seen.add(p.id);
      const me = p.id === s.you.id, last = this.steps.get(p.id);
      if (!last) { this.steps.set(p.id, { x: p.x, y: p.y, d: 0, n: p.id }); continue; }
      last.d += Math.hypot(p.x - last.x, p.y - last.y); last.x = p.x; last.y = p.y;
      if (p.air || p.ski || p.mounted || p.riding) { last.d = 0; continue; }
      const heavy = p.faction === "harkonnen", rock = isRock(p.x, p.y);
      // Fremen walk without rhythm on sand.
      const length = heavy || rock ? 25 : 25 * (1 + 0.32 * Math.sin(last.n * 2.4) + 0.14 * Math.sin(last.n * 5.1));
      if (last.d < length) continue;
      last.d = last.d > 90 ? 0 : last.d - length; last.n++;
      const name: SoundName = rock ? (heavy ? "stepRockHeavy" : "stepRock") : heavy ? "stepSandHeavy" : "stepSand";
      this.shot(name, me ? { vol: heavy ? 0.18 : rock ? 0.09 : 0.14, echo: 0.05 } : { vol: heavy ? 0.42 : rock ? 0.22 : 0.34, x: p.x, y: p.y, range: 130 * ear, echo: 0.05 });
    }
    for (const id of this.steps.keys()) if (!seen.has(id)) this.steps.delete(id);
  }

  /** Two short notes for a call from the team; falling for danger. */
  call(alarm: boolean) {
    if (!this.ctx) return;
    this.shot(alarm ? "alarm" : "ping", { vol: 0.35, rate: alarm ? 1.2 : 0.8, echo: 0 }, this.near);
  }

  /** The match is over. */
  finale(won: boolean) { if (this.ctx) this.tune.finale(won); }

  /** The rest of the mix steps back for a moment. */
  private duck(depth: number, len: number) {
    const g = this.musicDuck.gain, t = this.ctx!.currentTime;
    g.cancelScheduledValues(t); g.setTargetAtTime(depth, t, 0.02); g.setTargetAtTime(1, t + len, 0.6);
  }

  /** A shot is up to three sounds: the weapon, the bullet that passes by, and what it hits. */
  private gunfire(f: Fx, s: Snapshot, range: number) {
    const { you } = s, d = Math.hypot(f.x - you.x, f.y - you.y), name = shotSound(f, s);
    // With distance the crack is lost, and only the thud and its echo arrive.
    const far = Math.max(0, Math.min(1, (d / range - 0.3) / 0.45)), vol = name === "rifle" ? 0.58 : 0.42;
    if (far < 1) this.shot(name, { vol: vol * Math.sqrt(1 - far), x: f.x, y: f.y, range });
    if (far > 0) this.shot("farGun", { vol: 0.62 * Math.sqrt(far), x: f.x, y: f.y, range: range * 1.25, echo: 0.45 });
    if (f.x2 === undefined || f.y2 === undefined || you.faction === "worm" || !you.alive) return;
    const miss = nearMiss(f, you);
    if (miss < 26) this.shot("whizz", { vol: 0.5 * (1 - miss / 30), rate: 0.85 + Math.random() * 0.35, echo: 0.03 });
    const x = f.x2, y = f.y2;
    if (Math.hypot(x - you.x, y - you.y) > 220 || Math.abs((f.z2 ?? 0) - ground(x, y)) > 4) return;
    const rock = isRock(x, y);
    this.shot(rock ? (Math.random() < 0.2 ? "ricochet" : "hitRock") : "hitSand", { vol: rock ? 0.4 : 0.34, x, y, range: 240, rate: 0.85 + Math.random() * 0.3, echo: 0.1 });
  }

  play(fx: Fx[], s: Snapshot) {
    if (!this.ctx) return;
    const range = s.you.faction === "fremen" ? 900 : 450, heard = new Set<string>();
    for (const f of fx) {
      // Seven pellets are one bang.
      const key = `${f.k} ${Math.round(f.x / 6)} ${Math.round(f.y / 6)}`;
      if (heard.has(key) && f.k !== "eat") continue;
      heard.add(key);
      const at = (name: SoundName, vol: number, more: Partial<Voice> = {}) => this.shot(name, { vol, x: f.x, y: f.y, range, ...more });
      switch (f.k) {
        case "shot": this.gunfire(f, s, range); break;
        case "flame": at("flame", 0.6, { echo: 0.05 }); break;
        case "acid": at("hiss", 0.3, { echo: 0.05 }); break;
        case "melee": at("blade", 0.4); break;
        case "boom": {
          const nuke = (f.r ?? 0) >= 250;
          at("boom", nuke ? 2 : 0.55 + (f.r ?? 40) / 140, { range: nuke ? 6000 : range * 1.6, rate: nuke ? 0.42 : 1.25 - (f.r ?? 40) / 200, echo: 0.4 });
          if (nuke) { this.duck(0.2, 2); this.tune.hit(1, -5); }
          break;
        }
        case "breach": {
          const size = [1.12, 0.96, 0.8][(s.worm?.stage ?? 1) - 1], d = Math.hypot(f.x - s.you.x, f.y - s.you.y);
          at("breach", 1.9, { range: 1500, rate: size, echo: 0.5 });
          if (d < 700) { this.duck(0.35, 0.9); this.tune.hit(0.85 * (1 - d / 900), 0, d / SOUND_SPEED); }
          break;
        }
        case "fall": at("bodyFall", 0.5, { range: range * 0.6, echo: 0.08 }); break;
        case "eat": at("gulp", 0.9, { range: 600, delay: 0.3 }); break;
        case "blow": at("blow", 1, { range: 2600, echo: 0.5 }); break;
        case "surge": at("surge", 1, { range: 900, echo: 0.4 }); break;
        case "thump": at("thumper", 0.9, { range: range * 1.4, echo: 0.35 }); break;
        case "emp": at("emp", 0.7, { range: 700 }); break;
        case "scan": at("ping", 0.4, { echo: 0.5 }); break;
        case "heal": at("mend", 0.25); break;
        case "shield": at("spark", 0.3); break;
      }
    }
  }
}
