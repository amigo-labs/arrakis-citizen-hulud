/** Values over time: [seconds, value] pairs, or one constant value. */
export type Curve = number | [number, number][];

const buffers = new WeakMap<BaseAudioContext, Record<string, AudioBuffer>>();
function noiseOf(ctx: BaseAudioContext, color: "white" | "brown"): AudioBuffer {
  const known = buffers.get(ctx) ?? {};
  buffers.set(ctx, known);
  if (known[color]) return known[color];
  const b = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate), d = b.getChannelData(0);
  let last = 0;
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1;
    d[i] = color === "white" ? w : (last = (last + 0.03 * w) / 1.03) * 5;
  }
  return (known[color] = b);
}

function curve(p: AudioParam, c: Curve, at: number, smooth: boolean) {
  if (typeof c === "number") { p.value = c; return; }
  c.forEach(([t, v], i) => {
    if (i === 0) p.setValueAtTime(v, at + t);
    else if (smooth && v > 0) p.exponentialRampToValueAtTime(v, at + t);
    else p.linearRampToValueAtTime(v, at + t);
  });
}

/** Building blocks for layered sounds; everything is scheduled relative to `at`. */
export class Kit {
  constructor(readonly ctx: BaseAudioContext, readonly out: AudioNode, readonly len: number, readonly at = 0) {}

  osc(type: OscillatorType, freq: Curve, from = 0, to = this.len): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type; curve(o.frequency, freq, this.at + from, true);
    o.start(this.at + from); o.stop(this.at + to);
    return o;
  }
  noise(color: "white" | "brown" = "white", from = 0, to = this.len, rate = 1): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource();
    s.buffer = noiseOf(this.ctx, color); s.loop = true; s.playbackRate.value = rate;
    s.start(this.at + from, Math.random() * 3); s.stop(this.at + to);
    return s;
  }
  gain(level: Curve): GainNode {
    const g = this.ctx.createGain();
    curve(g.gain, level, this.at, false);
    return g;
  }
  /** Struck and fading: full at `from`, gone after `len` seconds. */
  hit(level: number, len: number, from = 0): GainNode {
    const g = this.ctx.createGain(), t = this.at + from;
    g.gain.setValueAtTime(0, this.at); g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(level * 0.001, t + len); g.gain.setValueAtTime(0, t + len);
    return g;
  }
  filter(type: BiquadFilterType, freq: Curve, q = 0.7): BiquadFilterNode {
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.Q.value = q; curve(f.frequency, freq, this.at, true);
    return f;
  }
  /** Tube-like distortion: makes low notes audible on small speakers. */
  drive(amount: number): WaveShaperNode {
    const w = this.ctx.createWaveShaper(), c = new Float32Array(1025);
    for (let i = 0; i < c.length; i++) c[i] = Math.tanh(((i / 512) - 1) * amount) / Math.tanh(amount);
    w.curve = c; w.oversample = "2x";
    return w;
  }
  /** Throbbing volume, for growls and engines. */
  throb(freq: Curve, depth: number, type: OscillatorType = "sine"): GainNode {
    const g = this.ctx.createGain(), d = this.ctx.createGain();
    g.gain.value = 1 - depth / 2; d.gain.value = depth / 2;
    this.osc(type, freq).connect(d).connect(g.gain);
    return g;
  }
  /** A signal around zero that wanders at random, about `rate` times a second: nothing in nature swings evenly. */
  wander(rate: number, depth: number, from = 0, to = this.len): AudioNode {
    const f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    f.type = "lowpass"; f.frequency.value = rate; f.Q.value = 0.5;
    // Filtering leaves only a sliver of the noise; this brings it back to the wanted size.
    g.gain.value = (depth * 1.2) / Math.sqrt((rate * 2) / this.ctx.sampleRate);
    this.noise("white", from, to).connect(f).connect(g);
    return g;
  }
  /** Volume that flutters at random instead of throbbing evenly. */
  rough(rate: number, depth: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = 1 - depth / 2;
    this.wander(rate, depth / 2).connect(g.gain);
    return g;
  }
  /** Connects a chain; it ends in the output unless its last part is already connected elsewhere. */
  play(...chain: AudioNode[]) { this.into(this.out, ...chain); }
  into(target: AudioNode, ...chain: AudioNode[]) {
    chain.reduce((a, b) => (a.connect(b), b)).connect(target);
  }
}
