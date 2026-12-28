import * as THREE from "three";
import { CLASSES, GEAR, ORNI, WORM, type ClassId } from "../../shared/config.ts";
import { leap } from "../../shared/burrow.ts";
import { COLS, H, ROWS, W, clamp, collideWalls, ground, isRock, nearWalls, rockDepth, traceWorld, type Vec3 } from "../../shared/map.ts";
import type { Fx, PlayerView, Snapshot, WormView } from "../../shared/protocol.ts";
import { Machine, buildDevice } from "./models.ts";
import { Particles, buildStorm, type Spray } from "./particles.ts";
import { Soldier, rehearse } from "./soldier.ts";
import { buildLandmarks } from "./landmarks.ts";
import { Prints, buildLitter } from "./litter.ts";
import { DUST, softenShadows, thickenAir } from "./light.ts";
import { EXPOSURE, Finish, uPost } from "./post.ts";
import { coarsen, hire, work } from "./kit.ts";
import { relief } from "./relief.ts";
import { SUN, U, buildSky, buildTerrain } from "./terrain.ts";
import { WormMesh } from "./worm.ts";
import { Warmup } from "./warmup.ts";

const FX_LIFE: Partial<Record<Fx["k"], number>> = {
  telegraph: 0.5, breach: 0.9, emp: 0.5, scan: 0.9, thump: 0.8, heal: 0.5, blow: 1.5, surge: 0.8,
};
const COLOR = { sand: 0xd8b98c, earth: 0x9a7448, smoke: 0x3a302a, fire: 0xff9a3a, spice: 0xb0643a, blood: 0x6a1408, acid: 0xa9c94a, spark: 0xbfe6ff };

/** Strength of the sun, the light from the sky and the reflections, and the colour of the haze. */
const DAY = { sun: 4.3, sky: 1.75, mirror: 0.6 }, AIR = 0xd4b08c;

/** Looking direction and mode; main.ts turns mouse movement into yaw and pitch. */
export interface View { yaw: number; pitch: number }

