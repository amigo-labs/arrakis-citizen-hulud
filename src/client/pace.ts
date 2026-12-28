/** One stage of the automatic graphics: level of `Scene.setLevel` and the most pixels per CSS pixel. */
export interface Stage { level: number; ratio: number }
/** From the finest picture to the fastest. Fewer pixels come first, because they are missed less than light and shadow. */
export const STAGES: Stage[] = [
  { level: 2, ratio: 1.75 }, { level: 2, ratio: 1.25 }, { level: 2, ratio: 1 }, { level: 1, ratio: 1 }, { level: 1, ratio: 0.8 }, { level: 0, ratio: 0.75 }, { level: 0, ratio: 0.55 },
];
/** Below this the picture misses the 60 frames per second it aims for; some displays run at 59.9. */
const GOAL = 57;
/** Time after a change in which buffers and shaders settle. */
const SETTLE = 1500, WINDOW = 1000;

/** Finds the finest stage that holds 60 frames per second. */
export class Pace {
  stage = 0;
  private frames = 0;
  private since = NaN;
  private slow = 0;
  /** Frame rate of each stage that was too slow. */
  private rates: number[] = [];
  private done = false;

  /** `ratio` is that of the display: stages that would not lower anything there are skipped. */
  constructor(private ratio = 1) {}

  /** Something else takes time, such as a hidden tab or a new match: do not judge it. */
  pause(now: number) { this.frames = 0; this.slow = 0; this.since = now + SETTLE; }

  /** Called for every frame; true if the stage has changed. */
  frame(now: number): boolean {
    if (Number.isNaN(this.since)) this.pause(now);
    if (now < this.since) return false;
    this.frames++;
    if (now - this.since < WINDOW) return false;
    const fps = ((this.frames - 1) * 1000) / (now - this.since);
    this.frames = 1; this.since = now;
    if (this.done) return false;
    this.slow = fps < GOAL ? this.slow + 1 : 0;
    // Two seconds in a row, so that one hiccup changes nothing.
    if (this.slow < 2) return false;
    this.rates[this.stage] = fps;
    const old = this.stage;
    this.stage = this.next(fps < 28 ? 2 : 1);
    if (this.stage === old) {
      // Nothing reaches the goal, maybe because the display or a battery saver sets the pace: the finest of the fastest stays.
      const best = Math.max(...this.rates.filter(Boolean));
      this.stage = this.rates.findIndex((r) => r > best * 0.94);
      this.done = true;
    }
    this.pause(now);
    return this.stage !== old;
  }

  private next(steps: number): number {
    let at = this.stage;
    for (let i = at + 1; i < STAGES.length && steps; i++) {
      if (STAGES[i].level === STAGES[at].level && Math.min(STAGES[i].ratio, this.ratio) >= Math.min(STAGES[at].ratio, this.ratio)) continue;
      at = i; steps--;
    }
    return at;
  }
}
