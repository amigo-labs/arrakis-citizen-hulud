import { ROSTER, validSize, type Faction } from "../shared/config.ts";
import type { QuickAnswer, Report, Stats } from "../shared/protocol.ts";
import type { Key } from "../shared/text.ts";
import { choose } from "../shared/lang/choose.ts";
import { CODE } from "./directory.ts";
import { hasImprint, legalPage, type Operator } from "./legal.ts";
import { parseReport, reportPage, type ReportData } from "./reports.ts";

type Soon<T> = T | Promise<T>;

/** What a host has to offer; in Cloudflare these calls travel to the lobby object. */
export interface Backend {
  stats(): Soon<Stats>;
  has(code: string): Soon<boolean>;
  create(by: string, size: number, bots: boolean): Soon<QuickAnswer>;
  quick(faction: Faction, by: string, fresh: boolean): Soon<QuickAnswer>;
  report(r: Report, by: string): Soon<boolean>;
  reports(): Soon<ReportData>;
}

export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

/** One key per household: IPv6 customers own a whole /64. */
export function sender(ip: string): string {
  if (!ip.includes(":") || ip.includes(".")) return ip;
  const [head, tail] = ip.split("::");
  const a = head.split(":"), b = tail ? tail.split(":") : [];
  const full = ip.includes("::") ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b] : a;
  return full.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "") || "0").join(":");
}

async function allowed(req: Request, key: string): Promise<boolean> {
  let given = "";
  try {
    const raw = atob((req.headers.get("authorization") ?? "").replace(/^Basic /, ""));
    given = new TextDecoder().decode(Uint8Array.from(raw, (c) => c.charCodeAt(0))).split(":").slice(1).join(":");
  } catch { /* not base64 */ }
  // Equal-length digests keep the comparison from leaking how much of the key was right.
  const digest = async (s: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  const [a, b] = await Promise.all([digest(given), digest(key)]);
  return a.reduce((diff, v, i) => diff | (v ^ b[i]), 0) === 0;
}

const REFUSED = {
  full: [503, "All rooms are busy. Please try again in a few minutes."],
  many: [429, "You already have several rooms open. Close one or try again in a few minutes."],
  spent: [503, "The test server has used up its free playing time for today. It is back at 00:00 UTC."],
} as const satisfies Record<string, [number, Key]>;
const answer = (a: QuickAnswer) => ("refused" in a ? json({ error: REFUSED[a.refused][1] }, REFUSED[a.refused][0]) : json(a));

/** Everything under /api/, the same for both hosts. `by` identifies the caller, or is empty for "do not limit". */
export async function api(req: Request, host: Backend, by: string, adminKey?: string, operator: Operator = { host: "own" }): Promise<Response> {
  const { pathname, searchParams } = new URL(req.url);
  if (pathname === "/api/stats") return json({ ...(await host.stats()), imprint: hasImprint(operator), lan: operator.lan } satisfies Stats);
  if (pathname === "/api/privacy" || (pathname === "/api/imprint" && hasImprint(operator))) {
    const wanted = (req.headers.get("accept-language") ?? "").split(",").map((l) => l.split(";")[0].trim());
    return new Response(legalPage(pathname === "/api/imprint" ? "imprint" : "privacy", choose(searchParams.get("lang"), wanted), operator), {
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache", vary: "accept-language", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'" },
    });
  }
  if (pathname === "/api/quick" || pathname === "/api/rooms" || pathname === "/api/report") {
    if (req.method !== "POST") return json({ error: "Use POST." }, 405);
    if (pathname === "/api/rooms") return answer(await host.create(by, validSize(searchParams.get("size")), searchParams.get("bots") !== "0"));
    if (pathname === "/api/quick") {
      const f = searchParams.get("faction") ?? "";
      return answer(await host.quick(Object.hasOwn(ROSTER, f) ? (f as Faction) : "harkonnen", by, searchParams.has("new")));
    }
    if (Number(req.headers.get("content-length") ?? 0) > 8000) return json({ error: "Too long." }, 413);
    const r = parseReport(await req.text());
    if (!r) return json({ error: "Not a report." }, 400);
    if (r.kind === "error") r.detail = `${r.detail}\n${(req.headers.get("user-agent") ?? "").slice(0, 250)}`;
    return (await host.report(r, by)) ? json({ ok: true }) : json({ error: "Too many reports. Please try again later." satisfies Key }, 429);
  }
  if (pathname === "/api/reports") {
    if (!adminKey) return json({ error: "Set ADMIN_KEY on the server to read reports." }, 404);
    if (!(await allowed(req, adminKey))) {
      return new Response("Any user name, and the admin key as password.", { status: 401, headers: { "www-authenticate": 'Basic realm="Beta reports", charset="UTF-8"' } });
    }
    return new Response(reportPage(await host.reports()), {
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'" },
    });
  }
  const code = /^\/api\/rooms\/([A-Z]+)$/.exec(pathname)?.[1];
  return code && CODE.test(code) && (await host.has(code)) ? json({ code }) : json({ error: "No such room." }, 404);
}