export class Scene {
  readonly camera = new THREE.PerspectiveCamera(68, 1, 1, 9000);
  readonly particles = new Particles();
  private gl: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private sky = buildSky();
  private sun = new THREE.DirectionalLight(0xffd9a8, DAY.sun);
  private ambient = new THREE.HemisphereLight(0xb4c6e4, 0xc08a58, DAY.sky);
  private blast = new THREE.PointLight(0xffa040, 0, 420, 1.3);
  private fog = new THREE.Fog(AIR, 700, 3400);
  private soldiers = new Map<number, Soldier>();
  private machines = new Map<number, Machine>();
  private devices = new Map<number, THREE.Group>();
  private worm = new WormMesh();
  private tracers = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.3, 0.3), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 2.6, 1), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }), 96);
  private shots = new THREE.InstancedMesh(new THREE.SphereGeometry(1.5, 8, 6), new THREE.MeshLambertMaterial({ color: 0x2a1c14 }), 96);
  /** What the worm senses below ground instead of bodies. */
  private blips = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshBasicMaterial({ depthTest: false }), 64);
  private terrain = buildTerrain();
  private storm = buildStorm();
  private lines: { a: THREE.Vector3; b: THREE.Vector3; until: number }[] = [];
  private marks: { fx: Fx; born: number; life: number }[] = [];
  private heat = new THREE.DataTexture(new Uint8Array(COLS * ROWS), COLS, ROWS, THREE.RedFormat);
  private speeds = new Map<number, { x: number; y: number; v: number; a: number }>();
  /** The dead: where they lie, how fast they still move, and for how long. */
  private fallen: { m: Soldier; t: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; push: number }[] = [];
  /** Falls that the server has told, until the figure on screen has got that far. */
  private falls = new Map<number, { fx: Fx; at: number }>();
  private shake = 0;
  /** Weight of the camera: it trails behind sudden starts, sinks after a landing and is pushed back by shots. */
  private body = { vx: 0, vy: 0, sink: 0, sinking: 0, punch: 0, x: 0, y: 0, z: 0, fall: 0, air: false };
  private calm = matchMedia("(prefers-reduced-motion: reduce)");
  private distance = 40;
  private dustClock = 0;
  private look = new THREE.Vector3();
  private started = false;
  private prints = new Prints();
  private litter = buildLitter();
  private finish: Finish | null = null;
  /** The figure beside the menu. */
  private model: Soldier | null = null;
  private rehearsal = (Object.keys(CLASSES) as ClassId[]).filter((c) => CLASSES[c].faction !== "worm");
  private warmup: Warmup;
  level = 2;

  constructor(private canvas: HTMLCanvasElement) {
    softenShadows();
    thickenAir();
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.gl.shadowMap.enabled = true;
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.toneMappingExposure = EXPOSURE;
    this.sun.castShadow = true;
    this.sun.shadow.camera.left = this.sun.shadow.camera.bottom = -260;
    this.sun.shadow.camera.right = this.sun.shadow.camera.top = 260;
    this.sun.shadow.camera.near = 10; this.sun.shadow.camera.far = 1400;
    this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 1.2;
    this.scene.fog = this.fog;
    this.heat.magFilter = this.heat.minFilter = THREE.LinearFilter;
    U.uHeat.value = this.heat;
    for (const m of [this.tracers, this.shots, this.blips]) { m.count = 0; m.frustumCulled = false; }
    this.blips.setColorAt(0, new THREE.Color());
    this.blips.renderOrder = 8;
    this.scene.add(
      this.sky, this.sun, this.sun.target, this.ambient, this.blast, this.terrain.group, buildLandmarks(),
      this.worm.root, this.tracers, this.shots, this.blips, this.storm, this.particles.points, this.prints.mesh, this.litter,
    );
    this.scene.environment = this.reflections();
    hire();
    this.warmup = new Warmup(this.gl, this.scene, this.camera, this.sun, () => {
      const faded = new Soldier("sandwalker", "fremen");
      faded.fade(true);
      return [
        ...(["trooper", "trapper"] as const).map((c) => new Soldier(c, CLASSES[c].faction).root),
        faded.root,
        ...(["harvester", "turret", "outpost", "ornithopter", "generator"] as const).map((k) => new Machine(k).root),
        ...(["thumper", "tripwire", "charge", "quicksand", "veil", "vortex", "smoke", "satchel"] as const).map(buildDevice),
        new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), this.worm.xray),
      ];
    });
    this.setLevel(2);
  }

  /** What shiny surfaces mirror: the sky above and warm sand below. */
  private reflections(): THREE.Texture {
    const world = new THREE.Scene(), pmrem = new THREE.PMREMGenerator(this.gl);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(3000, 32), new THREE.MeshBasicMaterial({ color: 0xb87a42 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -60;
    const sky = buildSky();
    world.add(sky, floor);
    const map = pmrem.fromScene(world, 0.02, 1, 9000).texture;
    pmrem.dispose(); floor.geometry.dispose(); floor.material.dispose(); sky.geometry.dispose(); (sky.material as THREE.Material).dispose();
    return map;
  }

  private ratio = 1.75;
  private pixels = Infinity;

  /** Translates the shaders of this level ahead of time, and those below it if the level may go down on its own. */
  prepare(lower: boolean) { this.warmup.want(lower ? [2, 1, 0].filter((l) => l <= this.level) : [this.level]); }

  /** 0 low, 1 medium, 2 high, with at most `ratio` pixels per CSS pixel and `pixels` in all. */
  setLevel(level: number, ratio = [0.75, 1, 1.75][level], pixels = Infinity) {
    this.level = level; this.ratio = ratio; this.pixels = pixels;
    this.sun.castShadow = level > 0;
    const size = level === 2 ? 2048 : 1024;
    this.sun.shadow.radius = level === 2 ? 14 : 1;
    this.sun.shadow.normalBias = level === 2 ? 1.1 : 1.6;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.particles.scale = [0.4, 0.7, 1][level];
    this.litter.visible = level > 0;
    this.terrain.carve(level > 0);
    uPost.value = level === 2 ? 1 : 0;
    if (level === 2) this.finish ??= new Finish(this.gl, this.scene, this.camera, this.sun, U.uSonar);
    U.uFine.value = level > 0 ? 1 : 0;
    this.resize();
  }

  resize() {
    this.gl.setPixelRatio(Math.min(this.ratio, (devicePixelRatio || 1) * (this.level === 0 ? this.ratio : 1), Math.sqrt(this.pixels / Math.max(1, innerWidth * innerHeight))));
    this.gl.setSize(innerWidth, innerHeight, false);
    this.finish?.resize(innerWidth, innerHeight, this.gl.getPixelRatio());
    this.camera.aspect = innerWidth / Math.max(1, innerHeight);
    this.camera.updateProjectionMatrix();
    this.particles.setViewport(this.canvas.height, this.camera.fov);
  }

  private render() { if (this.level === 2) this.finish!.render(); else this.gl.render(this.scene, this.camera); }
  private zoom(fov: number) {
    if (this.camera.fov === fov) return;
    this.camera.fov = fov;
    this.resize();
  }

  /** Forget everything from the previous match or room. */
  clear() {
    for (const s of this.soldiers.values()) { this.scene.remove(s.root); s.dispose(); }
    for (const { m } of this.fallen) { this.scene.remove(m.root); m.dispose(); }
    this.fallen = []; this.falls.clear();
    for (const m of this.machines.values()) this.scene.remove(m.root);
    for (const d of this.devices.values()) this.scene.remove(d);
    this.soldiers.clear(); this.machines.clear(); this.devices.clear(); this.speeds.clear();
    this.marks = []; this.lines = []; this.prints.clear(); DUST.dense.fill(0);
    this.started = false;
  }

  addFx(list: Fx[], now: number, s: Snapshot) {
    const spray = (f: Fx, z: number, o: Spray) => this.particles.spray(f.x, f.y, z, o);
    for (const f of list) {
      const shooter = f.k === "shot" || f.k === "melee" || f.k === "flame" || f.k === "acid" ? this.attacker(f) : null;
      shooter?.attack();
      if (shooter && s.you.alive && shooter === this.soldiers.get(s.you.id)) this.body.punch = Math.max(this.body.punch, PUNCH[s.you.cls] ?? 0.2);
      const life = FX_LIFE[f.k];
      if (life) this.marks.push({ fx: f, born: now, life });
      const z = f.z ?? ground(f.x, f.y);
      const near = Math.hypot(f.x - s.you.x, f.y - s.you.y);
      switch (f.k) {
        case "shot": {
          const b = new THREE.Vector3(f.x2!, f.z2!, f.y2!);
          // Drawn from the barrel, although the rules measure from the eyes.
          const a = shooter?.muzzle() ?? new THREE.Vector3(f.x, z, f.y);
          this.lines.push({ a, b, until: now + 0.07 });
          this.particles.spray(a.x, a.z, a.y, { n: 2, speed: 5, life: 0.07, size: 4.2, color: 0xff9838, glow: 1, alpha: 0.9 });
          if (shooter) this.particles.spray(a.x, a.z, a.y, { n: 1, speed: 5, up: 10, life: 0.6, size: 2.5, color: 0xa89888, grow: 9, alpha: 0.25 });
          this.light({ ...f, x: a.x, y: a.z }, a.y - 12, 0xffb060, 160);
          // A shot into the sky ends without a trace.
          const [x, y] = [f.x2!, f.y2!], low = f.z2! < ground(x, y) + 45;
          if (low || nearWalls(x, y, 20) || [...s.players, ...s.units].some((o) => Math.hypot(o.x - x, o.y - y) < 45)) this.particles.spray(x, y, f.z2!, { n: 3, speed: 55, up: 45, life: 0.22, size: 1.3, color: 0xffc070, gravity: 160, glow: 1, alpha: 1 });
          if (ground(f.x2!, f.y2!) > f.z2! - 5) this.particles.spray(f.x2!, f.y2!, f.z2!, { n: 3, speed: 14, up: 20, life: 0.4, size: 3, color: COLOR.sand, gravity: 60 });
          break;
        }
        case "flame": case "acid": {
          const d = { x: (f.x2! - f.x) * 2.6, y: (f.y2! - f.y) * 2.6, z: ((f.z2 ?? z) - z) * 2.6 };
          this.particles.spray(f.x, f.y, z, { n: 7, speed: 22, life: 0.45, size: 6, color: f.k === "flame" ? COLOR.fire : COLOR.acid, grow: 30, alpha: 0.7, glow: f.k === "flame" ? 0.85 : 0 }, d);
          if (f.k === "flame") { this.particles.spray(f.x, f.y, z, { n: 1, speed: 26, life: 0.9, size: 7, color: COLOR.smoke, grow: 26, alpha: 0.3 }, { ...d, z: d.z + 24 }); this.light(f, z - 12, COLOR.fire, 380); }
          break;
        }
        case "fall": this.falls.set(f.id!, { fx: f, at: now }); break;
        case "melee": spray(f, z, { n: 6, speed: 40, up: 20, life: 0.18, size: 2, color: 0xffffff }); break;
        case "shield": spray(f, z, { n: 8, speed: 45, up: 30, life: 0.25, size: 2.2, color: COLOR.spark, glow: 1 }); break;
        case "flash": spray(f, z, { n: 14, speed: 60, up: 60, life: 0.4, size: 16, color: 0xffffff, glow: 0.8 }); this.light(f, z, 0xffffff, 900); break;
        case "boom": {
          const big = clamp((f.r ?? 40) / 45, 0.7, 5);
          const low = z - ground(f.x, f.y) < 25, more = Math.min(2.2, big);
          // A flash of two frames, a ball of fire that is gone at once, and the smoke it turns into.
          spray(f, z, { n: 2, speed: 2, life: 0.09, size: 62 * big, color: 0xffe2b8, glow: 1 });
          spray(f, z + 3, { n: 15 * more, speed: 46 * big, up: 58 * big, life: 0.42, size: 13 * big, color: COLOR.fire, grow: 44 * big, glow: 0.8, spread: 6 * big });
          spray(f, z + 4, { n: 13 * more, speed: 24 * big, up: 62 * big, life: 4.6, size: 16 * big, color: COLOR.smoke, grow: 11, alpha: 0.6, bloom: 5, spread: 9 * big });
          spray(f, z, { n: 14 * more, speed: 130 * big, up: 130 * big, life: 1.1, size: 1.4, color: 0xffa040, gravity: 170, glow: 1, alpha: 1 });
          if (low && !isRock(f.x, f.y)) {
            // Earth goes up in a steep fountain and falls back, a skirt of dust races along the ground, haze stays.
            spray(f, z, { n: 26 * more, speed: 42 * big, up: 170 * Math.sqrt(big), life: 1.9, size: 9 * big, color: COLOR.earth, gravity: 125, grow: 7, alpha: 0.8, spread: 9 * big });
            spray(f, z, { n: 22 * more, speed: 62 * big, up: 150 * Math.sqrt(big), life: 1.7, size: 1.5, color: 0x5c4128, gravity: 140, alpha: 1 });
            spray(f, z + 2, { n: 24 * more, speed: 120 * big, up: 9, life: 1.8, size: 8 * big, color: COLOR.sand, grow: 20, alpha: 0.55 });
            spray(f, z + 5, { n: 9 * more, speed: 22 * big, up: 14, life: 6, size: 22 * big, color: COLOR.sand, grow: 8, alpha: 0.24, spread: 26 * big });
          } else spray(f, z, { n: 18 * more, speed: 85 * big, up: 85, life: 1.3, size: 1.8, color: 0x6d4c36, gravity: 150, alpha: 1 });
          if (z - ground(f.x, f.y) < 25) this.prints.add(f.x, f.y, near, 62 * big, 62 * big, now, 45, true, 0.75);
          this.light(f, z, COLOR.fire, 700 * big);
          if (big > 1.5) this.cloud(f.x, f.y, 50 * big, 0.003);
          this.kick(7 * big * Math.max(0, 1 - near / 350));
          break;
        }
        case "breach":
          // A crown of sand around the maw, clods among it, and a cloud that hangs over the place for a while.
          spray(f, z, { n: 170, speed: 95, up: 200, life: 2.6, size: 17, color: COLOR.sand, gravity: 118, spread: (f.r ?? 45) * 0.95, grow: 12, alpha: 0.7 });
          spray(f, z, { n: 110, speed: 130, up: 190, life: 2.3, size: 2.6, color: COLOR.earth, gravity: 130, spread: (f.r ?? 45) * 0.9, alpha: 1 });
          spray(f, z + 2, { n: 60, speed: 190, up: 12, life: 2.6, size: 17, color: COLOR.sand, grow: 24, spread: 40, alpha: 0.5 });
          spray(f, z + 12, { n: 34, speed: 46, up: 42, life: 7.5, size: 40, color: COLOR.sand, grow: 13, spread: 62, alpha: 0.30 });
          this.kick(26 * Math.max(0, 1 - near / 750));
          break;
        case "surge": spray(f, z, { n: 80, speed: 170, up: 45, life: 1.2, size: 12, color: COLOR.sand, gravity: 40, grow: 10 }); this.kick(9 * Math.max(0, 1 - near / 400)); break;
        case "blow":
          spray(f, z, { n: 220, speed: 80, up: 260, life: 3, size: 13, color: COLOR.spice, gravity: 95, grow: 10, spread: 30 });
          this.kick(10 * Math.max(0, 1 - near / 900));
          break;
        case "eat": spray(f, z + 8, { n: 14, speed: 30, up: 50, life: 0.7, size: 5, color: COLOR.blood, gravity: 90 }); break;
        case "thump": spray(f, z, { n: 6, speed: 26, up: 12, life: 0.6, size: 5, color: COLOR.sand, grow: 6, alpha: 0.5 }); break;
        case "heal": spray(f, z + 4, { n: 8, speed: 8, up: 24, life: 0.8, size: 2.5, color: 0xa7e07a, glow: 0.7 }); break;
        case "emp": spray(f, z + 10, { n: 40, speed: 160, up: 30, life: 0.5, size: 4, color: COLOR.spark, glow: 1 }); break;
      }
    }
  }

  /** The figure that stands where a shot was fired. */
  private attacker(f: Fx): Soldier | null {
    for (const m of this.soldiers.values()) {
      const p = m.root.position;
      if (Math.hypot(p.x - f.x, p.z - f.y) < 16 && Math.abs(p.y + 10 - (f.z ?? p.y)) < 16) return m;
    }
    return null;
  }

  private kick(v: number) { this.shake = Math.max(this.shake, v); }
  private light(f: Fx, z: number, color: number, power: number) {
    if (power < this.blast.intensity) return;
    this.blast.color.set(color);
    this.blast.intensity = power;
    this.blast.position.set(f.x, z + 12, f.y);
  }

  setHeat({ row, cells }: NonNullable<Snapshot["vib"]>) {
    (this.heat.image.data as Uint8Array).set(cells, row * COLS);
    this.heat.needsUpdate = true;
  }

  draw(s: Snapshot, view: View, now: number, dt: number) {
    const me = s.you, worm = me.faction === "worm";
    this.zoom(68);
    if (this.model) { this.scene.remove(this.model.root); this.model.dispose(); this.model = null; }
    U.uTime.value = now;
    const under = worm && s.worm && !["breach", "recover", "ridden"].includes(s.worm.state) ? 1 : 0;
    // The spec's 0.25 s dissolve between daylight and seismic vision.
    if (!this.started) U.uSonar.value = under;
    U.uSonar.value += clamp(under - U.uSonar.value, -dt / 0.25, dt / 0.25);
    const sonar = U.uSonar.value, dark = sonar > 0.5;

    this.people(s, now, dt, dark);
    this.dead(dt, dark);
    this.vehicles(s, now, dt, dark);
    this.gadgets(s, now, dt);
    this.worm.update(s.worm, dt, now, worm);
    if (s.worm) this.wormDust(s, dt, worm);
    this.projectiles(s, now, sonar);
    this.sense(s, dark);
    this.ground(s, now);
    this.weather(s, dt, sonar, now);
    this.haze(s, dt);
    this.placeCamera(s, view, dt);

    this.blast.intensity *= Math.exp(-9 * dt);
    this.particles.points.visible = !dark;
    this.particles.update(dt);
    this.sun.intensity = DAY.sun * (1 - sonar * 0.97);
    this.ambient.intensity = DAY.sky * (1 - sonar * 0.88);
    this.scene.environmentIntensity = DAY.mirror * (1 - sonar * 0.9);
    this.sky.position.copy(this.camera.position);
    const f = this.look;
    // Moving the shadow box in whole steps keeps shadow edges from crawling.
    const step = 8;
    this.sun.target.position.set(Math.round(f.x / step) * step, 0, Math.round(f.z / step) * step);
    this.sun.position.copy(this.sun.target.position).addScaledVector(SUN, 700);
    this.render();
    this.started = true;
  }

  private people(s: Snapshot, now: number, dt: number, dark: boolean) {
    // Half a frame would already be too much of 16 ms.
    this.warmup.step(!work(3), false);
    const seen = new Set<number>();
    for (const p of s.players) {
      if (p.mounted) continue;
      seen.add(p.id);
      let m = this.soldiers.get(p.id);
      if (!m || m.cls !== p.cls) {
        if (m) { this.scene.remove(m.root); m.dispose(); }
        this.soldiers.set(p.id, (m = new Soldier(p.cls, p.faction)));
        this.scene.add(m.root);
      }
      const old = this.speeds.get(p.id) ?? { x: p.x, y: p.y, v: 0, a: p.aim };
      const dx = p.x - old.x, dy = p.y - old.y, v = Math.min(300, Math.hypot(dx, dy) / Math.max(dt, 0.001));
      old.v += (v - old.v) * Math.min(1, dt * 10);
      if (v > 4) old.a = Math.atan2(dy, dx);
      old.x = p.x; old.y = p.y;
      this.speeds.set(p.id, old);
      m.update(p, dt, now, old.v, old.a);
      // The rules know only smooth rock; the figure stands on the ledges that are drawn.
      if (this.level && !p.air && p.z - ground(p.x, p.y) < 2) m.root.position.y += relief(p.x, p.y);
      coarsen(m.root, this.camera.position.distanceTo(m.root.position) > (this.level === 2 ? 190 : this.level ? 130 : 70));
      this.steps(p, now, m.planted, old.a);
      m.root.visible = !dark;
      // Running feet throw up sand.
      if (m.planted && old.v > 60 && this.level === 2 && !dark && !p.camo && !isRock(p.x, p.y)) this.particles.spray(p.x, p.y, p.z + 0.5, { n: 2, speed: 9, up: 13, life: 0.8, size: 2.6, color: COLOR.sand, grow: 6, spread: 2, alpha: 0.32, gravity: 12 });
      if (p.ski && old.v > 40 && Math.random() < dt * 40) this.particles.spray(p.x, p.y, p.z, { n: 2, speed: 14, up: 22, life: 0.8, size: 5, color: COLOR.sand, gravity: 30, grow: 8, alpha: 0.6 });
      if (p.air && p.faction === "harkonnen" && Math.random() < dt * 30) this.particles.spray(p.x, p.y, p.z + 3, { n: 1, speed: 6, up: -20, life: 0.5, size: 4, color: 0xc8b8a8, grow: 8, alpha: 0.35 });
    }
    for (const [id, m] of this.soldiers) if (!seen.has(id)) {
      const fall = this.falls.get(id);
      this.soldiers.delete(id); this.speeds.delete(id);
      if (!fall || now - fall.at > 1.5) { this.scene.remove(m.root); m.dispose(); continue; }
      const { vx = 0, vy = 0 } = fall.fx, { x, y: z, z: y } = m.root.position;
      this.fallen.push({ m, t: 0, x, y, z, vx, vy, vz: 0, push: vx * Math.cos(m.facing) + vy * Math.sin(m.facing) });
    }
    for (const [id, f] of this.falls) if (now - f.at > 1.5) this.falls.delete(id);
  }

  /** The fallen go down, lie still, and after a while the sand takes them. */
  private dead(dt: number, dark: boolean) {
    const rest = this.level ? 14 : 5;
    while (this.fallen.length > (this.level ? 14 : 5)) { const { m } = this.fallen.shift()!; this.scene.remove(m.root); m.dispose(); }
    this.fallen = this.fallen.filter((d) => {
      const before = d.t, floor = ground(d.x, d.y) + (this.level ? relief(d.x, d.y) : 0);
      d.t += dt;
      d.m.root.visible = !dark;
      if (d.t > rest + 8) { this.scene.remove(d.m.root); d.m.dispose(); return false; }
      if (d.t > rest) { d.m.root.position.y -= dt * 0.45; return true; }
      if (d.t > 2.5 && d.z <= floor) return true;
      const flying = d.z > floor + 0.5, drag = Math.exp(-(flying ? 0.6 : 5) * dt);
      d.vz -= 130 * dt;
      d.z = Math.max(floor, d.z + d.vz * dt);
      if (d.z === floor) d.vz = 0;
      d.vx *= drag; d.vy *= drag;
      const at = { x: d.x + d.vx * dt, y: d.y + d.vy * dt, z: d.z };
      collideWalls(at, GEAR.radius);
      d.x = at.x; d.y = at.y;
      d.m.collapse(d.t, dt, d.x, d.y, d.z, d.push);
      if (before < 0.76 && d.t >= 0.76 && !dark && !isRock(d.x, d.y)) {
        this.particles.spray(d.m.root.position.x, d.m.root.position.z, d.z + 1, { n: 14, speed: 22, up: 13, life: 1.3, size: 4.5, color: COLOR.sand, grow: 8, spread: 9, alpha: 0.4 });
      }
      return true;
    });
  }

  /** A foot that touches down leaves its print; hidden figures leave none. */
  private steps(p: PlayerView, now: number, side: number, way: number) {
    if (!side || p.air || p.ski || p.riding || p.camo || !this.level || rockDepth(p.x, p.y) > -2 || p.z - ground(p.x, p.y) > 1.5) return;
    const c = Math.cos(way), s = Math.sin(way), w = side * 1.2, ahead = 3;
    this.prints.add(p.x + c * ahead - s * w, p.y + s * ahead + c * w, way, 4.6, 2.7, now, 40, false, 0.6);
  }

  private vehicles(s: Snapshot, now: number, dt: number, dark: boolean) {
    const seen = new Set<number>();
    for (const u of s.units) {
      seen.add(u.id);
      let m = this.machines.get(u.id);
      if (!m) { this.machines.set(u.id, (m = new Machine(u.kind))); this.scene.add(m.root); }
      m.update(u, dt, now);
      coarsen(m.root, this.camera.position.distanceTo(m.root.position) > (this.level ? 620 : 300));
      m.root.visible = !dark || u.kind === "outpost" || u.kind === "generator";
      if (u.kind === "harvester" && u.state === "harvest" && Math.random() < dt * 12) {
        this.particles.spray(u.x + 30, u.y, u.z + 4, { n: 3, speed: 18, up: 40, life: 1.5, size: 8, color: COLOR.spice, gravity: 25, grow: 9, alpha: 0.6, spread: 14 });
      }
      if (u.kind === "harvester" && u.state === "harvest" && !dark && Math.random() < dt * 7) {
        // Exhaust from the two stacks.
        this.particles.spray(u.x - 26, u.y + (Math.random() < 0.5 ? 6.5 : -6.5), u.z + 50, { n: 1, speed: 3, up: 26, life: 4.5, size: 6, color: 0x4a4038, grow: 9, alpha: 0.32, bloom: 7 });
      }
      if (u.kind === "ornithopter" && !dark) {
        const g = ground(u.x, u.y), low = 1 - (u.z - g) / 75;
        // The beating wings blow the sand away below.
        if (low > 0 && !isRock(u.x, u.y) && Math.random() < dt * 34 * low) {
          const a = Math.random() * Math.PI * 2, c = Math.cos(a), b = Math.sin(a);
          this.particles.spray(u.x + c * 16, u.y + b * 16, g + 2, { n: 2, speed: 14, up: 7, life: 1.5, size: 7, color: COLOR.sand, grow: 17, alpha: 0.4 * low }, { x: c * 95, y: b * 95, z: 0 });
        }
      }
      if (u.state === "moving" && Math.random() < dt * 10) this.particles.spray(u.x, u.y, u.z, { n: 3, speed: 20, up: 14, life: 1.6, size: 10, color: COLOR.sand, grow: 12, alpha: 0.45, spread: 30 });
      if (u.hp < u.maxHp * 0.4 && Math.random() < dt * 9) this.particles.spray(u.x, u.y, u.z + 24, { n: 1, speed: 6, up: 32, life: 2.4, size: 9, color: 0x1c1512, grow: 12, alpha: 0.6, spread: 8 });
    }
    for (const [id, m] of this.machines) if (!seen.has(id)) { this.scene.remove(m.root); this.machines.delete(id); }
  }

  private gadgets(s: Snapshot, now: number, dt: number) {
    const seen = new Set<number>();
    for (const d of s.devices) {
      seen.add(d.id);
      let g = this.devices.get(d.id);
      if (!g) {
        g = buildDevice(d.kind);
        g.position.set(d.x, ground(d.x, d.y), d.y);
        this.devices.set(d.id, g);
        this.scene.add(g);
      }
      const hammer = g.getObjectByName("hammer"), blink = g.getObjectByName("blink");
      if (hammer) hammer.position.y = 13 + Math.abs(Math.sin(now * 3.5)) * 6;
      if (blink) blink.visible = Math.sin(now * 16) > 0;
      if (d.kind === "smoke" || d.kind === "veil") {
        const color = d.kind === "smoke" ? 0x8a8078 : COLOR.sand;
        if (Math.random() < dt * 40) this.particles.spray(d.x, d.y, ground(d.x, d.y) + 6, { n: 3, speed: 8, up: 9, life: 2.6, size: 36, color, grow: 7, alpha: 0.8, spread: d.r * 0.85 });
      }
      if (d.kind === "vortex" && Math.random() < dt * 40) {
        const a = Math.random() * Math.PI * 2, r = d.r * (0.4 + Math.random() * 0.6), x = d.x + Math.cos(a) * r, y = d.y + Math.sin(a) * r;
        this.particles.spray(x, y, ground(x, y) + 4, { n: 2, speed: 8, life: 1.4, size: 9, color: COLOR.sand, alpha: 0.6 }, { x: -Math.cos(a) * 90 - Math.sin(a) * 70, y: -Math.sin(a) * 90 + Math.cos(a) * 70, z: 5 });
      }
    }
    for (const [id, g] of this.devices) if (!seen.has(id)) { this.scene.remove(g); this.devices.delete(id); }
  }

  /** Dust in the air that the sunlight falls through: two clouds from the latest big events, and the storm. */
  private haze(s: Snapshot, dt: number) {
    const w = s.worm, { at, dense } = DUST;
    for (const i of [0, 1]) dense[i] *= Math.exp(-0.45 * dt);
    if (w && (w.state === "breach" || w.state === "telegraph")) this.cloud(w.x, w.y, 135, 0.0042);
    dense[2] += ((s.storm ? 0.0022 : 0) - dense[2]) * Math.min(1, dt * 2);
    if (s.storm) at[2].set(s.storm.x, 40, s.storm.y, s.storm.r * 1.35);
  }
  private cloud(x: number, y: number, r: number, thick: number) {
    const { at, dense } = DUST, near = [0, 1].find((i) => dense[i] > 0.0001 && Math.hypot(at[i].x - x, at[i].z - y) < 90) ?? (dense[0] <= dense[1] ? 0 : 1);
    at[near].set(x, ground(x, y) + 25, y, r);
    dense[near] = Math.max(dense[near], thick);
  }

  private wormDust(s: Snapshot, dt: number, own: boolean) {
    const w = s.worm!;
    this.dustClock += dt;
    if ((own && U.uSonar.value > 0.5) || w.state === "driven" || this.dustClock < 0.03) return;
    this.dustClock = 0;
    const z = ground(w.x, w.y), near = Math.hypot(w.x - s.you.x, w.y - s.you.y);
    // The ground trembles under people who stand on it, more and more as he comes closer.
    if (near < WORM.wormsign && s.you.alive && !s.you.air && !s.you.mount && !s.you.riding && w.state !== "ridden") {
      const force = (1 - near / WORM.wormsign) ** 2 * (w.state === "telegraph" ? 1.6 : 1) * (isRock(s.you.x, s.you.y) ? 0.35 : 1);
      this.kick(3 * force);
      if (force > 0.15) this.particles.spray(s.you.x, s.you.y, ground(s.you.x, s.you.y) + 1, { n: 2, speed: 8, up: 16 + 20 * force, life: 0.5, size: 1.6, color: COLOR.sand, gravity: 90, spread: 45, alpha: 0.8 });
    }
    if (w.state === "telegraph") this.particles.spray(w.x, w.y, z, { n: 7, speed: 40, up: 60, life: 0.8, size: 9, color: COLOR.sand, gravity: 90, spread: 40 });
    else if (w.state === "under") this.particles.spray(w.x, w.y, z + 5, { n: 3, speed: 26, up: 40, life: 1.1, size: 9, color: COLOR.sand, gravity: 50, spread: 26, grow: 9, alpha: 0.6 });
    else {
      // Sand that lay on the back runs down the flanks of the rising body.
      for (let i = 0; i < 9; i++) {
        const p = this.worm.flank(Math.random(), Math.random());
        if (p && p.y > ground(p.x, p.z) + 6) this.particles.spray(p.x, p.z, p.y, { n: 1, speed: 7, up: 4, life: 1.5, size: i % 3 ? 7 : 15, color: COLOR.sand, gravity: 95, grow: 7, alpha: i % 3 ? 0.75 : 0.35 });
      }
      for (let i = 0; i < w.body.length; i += 6) this.particles.spray(w.body[i], w.body[i + 1], ground(w.body[i], w.body[i + 1]) + 3, { n: 1, speed: 30, up: 22, life: 1, size: 10, color: COLOR.sand, gravity: 40, spread: 26, grow: 10, alpha: 0.5 });
    }
  }

  private projectiles(s: Snapshot, now: number, sonar: number) {
    const o = new THREE.Object3D(), x = new THREE.Vector3(1, 0, 0), d = new THREE.Vector3();
    this.lines = this.lines.filter((l) => l.until > now);
    this.tracers.count = sonar > 0.5 ? 0 : Math.min(96, this.lines.length);
    for (let i = 0; i < this.tracers.count; i++) {
      const l = this.lines[this.lines.length - 1 - i];
      d.copy(l.b).sub(l.a);
      const len = Math.max(1, d.length());
      o.position.copy(l.a).addScaledVector(d, 0.5);
      o.quaternion.setFromUnitVectors(x, d.normalize());
      o.scale.set(len, 1, 1);
      o.updateMatrix();
      this.tracers.setMatrixAt(i, o.matrix);
    }
    this.tracers.instanceMatrix.needsUpdate = true;
    this.shots.count = Math.min(96, s.shots.length);
    s.shots.slice(0, 96).forEach((b, i) => {
      o.position.set(b.x, b.z, b.y); o.quaternion.identity(); o.scale.setScalar(b.k ? 1.4 : 0.7);
      o.updateMatrix();
      this.shots.setMatrixAt(i, o.matrix);
    });
    this.shots.instanceMatrix.needsUpdate = true;
  }

  private sense(s: Snapshot, dark: boolean) {
    const list: { x: number; y: number; z: number; r: number; c: number }[] = [];
    if (dark) {
      for (const u of s.units) if (u.kind === "harvester" || u.kind === "turret" || u.kind === "ornithopter") list.push({ ...u, r: u.kind === "harvester" ? 26 : 12, c: 0xff7a2a });
      for (const p of s.players) list.push({ ...p, r: p.shield ? 13 : 9, c: p.shield ? 0xff7a2a : p.faction === "fremen" ? 0x5fa8ff : 0xffc27a });
      for (const d of s.devices) if (d.kind === "thumper") list.push({ x: d.x, y: d.y, z: ground(d.x, d.y), r: 14, c: 0xff5a1a });
    }
    const o = new THREE.Object3D(), c = new THREE.Color();
    this.blips.count = Math.min(64, list.length);
    list.slice(0, 64).forEach((b, i) => {
      o.position.set(b.x, b.z + 6, b.y);
      o.scale.set(b.r, b.r * 0.6, b.r);
      o.updateMatrix();
      this.blips.setMatrixAt(i, o.matrix);
      this.blips.setColorAt(i, c.set(b.c));
    });
    this.blips.instanceMatrix.needsUpdate = true;
    if (this.blips.instanceColor) this.blips.instanceColor.needsUpdate = true;
  }

  /** Feeds the terrain shader: spice fields, sonar emitters and rings. */
  private ground(s: Snapshot, now: number) {
    for (let i = 0; i < 8; i++) {
      const f = s.fields[i];
      U.uFields.value[i].set(f?.x ?? 0, f?.y ?? 0, f?.r ?? 0, f ? Math.min(1, f.amount / 1500) : 0);
    }
    for (let i = 0; i < 16; i++) {
      const e = s.emitters?.[i], v = U.uEmitters.value[i];
      // Emitters jump between cells; easing avoids flicker.
      if (e && Math.hypot(v.x - e.x, v.y - e.y) < 1) v.z += (e.s - v.z) * 0.15;
      else v.set(e?.x ?? 0, e?.y ?? 0, e?.s ?? 0, 0);
    }
    const c = new THREE.Color();
    let n = 0;
    const ring = (x: number, y: number, r: number, a: number, color: number) => {
      if (n >= 20) return;
      U.uMarks.value[n].set(x, y, r, a);
      c.set(color);
      U.uMarkColors.value[n++].set(c.r, c.g, c.b);
    };
    this.marks = this.marks.filter((m) => now - m.born < m.life);
    for (const { fx, born, life } of this.marks) {
      const t = clamp((now - born) / life, 0, 1), r = fx.r ?? 30, a = 1 - t;
      if (fx.k === "telegraph") ring(fx.x, fx.y, r * (1.3 - t * 0.3), 1, 0xff5a2a);
      else if (fx.k === "breach" || fx.k === "surge" || fx.k === "blow") ring(fx.x, fx.y, r + t * 130, a, 0xffe0b0);
      else if (fx.k === "emp" || fx.k === "scan") ring(fx.x, fx.y, r * t, a, 0x8fd0ff);
      else if (fx.k === "thump") ring(fx.x, fx.y, 10 + t * 110, a * 0.8, 0xffa04a);
      else ring(fx.x, fx.y, 8 + t * 14, a, 0xa7e07a);
    }
    for (const d of s.devices) {
      if (d.kind !== "quicksand" && d.kind !== "vortex") continue;
      for (let i = 0; i < 3; i++) { const k = (now * 0.45 + i / 3) % 1; ring(d.x, d.y, d.r * (1 - k), k * 0.7, 0x4a2208); }
    }
    if (s.you.faction === "worm" && s.worm) ring(s.worm.x, s.worm.y, WORM.mawRadius + (s.wormSelf?.momentum ?? 0) * WORM.mawMomentumBonus, 0.75, s.wormSelf && s.wormSelf.breachCd > 0 ? 0x8a5a2a : 0xffe0a0);
    for (; n < 20; n++) U.uMarks.value[n].w = 0;
  }

  private weather(s: Snapshot, dt: number, sonar: number, now: number) {
    const inside = s.you.storm && s.you.faction !== "worm";
    this.storm.visible = !!s.storm && !inside && sonar < 0.5;
    if (s.storm) {
      this.storm.position.set(s.storm.x, 0, s.storm.y);
      this.storm.scale.set(s.storm.r, 390, s.storm.r);
      if (!inside && Math.random() < dt * 25) {
        const a = Math.random() * Math.PI * 2;
        this.particles.spray(s.storm.x + Math.cos(a) * s.storm.r, s.storm.y + Math.sin(a) * s.storm.r, 24, { n: 1, speed: 40, up: 26, life: 3.4, size: 70, color: 0xb98f60, grow: 26, alpha: 0.42 });
      }
    }
    if (inside) this.particles.spray(this.look.x, this.look.z, this.look.y + 10, { n: 5, speed: 150, up: 8, life: 1, size: 14, color: COLOR.sand, spread: 80, alpha: 0.55 });
    const k = Math.min(1, dt * 2.5), far = inside ? 110 : 3400, close = inside ? 5 : 700;
    this.fog.near += (close - this.fog.near) * k;
    this.fog.far += (far - this.fog.far) * k;
    this.fog.color.setHex(inside ? 0xb07a45 : AIR).multiplyScalar(1 - sonar * 0.99);
    ((this.sky.material as THREE.ShaderMaterial).uniforms.uDust.value) = clamp(1 - (this.fog.far - 110) / 1500, 0, 1);
    if (!s.you.alive || sonar > 0 || this.level === 0) return;
    // A little drifting sand, always.
    if (Math.random() < dt * 14) this.particles.spray(this.look.x, this.look.z, this.look.y - 6, { n: 1, speed: 5, life: 2.2, size: 5, color: COLOR.sand, spread: 170, alpha: 0.35, grow: 4 }, { x: 60, y: 28, z: 3 });
  }

  /** Moves the point the camera looks at the way a heavy camera on a shoulder would move. */
  private weigh(s: Snapshot, dt: number, focus: THREE.Vector3) {
    const me = s.you, b = this.body, dx = me.x - b.x, dy = me.y - b.y, dz = me.z - b.z, step = Math.max(dt, 0.001);
    b.x = me.x; b.y = me.y; b.z = me.z;
    b.punch *= Math.exp(-13 * dt);
    if (b.air && !me.air) b.sinking -= Math.min(75, Math.max(0, b.fall - 12)) * 0.42;
    b.air = me.air; b.fall = me.air ? Math.max(0, -dz / step) : 0;
    if (me.faction === "worm" || !me.alive || me.riding || me.mount || this.calm.matches || Math.hypot(dx, dy) > 40) {
      b.vx = b.vy = b.sink = b.sinking = b.punch = 0;
      return;
    }
    const vx = dx / step, vy = dy / step, k = 1 - Math.exp(-4.5 * dt), t = Math.min(dt, 0.04);
    b.vx += (vx - b.vx) * k; b.vy += (vy - b.vy) * k;
    // Only changes of speed show; in a steady run the camera has caught up.
    focus.x -= clamp((vx - b.vx) * 0.028, -3.5, 3.5); focus.z -= clamp((vy - b.vy) * 0.028, -3.5, 3.5);
    b.sinking += (-b.sink * 190 - b.sinking * 19) * t;
    b.sink += b.sinking * t;
    focus.y += b.sink;
  }

  private placeCamera(s: Snapshot, view: View, dt: number) {
    const me = s.you, cam = this.camera, cy = Math.cos(view.yaw), sy = Math.sin(view.yaw);
    let want: number, side = 0, pitch = view.pitch;
    const focus = new THREE.Vector3();
    if (me.faction === "worm") {
      const deep = U.uSonar.value;
      focus.copy(this.worm.focus);
      if (!s.worm) focus.set(me.x, ground(me.x, me.y), me.y);
      pitch = -clamp(0.42 + deep * 0.5 - view.pitch * 0.6, 0.12, 1.3);
      want = 270 + deep * 190;
      // Looking ahead of the head puts the prey, not the tail, in the middle.
      focus.x += cy * 60 * deep; focus.z += sy * 60 * deep;
    } else if (me.riding) { focus.set(me.x, me.z + 16, me.y); want = 150; pitch = Math.min(view.pitch, 0) - 0.12; }
    else if (me.mount) { focus.set(me.x, me.z + 24, me.y); want = 95; }
    else { focus.set(me.x, me.z + 17, me.y); want = me.alive ? 40 : 90; side = me.alive ? 9 : 0; }

    const k = this.started ? 1 - Math.exp(-7 * dt) : 1;
    this.distance += (want - this.distance) * k;
    // Vertical smoothing hides steps on slopes without making the aim feel loose.
    if (this.started && Math.hypot(this.look.x - focus.x, this.look.z - focus.z) < 150) focus.y = this.look.y + (focus.y - this.look.y) * (1 - Math.exp(-22 * dt));
    this.look.copy(focus);
    this.weigh(s, dt, focus);
    const pivot: Vec3 = { x: focus.x - sy * side, y: focus.z + cy * side, z: focus.y };
    const back = this.distance + this.body.punch * 1.3, cp = Math.cos(pitch), sp = Math.sin(pitch);
    const to: Vec3 = { x: pivot.x - cy * cp * back, y: pivot.y - sy * cp * back, z: pivot.z - sp * back };
    const free = me.faction === "worm" ? 1 : traceWorld(pivot, to);
    const d = free < 1 ? Math.max(0.12, free - 0.1) : 1;
    cam.position.set(pivot.x + (to.x - pivot.x) * d, pivot.z + (to.z - pivot.z) * d, pivot.y + (to.y - pivot.y) * d);
    cam.position.y = Math.max(cam.position.y, ground(clamp(cam.position.x, 0, W), clamp(cam.position.z, 0, H)) + 3);
    this.shake *= Math.exp(-4.5 * dt);
    if (this.shake > 0.05 && !this.calm.matches) {
      cam.position.x += (Math.random() - 0.5) * this.shake * 0.5;
      cam.position.y += (Math.random() - 0.5) * this.shake * 0.5;
      cam.position.z += (Math.random() - 0.5) * this.shake * 0.5;
    }
    cam.up.set(0, 1, 0);
    const up = this.body.punch * 0.007;
    cam.lookAt(cam.position.x + cy * cp, cam.position.y + sp + up, cam.position.z + sy * cp);
    cam.updateMatrixWorld();
  }

  /** Where the crosshair points: the first body, wall or dune along the camera ray. */
  aimPoint(s: Snapshot, view: View, far = 760): Vec3 {
    const c = this.camera.position, cp = Math.cos(view.pitch);
    const d: Vec3 = { x: Math.cos(view.yaw) * cp, y: Math.sin(view.yaw) * cp, z: Math.sin(view.pitch) };
    const from: Vec3 = { x: c.x, y: c.z, z: c.y };
    const at = (t: number): Vec3 => ({ x: from.x + d.x * t, y: from.y + d.y * t, z: from.z + d.z * t });
    let best = traceWorld(from, at(far)) * far;
    // Nothing between the camera and the player may catch the ray.
    const skip = Math.hypot(from.x - s.you.x, from.y - s.you.y) + 4;
    const bodies: (Vec3 & { r: number; h: number })[] = [
      ...s.players.filter((p) => p.id !== s.you.id && p.faction !== s.you.faction && !p.mounted).map((p) => ({ ...p, r: 8, h: 17 })),
      ...s.units.filter((u) => u.id !== s.you.mount).map((u) => ({ ...u, z: u.kind === "ornithopter" ? u.z - 8 : u.z, r: u.kind === "harvester" || u.kind === "outpost" ? 34 : 16, h: u.kind === "outpost" ? 50 : u.kind === "ornithopter" ? 18 : 34 })),
    ];
    // The worm as high as the rules let it be hit, or shots would meet far behind it and pass overhead.
    const w = s.worm;
    if (w && ["breach", "recover", "ridden"].includes(w.state) && s.you.faction !== "worm") {
      const top = 20 + Math.max(60, leap(w) + WORM.radius[w.stage - 1]);
      for (let i = -2; i < w.body.length; i += 2) {
        const x = i < 0 ? w.x : w.body[i], y = i < 0 ? w.y : w.body[i + 1];
        bodies.push({ x, y, z: ground(x, y) - 20, r: 24, h: top });
      }
    }
    for (const b of bodies) {
      const t = ((b.x - from.x) * d.x + (b.y - from.y) * d.y) / Math.max(1e-3, d.x * d.x + d.y * d.y);
      if (t < skip || t > best + b.r) continue;
      const p = at(t);
      if (Math.hypot(p.x - b.x, p.y - b.y) < b.r && p.z > b.z - 1 && p.z < b.z + b.h) best = Math.min(best, t);
    }
    return at(Math.max(best, skip + 14));
  }

  /** The most open direction from a point, preferring the middle of the map. */
  openView(at: Vec3): number {
    const home = Math.atan2(H / 2 - at.y, W / 2 - at.x);
    let best = home, score = -1;
    for (let i = 0; i < 24; i++) {
      const a = home + (i / 24) * Math.PI * 2;
      const free = traceWorld({ ...at, z: at.z + 16 }, { x: at.x + Math.cos(a) * 300, y: at.y + Math.sin(a) * 300, z: at.z + 16 });
      const v = free + 0.25 * Math.cos(a - home);
      if (v > score) { score = v; best = a; }
    }
    return best;
  }

  /** World position to CSS pixels; null when behind the camera. */
  project(x: number, y: number, z: number): { x: number; y: number } | null {
    const v = new THREE.Vector3(x, z, y).project(this.camera);
    if (v.z > 1) return null;
    return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight };
  }

  /** Desert behind the menu: beside it stands the chosen figure or leaps the worm; on narrow screens a slow flight. */
  idle(now: number, dt: number, cls: ClassId) {
    const wide = innerWidth >= 1100;
    this.zoom(wide ? 38 : 68);
    U.uSonar.value = 0; U.uTime.value = now;
    U.uWorm.value.z = 0;
    for (const m of U.uMarks.value) m.w = 0;
    this.storm.visible = false;
    this.tracers.count = this.shots.count = this.blips.count = 0;
    this.sun.intensity = DAY.sun; this.ambient.intensity = DAY.sky; this.scene.environmentIntensity = DAY.mirror;
    this.fog.color.setHex(AIR); this.fog.near = 700; this.fog.far = 3400;
    for (const v of U.uEmitters.value) v.z = 0;
    // While the menu is open there is time to finish the models of all classes, one after the other.
    const busy = work(Math.min(20, 6 + dt * 150));
    if (!busy && this.rehearsal.length) { const c = this.rehearsal.pop()!; rehearse(c, CLASSES[c].faction); }
    if (wide) this.pose(now, dt, cls);
    else this.fly(now);
    if (this.model && (!wide || cls === "worm")) { this.scene.remove(this.model.root); this.model.dispose(); this.model = null; }
    this.sky.position.copy(this.camera.position);
    this.sun.target.position.copy(this.look);
    this.sun.position.copy(this.look).addScaledVector(SUN, 700);
    this.particles.points.visible = true;
    this.particles.update(dt);
    this.warmup.step(!busy && !this.rehearsal.length, true);
    this.render();
  }

  private pose(now: number, dt: number, cls: ClassId) {
    const x = STAGE.x, y = STAGE.y, z = ground(x, y), cam = this.camera, sway = Math.sin(now * 0.16);
    const far = cls === "worm" ? 560 : 52;
    // The menu covers the left half, so the camera looks past the figure on that side.
    const aside = 0.46 * cam.aspect * Math.tan((cam.fov * Math.PI) / 360) * far;
    cam.position.set(x - far, z + (cls === "worm" ? 60 : 13 + sway * 0.6), y - far * 0.16 + sway * far * 0.05);
    cam.position.y = Math.max(cam.position.y, ground(cam.position.x, cam.position.z) + 7);
    cam.lookAt(x + aside * 0.16, z + (cls === "worm" ? 72 : 10), y - aside);
    cam.updateMatrixWorld();
    this.look.set(x, 0, y);
    if (cls === "worm") { this.show(now * 0.55, dt * 0.55, x, y); return; }
    this.worm.update(null, dt, now, false);
    if (!this.model || this.model.cls !== cls) {
      if (this.model) { this.scene.remove(this.model.root); this.model.dispose(); }
      this.model = new Soldier(cls, CLASSES[cls].faction);
      this.scene.add(this.model.root);
    }
    const stand: Partial<PlayerView> = { x, y, z, aim: Math.PI + 0.75 + Math.sin(now * 0.4) * 0.22, pitch: -0.12 + Math.sin(now * 0.55) * 0.05, air: false, ski: false, riding: false, camo: false, shield: false, over: false };
    this.model.update(stand as PlayerView, dt, now, 0, 0);
    if (Math.random() < dt * 5) this.particles.spray(x - 10, y - 30, z + 3, { n: 1, speed: 4, life: 2.5, size: 5, color: COLOR.sand, spread: 40, alpha: 0.3, grow: 5 }, { x: 12, y: 24, z: 2 });
  }

  /** The worm leaps across the picture again and again. */
  private show(now: number, dt: number, x: number, y: number) {
    const cycle = 3.3, t = now % cycle, head = y - 190 + t * 105, body: number[] = [];
    for (let i = 0; i < 40; i++) body.push(x + Math.sin((head - i * 10) * 0.012) * 30, head - i * 10);
    const state: WormView["state"] = t < 0.2 ? "under" : t < 0.7 ? "telegraph" : t < 1.8 ? "breach" : t < 2.8 ? "recover" : "under";
    const left = state === "telegraph" ? 0.7 - t : state === "breach" ? 1.8 - t : state === "recover" ? 2.8 - t : 0;
    const wx = x + Math.sin(head * 0.012) * 30;
    this.worm.update({ x: wx, y: head, angle: Math.PI / 2, state, stage: 3, t: left, momentum: 0.8, body, surging: false }, dt, now, false);
    if (state !== "under" && Math.random() < dt * 60) this.particles.spray(x, clamp(head, y - 70, y + 190), ground(x, y), { n: 5, speed: 55, up: 70, life: 1.8, size: 15, color: COLOR.sand, gravity: 45, grow: 14, spread: 40, alpha: 0.6 });
  }

  private fly(now: number) {
    this.worm.update(null, 0, now, false);
    const a = now * 0.02 + 2.2, x = 1350 + Math.cos(a) * 700, y = 900 + Math.sin(a) * 420;
    this.camera.position.set(x, 125, y);
    this.camera.lookAt(x - Math.sin(a) * 300, 78, y + Math.cos(a) * 300);
    this.look.set(x - Math.sin(a) * 200, 0, y + Math.cos(a) * 200);
  }
}

/** How hard the own weapon kicks the camera. */
const PUNCH: Partial<Record<ClassId, number>> = { trooper: 0.35, engineer: 1.7, recon: 1.9, commander: 0.3, incinerator: 0.08, sandrider: 1.6, sandwalker: 1, sayyadina: 0.05, fedaykin: 0 };
/** Where the menu figure stands: a crest with a wide view towards the Sietch. */
const STAGE = { x: 1660, y: 1100 };

/** Longest useful range of what the player holds; used to colour the crosshair. */
export const reachOf = (s: Snapshot) => (s.you.mount ? ORNI.gun.range : CLASSES[s.you.cls].primary.range);
