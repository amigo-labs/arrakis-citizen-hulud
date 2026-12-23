# Arrakis: Citizen Hulud

An asymmetric multiplayer game for 12: five Harkonnen, six Fremen and one giant sandworm fight over the
same desert. This is the 2D top-down browser prototype for testing whether the core loop is fun.

![Fremen, Harkonnen and Shai-Hulud views](docs/screenshot.png)

## Play

Needs [Bun](https://bun.sh).

```sh
bun install
bun run start
```

Open http://localhost:3000. Others on the same network use the LAN address printed in the terminal.
Bots fill every empty slot, so it also works alone. A match lasts up to 25 minutes.

| | Harkonnen | Fremen | Shai-Hulud |
| :-- | :-- | :-- | :-- |
| **Win by** | lifting 10,000 spice, or blowing up the Sietch | destroying 3 outposts, or riding the worm into the fortress | devouring 15 soldiers, 4 harvesters and 2 ornithopters, or outlasting the clock |
| **Move** | WASD, Shift sprint, Space jetpack | WASD, Shift sand-ski | mouse or A/D, S slow, Space dive |
| **Left / right mouse** | weapons | weapons | breach / dune surge |
| **F** | class ability | class ability | sand vortex (stage 3) |
| **Special** | Q shield, E carryall or plant charge | E defuse, G smoke or satchel, A/D balance on the worm | |

Number keys pick the class for your next respawn. M mutes the sound.

## Where the prototype differs from the spec

The full design is in [docs/GAME_DESIGN_AND_TECH_SPEC.md](docs/GAME_DESIGN_AND_TECH_SPEC.md). Deliberate deviations:

- The map is a scaled-down 2560 × 1600 m basin instead of 3 × 3 km.
- **Digestion (new rule):** for 45 s after swallowing a harvester, the worm only damages the next one. Without it Harkonnen won none of 40 bot matches.
- **Hook immunity (new rule):** 45 s after a ride ends before the worm can be hooked again.
- Damage "kills" the worm only temporarily: it is driven underground for 25 s.
- The ornithopter is an automatic escort, not a vehicle to fly. Command outposts do not move.
- The fortress generator is a target for Fremen: while it is down (90 s), Harkonnen shields do not recharge.
- Harvesters are also dispatched automatically, so a match works without an engineer.
- The soundtrack is synthesised and reacts only to what the player can perceive, so the heartbeat never betrays an unseen Fremen.

`PrototypeSim.ts` from the spec was the starting point. Its thumper added energy every tick, which made it
dependent on the tick rate; here it beats every 0.9 s.
