import { appendFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import type { MatchRecord, Report } from "../shared/protocol.ts";
import { sender, type Backend } from "./api.ts";
import { CODE, Directory, type RoomInfo } from "./directory.ts";
import { openIssue, type Tracker } from "./issues.ts";
import type { Operator } from "./legal.ts";
import { Reports } from "./reports.ts";
import { Room, drive, type Client } from "./room.ts";

/** Passes a report on to the developers. Without internet it stays here only. */
function forward(to: string, r: Report) {
  fetch(`${to}/api/report`, { method: "POST", body: JSON.stringify(r), signal: AbortSignal.timeout(10_000) }).catch(() => {});
}

/** Addresses under which others in the same network reach this computer. */
export const lanAddresses = () => Object.values(networkInterfaces()).flatMap((l) => l ?? []).filter((n) => n.family === "IPv4" && !n.internal).map((n) => n.address);

/** Private addresses are a LAN or an unconfigured proxy, where one address may stand for everyone. */
const LOCAL = /^(::ffff:)?(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|^::1$|^f[cd]|^fe80/;
export const callerOf = (ip: string) => (LOCAL.test(ip) ? "" : sender(ip));

export const roomCode = (url: string) => /^\/ws\/([A-Z]+)$/.exec(new URL(url, "http://x").pathname)?.[1] ?? "";

/** Who runs this server, and what somebody who plays on the same computer has to tell friends. */
export function operator(url: string, port: number): Operator {
  const lan = ["localhost", "127.0.0.1"].includes(new URL(url).hostname) ? lanAddresses()[0] : undefined;
  return { imprint: process.env.IMPRINT, host: "own", forwards: !!process.env.REPORT_TO, issues: !!process.env.GITHUB_TOKEN, lan: lan && `http://${lan}:${port}` };
}

export interface House {
  backend: Backend;
  has(code: string): boolean;
  add(code: string, client: Client): void;
  handle(code: string, client: Client, data: string): void;
  remove(code: string, client: Client): void;
  close(): Promise<void>;
}

/** All rooms, statistics and files of a server of one's own; index.ts (Bun) and local.ts (Node, desktop program) put the network around it. */
export async function openHouse({ dataDir, maxRooms = 20, reportTo, tracker = {} }: { dataDir: string; maxRooms?: number; reportTo?: string; tracker?: Tracker }): Promise<House> {
  const log = join(dataDir, "matches.jsonl");
  const reportFile = join(dataDir, "reports.json"), roomFile = join(dataDir, "rooms.json");

  const directory = new Directory(maxRooms);
  const reports = new Reports();
  const rooms = new Map<string, { room: Room; wake: () => void }>();

  for (const line of (await readFile(log, "utf8").catch(() => "")).split("\n")) {
    try { if (line) directory.record(JSON.parse(line) as MatchRecord); } catch { console.warn("Skipping a damaged line in", log); }
  }

  const readJson = async (file: string) => {
    try { return JSON.parse(await readFile(file, "utf8")); } catch { return null; }
  };
  reports.data = (await readJson(reportFile)) ?? reports.data;

  let saving = Promise.resolve();
  function saveReports() {
    saving = saving.then(() => mkdir(dataDir, { recursive: true })).then(() => writeFile(reportFile, JSON.stringify(reports.data)))
      .catch((e) => console.error("Could not save the reports:", e.message));
  }

  function take(r: Report, by: string) {
    if (!reports.add(r, by)) return false;
    saveReports();
    openIssue(reports, r, tracker).then((changed) => { if (changed) saveReports(); });
    return true;
  }

  function roomFor(code: string, size?: number, bots?: boolean) {
    let r = rooms.get(code);
    if (!r) {
      const room = new Room(Date.now, size, bots);
      room.onChange = () => directory.report(code, room.free(), room.humans, room.filled);
      room.onRecord = (m) => {
        directory.record(m);
        mkdir(dataDir, { recursive: true }).then(() => appendFile(log, JSON.stringify(m) + "\n"))
          .catch((e) => console.error("Could not save the match:", e.message));
      };
      room.onError = (e) => {
        console.error("Tick failed:", e);
        take({ kind: "error", message: `Server: ${e}`.slice(0, 300), detail: String((e as Error)?.stack ?? "").slice(0, 2000) }, "");
      };
      r = { room, wake: drive(room) };
      rooms.set(code, r);
    }
    return r;
  }

  setInterval(() => {
    if (reports.prune()) saveReports();
    for (const [code, { room }] of rooms) {
      room.upkeep();
      if (!room.inUse && !directory.has(code)) rooms.delete(code);
    }
  }, 30_000);

  // Matches that were running when the server was stopped.
  for (const { info, data } of ((await readJson(roomFile)) ?? []) as { info: RoomInfo; data: string }[]) {
    try {
      if (!roomFor(info.code).room.load(data)) { rooms.delete(info.code); continue; }
      directory.rooms.set(info.code, { ...info, seen: Date.now() });
      roomFor(info.code).wake();
    } catch (e) { rooms.delete(info.code); console.warn("Could not restore room", info.code, e); }
  }
  await rm(roomFile, { force: true });

  /** For a restart: running matches go on afterwards. */
  async function close() {
    const running = [...rooms].filter(([code, { room }]) => !room.idle && directory.rooms.has(code))
      .map(([code, { room }]) => ({ info: { ...directory.rooms.get(code)!, by: undefined }, data: room.save() }));
    try {
      await mkdir(dataDir, { recursive: true });
      if (running.length) await writeFile(roomFile, JSON.stringify(running));
      await saving;
    } catch (e) { console.error("Could not save the running matches:", (e as Error).message); }
  }

  const host: Backend = {
    stats: () => directory.stats,
    has: (code) => directory.has(code),
    create: (by, size, bots) => directory.create(false, by, size, bots),
    quick: (faction, by, fresh) => directory.quick(faction, by, fresh),
    report: (r, by) => {
      const ok = take(r, by);
      if (ok && reportTo) forward(reportTo, r);
      return ok;
    },
    reports: () => reports.data,
  };

  return {
    backend: host,
    has: (code) => CODE.test(code) && directory.has(code),
    add: (code, client) => roomFor(code, directory.size(code) || undefined, directory.bots(code)).room.add(client),
    handle: (code, client, data) => { const { room, wake } = roomFor(code); room.handle(client, data); wake(); },
    remove: (code, client) => roomFor(code).room.remove(client),
    close,
  };
}
