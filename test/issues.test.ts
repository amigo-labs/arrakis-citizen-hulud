import { expect, test } from "bun:test";
import { issueText, openIssue } from "../src/server/issues.ts";
import { legalPage } from "../src/server/legal.ts";
import { Reports, reportPage } from "../src/server/reports.ts";

const DETAIL = "at fire (main.js:1:2)\nmain.js · RTX 4070 · harkonnen trooper · quality 2\n60 fps, worst 17 ms, trooper 130 at 10,20,30\nMozilla/5.0 (X11)";
const report = (message: string) => ({ kind: "error" as const, message, detail: DETAIL });

function github(status = 201) {
  const calls: { url: string; init: RequestInit; body: any }[] = [];
  return { calls, post: async (url: string, init: RequestInit) => { calls.push({ url, init, body: JSON.parse(String(init.body)) }); return Response.json({ number: 40 + calls.length }, { status }); } };
}

test("a problem gets one issue, however often it is reported", async () => {
  const r = new Reports(), hub = github(), send = async (m: string) => { r.add(report(m), ""); return openIssue(r, report(m), { token: "secret" }, 0, hub.post); };
  // The second arrives while GitHub still answers the first.
  await Promise.all([send("It broke"), send("It broke")]);
  await send("It broke");
  expect(hub.calls.length).toBe(1);
  expect(hub.calls[0].url).toBe("https://api.github.com/repos/amigo-labs/arrakis-citizen-hulud/issues");
  expect(r.data.errors[0]).toMatchObject({ count: 3, issue: 41 });
  expect(reportPage(r.data)).toContain("#41");
  expect(JSON.stringify(r.data)).not.toContain("secret");
});

test("the public issue leaves out the course of the match and the browser, and mentions nobody", () => {
  const { title, body } = issueText("Oh @octocat ```\n# no", DETAIL);
  expect(body).toContain("RTX 4070");
  for (const secret of ["60 fps", "10,20,30", "Mozilla"]) expect(body).not.toContain(secret);
  expect(title).not.toContain("@");
  // One fence around the message and one around the facts, none from the message itself.
  expect(body.match(/```/g)!.length).toBe(4);
});

test("no token, no issue; feedback never becomes one; five a day at most; a failure is tried again", async () => {
  const r = new Reports(), hub = github(), day = 86_400_000;
  r.add(report("a"), "");
  expect(await openIssue(r, report("a"), {}, 0, hub.post)).toBe(false);
  const words = { kind: "feedback" as const, fun: 1, fair: 1, text: "private", faction: "", result: "" };
  r.add(words, "");
  expect(await openIssue(r, words, { token: "t" }, 0, hub.post)).toBe(false);
  expect(hub.calls.length).toBe(0);
  const log = console.error; console.error = () => {};
  await openIssue(r, report("a"), { token: "t" }, 0, github(500).post);
  console.error = log;
  expect(r.data.errors[0].issue).toBeUndefined();
  for (const m of ["a", "b", "c", "d", "e", "f"]) { r.add(report(m), ""); await openIssue(r, report(m), { token: "t" }, 0, hub.post); }
  expect(hub.calls.length).toBe(4);
  await openIssue(r, report("f"), { token: "t" }, day, hub.post);
  expect(hub.calls.length).toBe(5);
});

test("the last five courses are kept, and everything still fits into Cloudflare's storage", () => {
  const r = new Reports();
  for (let i = 0; i < 9; i++) r.add({ kind: "error", message: "same", detail: `run ${i}` }, "");
  expect(r.data.errors[0].sample).toBe("run 8");
  expect(r.data.errors[0].older).toEqual(["run 7", "run 6", "run 5", "run 4"]);
  for (let k = 0; k < 3; k++) for (let i = 0; i < 100; i++) r.add({ kind: "error", message: `m${i}`, detail: "ä".repeat(4000) }, "");
  expect(new TextEncoder().encode(JSON.stringify(r.data)).length).toBeLessThan(2_000_000);
  expect(r.data.errors[0].message).toBe("m99");
});

test("the privacy notice mentions the issues exactly when there are some", () => {
  for (const [lang, words] of [["en", "public entry"], ["de", "öffentlichen Eintrag"]] as const) {
    expect(legalPage("privacy", lang, { host: "cloudflare", issues: true })).toContain(words);
    expect(legalPage("privacy", lang, { host: "cloudflare" })).not.toContain(words);
  }
});
