import { describe, expect, test } from "bun:test";
import { Allowance } from "../src/server/allowance.ts";
import { api, sender, type Backend } from "../src/server/api.ts";
import { Directory } from "../src/server/directory.ts";
import { parseReport, Reports, reportPage } from "../src/server/reports.ts";
import { Room, type Client } from "../src/server/room.ts";
import type { MatchRecord, ServerMsg } from "../src/shared/protocol.ts";

class Fake implements Client {
  playerId = 0; name = ""; token = ""; log: ServerMsg[] = [];
  send(m: ServerMsg) { this.log.push(m); }
  all<T extends ServerMsg["t"]>(t: T) { return this.log.filter((m) => m.t === t) as Extract<ServerMsg, { t: T }>[]; }
}
const enter = (room: Room, msg: object) => { const c = new Fake(); room.add(c); room.handle(c, JSON.stringify(msg)); return c; };
const join = (room: Room, faction: string) => enter(room, { t: "join", name: faction, faction });

describe("saved matches", () => {
  test("a match goes on in a new server where it stopped", () => {
    let now = 1000;
    const old = new Room(() => now);
    const a = join(old, "fremen"), b = join(old, "worm");
    let saved = "";
    old.onSave = (d) => { saved = d ?? ""; };
    for (let i = 0; i < 1200; i++) { now += 50; old.handle(a, `{"t":"input","i":{"mx":1,"seq":${i}}}`); old.tick(); }
    expect(saved.length).toBeLessThan(400_000);
    const next = new Room(() => now);
    expect(next.load(old.save())).toBe(true);
    expect(JSON.stringify(next.sim.save())).toBe(JSON.stringify({ ...JSON.parse(JSON.stringify(old.sim.save())), players: JSON.parse(JSON.stringify(next.sim.players)) }));
    expect(next.sim.player(a.playerId)!.bot).toBe(true);
    const back = enter(next, { t: "resume", token: a.token });
    expect(back.playerId).toBe(a.playerId);
    expect(next.sim.player(a.playerId)!.bot).toBe(false);
    const before = next.sim.time;
    for (let i = 0; i < 200; i++) { now += 50; next.tick(); }
    expect(next.sim.time).toBeCloseTo(before + 10, 3);
    expect(back.all("snap").length).toBe(200);
    now += 61_000;
    next.tick();
    expect(enter(next, { t: "resume", token: b.token }).all("expired").length).toBe(1);
  });
  test("old, foreign or empty saves are refused, and an empty room clears its save", () => {
    let now = 0;
    const room = new Room(() => now), c = join(room, "worm"), raw = room.save();
    expect(new Room(() => now).load(raw.replace(/"v":\d+/, '"v":0'))).toBe(false);
    now = 700_000;
    expect(new Room(() => now).load(raw)).toBe(false);
    let last: string | null = "x";
    room.onSave = (d) => { last = d; };
    room.handle(c, '{"t":"leave"}');
    expect(last).toBeNull();
  });
  test("a match that keeps failing starts over instead of freezing", () => {
    const room = new Room(), c = join(room, "worm");
    let errors = 0;
    room.onError = () => errors++;
    room.sim.players = null as never;
    for (let i = 0; i < 39; i++) room.safeTick();
    expect(errors).toBe(1);
    const broken = room.sim;
    Object.assign(broken, { players: [] });
    broken.worm = null as never;
    room.safeTick();
    expect(room.sim).not.toBe(broken);
    room.safeTick();
    expect(c.all("snap").length).toBe(1);
  });
});

describe("calls", () => {
  test("reach the own side only, in moderation, and not from the dead", () => {
    const room = new Room();
    const [a, mate, foe, worm] = ["fremen", "fremen", "harkonnen", "worm"].map((f) => join(room, f));
    for (let i = 0; i < 9; i++) room.handle(a, '{"t":"call","kind":"look","x":500,"y":99999}');
    expect(mate.all("call").length).toBe(4);
    expect(mate.all("call")[0]).toMatchObject({ kind: "look", x: 500, y: 1984, id: a.playerId, name: "fremen" });
    expect(foe.all("call").length + worm.all("call").length).toBe(0);
    room.sim.player(foe.playerId)!.alive = false;
    room.handle(foe, '{"t":"call","kind":"help"}');
    room.handle(worm, '{"t":"call","kind":"help"}');
    room.handle(mate, '{"t":"call","kind":"toString"}');
    expect([a, foe, worm].flatMap((c) => c.all("call")).length).toBe(4);
  });
  test("a cry for help comes from where the caller stands", () => {
    const room = new Room(), a = join(room, "harkonnen"), p = room.sim.player(a.playerId)!;
    room.handle(a, '{"t":"call","kind":"help","x":1,"y":1}');
    expect(a.all("call")[0]).toMatchObject({ x: Math.round(p.x), y: Math.round(p.y) });
  });
});

