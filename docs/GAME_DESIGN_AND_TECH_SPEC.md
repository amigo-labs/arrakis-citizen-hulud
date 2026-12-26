# Arrakis: Citizen Hulud — Full Game Design & Technical Architecture Spec

## 1. High Concept & Vision
- **Working Title:** *Arrakis: Citizen Hulud* (internal codename)
- **Inspiration:**
  - *Giants: Citizen Kabuto* (2000): Asymmetric 3-faction multiplayer chaos (squad with jetpacks vs. agile faction with base/guerilla mechanics vs. 1 giant playable monster), vast sun-drenched terrain, dry humor/epic contrast.
  - *Heart of Darkness* (1998) / *Another World* (1991): Environmental storytelling, vulnerability vs. overwhelming threats, readable silhouettes, tactile animations.
  - *Dune* Universe: Spice economy, Holtzman shield dilemma, Fremen desert mastery, Shai-Hulud as an unstoppable force of nature.
- **Target Player Count:** **5 to 15 Players** per match: one worm, the rest split evenly (up to 1v7v7). Standard is 12 (1v5v6 split).
  - *(Historical context: Original Giants: Citizen Kabuto is hard-capped at 10 players in its network code, so this is built from scratch for up to 15 players.)*
- **Match Duration:** **20–30 minutes** per round.
- **Core Gameplay Loop ("Rock-Paper-Scissors" + Comeback Dynamics):**
  - **Harkonnen beat Fremen** in open firefights (Holtzman shields deflect fast projectiles; Suspensor jetpacks grant vertical high ground).
  - **Fremen beat Harkonnen** through guerilla tactics (Crysknives bypass shields; Thumpers lure Shai-Hulud directly onto Harkonnen harvesters).
  - **Shai-Hulud devours everything** on open sand, but cannot breach solid rock islands and can be temporarily hijacked/ridden by two skilled Fremen Sandriders.
  - **Dynamic Endgame Alliance:** If Harkonnen near 8,500/10,000 Spice, Fremen lure the worm onto harvesters. If Shai-Hulud reaches Growth Stage 3, Harkonnen and Fremen often form a temporary truce on rock plateaus to drive the worm back underground.

---

## 2. Factions, Classes, Weapons & Win Conditions

### 2.1 Faction A: House Harkonnen (5 Players — Tech, Firepower & Logistics)
- **Playstyle:** Heavy firepower, vertical mobility via Suspensor-Jetpacks, resource extraction, defensive turrets.
- **Shared Faction Mechanic — Holtzman Body Shield:**
  - Blocks fast kinetic projectiles (bullets/darts), vulnerable to slow melee strikes (Crysknives) and acid/flame.
  - **The Dilemma:** Activating the shield makes the player glow like a beacon on Shai-Hulud's seismic sonar across half the map.
- **Primary Win Condition ("The Quota"):** Harvest **10,000 units of Spice** using mobile Harvesters and evacuate them via **Carryall transporters** into orbit (Carryall pickup takes 60 seconds during which the harvester is vulnerable).
- **Alternative Win Condition:** Breach the Fremen Sietch labyrinth and detonate an atomic/lasgun charge at its core.

| Class | Primary & Secondary Weapons | Special Ability (Cooldown) | Tactical Role |
| :--- | :--- | :--- | :--- |
| **Shock Trooper** | Heavy rapid-fire repeater rifle + grenade launcher | **Suspensor Boost:** Extended hovering over dunes & rapid mid-air dashes | Frontline combatant and Harvester escort |
| **Harvester Engineer** | Combat shotgun + repair welding torch | **Drop-Turret & Harvester Beacon:** Calls down mobile Spice Harvesters or automated sentry guns | Secures Spice fields and repairs damaged vehicles |
| **Sardaukar Recon (Sniper)** | High-energy precision rifle + Maula pistol | **Seismic Scanner:** Reveals hidden Fremen movement and worm depth within 150 m | Holds high rock spires and warns the team of approaching worms |
| **Incinerator (Flamethrower)** | Heavy napalm flamethrower + flashbangs | **Holtzman Overcharge:** Makes personal shield indestructible for 6 seconds (emits extreme seismic/EM signature) | Clears tight rock canyons and Fremen Sietch entrances |
| **Commander / Pilot** | Compact SMG + laser target designator | **Ornithopter Call & Carryall Boost:** Summons an armed Ornithopter and accelerates Spice evacuation timers | Air superiority, troop transport, and Quota coordination |

