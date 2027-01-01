# Development

## Run it

Needs [Bun](https://bun.sh) and a desktop browser with WebGL 2.

```sh
bun install
bun run dev         # http://localhost:3000, restarts on changes
bun test
bun run typecheck
bun run balance 80  # bots play 80 matches, prints who wins
```

[CLAUDE.md](../CLAUDE.md) lists all commands, the layout of the code and the rules for changes.
[HOSTING.md](HOSTING.md) covers Docker and Cloudflare.

## Languages

English is written in the code itself, translations are in `src/shared/lang/`. The game takes the first language of the
browser or system that it knows, else English; the settings can override it. Messages of the server travel as wording and
values, so players with different languages can share a match.

- **New text:** use `t("Harvesters {0} / {1}", a, b)` and add the same English text to `de.ts`. `bun run typecheck`
  reports what is missing, `bun test` checks the values and the texts in `index.html`.
- **New language:** a file like `de.ts` with the type `Record<Key, string>`, a line in `LANGUAGES`
  (`src/shared/lang/choose.ts`) and in `WORDS` (`src/client/lang.ts`), the legal pages in `src/server/legal.ts`, and the
  texts in `desktop/server.html`.
- Titles use a font without umlauts. The test lists them.

## Desktop program

`desktop/` is a small Electron window. It loads the game from the server it plays on, so it never has to be updated
together with the server. That can also be the server inside the program: `src/server/local.ts`, the same rooms and
rules as everywhere (`house.ts`), on the Node that Electron brings along. `host.cjs` runs it in a process of its own.
`--server=192.168.0.5:3000` picks a server from the command line, `--host` the one inside.

```sh
bun run build:desktop   # puts server and client into desktop/app; repeat it after changes in src
cd desktop
npm install
npm start          # run it
npm run pack       # build the program for this system into desktop/dist
```

The *Desktop* workflow builds all three systems for every pull request that touches the program or the game inside it. The programs are not
signed with a paid certificate, so Windows and macOS warn at the first start.

## Releases

Releases work as in Blinzel and Pincel, with release-please:

1. Write [Conventional Commits](https://www.conventionalcommits.org/). `feat` raises the minor version, `fix`, `perf`
   and `revert` the patch version; these end up in the changelog, so write them for players. `docs`, `ci`, `chore`,
   `refactor`, `test` and `build` do not start a release. While the version is below 1.0, a breaking change (`feat!:`)
   raises the minor version too. A footer `Release-As: 1.0.0` forces a version.
2. Every push to `main` opens or refreshes the pull request "chore: release Arrakis X.Y.Z".
3. Merging it tags `vX.Y.Z`. `release.yml` then builds the desktop programs and the server image
   (`ghcr.io/amigo-labs/arrakis-citizen-hulud`), attaches the programs and publishes the release.

If a build fails, the release stays a draft: fix the cause and start the *Release* workflow by hand with the same tag.

The public server does not wait for a release: Cloudflare deploys every push to `main`.

**One-time setup:** the secret `RELEASE_PLEASE_TOKEN` must be available to this repository, and the token behind it must
include this repository with *Contents* and *Pull requests* read and write. Without the secret, the workflow uses its
own token; then "Allow GitHub Actions to create and approve pull requests" must be on, and no CI runs on the release
pull request.

## Where the game differs from the spec

The full design is in [GAME_DESIGN_AND_TECH_SPEC.md](GAME_DESIGN_AND_TECH_SPEC.md). Deliberate deviations:

- The map is a 3200 × 1984 m basin instead of 3 × 3 km, and people are drawn larger than life.
- **Digestion (new rule):** for 45 s after swallowing a harvester, the worm only damages the next one.
- **Hook immunity (new rule):** 45 s after a ride ends before the worm can be hooked again.
- Damage "kills" the worm only temporarily: it is driven underground for 25 s.
- Command outposts crawl to another rock every five minutes. On the sand they are loud and shoot at half speed.
- The ornithopter escorts the commander by itself until any Harkonnen boards it.
- The Sietch is a walled labyrinth without a roof. Jetpacks fail inside.
- The fortress generator is a target for Fremen: while it is down (90 s), Harkonnen shields do not recharge.
- Harvesters are also dispatched automatically, so a match works without an engineer.
- Harkonnen are told when an outpost comes under attack.
- **Weapons (new rules, `BALLISTICS`):** bullets lose up to 40% of their damage with distance, hits to the head count 1.5 times, darts fall, and aim depends on how the shooter moves: best standing still, worst while running or flying. The crosshair shows the real spread. Blasts throw people away.
- **Weight (new rules, `MOVE`):** climbing is slower. Harkonnen armour heats up while sprinting; too hot, it only allows a walk until it has cooled down.
- **Loud blasts (new rule):** explosions and wrecks on sand draw the worm to the spot. The worm turns in wider curves the bigger it is.
- Whoever dies falls where they stood. The server sends a `fall` effect only to players who could see the fallen; the body itself is picture only (`Soldier.collapse()`), blocks nothing and sinks into the sand.
- All sound is synthesised, nothing is downloaded. `sound/bank.ts` holds a recipe per sound, rendered once into buffers after the first click (about two seconds, in the background). `sound/music.ts` layers drums, horns, strings and choir by what goes on; `sound/audio.ts` places sounds in space, muffles, ducks and echoes. Both read only the player's own snapshot, so sound never reveals hidden information.