describe("lobby", () => {
  test("one person cannot use up all rooms", () => {
    let now = 0;
    const d = new Directory(50, () => now);
    for (let i = 0; i < 5; i++) expect(d.create(false, "a")).toHaveProperty("code");
    expect(d.create(false, "a")).toEqual({ refused: "many" });
    expect(d.quick("worm", "a")).toEqual({ refused: "many" });
    expect(d.create(false, "b")).toHaveProperty("code");
    now = 121_000;
    expect(d.create(false, "a")).toHaveProperty("code");
    expect(d.rooms.size).toBe(1);
  });
  test("addresses of one household count as one", () => {
    expect(sender("2001:db8:1:2::7")).toBe(sender("2001:0db8:1:2:aaaa:bbbb:cccc:dddd"));
    expect(sender("2001:db8::7")).toBe("2001:db8:0:0");
    expect(sender("203.0.113.9")).toBe("203.0.113.9");
  });
  test("counts matches with people on two sides separately, also on top of old numbers", () => {
    const d = new Directory(), { versus: _, ...old } = d.stats;
    d.loadStats(old);
    const m = (humans: MatchRecord["humans"]) => ({ at: "", winner: "worm", minutes: 1, humans, classes: {} }) as unknown as MatchRecord;
    d.record(m({ harkonnen: 0, fremen: 0, worm: 1 }));
    d.record(m({ harkonnen: 2, fremen: 0, worm: 1 }));
    expect(d.stats.matches).toBe(2);
    expect(d.stats.versus).toEqual({ matches: 1, wins: { harkonnen: 0, fremen: 0, worm: 1 } });
  });
});

describe("free allowance", () => {
  test("stops at three quarters of either limit and starts over at midnight UTC", () => {
    let now = Date.UTC(2026, 0, 1, 23);
    const a = new Allowance(() => now);
    expect(a.left).toBe(1);
    a.add(0, 20 * 37_500);
    expect(a.left).toBeCloseTo(0.5);
    expect(a.spent).toBe(false);
    a.add(37_500);
    expect(a.spent).toBe(true);
    now += 3_600_000;
    expect(a.left).toBe(1);
    a.add(0, 0, 77_000);
    expect(a.spent).toBe(true);
  });
  test("the last round is played to its end, then everybody goes home", () => {
    let now = 1000;
    const room = new Room(() => now), c = join(room, "worm");
    room.lastRound = true;
    room.tick();
    expect(c.all("snap").length).toBe(1);
    room.sim.time = 1e6;
    now += 50; room.tick();
    expect(c.all("end")[0].last).toBe(true);
    now += 30_000; room.tick();
    expect(c.all("expired")).toEqual([{ t: "expired", why: "spent" }]);
    expect(room.idle).toBe(true);
    expect(join(room, "worm").all("joined").length).toBe(0);
    room.lastRound = false;
    expect(join(room, "worm").all("joined").length).toBe(1);
  });
});