---

### 2.2 Faction B: The Fremen (6 Players — Guerilla, Stealth & Desert Mastery)
- **Playstyle:** Zero shields, zero heavy machinery, near-silent movement, dune momentum, ambushes, worm manipulation.
- **Shared Faction Mechanic — Sand-Skiing (Tribes-style Skiing):**
  - On downward dune slopes, Fremen tuck their legs and glide silently at high speed without generating seismic vibrations.
- **Primary Win Condition ("The Jihad"):** Destroy **all 3 mobile Harkonnen Command Outposts** using sabotage/demolitions.
- **Alternative Win Condition ("Lisan al-Gaib" Move):** Two Fremen Sandriders successfully grapple onto a breaching Shai-Hulud with **Maker Hooks**, complete a short balance/control mini-game, and steer the giant worm for **45 seconds** directly through the walls of the Harkonnen main fortress.

| Class | Primary & Secondary Weapons | Special Ability (Cooldown) | Tactical Role |
| :--- | :--- | :--- | :--- |
| **Fedaykin Warrior** | Crysknife (bypasses Holtzman shields) + poison dart pistol | **Desert Sprint & Dodge Roll:** Extreme melee burst speed and critical backstab damage | Eliminates isolated Harkonnen troopers despite active shields |
| **Sandrider (Wurmreiter)** | Maker Hooks (grappling hooks) + sawed-off Maula shotgun | **Worm Taming:** Can latch onto a surfacing Sandworm and steer it toward Harkonnen bases | Key enabler for the spectacular worm-riding win condition |
| **Saboteur (Demolitionist)** | Limpet mines + remote C4 charges + smoke grenades | **Deploy Thumper:** Places rhythmic sand-pounders that forcibly attract the Sandworm player to that location | Destroys Harvesters and weaponizes Shai-Hulud against Harkonnen |
| **Sandwalker (Scout)** | Suppressed needle rifle + binoculars | **Stillsuit Camouflage:** Near-invisible when prone or in rock shadows while stationary | Tracks Harvester routes and marks targets for teammates |
| **Sayyadina (Desert Alchemist)** | Cryo/acid sprayer (strips armor) + healing Spice pouches | **Sandstorm Veil:** Creates a localized dust cloud that jams Harkonnen HUD targeting and heals allies | Supports pushes against fortified Harkonnen positions |
| **Dune Trapper** | Crossbow with explosive bolts + tripwires | **Quicksand Trap:** Prepares a sand patch that sinks and immobilizes heavy Harkonnen infantry | Defends Sietch chokepoints against advancing troops |

---

### 2.3 Faction C: Shai-Hulud — The Sandworm (1 Player — Force of Nature)
- **Playstyle:** Underground apex predator navigating via seismic sonar, growing in size and unlocking area-denial powers as it feeds.
- **Win Condition ("The Desert Demands Its Tribute"):** Reach a **Devour & Terror threshold** (e.g., swallow 15 soldiers, 4 Harvesters, and 2 Ornithopters) **OR** survive until the match timer expires before Harkonnen fulfill their 10,000 Spice quota.
- **Growth Stages:**
  - **Stage 1 (80 m):** Fast, agile hunter; vulnerable to sustained heavy fire if stranded near rock.
  - **Stage 2 (200 m):** Unlocked after eating 1 Harvester or 5 soldiers; unlocks *Static Discharge*.
  - **Stage 3 (400 m — "Grandfather of the Desert"):** Unlocked after eating 3 Harvesters; unlocks *Sand Vortex* and generates surface shockwaves capable of knocking players off low rock islands.
