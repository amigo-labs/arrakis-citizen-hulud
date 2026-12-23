import { TEAM_SIZE, type Faction } from "../shared/config.ts";
import type { MatchRecord, Stats } from "../shared/protocol.ts";

export interface RoomInfo { code: string; open: boolean; free: Record<Faction, number>; humans: number; seen: number }

/** No vowels and no lookalikes: codes are easy to read out and never spell a word. */
const LETTERS = "BCDFGHJKLMNPQRSTVWXZ";
export const CODE = /^[BCDFGHJKLMNPQRSTVWXZ]{5}$/;

const emptyStats = (): Stats => ({ matches: 0, minutes: 0, wins: { harkonnen: 0, fremen: 0, worm: 0 }, classes: {}, recent: [] });

/** Knows which rooms exist and sums up finished matches. Storage is up to the host. */
export class Directory {
  rooms = new Map<string, RoomInfo>();
  stats: Stats = emptyStats();

  constructor(private limit = 50, private now: () => number = Date.now) {}

  /** Empty rooms are forgotten after ten minutes; rooms in use report in regularly. */
  private sweep() {
    for (const [code, r] of this.rooms) if (this.now() - r.seen > 600_000) this.rooms.delete(code);
  }

  create(open: boolean): string | null {
    this.sweep();
    if (this.rooms.size >= this.limit) return null;
    let code: string;
    do {
      code = Array.from(crypto.getRandomValues(new Uint32Array(5)), (n) => LETTERS[n % LETTERS.length]).join("");
    } while (this.rooms.has(code));
    this.rooms.set(code, { code, open, free: { ...TEAM_SIZE }, humans: 0, seen: this.now() });
    return code;
  }

  /** The fullest open room that still has a seat in this faction, or a new one. */
  quick(faction: Faction): string | null {
    this.sweep();
    const best = [...this.rooms.values()].filter((r) => r.open && r.free[faction] > 0).sort((a, b) => b.humans - a.humans)[0];
    return best?.code ?? this.create(true);
  }

  has(code: string): boolean {
    this.sweep();
    return this.rooms.has(code);
  }

  report(code: string, free: Record<Faction, number>, humans: number) {
    let r = this.rooms.get(code);
    // Still in use although it was forgotten here: list it again, as a private room.
    if (!r) this.rooms.set(code, (r = { code, open: false, free, humans, seen: 0 }));
    r.free = free;
    r.humans = humans;
    r.seen = this.now();
  }

  record(m: MatchRecord) {
    const s = this.stats;
    s.matches++;
    s.minutes = Math.round((s.minutes + m.minutes) * 10) / 10;
    s.wins[m.winner]++;
    for (const [cls, v] of Object.entries(m.classes)) {
      const c = (s.classes[cls as keyof Stats["classes"]] ??= { kills: 0, deaths: 0 });
      c.kills += v.kills;
      c.deaths += v.deaths;
    }
    s.recent.unshift({ at: m.at, winner: m.winner, minutes: m.minutes, humans: m.humans.harkonnen + m.humans.fremen + m.humans.worm });
    s.recent.length = Math.min(s.recent.length, 20);
  }
}

/** Which faction a quick-play request asks for. */
export const factionOf = (url: string): Faction => {
  const f = new URL(url).searchParams.get("faction") ?? "";
  return Object.hasOwn(TEAM_SIZE, f) ? (f as Faction) : "harkonnen";
};

export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export const BUSY = { error: "All rooms are busy. Please try again in a few minutes." };
