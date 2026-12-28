/** Puts the server and the client into desktop/app, from where the desktop program hosts matches. Usage: bun run build:desktop */
import { cp, rm } from "node:fs/promises";
import { join } from "node:path";
import { $ } from "bun";

const root = join(import.meta.dir, ".."), out = join(root, "desktop/app");
await $`bun run build`.cwd(root).quiet();
const built = await Bun.build({
  entrypoints: [join(root, "src/server/local.ts")], target: "node", format: "esm", minify: true, outdir: out, naming: "server.mjs",
  // Optional native helpers of ws.
  external: ["bufferutil", "utf-8-validate"],
});
if (!built.success) throw new AggregateError(built.logs, "The server does not build.");
await rm(join(out, "client"), { recursive: true, force: true });
await cp(join(root, "dist"), join(out, "client"), { recursive: true });
console.log("desktop/app is ready");