- **Core Movement & Abilities:**
  1. **Seismic Echolocation (Passive Underground View):** Semi-transparent sand world; reads footsteps, vehicles, and shields as concentric vibration rings.
  2. **Dive Boost (Passive):** Diving deep builds vertical momentum to launch high above the dunes.
  3. **Breach Attack (Primary):** Erupts vertically through the sand with a 40 m maw hitbox, swallowing infantry, vehicles, and entire Spice Harvesters.
  4. **Dune Surge (Secondary):** Plows just beneath the surface, throwing up a massive sand wave that blinds players and washes infantry off low rock ledges.
  5. **Static Discharge (Stage 2+):** Friction in dry sand charges the worm; breaching unleashes an EMP lightning burst that short-circuits all Harkonnen shields and turrets within 100 m.
  6. **Sand Vortex (Stage 3):** Circles beneath a Spice field to create a massive quicksand funnel that pulls Harvesters and troops inexorably toward the center.

---

## 3. Map Design: 3x3 km Basin / Archipelago ("Arrakis Sector 7")
Designed around a strict **Risk vs. Reward** spatial gradient: open sand holds Spice and belongs to the worm; rock formations provide safety but yield zero resources.

### 3.1 Major Zones
1. **The Deep Dune Sea (~60% area, center & main channels):**
   - Rolling sand dunes without subterranean obstacles so Shai-Hulud can dive and breach freely.
   - Steep dune crests act as natural high-speed ski ramps for Fremen.
   - Hosts major **Spice Blows**.
2. **The Shieldwall Rock Islands (~25% area, intermediate ring):**
   - Jagged mesas, narrow canyons, and natural stone bridges.
   - Solid rock blocks Shai-Hulud breaches—infantry island-hop across narrow sand straits.
   - Ideal for Harkonnen sentry turrets, sniper perches, and Fremen ambushes.
3. **Harkonnen Landing Zone & Refinery (North / Northwest — massive rock plateau):**
   - Brutalist black steel fortress with elevated landing pads (vertical playground for Suspensor-Jetpacks), Carryall extraction zone, and central shield generator.
4. **The Sietch Labyrinth (South / Southeast — deep cave network):**
   - Multi-entrance cavern system with wind-carved crevices and secret wind-trap tunnels. Heavy Harkonnen units bottleneck easily here while Fremen vanish into shadows.

### 3.2 Tactical Hotspots & Dynamic Map Events

| Hotspot / Event | Location | Gameplay & Tactical Impact |
| :--- | :--- | :--- |
| **The Great Spice Blow** | Exact map center (deep open sand) | Spawns a massive Spice deposit every 4 minutes. Forces a 3-way brawl directly above Shai-Hulud. |
| **Crashed Smuggler Freighter** | Half-buried in sand between two rock islands | Provides hard cover in open sand; spawns tech upgrades for Harkonnen or C4 charges for Fremen. |
| **Narrow Sand Straits** | 50–100 m sand gaps between rock islands | Choke points where infantry must sprint or jetpack across exposed sand—prime hunting grounds for the worm. |
| **Coriolis Sandstorm** | Sweeps diagonally across the map every 7 min | Drops visibility to 5 m, jams Harkonnen radar/shields, and masks footsteps—ideal for Fremen infiltrations and surprise breaches. |

### 3.3 Post-Match "Arrakis Chronicle" Awards
Instead of a plain scoreboard, end-of-round accolades in the style of Frank Herbert's epigraphs:
- *"Butcher of Sietch Tabr"* — Most Fremen eliminations.
- *"Silent Rider"* — Longest time undetected or riding Shai-Hulud.
- *"Glutton of the Deep Desert"* — Most Harvesters swallowed in a single breach.

---

## 4. Audio Design, Adaptive Music & Asymmetric HUDs

