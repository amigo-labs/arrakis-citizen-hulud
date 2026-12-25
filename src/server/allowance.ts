/** What one day has used of the free plan. Everything counts per account and starts over at 00:00 UTC. */
export interface Usage { day: string; requests: number; seconds: number }

/**
 * Keeps the test server inside Cloudflare's free plan, which otherwise cuts everybody off in the middle of a match.
 * Limits per day: 100,000 requests, where 20 incoming WebSocket messages count as one, and 13,000 GB-s, which is
 * 101,562 seconds of one room with 128 MB. (https://developers.cloudflare.com/durable-objects/platform/pricing/)
 */
export class Allowance {
  /** From here on no new round starts. The rest is for running matches, previews and other projects of the account. */
  static readonly STOP = 0.75;
  usage: Usage = { day: "", requests: 0, seconds: 0 };

  constructor(private now: () => number = Date.now) {}

  private today() {
    const day = new Date(this.now()).toISOString().slice(0, 10);
    if (this.usage.day !== day) this.usage = { day, requests: 0, seconds: 0 };
    return this.usage;
  }
  add(requests: number, messages = 0, seconds = 0) {
    const u = this.today();
    u.requests += requests + messages / 20;
    u.seconds += seconds;
  }
  /** Share of what may be used that is left today, from 1 to 0. */
  get left() {
    const u = this.today();
    return Math.max(0, 1 - Math.max(u.requests / 100_000, u.seconds / 101_562) / Allowance.STOP);
  }
  get spent() { return this.left === 0; }
}
