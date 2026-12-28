import type { Report } from "../shared/protocol.ts";
import type { Reports } from "./reports.ts";

export interface Tracker {
  /** Fine-grained token that may write issues in this one repository; without it nothing is opened. */
  token?: string;
  repo?: string;
}

const REPO = "amigo-labs/arrakis-citizen-hulud";
/** Anyone can send reports, so nobody may flood the public list with them. */
const PER_DAY = 5;

/** The public part of a report: where it happened and on what, without the course of the match and the browser. */
export function issueText(message: string, detail: string) {
  const lines = detail.split("\n"), about = lines.findIndex((l) => l.split(" · ").length > 2);
  const facts = (about < 0 ? lines : lines.slice(0, about + 1)).join("\n").slice(0, 1500);
  // Inside a code block nobody is mentioned and no link works.
  const quote = (s: string) => `\`\`\`\n${s.replaceAll("`", "'")}\n\`\`\``;
  return {
    title: `Bug report: ${message.replace(/\s+/g, " ").replace(/[@#<>`]/g, "").slice(0, 120)}`,
    body: `${quote(message)}\n${facts ? `${quote(facts)}\n` : ""}\nOpened by the game when it met this problem for the first time. How often it has happened since and what led to it is at \`/api/reports\` on the server.`,
  };
}

/** Opens one issue per kind of problem. True if `reports` has changed and has to be saved. */
export async function openIssue(reports: Reports, r: Report, { token, repo }: Tracker, now = Date.now(), post: (url: string, init: RequestInit) => Promise<Response> = fetch): Promise<boolean> {
  if (!token || r.kind !== "error") return false;
  const d = reports.data, e = d.errors.find((x) => x.message === r.message), day = new Date(now).toISOString().slice(0, 10);
  if (!e || e.issue !== undefined) return false;
  if (d.filed?.day !== day) d.filed = { day, n: 0 };
  if (d.filed.n >= PER_DAY) return false;
  d.filed.n++;
  // Taken at once: the same report may arrive again while GitHub answers.
  e.issue = 0;
  try {
    const res = await post(`https://api.github.com/repos/${repo || REPO}/issues`, {
      method: "POST", signal: AbortSignal.timeout(10_000), body: JSON.stringify({ ...issueText(r.message, r.detail), labels: ["bug"] }),
      headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "arrakis-server" },
    });
    if (!res.ok) throw new Error(`GitHub answers ${res.status}`);
    e.issue = Number(((await res.json()) as { number: number }).number) || 0;
  } catch (x) {
    // The next report of this kind tries again.
    delete e.issue;
    console.error("Could not open an issue:", (x as Error).message);
  }
  return true;
}