### 4.1 Acoustic Gameplay Mechanics
- **Harkonnen:** Heavy industrial footsteps, jetpack thruster hiss, rhythmic Harvester thumping. Activating the **Holtzman Shield** applies a low-pass "underwater" filter to external audio—the player feels armored but hears approaching Fremen less clearly.
- **Fremen:** Subtle Stillsuit rustle, nasal tube breathing, metallic ring of drawn Crysknives. Fremen have **heightened hearing range** (2x radius for detecting shield hums, reloads, and distant footsteps).
- **Shai-Hulud:** Deep sub-bass rumble and grinding sand underground. **0.5 seconds before a breach**, environmental audio drops into a near-silent vacuum before erupting into a deafening roar and cascading sand.

### 4.2 Adaptive Soundtrack
- **Exploration:** Sparse desert winds, distant duduk flutes (Fremen zones) or cold synth drones (Harkonnen zones).
- **Tension:** Irregular heartbeat percussion fades in when Fremen stalk within 30 m of an active Harvester.
- **Worm Proximity (< 100 m):** Distorted brass and sub-bass crescendo (Hans Zimmer-inspired) builds until the player reaches solid rock or the worm breaches.
- **Endgame (Last 3 min / Stage 3 Worm):** Driving archaic percussion and distorted choirs.

### 4.3 Faction-Specific HUDs
1. **Harkonnen ("Military AR Visor"):**
   - Cool steel-blue / amber tactical visor overlay.
   - Displays **Shield Integrity + Seismic Signature Meter** (`WORM ATTRACTION: LOW / CRITICAL`), vertical **Jetpack Fuel gauge**, and **Spice Quota / Carryall ETA** bar.
2. **Fremen ("Minimalist & Instinctive"):**
   - Almost zero UI clutter; sand-gold and Spice-blue edge indicators.
   - **No Minimap:** Replaced by **peripheral sand-ripples** on screen edges pointing toward nearby vibrations (Harvesters/shields).
   - Subtle eye/shadow vignette for **Stillsuit Stealth status** and Maker Hook tension gauge during worm rides.
3. **Shai-Hulud ("Seismic Echolocation"):**
   - Underground view replaces textures with a dark gold-and-black X-ray sonar world:
     - *Quiet Fremen steps:* Faint blue ripples.
     - *Harkonnen sprint / jetpack landing:* Bright orange rings.
     - *Active Holtzman Shield / Harvester / Thumper:* Blinding red-gold pulsing beacons visible across the map.
   - *Solid Rock:* Hatched dark red "No-Go" subterranean walls.
   - Displays current **Worm Length / Growth Stage (1–3)** and **Dive Momentum** bar.

---

## 5. Technical Implementation Plan

### 5.1 Option A: Fast Browser / TypeScript Prototype (2D Top-Down Validation)
- **Goal:** Validate the core asymmetric loop (Shared Vibration Field + Shield Dilemma + Thumper Lure + Rock Safe Zones) in 1–2 weekends with zero install friction for 12 LAN players.
- **Architecture:**
  - Authoritative Tick Server (Bun/Node/Rust over WebSockets at 20–30 Hz) broadcasting player transforms, `shieldOn`, `wormStage`, and a compressed `64x64` or `80x50` `vibration` grid.
  - Client renders HTML5 Canvas / WebGL with faction-specific vision filters (worm sees vibration heatmap + rock zones; players see terrain + dust particles).

