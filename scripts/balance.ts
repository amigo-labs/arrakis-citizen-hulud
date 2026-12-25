/**
 * Runs headless bot-only matches and prints who wins and how, spread over the CPU cores.
 * Usage: bun run balance [matches] [--size=5..15]     event log of the match with seed N: bun run balance N -v
 */
import { availableParallelism } from "node:os";
import { DT, SIZE } from "../src/shared/config.ts";
import { Bots } from "../src/server/bots.ts";
import { english } from "../src/shared/text.ts";
import { Sim } from "../src/sim/state.ts";
import { stepSim } from "../src/sim/step.ts";

const size = Number(process.argv.find((a) => a.startsWith("--size="))?.slice(7) ?? SIZE.standard);

function playMatch(seed: number, verbose: boolean) {
  const sim = new Sim(seed * 7919, size);
  const bots = new Bots();
  while (!sim.end) {
    bots.step(sim);
    stepSim(sim, DT);
    if (verbose) for (const f of sim.feed) console.log(sim.time.toFixed(0).padStart(5), english(f));
  }
  const total = (faction: string, key: "kills" | "ride") =>
    sim.players.filter((p) => p.faction === faction).reduce((s, p) => s + p.stats[key], 0);
  return {
    result: `${sim.end.winner}: ${sim.end.reason}`,
    stats: {
      seconds: sim.time, quota: sim.quota, outpostsLeft: sim.units.filter((u) => u.kind === "outpost").length,
      wormStage: sim.worm.stage, soldiersEaten: sim.worm.soldiers, harvestersEaten: sim.worm.harvesters,
      ornithoptersEaten: sim.worm.ornithopters,
      harkonnenKills: total("harkonnen", "kills"), fremenKills: total("fremen", "kills"), rideSeconds: total("fremen", "ride"),
    } as Record<string, number>,
  };
}

const matches = Number(process.argv[2] ?? 30);
const shard = process.argv.find((a) => a.startsWith("--shard="))?.slice(8).split("/").map(Number);

if (shard) {
  const [index, count] = shard;
  const out = [];
  for (let seed = 1 + index; seed <= matches; seed += count) out.push(playMatch(seed, false));
  console.log(JSON.stringify(out));
} else if (process.argv.includes("-v")) {
  console.log(playMatch(matches, true));
} else {
  const count = Math.min(matches, Math.max(1, availableParallelism()));
  const parts = await Promise.all(Array.from({ length: count }, async (_, i) => {
    const proc = Bun.spawn([process.execPath, import.meta.path, String(matches), `--shard=${i}/${count}`, `--size=${size}`], { stdout: "pipe", stderr: "inherit" });
    const text = await new Response(proc.stdout).text();
    if (await proc.exited !== 0) throw new Error(`shard ${i} failed`);
    return JSON.parse(text) as ReturnType<typeof playMatch>[];
  }));
  const all = parts.flat();
  const wins: Record<string, number> = {};
  for (const m of all) wins[m.result] = (wins[m.result] ?? 0) + 1;
  console.log(wins);
  console.log(`averages over ${all.length} matches`, Object.fromEntries(
    Object.keys(all[0].stats).map((k) => [k, +(all.reduce((s, m) => s + m.stats[k], 0) / all.length).toFixed(1)]),
  ));
}
