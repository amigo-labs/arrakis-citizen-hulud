# Arrakis: Citizen Hulud

Asymmetric multiplayer game (Shai-Hulud, Harkonnen, Fremen): 1v5v6 by default, 5 to 15 participants in private rooms. The design bible is
`docs/GAME_DESIGN_AND_TECH_SPEC.md`; read the relevant section before changing a mechanic.
This is **Track A** of the spec, a 3D browser game (Three.js). Track B (Unreal Engine 5) exists only in the spec. Where the game
differs from it on purpose is listed at the end of `docs/DEVELOPMENT.md`; add new deviations there.

## Commands
- `bun install`, then `bun run dev`: http://localhost:3000 (LAN URLs are printed; `PORT` overrides)
- `bun run dev:cf`: the same game in Cloudflare's local runtime, port 8787
- `bun test` and `bun run typecheck`: both must pass before a commit
- `bun run balance [matches]`: headless bot matches in parallel, prints win split. `bun run balance N -v` logs the match with seed N, `--size=5..15` plays another match size
- `bun scripts/load.ts [url] [seconds]`: 12 simulated clients, prints tick rate and latency

## Layout
- `src/shared/`: `config.ts` (every tuning value and the class table), `map.ts` (terrain, walls, line of sight), `move.ts` and `burrow.ts` (movement of infantry and worm, used by server and client prediction), `protocol.ts` (messages), `wire.ts` (their binary form), `lang/de.ts` (German)
- `src/sim/`: authoritative rules without I/O. `step.ts` runs a tick; `combat.ts`, `worm.ts`, `economy.ts`, `flight.ts` hold the systems
- `src/server/`: `room.ts` (seats, input queue, restart), `directory.ts` (room codes, statistics), `api.ts` (everything under `/api/`, shared by both hosts), `reports.ts` (feedback, client errors, frame rates), `issues.ts` (a GitHub issue per new problem), `legal.ts` (imprint and privacy notice: every statement has to match what the code does), `allowance.ts` (keeps the Cloudflare test server inside the free plan), `view.ts` (per-player snapshots), `bots.ts`, `nav.ts` (labyrinth paths). Hosts: `index.ts` (Bun, Docker) and `local.ts` (Node, inside the desktop program), both around `house.ts` (rooms, files), and `worker.ts` (Cloudflare Durable Objects)
- `src/client/`: `main.ts` (menu, input, frame loop), `net.ts` (prediction, interpolation, reconnect), `coach.ts` (lessons), `blackbox.ts` (notices trouble by itself and reports it with the last 30 seconds, if allowed), `pace.ts` (automatic graphics aim for 60 frames per second), `hud.ts`; `sound/` (synthesised: `kit.ts` building blocks, `bank.ts` recipes, `music.ts` adaptive score, `audio.ts` mixer); `view/` is the 3D scene: `kit.ts` bakes shapes into one mesh per moving part, `sculpt.ts` models organic shapes that `work()` finishes bit by bit between frames, `smith.ts` is a file of its own (`/smith.js`) and makes all models in a second thread, `warmup.ts` translates all shaders in the menu (whatever the scene draws later has to be among its samples), `face.ts` makes heads, `soldier.ts` (skinned figures: `Kit.on()` weighs shapes to the bones, the arms reach for the weapon) moves by the foot paths in `gait.ts`; `soldier.ts`, `models.ts`, `worm.ts` and `landmarks.ts` use it; `relief.ts` adds ledges to steep rock in the picture only (rules use the smooth `ground()`); `light.ts` (ambient occlusion, sunlight in dust, soft shadows) and `post.ts` (glow, grading) work at high quality, and custom shaders pass colours through its `display()`
- `desktop/`: Electron window around the hosted client, with its own `package.json` (npm), and `host.cjs` starts the server inside it. It contains no game code; `bun run build:desktop` puts server and client into `desktop/app`
- `README.md` is for players. Everything for developers belongs in `docs/DEVELOPMENT.md`, for server operators in `docs/HOSTING.md`

## Rules
- The online service is for testing only and must stay inside Cloudflare's free plan. Weigh what a change adds in requests, WebSocket messages and room time (`allowance.ts`).
- Cloudflare deploys every push to `main` to the public server, while people may be playing.
- The server is authoritative. Clients send only `Input`; `parse()` in `room.ts` rebuilds every message field by field.
- Asymmetric information is the game: anything a faction must not know is left out in `view.ts`, never just hidden in the client. Add a test in `test/room.test.ts`.
- Running matches are stored and reloaded across deployments. Raise `SAVE_VERSION` in `state.ts` whenever fields of `Sim`, `Player`, `Unit` or `Worm` change.
- A snapshot has to fit into one network packet (`PACKET` in `wire.ts`). New fields go into `wire.ts` as well, and a changed layout raises `WIRE_VERSION` (`test/wire.test.ts`).
- Nothing slow may run between frames: 60 frames per second leave 16 ms for everything. Models are baked by `smith.ts`.
- Bots may only use what their faction can perceive.
- Everything in `src/server` except `index.ts`, `local.ts` and `house.ts` must run in Bun and in Cloudflare Workers: web APIs only.
- `move.ts` and `burrow.ts` must stay deterministic and free of server state, or prediction drifts (`test/net.test.ts`).
- World axes: x east, y south, z up. Three.js uses (x, z, y).
- Every text a player sees goes through `t()` (`src/client/lang.ts`) and needs an entry in `lang/de.ts`; the type check finds missing ones. The server and the simulation send the English wording and its values (`Text` in `src/shared/text.ts`), never a finished sentence.
- Use `sim.rand()` in `src/sim`, never `Math.random()`, so matches stay reproducible. Scale continuous effects by `dt`.
- Rerun `bun run balance 80` after changing tuning values or bot behaviour, also with `--size=5`, `8` and `15`. Goals per size are in `GOALS` (`config.ts`).
- Commit messages are Conventional Commits (`feat`, `fix`, `docs`, ...): release-please turns `feat` and `fix` into the version and the changelog, so write those for players. Never edit versions or `CHANGELOG.md` by hand.