#### Reference TypeScript Simulation Core (`PrototypeSim.ts`)
```ts
type Zone = "sand" | "rock";

interface Vec2 { x: number; y: number; }

export class PrototypeSim {
  readonly cols = 80;
  readonly rows = 50;
  readonly cellSize = 16;
  vibration = new Float32Array(this.cols * this.rows);
  zones: Zone[];

  wormPos: Vec2 = { x: 400, y: 400 };
  wormAngle = 0;
  wormLength = 8;
  breachTimer = 0;

  harkonnen = { x: 650, y: 250, vx: 0, vy: 0, fuel: 100, shieldOn: false };
  fremen = { x: 250, y: 600, vx: 0, vy: 0, skiSpeed: 0 };

  constructor() {
    this.zones = Array.from({ length: this.cols * this.rows }, (_, i) => {
      const gx = i % this.cols;
      const gy = Math.floor(i / this.cols);
      const distCenter = Math.hypot(gx - 40, gy - 25);
      return distCenter < 9 || (gx > 66 && gy < 14) ? "rock" : "sand";
    });
  }

  private addVibration(wx: number, wy: number, amount: number) {
    const gx = Math.max(0, Math.min(this.cols - 1, Math.floor(wx / this.cellSize)));
    const gy = Math.max(0, Math.min(this.rows - 1, Math.floor(wy / this.cellSize)));
    this.vibration[gy * this.cols + gx] += amount;
  }

  step(dt: number, input: {
    wormTurn: number; wormBreach: boolean;
    harkThrust: Vec2; harkShield: boolean;
    fremenSki: Vec2; thumperPos?: Vec2;
  }) {
    // 1. Decay vibration field
    for (let i = 0; i < this.vibration.length; i++) {
      this.vibration[i] *= Math.pow(0.25, dt);
    }

    // 2. Harkonnen (Suspensor Jetpack + Holtzman Shield)
    const h = this.harkonnen;
    h.shieldOn = input.harkShield;
    const thrustScale = h.fuel > 0 ? 420 : 120;
    h.vx += input.harkThrust.x * thrustScale * dt;
    h.vy += input.harkThrust.y * thrustScale * dt;
    h.vx *= 0.94; h.vy *= 0.94;
    h.x += h.vx * dt; h.y += h.vy * dt;
    if (h.shieldOn) this.addVibration(h.x, h.y, 18 * dt);
    if (Math.hypot(h.vx, h.vy) > 120) this.addVibration(h.x, h.y, 8 * dt);

    // 3. Fremen (Low-noise Sand-Skiing + Thumper lure)
    const f = this.fremen;
    f.vx = f.vx * 0.97 + input.fremenSki.x * 260 * dt;
    f.vy = f.vy * 0.97 + input.fremenSki.y * 260 * dt;
    f.x += f.vx * dt; f.y += f.vy * dt;
    this.addVibration(f.x, f.y, 1.5 * dt);
    if (input.thumperPos) {
      this.addVibration(input.thumperPos.x, input.thumperPos.y, 45);
    }

    // 4. Shai-Hulud (Subterranean steering + Breach window)
    this.wormAngle += input.wormTurn * 2.2 * dt;
    const speed = this.breachTimer > 0 ? 340 : 210;
    const nextX = this.wormPos.x + Math.cos(this.wormAngle) * speed * dt;
    const nextY = this.wormPos.y + Math.sin(this.wormAngle) * speed * dt;
    const gx = Math.max(0, Math.min(this.cols - 1, Math.floor(nextX / this.cellSize)));
    const gy = Math.max(0, Math.min(this.rows - 1, Math.floor(nextY / this.cellSize)));

    if (this.zones[gy * this.cols + gx] !== "rock") {
      this.wormPos.x = nextX;
      this.wormPos.y = nextY;
    } else {
      this.wormAngle += Math.PI * 0.65;
    }

    if (input.wormBreach && this.breachTimer <= 0) {
      this.breachTimer = 1.1;
    }
    this.breachTimer = Math.max(0, this.breachTimer - dt);
  }
}
```

### 5.2 Option B: Full 3D Production Architecture (Unreal Engine 5)
- **Why UE5:** Built-in Client-Server replication (`CharacterMovementComponent`, RPCs, `OnlineSubsystemNULL` for LAN), Lumen/Nanite desert scale, Niagara sandstorms/breach bursts, SplineMesh/ControlRig worm kinematics, and Post-Process materials for asymmetric vision.
- **Terrain Deformation Trick:** Never deform replicated Landscape geometry at runtime. Fake worm breaches using Niagara sand-fountain bursts + temporary crater decals + camera shake.
- **Movement Overrides:** Customize `UCharacterMovementComponent` (`GroundFriction = 0` when Fremen enter Sand-Ski mode; custom `MOVE_Custom` or thruster impulse mode for Harkonnen Suspensor-Jetpacks).

