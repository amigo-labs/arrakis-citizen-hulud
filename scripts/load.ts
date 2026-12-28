/**
 * Fills one room with simulated clients and measures what arrives.
 * Usage: bun scripts/load.ts [http://localhost:3000] [seconds] [players, 5 to 15]
 */
import { unpack } from "../src/shared/wire.ts";
import { teams, validSize } from "../src/shared/config.ts";

const base = process.argv[2] ?? "http://localhost:3000";
const seconds = Number(process.argv[3] ?? 12);
const size = validSize(process.argv[4]), { harkonnen, fremen } = teams(size);
const { code } = await (await fetch(`${base}/api/rooms?size=${size}`, { method: "POST" })).json() as { code: string };
let joined = 0, bytes = 0, largest = 0, snaps = 0;
const gaps: number[] = [], lag: number[] = [];
for (let i = 0; i < size; i++) {
  const ws = new WebSocket(`${base.replace(/^http/, "ws")}/ws/${code}`);
  ws.binaryType = "arraybuffer";
  let last = 0, seq = 0;
  const sent = new Map<number, number>();
  ws.onopen = () => {
    ws.send(JSON.stringify({ t: "join", name: `Load ${i}`, faction: i < harkonnen ? "harkonnen" : i < harkonnen + fremen ? "fremen" : "worm" }));
    setInterval(() => {
      sent.set(++seq, performance.now());
      ws.send(JSON.stringify({ t: "input", i: { mx: Math.random() * 2 - 1, my: Math.random() * 2 - 1, aim: Math.random() * 6, fire: true, shield: true, seq } }));
    }, 50);
  };
  ws.onmessage = (e) => {
    const m = unpack(e.data as string | ArrayBuffer);
    if (!m) throw new Error("The server speaks another version.");
    if (m.t === "joined") joined++;
    if (m.t !== "snap") return;
    const now = performance.now();
    snaps++; const length = (e.data as ArrayBuffer).byteLength; bytes += length; largest = Math.max(largest, length);
    if (last) gaps.push(now - last);
    last = now;
    const at = sent.get(m.you.ack);
    if (at) { lag.push(now - at); sent.delete(m.you.ack); }
  };
}
setTimeout(() => {
  const pct = (a: number[], p: number) => Math.round(a.sort((x, y) => x - y)[Math.floor(a.length * p)] ?? NaN);
  console.log({
    joined, snapshotsPerSecond: +(snaps / size / seconds).toFixed(1), bytesPerSnapshot: Math.round(bytes / snaps), largestSnapshot: largest,
    gapMs: { p50: pct(gaps, 0.5), p99: pct(gaps, 0.99) }, inputToEffectMs: { p50: pct(lag, 0.5), p99: pct(lag, 0.99) },
  });
  process.exit(joined === size ? 0 : 1);
}, seconds * 1000);