describe("reports", () => {
  const r = new Reports(), d = new Directory();
  const host: Backend = {
    stats: () => d.stats, has: (c) => d.has(c), create: (by) => d.create(false, by), quick: (f, by, n) => d.quick(f, by, n),
    report: (x, by) => r.add(x, by), reports: () => r.data,
  };
  const post = (body: unknown, by = "x") => api(new Request("http://h/api/report", { method: "POST", body: JSON.stringify(body) }), host, by);
  test("takes feedback, groups errors, averages frame rates, limits each sender", async () => {
    expect((await post({ kind: "feedback", fun: 9, fair: "2", text: "<script>x</script>", name: "secret" })).status).toBe(200);
    for (const i of [1, 2]) await post({ kind: "error", message: "boom", detail: `d${i}` });
    for (const fps of [60, 30]) await post({ kind: "frames", gpu: "RTX", fps, level: 2 });
    expect(r.data.feedback[0]).toMatchObject({ fun: 5, fair: 0, text: "<script>x</script>" });
    expect(JSON.stringify(r.data)).not.toContain("secret");
    expect(r.data.errors).toMatchObject([{ message: "boom", count: 2, sample: expect.stringContaining("d2") }]);
    expect(r.data.frames).toEqual([{ gpu: "RTX", count: 2, mean: 45, worst: 30, level: 2 }]);
    for (let i = 0; i < 15; i++) await post({ kind: "error", message: "boom" });
    expect((await post({ kind: "error", message: "boom" })).status).toBe(429);
    expect((await post({ kind: "error", message: "boom" }, "y")).status).toBe(200);
    expect(reportPage(r.data)).not.toContain("<script>");
  });
  test("the mean frame rate follows new players, however many there were before", () => {
    const many = new Reports();
    for (const fps of [60, 30]) for (let i = 0; i < 200; i++) many.add({ kind: "frames", gpu: "RTX", fps, level: 2 }, "");
    expect(many.data.frames[0].mean).toBeCloseTo(45);
    expect(reportPage(many.data)).toContain("<td>RTX</td><td>400</td><td>45</td>");
  });
  test("rejects junk", async () => {
    for (const raw of ["", "null", "[]", '{"kind":"toString"}', '{"kind":"error","message":{}}', `"${"x".repeat(9000)}"`]) expect(parseReport(raw)).toBeNull();
    expect((await post({ kind: "nope" })).status).toBe(400);
  });
  test("opens only with the admin key", async () => {
    const get = (pass?: string, key?: string) => api(new Request("http://h/api/reports", pass === undefined ? {} : { headers: { authorization: `Basic ${btoa(`me:${pass}`)}` } }), host, "", key);
    expect((await get("x")).status).toBe(404);
    expect((await get("")).status).toBe(404);
    expect((await get(undefined, "k:ey")).status).toBe(401);
    expect((await get("wrong", "k:ey")).status).toBe(401);
    const ok = await get("k:ey", "k:ey");
    expect(ok.status).toBe(200);
    expect(await ok.text()).toContain("boom");
    // Browsers send the password as UTF-8, as the answer asks them to.
    const utf8 = Array.from(new TextEncoder().encode("me:Wüste"), (b) => String.fromCharCode(b)).join("");
    const umlaut = new Request("http://h/api/reports", { headers: { authorization: `Basic ${btoa(utf8)}` } });
    expect((await api(umlaut, host, "", "Wüste")).status).toBe(200);
  });
});

describe("legal pages", () => {
  const d = new Directory(), host = { stats: () => d.stats } as unknown as Backend;
  const get = (path: string, imprint?: string, language = "de-DE,de;q=0.9") =>
    api(new Request(`http://h/api/${path}`, { headers: { "accept-language": language } }), host, "", undefined, { imprint, host: "cloudflare" });
  test("the imprint shows what the operator entered, and is missing without it", async () => {
    expect((await get("imprint")).status).toBe(404);
    expect((await get("imprint", " | ")).status).toBe(404);
    expect((await (await get("stats")).json()).imprint).toBe(false);
    expect((await (await get("stats", "a@b.example")).json()).imprint).toBe(true);
    const page = await (await get("imprint", "<b>Me</b> | me@example.org")).text();
    expect(page).toContain("&#60;b&#62;Me&#60;/b&#62;<br>");
    expect(page).toContain('<a href="mailto:me@example.org">me@example.org</a>');
  });
  test("the privacy notice speaks the visitor's language and names the contact", async () => {
    expect(await (await get("privacy", "me@example.org")).text()).toContain("mailto:me@example.org");
    expect(await (await get("privacy")).text()).toContain("Wer verantwortlich ist");
    expect(await (await get("privacy?lang=en")).text()).toContain("Who is responsible");
    expect(await (await get("privacy", undefined, "fr")).text()).toContain("Who is responsible");
  });
  test("reports are deleted after the promised time", () => {
    let now = Date.parse("2026-01-01T00:00:00Z");
    const r = new Reports(() => now);
    r.add({ kind: "feedback", fun: 1, fair: 1, text: "old", faction: "", result: "" }, "");
    r.add({ kind: "error", message: "old", detail: "" }, "");
    now += 179 * 86_400_000;
    expect(r.prune()).toBe(false);
    now += 2 * 86_400_000;
    expect(r.prune()).toBe(true);
    expect([r.data.feedback, r.data.errors]).toEqual([[], []]);
  });
  test("nothing is reported without consent", async () => {
    const calls: string[] = [], real = globalThis.fetch;
    globalThis.fetch = (async (_u: string, init: RequestInit) => { calls.push(JSON.parse(String(init.body)).kind); return new Response("{}"); }) as unknown as typeof fetch;
    try {
      const { allowReports, gpu, reportError, send } = await import("../src/client/report.ts");
      reportError("one"); await send({ kind: "frames", gpu: gpu(), fps: 60, level: 2 });
      expect(calls).toEqual([]);
      await send({ kind: "feedback", fun: 1, fair: 1, text: "", faction: "", result: "" });
      allowReports(true); reportError("one"); allowReports(false); reportError("two");
      expect(calls).toEqual(["feedback", "error"]);
    } finally { globalThis.fetch = real; }
  });
});
