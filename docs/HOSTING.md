# Your own server

For an evening on your own network, or for friends on the internet. The server needs no graphics card, and any
mix of browsers and desktop programs can play on it.

## Without installing anything

The desktop program has the server inside: start it, choose *Play on this computer* (F10 opens that page again), open a
room under *Play with friends* and send the invitation link. It contains your address in the network. Friends open it in
the browser, or enter the address in their own program under *Another server* and join with the code. The server runs as
long as the program. If the system asks, allow access for private networks. If port 3000 is taken, it uses the next free
one up to 3009. For friends on the internet, forward that port in your router, or use one of the ways below.

## Docker

```sh
docker run -d --name arrakis -p 3000:3000 -v arrakis:/data ghcr.io/amigo-labs/arrakis-citizen-hulud:latest
```

The image is built with every release, for x64 and ARM64. To build it from the source instead:
`docker build -t arrakis .`, then use `arrakis` as the image name.

Players open `http://<address of the server>:3000` in the browser, or press F10 in the desktop program and enter
`<address of the server>:3000`. For the internet, put a reverse proxy with TLS and WebSocket support in front of it.

## Settings of the Docker server

| Variable | Default | Meaning |
| :-- | :-- | :-- |
| `PORT` | `3000` | |
| `MAX_ROOMS` | `20` | rooms at the same time |
| `DATA_DIR` | `data` | finished matches and beta reports without names, and running matches while the server restarts |
| `ADMIN_KEY` | | opens the beta reports, see below |
| `IMPRINT` | | who runs the server, see below |
| `GITHUB_TOKEN` | | opens issues from bug reports, see below |
| `ISSUES_REPO` | `amigo-labs/arrakis-citizen-hulud` | where `GITHUB_TOKEN` opens them |
| `REPORT_TO` | | also passes feedback and bug reports on to another server, for example `https://arrakis.amigo-labs.dev` to help the developers; the privacy notice then says so. The desktop program does this |
| `TRUST_PROXY` | | `1` behind a reverse proxy that sets `X-Forwarded-For`; needed for limits per person |

## Changed versions

The game is under the [AGPL-3.0](../LICENSE). Whoever runs a changed version for others has to offer them its source
code: publish it, and let the *Source code* link in the menu (`src/client/index.html`) point there.

## Cloudflare Workers

`wrangler.jsonc` is ready: every room is a Durable Object, and a small lobby object knows
the rooms and keeps the statistics. With the repository connected in the Cloudflare dashboard, a push to `main`
deploys; other branches become previews. By hand: `bunx wrangler login`, then `bun run deploy:cf`. Test locally
with `bun run dev:cf`. Running matches are saved every five seconds and go on after a deployment;
one that nobody returns to is deleted by an alarm after ten minutes.

### Free plan

`arrakis.amigo-labs.dev` is a test server and stays on Cloudflare's free plan, which never costs anything but stops
working once a daily limit is reached. The tightest one is 100,000 requests, and every player uses about one per second.
`src/server/allowance.ts` counts along: at 75% no new round starts, and running ones are played to their end. That is
enough for about 20 hours of play per day for one person, or two and a half hours for eight. The menu shows what is left. The limits belong to the whole Cloudflare account, so other
Workers there use them too, and the count does not see those. The Docker server has no such limit.

## Beta reports

Players can rate a match in the pause panel and at its end. The menu asks once
whether the game may send bug reports by itself; the settings can change that. Then it reports errors, stutters, low frame
rates, late snapshots, lost connections, jumps and well aimed shots without effect (`src/client/blackbox.ts`), each kind
once per visit, five at most, with the last 30 seconds in numbers, and one frame rate per visit with the graphics card.
Nothing contains names, and feedback and reports are deleted after 180 days. Everything is listed at `/api/reports`, which asks for a user name
(anything) and the admin key as password. Without a key the page stays closed. On Cloudflare, set the key as a
**secret** named `ADMIN_KEY` in the Worker's settings, or run `bunx wrangler secret put ADMIN_KEY`.

**Issues at GitHub:** with a **secret** `GITHUB_TOKEN`, set like the admin key, the server opens an issue the first time it
hears of a problem, five per day at most. Use a [fine-grained token](https://github.com/settings/personal-access-tokens/new)
that may access only this repository, with *Issues: Read and write* and nothing else. Issues in a public repository are
public, so they contain only the message, the place in the code, the version, the graphics card, side, class and quality.
The last 30 seconds and feedback stay at `/api/reports`. The privacy notice mentions the issues while a token is set. Later
reports of the same problem only count up there, also after the issue has been closed.

## Imprint and privacy notice

The menu links to a privacy notice (`/api/privacy`) that describes what the game itself does (`src/server/legal.ts`). If you
change what the game stores or sends, change that text too. Set `IMPRINT` to the contact that should be shown there; with
it the menu also links to an imprint (`/api/imprint`). `|` starts a new line, and mail addresses become links:
`IMPRINT="Jane Doe | 1 Example Street, 12345 Sampletown | jane@example.org"`. On Cloudflare, set it as a **secret** in the
Worker's settings, or run `bunx wrangler secret put IMPRINT`; plain variables from the dashboard are lost with the next
deployment. What an imprint has to contain depends on your country, and so does whether you need one.
