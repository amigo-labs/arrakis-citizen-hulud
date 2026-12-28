import type { Report } from "../shared/protocol.ts";
import { KEEP_DAYS } from "./legal.ts";

/** What beta testers send, collected without names or addresses. */
export interface ReportData {
  feedback: { at: string; fun: number; fair: number; text: string; faction: string; result: string }[];
  /** Same message, same entry; `sample` holds the details of the latest one. */
  errors: { message: string; count: number; first: string; last: string; sample: string }[];
  /** Frame rates per graphics card. */
  frames: { gpu: string; count: number; mean: number; worst: number; level: number }[];
}

const MAX = { feedback: 500, errors: 100, frames: 200 };
const PER_HOUR = 20;
const HOUR = 3_600_000;

const str = (v: unknown, max: number) =>
  (typeof v === "string" ? v : "").replace(/[^\P{C}\n]/gu, "").trim().slice(0, max);
const int = (v: unknown, lo: number, hi: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.round(Math.max(lo, Math.min(hi, v))) : lo;

/** Everything from the network is untrusted: rebuild it field by field. */
export function parseReport(raw: string): Report | null {
  if (raw.length > 8000) return null;
  let m: any;
  try { m = JSON.parse(raw); } catch { return null; }
  if (!m || typeof m !== "object") return null;
  if (m.kind === "feedback") {
    return { kind: "feedback", fun: int(m.fun, 0, 5), fair: int(m.fair, 0, 5), text: str(m.text, 1000), faction: str(m.faction, 12), result: str(m.result, 12) };
  }
  if (m.kind === "error") {
    const message = str(m.message, 300);
    return message ? { kind: "error", message, detail: str(m.detail, 4000) } : null;
  }
  if (m.kind === "frames") return { kind: "frames", gpu: str(m.gpu, 160) || "unknown", fps: int(m.fps, 0, 1000), level: int(m.level, 0, 2) };
  return null;
}

export class Reports {
  data: ReportData = { feedback: [], errors: [], frames: [] };
  /** Kept in memory only, so addresses are never stored. */
  private sent = new Map<string, number>();
  private hour = 0;

  constructor(private now: () => number = Date.now) {}

  /** Deletes what is older than the privacy notice allows; true if there was something. */
  prune(): boolean {
    const d = this.data, before = d.feedback.length + d.errors.length, since = new Date(this.now() - KEEP_DAYS * 24 * HOUR).toISOString();
    d.feedback = d.feedback.filter((f) => f.at >= since);
    d.errors = d.errors.filter((e) => e.last >= since);
    return d.feedback.length + d.errors.length < before;
  }

  /** False if this sender has reported too much within the hour. */
  add(r: Report, by: string): boolean {
    const now = this.now(), at = new Date(now).toISOString(), d = this.data;
    if (now - this.hour > HOUR) { this.hour = now; this.sent.clear(); }
    const n = (this.sent.get(by) ?? 0) + 1;
    if (by && n > PER_HOUR) return false;
    this.sent.set(by, n);
    this.prune();
    if (r.kind === "feedback") {
      const { kind: _, ...rest } = r;
      d.feedback.unshift({ at, ...rest });
      d.feedback.length = Math.min(d.feedback.length, MAX.feedback);
    } else if (r.kind === "error") {
      const known = d.errors.find((e) => e.message === r.message);
      if (known) { known.count++; known.last = at; known.sample = r.detail; }
      else d.errors.push({ message: r.message, count: 1, first: at, last: at, sample: r.detail });
      d.errors.sort((a, b) => b.last.localeCompare(a.last));
      d.errors.length = Math.min(d.errors.length, MAX.errors);
    } else {
      const known = d.frames.find((f) => f.gpu === r.gpu);
      if (known) {
        known.mean = Math.round((known.mean * known.count + r.fps) / (known.count + 1));
        known.count++; known.worst = Math.min(known.worst, r.fps); known.level = Math.min(known.level, r.level);
      } else if (d.frames.length < MAX.frames) d.frames.push({ gpu: r.gpu, count: 1, mean: r.fps, worst: r.fps, level: r.level });
    }
    return true;
  }
}

const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const table = (head: string[], rows: unknown[][]) => rows.length
  ? `<table><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</table>`
  : "<p>Nothing yet.</p>";
const time = (iso: string) => iso.slice(0, 16).replace("T", " ");

/** The page behind /api/reports. */
export function reportPage(d: ReportData): string {
  const mean = (k: "fun" | "fair") => {
    const v = d.feedback.map((f) => f[k]).filter((n) => n > 0);
    return v.length ? (v.reduce((a, b) => a + b) / v.length).toFixed(1) : "–";
  };
  return `<!DOCTYPE html><meta charset="utf-8"><title>Beta reports</title><style>
body{font:15px/1.45 system-ui,sans-serif;max-width:1100px;margin:32px auto;padding:0 20px;color-scheme:light dark}
table{border-collapse:collapse;width:100%}td,th{text-align:left;vertical-align:top;padding:6px 14px 6px 0;border-bottom:1px solid #8884;white-space:pre-wrap;overflow-wrap:anywhere}th{white-space:nowrap}</style>
<h1>Beta reports</h1>
<h2>Feedback (${d.feedback.length})</h2><p>Fun ${mean("fun")} of 5, fairness ${mean("fair")} of 5. Times are UTC, 0 means no answer.</p>
${table(["When", "Fun", "Fair", "Played", "Result", "Comment"], d.feedback.map((f) => [time(f.at), f.fun, f.fair, f.faction, f.result, f.text]))}
<h2>Errors and other trouble (${d.errors.length})</h2>${table(["Last", "Count", "Message", "Latest details"], d.errors.map((e) => [time(e.last), e.count, e.message, e.sample]))}
<h2>Frame rates</h2>${table(["Graphics card", "Players", "Mean", "Worst", "Lowest quality (0–2)"], [...d.frames].sort((a, b) => a.mean - b.mean).map((f) => [f.gpu, f.count, f.mean, f.worst, f.level]))}`;
}
