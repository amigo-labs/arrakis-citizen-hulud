# Your own server

For an evening on your own network, or for friends on the internet. The server needs no graphics card, and any
mix of browsers and desktop programs can play on it.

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
| `TRUST_PROXY` | | `1` behind a reverse proxy that sets `X-Forwarded-For`; needed for limits per person |

## Changed versions

The game is under the [AGPL-3.0](../LICENSE). Whoever runs a changed version for others has to offer them its source
code: publish it, and let the *Source code* link in the menu (`src/client/index.html`) point there.

## Cloudflare Workers

`wrangler.jsonc` is ready: every room is a Durable Object, and a small lobby object knows
the rooms and keeps the statistics. With the repository connected in the Cloudflare dashboard, a push to `main`
deploys; other branches become previews. By hand: `bunx wrangler login`, then `bun run deploy:cf`. Test locally
with `bun run dev:cf`. Running matches are saved every five seconds and go on after a deployment.

## Beta reports

Players can rate a match in the pause panel and at its end. The browser also reports errors and one frame rate per
visit with the graphics card, without names. Everything is listed at `/api/reports`, which asks for a user name
(anything) and the admin key as password. Without a key the page stays closed. On Cloudflare, set the key as a
**secret** named `ADMIN_KEY` in the Worker's settings, or run `bunx wrangler secret put ADMIN_KEY`.
