import { SIZE, teams, type Faction } from "../shared/config.ts";
import type { MatchRecord, QuickAnswer, Stats } from "../shared/protocol.ts";

export interface RoomInfo {
  code: string; open: boolean; free: Record<Faction, number>; humans: number; seen: number;
  /** False: empty places stay empty. */
  bots?: boolean;
  /** Someone has been inside. */
  used?: boolean;
  /** Who opened it; kept in memory only. */
  by?: string;
}

/** No vowels and no lookalikes: codes are easy to read out and never spell a word. */
const LETTERS = "BCDFGHJKLMNPQRSTVWXZ";
export const CODE = /^[BCDFGHJKLMNPQRSTVWXZ]{5}$/;

/** Rooms one person may have open at the same time. */
const PER_PERSON = 5;
const UNUSED = 120_000;

const emptyStats = (): Stats => ({ matches: 0, minutes: 0, wins: { harkonnen: 0, fremen: 0, worm: 0 }, classes: {}, recent: [],
  versus: { matches: 0, wins: { harkonnen: 0, fremen: 0, worm: 0 } } });

/** Knows which rooms exist and sums up finished matches. Storage is up to the host. */
export class Directory {
  rooms = new Map<string, RoomInfo>();
  stats: Stats = emptyStats();

  /** Takes over stored numbers, which may be older than the newest field. */
  loadStats(s: Partial<Stats> | undefined) { this.stats = { ...emptyStats(), ...s }; }

  constructor(private limit = 50, private now: () => number = Date.now) {}

  /** Empty rooms are forgotten after ten minutes, never used ones after two; rooms in use report in regularly. */
  private sweep() {
    for (const [code, r] of this.rooms) if (this.now() - r.seen > (r.used ? 600_000 : UNUSED)) this.rooms.delete(code);
  }

  create(open: boolean, by = "", size = SIZE.standard, bots = true): { code: string } | { refused: "full" | "many" } {
    this.sweep();
    if (by && [...this.rooms.values()].filter((r) => r.by === by).length >= PER_PERSON) return { refused: "many" };
    if (this.rooms.size >= this.limit) return { refused: "full" };
    let code: string;
    do {
      code = Array.from(crypto.getRandomValues(new Uint32Array(5)), (n) => LETTERS[n % LETTERS.length]).join("");
    } while (this.rooms.has(code));
    this.rooms.set(code, { code, open, free: teams(size), humans: 0, seen: this.now(), by, bots });
    return { code };
  }

  /**
   * The fullest open room with people and a seat in this faction. If people play but that seat is taken, the caller
   * may join them on another side; `fresh` declines that and asks for a match of their own.
   */
  quick(faction: Faction, by = "", fresh = false): QuickAnswer {
    this.sweep();
    const open = [...this.rooms.values()].filter((r) => r.open).sort((a, b) => b.humans - a.humans);
    const seat = open.find((r) => r.free[faction] > 0);
    if (seat && (fresh || seat.humans > 0)) return { code: seat.code };
    const company = open.find((r) => r.humans > 0 && Object.values(r.free).some((n) => n > 0));
    if (company && !fresh) return { offer: { code: company.code, free: company.free, humans: company.humans } };
    return seat ? { code: seat.code } : this.create(true, by);
  }

  has(code: string): boolean {
    this.sweep();
    return this.rooms.has(code);
  }

  /** Places in a room, taken or not; 0 if there is no such room. */
  size(code: string): number {
    this.sweep();
    const r = this.rooms.get(code);
    return r ? Object.values(r.free).reduce((a, b) => a + b, r.humans) : 0;
  }

  /** Do bots play the empty places of this room? */
  bots(code: string): boolean { return this.rooms.get(code)?.bots !== false; }

  report(code: string, free: Record<Faction, number>, humans: number, bots = true) {
    let r = this.rooms.get(code);
    // Still in use although it was forgotten here: list it again, as a private room.
    if (!r) this.rooms.set(code, (r = { code, open: false, free, humans, seen: 0, bots }));
    r.used = true;
    r.free = free;
    r.humans = humans;
    r.seen = this.now();
  }

  record(m: MatchRecord) {
    const s = this.stats;
    s.matches++;
    s.minutes = Math.round((s.minutes + m.minutes) * 10) / 10;
    s.wins[m.winner]++;
    if (Object.values(m.humans).filter((n) => n > 0).length > 1) { s.versus.matches++; s.versus.wins[m.winner]++; }
    for (const [cls, v] of Object.entries(m.classes)) {
      const c = (s.classes[cls as keyof Stats["classes"]] ??= { kills: 0, deaths: 0 });
      c.kills += v.kills;
      c.deaths += v.deaths;
    }
    s.recent.unshift({ at: m.at, winner: m.winner, minutes: m.minutes, humans: m.humans.harkonnen + m.humans.fremen + m.humans.worm, size: m.size });
    s.recent.length = Math.min(s.recent.length, 20);
  }
}