#### UE5 Seismic Sonar & Echolocation Pipeline
```text
[Harkonnen Shield / Harvester / Thumper]
        │  (UNoiseEmitterComponent)
        ▼
[UVibrationWorldSubsystem]  ◄──(Active ONLY on Sandworm Player Client)──┐
        │  (Updates top-16 emitters into MPC_ArrakisSeismic)            │
        ▼                                                               │
[MPC_ArrakisSeismic]  ──────────────────────────────────────────────────┼──► [PP_SandwormSonar]
                                                                        │      (Before Tonemapping)
[Rock Islands / Infantry / Vehicles]                                    │
        │  (Render CustomDepth + Stencil ID)                            │
        └───────────────────────────────────────────────────────────────┘
```

- **`UNoiseEmitterComponent`:**
  - Attached to players, Harvesters, Ornithopters, and Thumpers.
  - Replicates compressed `uint8 CurrentNoiseLevel` (0–255) and `bool bRequiresSandContact` (outputs 0 when standing on rock islands).
- **`UVibrationWorldSubsystem`:**
  - Runs in `Tick` strictly on the Sandworm player's local client.
  - Sorts active emitters by distance to the worm, picks the Top 16, and writes `(WorldX, WorldY, WorldZ, Intensity)` into `MPC_ArrakisSeismic` (`Emitter_00`..`Emitter_15`) or a 16x1 dynamic `R32G32B32A32F` texture.
- **Custom Depth-Stencil Pass (`Enabled with Stencil`):**
  - `0`: Sand / Landscape (dark gold-black grain).
  - `1`: Solid Rock Islands / Sietch walls (hatched dark red "No-Go" barrier).
  - `2`: Quiet Prey — Fremen without shields (faint blue silhouette; calls `SetRenderCustomDepth(false)` when stationary in shadow or on rock for complete stealth).
  - `3`: Loud Prey — Harkonnen with active shields, Harvesters, Thumpers (bright pulsing orange-red X-ray silhouette).
- **Post-Process Shader (`PP_SandwormSonar`):**
  - Reads `SceneTexture:WorldPosition` and `SceneTexture:CustomStencil`.
  - HLSL Custom Node accumulates concentric seismic wave rings around the 16 emitters:

    ```hlsl
    float waveAccum = 0.0;
    for (int i = 0; i < 16; i++) {
        float4 emitter = Emitters[i]; // xyz = Pos, w = Intensity
        if (emitter.w <= 0.01) continue;
        float dist = distance(WorldPos.xy, emitter.xy);
        float radius = frac(Time * 0.8 - i * 0.13) * (emitter.w * 400.0);
        float ring = smoothstep(35.0, 0.0, abs(dist - radius));
        float falloff = saturate(1.0 - dist / (emitter.w * 450.0));
        waveAccum += ring * falloff * emitter.w;
    }
    return saturate(waveAccum);
    ```

  - Applies `SceneDepth` fog cutoff at ~250 m so the worm must hunt by sound waves.
  - Smoothly interpolates `SonarBlend` from 1.0 to 0.0 over 0.25 s via Timeline when `WormHead.Z > TerrainHeight` (transitioning from subterranean X-ray sonar into blinding desert sunlight on breach).

---

## 6. Immediate Action Plan for Claude Code
1. **Choose Target Track:** Decide whether to scaffold **Track A** (TypeScript/Bun + HTML5 Canvas + WebSocket authoritative server) for immediate browser playtesting or **Track B** (UE5 C++/Blueprint skeleton) for 3D graybox testing.
2. **Implement Core Simulation:**
   - *Track A:* Expand `PrototypeSim.ts` with full HTML5 Canvas rendering (vibration heatmap, rock islands, worm segment chain, HUD overlays) + WebSocket 12-player lobby.
   - *Track B:* Implement `UNoiseEmitterComponent` and `UVibrationWorldSubsystem` in C++ with replicated noise levels and `MPC_ArrakisSeismic` updates.
3. **Build AI Bot Harness:** Add 10–11 simple bots (Harvester escort loop, Fremen flank + Thumper placement, worm vibration-gradient pursuit) to tune aggression curves, Thumper pull radius, and breach telegraph timing solo before a 12-player LAN test.
