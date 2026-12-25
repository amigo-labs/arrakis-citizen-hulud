# Arrakis: Citizen Hulud

An asymmetric multiplayer game for 12: five Harkonnen, six Fremen and one giant sandworm fight over the
same desert. It runs in the browser in 3D. Bots fill every empty place, so it also works alone.

![All classes of the Harkonnen and the Fremen, the breaching worm and the menu](docs/screenshot.jpg)

## Play

Needs [Bun](https://bun.sh) and a desktop browser with WebGL 2.

```sh
bun install
bun run start
```

Open http://localhost:3000. **Play now** joins the fullest public match or starts one. If your side is taken where people
already play, you can join them on another one; **Create a private room**
gives you a five-letter code and a link for friends. Others on the same network use the LAN address printed in
the terminal. A match lasts up to 25 minutes.

| | Harkonnen | Fremen | Shai-Hulud |
| :-- | :-- | :-- | :-- |
| **Win by** | lifting 10,000 spice, or blowing up the Sietch | destroying 3 outposts, or riding the worm into the fortress | devouring 15 soldiers, 4 harvesters and 2 ornithopters, or outlasting the clock |
| **Move** | WASD, Shift sprint, Space jetpack | WASD, Shift sand-ski | mouse or A/D, S slow, Space dive |
| **Left / right mouse** | weapons | weapons | breach / dune surge |
| **F** | class ability | class ability | sand vortex (stage 3) |
| **Special** | Q shield, E carryall, ornithopter or atomic charge | E defuse, G smoke or satchel, A/D balance on the worm | |

In the ornithopter, Space climbs, Shift descends, the mouse buttons fire and E bails out. Number keys pick the
class for your next respawn. C, V, X and B call your team: look here, danger, help me, on my way. Tab shows the scoreboard, Esc the settings, M mutes. Short lessons guide the first
match of each faction.

Whoever drops out can come back within a minute; a bot plays on meanwhile. After five idle minutes the place is
given to a bot.

## Desktop client

`desktop/` holds a small Electron program for Windows, macOS and Linux: its own window, full screen with F11, no browser
shortcuts in the way and the fast graphics chip on laptops. It loads the game from the server it plays on, so it never
has to be updated together with the server. It starts on the public server; F10 picks another one, for example a
Docker server on your network, and `--server=192.168.0.5:3000` does the same from the command line.

```sh
cd desktop
npm install
npm start          # run it
npm run pack       # build the program for this system into desktop/dist
```

The *Desktop* workflow on GitHub builds all three systems and attaches the files to its run; pushing a tag like `v0.2.0`
publishes them as a release. The programs are not signed, so Windows and macOS warn at the first start.

## Host it

**Cloudflare Workers.** `wrangler.jsonc` is ready: every room is a Durable Object, and a small lobby object knows
the rooms and keeps the statistics. With the repository connected in the Cloudflare dashboard, a push to `main`
deploys; other branches become previews. By hand: `bunx wrangler login`, then `bun run deploy:cf`. Test locally
with `bun run dev:cf`. Running matches are saved every five seconds and go on after a deployment.

**Docker.** `docker build -t arrakis . && docker run -p 3000:3000 -v arrakis:/data arrakis`. Put a reverse proxy
with TLS and WebSocket support in front of it for the internet.

| Variable (Bun and Docker) | Default | Meaning |
| :-- | :-- | :-- |
| `PORT` | `3000` | |
| `MAX_ROOMS` | `20` | rooms at the same time |
| `DATA_DIR` | `data` | finished matches and beta reports without names, and running matches while the server restarts |
| `ADMIN_KEY` | | opens the beta reports, see below |
| `TRUST_PROXY` | | `1` behind a reverse proxy that sets `X-Forwarded-For`; needed for limits per person |

## Beta reports

Players can rate a match in the pause panel and at its end. The browser also reports errors and one frame rate per
visit with the graphics card, without names. Everything is listed at `/api/reports`, which asks for a user name
(anything) and the admin key as password. Without a key the page stays closed. On Cloudflare, set the key as a
**secret** named `ADMIN_KEY` in the Worker's settings, or run `bunx wrangler secret put ADMIN_KEY`.

## Where the game differs from the spec

The full design is in [docs/GAME_DESIGN_AND_TECH_SPEC.md](docs/GAME_DESIGN_AND_TECH_SPEC.md). Deliberate deviations:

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
- The soundtrack is synthesised and reacts only to what the player can perceive.
