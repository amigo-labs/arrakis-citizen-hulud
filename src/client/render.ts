import type { Faction } from "../shared/config.ts";
import { COLS, FORTRESS, FREIGHTER, H, ROWS, SIETCH, W, clamp, height, isRock, nearest } from "../shared/map.ts";
import type { Fx, PlayerView, Snapshot, UnitView, WormView } from "../shared/protocol.ts";

const TAU = Math.PI * 2;
const SCALE = 2;

function bake(paint: (x: number, y: number, rock: boolean, out: Uint8ClampedArray, i: number) => void) {
  const c = document.createElement("canvas");
  c.width = W / SCALE; c.height = H / SCALE;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(c.width, c.height);
  for (let j = 0, i = 0; j < c.height; j++) {
    for (let k = 0; k < c.width; k++, i += 4) {
      const x = k * SCALE, y = j * SCALE;
      paint(x, y, isRock(x, y), img.data, i);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

const noise = (x: number, y: number) => {
  const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

/** Sunlit surface: light from the north-west, rock with a cliff edge and a shadow on the sand. */
const bakeSurface = () => bake((x, y, rock, out, i) => {
  const light = (height(x + 3, y + 3) - height(x - 3, y - 3)) * 5;
  const grain = noise(x, y) * 9;
  if (rock) {
    const rim = !isRock(x - 9, y - 9) ? 40 : !isRock(x + 9, y + 9) ? -38 : 0;
    const strata = Math.sin(height(x * 1.7, y * 1.7) * 1.1) * 9;
    out[i] = 116 + rim + strata + grain; out[i + 1] = 74 + rim * 0.8 + strata + grain; out[i + 2] = 52 + rim * 0.6 + strata + grain;
  } else {
    const shade = isRock(x - 14, y - 14) ? 0.68 : 1;
    out[i] = (222 + light + grain) * shade; out[i + 1] = (162 + light * 0.9 + grain) * shade; out[i + 2] = (92 + light * 0.7 + grain) * shade;
  }
});

/** Subterranean X-ray: near-black sand, hatched red rock the worm cannot enter. */
const bakeSonar = () => bake((x, y, rock, out, i) => {
  const g = noise(x, y) * 10;
  if (rock) {
    const edge = [[8, 0], [-8, 0], [0, 8], [0, -8]].some(([a, b]) => !isRock(x + a, y + b));
    const hatch = (x + y) % 26 < 6;
    out[i] = edge ? 190 : hatch ? 104 : 40; out[i + 1] = edge ? 42 : 12; out[i + 2] = edge ? 30 : 10;
  } else {
    const h = Math.max(0, height(x, y)) * 0.8;
    out[i] = 22 + g + h; out[i + 1] = 15 + g * 0.7 + h * 0.7; out[i + 2] = 5;
  }
});

interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: string }
interface Mark { fx: Fx; born: number; life: number }

const FX_LIFE: Partial<Record<Fx["k"], number>> = {
  shot: 0.08, melee: 0.18, flame: 0.14, acid: 0.14, boom: 0.4, flash: 0.35, breach: 1.1, telegraph: 0.5,
  emp: 0.5, thump: 0.8, eat: 0.5, heal: 0.5, scan: 0.8, shield: 0.2, surge: 1.2, blow: 2,
};

const COLORS: Record<Faction, string> = { harkonnen: "#23303b", fremen: "#8a5a2b", worm: "#b98a55" };

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private surface = bakeSurface();
  private sonar = bakeSonar();
  private heat = document.createElement("canvas");
  private particles: Particle[] = [];
  private marks: Mark[] = [];
  private shake = 0;
  /** 1 = underground sonar, 0 = daylight. Blends over 0.25 s when the worm breaks the surface. */
  private blend = 0;
  cam = { x: W / 2, y: H / 2, zoom: 1 };

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext("2d")!;
    this.heat.width = COLS; this.heat.height = ROWS;
  }

  addFx(list: Fx[], now: number, me: { x: number; y: number }) {
    for (const fx of list) {
      this.marks.push({ fx, born: now, life: FX_LIFE[fx.k] ?? 0.4 });
      const d = Math.hypot(fx.x - me.x, fx.y - me.y);
      if (fx.k === "breach") {
        this.shake = Math.max(this.shake, 22 * Math.max(0, 1 - d / 700));
        this.burst(fx.x, fx.y, 110, 230, "#e8b56b", 1.3);
      }
      if (fx.k === "boom") { this.shake = Math.max(this.shake, 9 * Math.max(0, 1 - d / 400)); this.burst(fx.x, fx.y, 18, 130, "#5b4030", 0.6); }
      if (fx.k === "surge") this.burst(fx.x, fx.y, 60, 170, "#e8b56b", 1);
      if (fx.k === "blow") this.burst(fx.x, fx.y, 130, 210, "#d2581e", 1.8);
      if (fx.k === "eat") this.burst(fx.x, fx.y, 14, 80, "#7d2a1a", 0.6);
    }
  }

  private burst(x: number, y: number, n: number, speed: number, color: string, life: number) {
    for (let i = 0; i < n && this.particles.length < 900; i++) {
      const a = Math.random() * TAU, v = speed * (0.25 + Math.random() * 0.75);
      const l = life * (0.5 + Math.random() * 0.5);
      this.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: l, max: l, size: 2 + Math.random() * 5, color });
    }
  }

  private dust(x: number, y: number, spread: number) {
    if (this.particles.length > 700) return;
    this.particles.push({
      x: x + (Math.random() - 0.5) * spread, y: y + (Math.random() - 0.5) * spread,
      vx: (Math.random() - 0.5) * 18, vy: (Math.random() - 0.5) * 18, life: 0.7, max: 0.7, size: 2 + Math.random() * 4, color: "#efc585",
    });
  }

  draw(s: Snapshot, now: number, dt: number, time: number) {
    const { ctx, canvas, cam } = this;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = Math.round(innerWidth * dpr), ch = Math.round(innerHeight * dpr);
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }

    const isWorm = s.you.faction === "worm";
    cam.zoom = Math.max(cw / (isWorm ? 1250 : s.you.riding ? 1150 : 880), ch / (isWorm ? 800 : s.you.riding ? 740 : 580));
    // Stop at the map edge instead of showing the void.
    const hw = cw / 2 / cam.zoom, hh = ch / 2 / cam.zoom;
    cam.x = clamp(s.you.x, Math.min(hw, W / 2), Math.max(W - hw, W / 2));
    cam.y = clamp(s.you.y, Math.min(hh, H / 2), Math.max(H - hh, H / 2));
    this.shake *= Math.exp(-5 * dt);
    const under = isWorm && s.worm && !["breach", "recover", "ridden"].includes(s.worm.state) ? 1 : 0;
    this.blend += Math.sign(under - this.blend) * Math.min(Math.abs(under - this.blend), dt / 0.25);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this.blend > 0.5 ? "#050302" : "#6b4524";
    ctx.fillRect(0, 0, cw, ch);
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : this.shake;
    ctx.setTransform(
      cam.zoom, 0, 0, cam.zoom,
      cw / 2 - (cam.x + (Math.random() - 0.5) * calm) * cam.zoom,
      ch / 2 - (cam.y + (Math.random() - 0.5) * calm) * cam.zoom,
    );

    if (this.blend < 1) this.drawSurface(s, time, dt);
    if (this.blend > 0) {
      ctx.globalAlpha = this.blend;
      this.drawSonar(s, time);
      ctx.globalAlpha = 1;
    }
    this.drawMarks(now, this.blend > 0.5);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.drawOverlay(s, cw, ch, dpr, time);
  }

  private drawSurface(s: Snapshot, time: number, dt: number) {
    const { ctx } = this;
    ctx.drawImage(this.surface, 0, 0, W, H);

    for (const f of s.fields) {
      const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r);
      const a = 0.25 + 0.5 * Math.min(1, f.amount / 1500);
      g.addColorStop(0, `rgba(196,72,18,${a})`); g.addColorStop(1, "rgba(196,72,18,0)");
      ctx.fillStyle = g;
      this.disc(f.x, f.y, f.r);
    }
    this.landmarks(s);
    for (const d of s.devices) {
      if (d.kind === "quicksand" || d.kind === "vortex") {
        ctx.strokeStyle = "rgba(90,50,20,.55)"; ctx.lineWidth = 3;
        for (let i = 0; i < 4; i++) {
          const r = d.r * (1 - ((time * 0.5 + i / 4) % 1));
          ctx.beginPath(); ctx.arc(d.x, d.y, r, 0, TAU); ctx.stroke();
        }
      } else if (d.kind === "thumper") {
        ctx.fillStyle = "#2a1a10"; ctx.fillRect(d.x - 3, d.y - 12, 6, 14 + Math.sin(time * 7) * 3);
        this.disc(d.x, d.y + 3, 6);
      } else if (d.kind === "tripwire" || d.kind === "charge" || d.kind === "satchel") {
        ctx.fillStyle = d.kind !== "tripwire" ? "#c62f1d" : "#46331f"; this.disc(d.x, d.y, 4);
      }
    }
    const w = s.worm;
    if (w && !w.body.length || w?.state === "telegraph") this.wormsign(w!, dt);
    if (w?.surging) for (let i = 0; i < 5; i++) this.dust(w.x, w.y, 200);

    for (const u of s.units) if (u.kind !== "ornithopter") this.unit(u, s.you.faction, time);
    if (w && w.body.length && ["breach", "recover", "ridden"].includes(w.state)) this.worm(w, time);
    for (const p of s.players) this.soldier(p, s, time);
    for (const u of s.units) if (u.kind === "ornithopter") this.unit(u, s.you.faction, time);

    ctx.fillStyle = "#1d1410";
    for (const b of s.shots) {
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(Math.atan2(b.vy, b.vx));
      ctx.fillRect(-6, -1.5, b.k ? 9 : 12, b.k ? 4 : 2); ctx.restore();
    }
    this.particles = this.particles.filter((p) => (p.life -= dt) > 0);
    for (const p of this.particles) {
      p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.96; p.vy *= 0.96;
      ctx.globalAlpha = (p.life / p.max) * 0.75; ctx.fillStyle = p.color;
      this.disc(p.x, p.y, p.size);
    }
    ctx.globalAlpha = 1;
    for (const d of s.devices) if (d.kind === "veil" || d.kind === "smoke") { ctx.fillStyle = d.kind === "veil" ? "rgba(226,178,110,.5)" : "rgba(120,112,104,.62)"; this.disc(d.x, d.y, d.r); }
    if (s.storm) {
      const g = ctx.createRadialGradient(s.storm.x, s.storm.y, s.storm.r * 0.5, s.storm.x, s.storm.y, s.storm.r);
      g.addColorStop(0, "rgba(190,130,70,.72)"); g.addColorStop(1, "rgba(190,130,70,0)");
      ctx.fillStyle = g; this.disc(s.storm.x, s.storm.y, s.storm.r);
    }
  }

  private landmarks(s: Snapshot) {
    const { ctx } = this;
    ctx.fillStyle = "#1c1b1d"; ctx.strokeStyle = "#4b4a4e"; ctx.lineWidth = 5;
    ctx.fillRect(FORTRESS.x - 95, FORTRESS.y - 65, 190, 130); ctx.strokeRect(FORTRESS.x - 95, FORTRESS.y - 65, 190, 130);
    ctx.fillStyle = "#333136"; ctx.fillRect(FORTRESS.x - 30, FORTRESS.y - 30, 60, 60);
    ctx.fillStyle = "#26180f"; this.disc(SIETCH.x, SIETCH.y, 46);
    ctx.fillStyle = s.score.fuse > 0 ? "#ff4a2a" : "#3d6ea5"; this.disc(SIETCH.x, SIETCH.y, 9);
    ctx.save(); ctx.translate(FREIGHTER.x, FREIGHTER.y); ctx.rotate(0.12);
    ctx.fillStyle = "#4a4d50"; ctx.fillRect(-52, -12, 104, 24);
    ctx.fillStyle = s.salvage ? "#9fe0ff" : "#2e3032"; ctx.fillRect(-10, -6, 20, 12);
    ctx.restore();
  }

  private wormsign(w: WormView, dt: number) {
    for (let t = 0; t < dt * 90; t++) this.dust(w.x, w.y, 34);
    const { ctx } = this;
    ctx.strokeStyle = "rgba(120,70,30,.45)"; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(w.x, w.y, 24, w.angle - 1.1, w.angle + 1.1); ctx.stroke();
  }

  private worm(w: WormView, time: number) {
    const { ctx } = this;
    const base = 20 + w.stage * 3;
    const n = w.body.length / 2;
    for (let i = n - 1; i >= 0; i--) {
      const r = base * (1 - (i / n) * 0.55);
      ctx.fillStyle = "#6e4526"; this.disc(w.body[i * 2] + 3, w.body[i * 2 + 1] + 4, r);
      ctx.fillStyle = i % 2 ? "#b58552" : "#a67545"; this.disc(w.body[i * 2], w.body[i * 2 + 1], r);
    }
    const open = w.state === "breach" ? 1.35 : 1;
    ctx.fillStyle = "#c2935c"; this.disc(w.x, w.y, base * 1.12 * open);
    ctx.fillStyle = "#2b0f08"; this.disc(w.x, w.y, base * 0.85 * open);
    ctx.fillStyle = "#f0dfb8";
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * TAU + time * 0.3, r = base * 0.85 * open;
      ctx.beginPath();
      ctx.moveTo(w.x + Math.cos(a - 0.09) * r, w.y + Math.sin(a - 0.09) * r);
      ctx.lineTo(w.x + Math.cos(a + 0.09) * r, w.y + Math.sin(a + 0.09) * r);
      ctx.lineTo(w.x + Math.cos(a) * r * 0.62, w.y + Math.sin(a) * r * 0.62);
      ctx.fill();
    }
  }

  private unit(u: UnitView, faction: Faction, time: number) {
    const { ctx } = this;
    ctx.save(); ctx.translate(u.x, u.y);
    if (u.kind === "harvester") {
      if (u.state === "drop") { ctx.globalAlpha = Math.max(0.2, 1 - u.timer / 6); ctx.scale(1 + u.timer * 0.12, 1 + u.timer * 0.12); }
      ctx.fillStyle = "#2b2826"; ctx.fillRect(-32, -20, 64, 40);
      ctx.fillStyle = "#4d4641"; ctx.fillRect(-24, -13, 40, 26);
      ctx.fillStyle = "#c8551c"; ctx.fillRect(-22, -11, 36 * Math.min(1, u.load / 1250), 22);
      ctx.fillStyle = "#171514"; ctx.fillRect(26, -23, 8, 46);
      if (u.state === "evac") {
        ctx.strokeStyle = "#ffe2a8"; ctx.lineWidth = 3; ctx.beginPath();
        ctx.arc(0, 0, 44, -Math.PI / 2, -Math.PI / 2 + TAU * (1 - u.timer / 60)); ctx.stroke();
      }
    } else if (u.kind === "outpost") {
      ctx.fillStyle = "#1f1e20"; ctx.beginPath();
      for (let i = 0; i < 6; i++) ctx.lineTo(Math.cos((i / 6) * TAU) * 36, Math.sin((i / 6) * TAU) * 36);
      ctx.fill(); ctx.strokeStyle = "#8d2f22"; ctx.lineWidth = 4; ctx.closePath(); ctx.stroke();
      this.barrel(u.angle, 30);
    } else if (u.kind === "generator") {
      ctx.fillStyle = "#17191c"; this.disc(0, 0, 25);
      ctx.strokeStyle = "#7cc7ff"; ctx.lineWidth = 3; ctx.globalAlpha = 0.6 + 0.4 * Math.sin(time * 3);
      ctx.beginPath(); ctx.arc(0, 0, 17, 0, TAU); ctx.stroke(); ctx.fillStyle = "#cfeaff"; this.disc(0, 0, 7);
      ctx.globalAlpha = 1;
    } else if (u.kind === "turret") {
      ctx.fillStyle = "#26292c"; this.disc(0, 0, 11); this.barrel(u.angle, 19);
    } else {
      ctx.rotate(u.angle);
      ctx.fillStyle = "rgba(30,25,20,.35)"; const f = Math.sin(time * 40) * 6;
      ctx.fillRect(-4, -34 - f, 8, 68 + 2 * f);
      ctx.fillStyle = "#20262b"; ctx.beginPath(); ctx.ellipse(0, 0, 20, 7, 0, 0, TAU); ctx.fill();
    }
    ctx.restore();
    if (u.hp < u.maxHp) this.hpBar(u.x, u.y - 44, 50, u.hp / u.maxHp, faction === "harkonnen" ? "#8fd0ff" : "#ff8560");
  }

  private barrel(angle: number, len: number) {
    const { ctx } = this;
    ctx.save(); ctx.rotate(angle); ctx.fillStyle = "#57606a"; ctx.fillRect(4, -2.5, len, 5); ctx.restore();
  }

  private hpBar(x: number, y: number, w: number, v: number, color: string) {
    const { ctx } = this;
    ctx.fillStyle = "rgba(0,0,0,.55)"; ctx.fillRect(x - w / 2, y, w, 4);
    ctx.fillStyle = color; ctx.fillRect(x - w / 2, y, w * Math.max(0, v), 4);
  }

  private soldier(p: PlayerView, s: Snapshot, time: number) {
    const { ctx } = this;
    const me = p.id === s.you.id, ally = p.faction === s.you.faction;
    const lift = p.air ? 12 : 0;
    ctx.fillStyle = "rgba(50,25,10,.35)";
    ctx.beginPath(); ctx.ellipse(p.x + 5 + lift, p.y + 6 + lift, 10, 7, 0, 0, TAU); ctx.fill();
    if (p.ski && Math.random() < 0.4) this.dust(p.x, p.y, 8);
    ctx.save(); ctx.translate(p.x, p.y);
    if (p.camo) ctx.globalAlpha = 0.4;
    ctx.save(); ctx.rotate(p.aim);
    ctx.fillStyle = "#17110d"; ctx.fillRect(5, 1, p.cls === "recon" || p.cls === "sandwalker" ? 17 : 11, 3);
    if (p.air) { ctx.fillStyle = "#9fdcff"; ctx.fillRect(-15, -5, 6, 3); ctx.fillRect(-15, 2, 6, 3); }
    ctx.fillStyle = COLORS[p.faction];
    // Distinct silhouettes: broad armour against a slim, hooded cloak.
    if (p.faction === "harkonnen") ctx.fillRect(-7, -9, 14, 18);
    else { ctx.beginPath(); ctx.moveTo(9, 0); ctx.lineTo(-9, -8); ctx.lineTo(-6, 0); ctx.lineTo(-9, 8); ctx.fill(); }
    ctx.fillStyle = p.faction === "harkonnen" ? "#c9d3da" : "#2f7fd0"; this.disc(1, 0, 3.2);
    ctx.restore();
    if (p.shield) {
      ctx.strokeStyle = p.over ? "#ffd27a" : "#7cc7ff"; ctx.lineWidth = p.over ? 3 : 1.8;
      ctx.globalAlpha = 0.65 + 0.3 * Math.sin(time * 12); ctx.beginPath(); ctx.arc(0, 0, 15, 0, TAU); ctx.stroke(); ctx.globalAlpha = 1;
    }
    if (p.marked && !me) { ctx.strokeStyle = "#ff3b2a"; ctx.lineWidth = 2; ctx.strokeRect(-15, -15, 30, 30); }
    ctx.restore();
    if (!me) {
      ctx.font = "600 9px system-ui"; ctx.textAlign = "center";
      ctx.fillStyle = ally ? "#fff4d8" : "#7a1408"; ctx.fillText(p.name, p.x, p.y - 23);
      this.hpBar(p.x, p.y - 20, 24, p.hp / p.maxHp, ally ? "#a7e07a" : "#ff6a4a");
    }
  }

  private drawSonar(s: Snapshot, time: number) {
    const { ctx } = this;
    const alpha = this.blend;
    ctx.drawImage(this.sonar, 0, 0, W, H);
    ctx.globalCompositeOperation = "lighter";
    if (s.vib) {
      const hctx = this.heat.getContext("2d")!;
      const img = hctx.createImageData(COLS, ROWS);
      const raw = atob(s.vib);
      for (let i = 0; i < raw.length; i++) {
        const v = Math.sqrt(raw.charCodeAt(i) / 255);
        img.data[i * 4] = 255; img.data[i * 4 + 1] = 110 + v * 90; img.data[i * 4 + 2] = 30;
        img.data[i * 4 + 3] = v * 190;
      }
      hctx.putImageData(img, 0, 0);
      ctx.drawImage(this.heat, 0, 0, W, H);
    }
    // Same ring maths as the PP_SandwormSonar shader in the spec.
    (s.emitters ?? []).forEach((e, i) => {
      const max = 60 + e.s * 400;
      for (let k = 0; k < 3; k++) {
        const phase = (((time * 0.8 - i * 0.13 + k / 3) % 1) + 1) % 1;
        const loud = Math.min(1, e.s * 2.2);
        ctx.strokeStyle = loud > 0.5 ? "#ff8a2a" : loud > 0.2 ? "#ffb35a" : "#5fa8ff";
        ctx.globalAlpha = alpha * (1 - phase) * (0.25 + loud * 0.6);
        ctx.lineWidth = 2 + loud * 5;
        ctx.beginPath(); ctx.arc(e.x, e.y, phase * max, 0, TAU); ctx.stroke();
      }
    });
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = alpha;
    for (const u of s.units) {
      if (u.kind === "outpost" || u.kind === "generator") continue;
      ctx.fillStyle = "#ff7a2a"; ctx.fillRect(u.x - 26, u.y - 16, 52, 32);
    }
    for (const p of s.players) {
      ctx.fillStyle = p.shield ? "#ff7a2a" : p.faction === "fremen" ? "#5fa8ff" : "#ffc27a";
      this.disc(p.x, p.y, p.shield ? 10 : 7);
    }
    const w = s.worm;
    if (w) {
      ctx.strokeStyle = "#d9a441"; ctx.lineCap = "round"; ctx.lineJoin = "round";
      ctx.lineWidth = 16 + w.stage * 5; ctx.globalAlpha = alpha * 0.8;
      ctx.beginPath(); ctx.moveTo(w.x, w.y);
      for (let i = 0; i < w.body.length; i += 2) ctx.lineTo(w.body[i], w.body[i + 1]);
      ctx.stroke();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = "#ffe0a0"; this.disc(w.x, w.y, 12);
      ctx.strokeStyle = "#ffe0a0"; ctx.lineWidth = 1.5; ctx.setLineDash([6, 7]);
      ctx.beginPath(); ctx.arc(w.x, w.y, 40 + (s.wormSelf?.momentum ?? 0) * 15, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    }
  }

  private drawMarks(now: number, sonar: boolean) {
    const { ctx } = this;
    this.marks = this.marks.filter((m) => now - m.born < m.life);
    for (const { fx, born, life } of this.marks) {
      const t = Math.max(0, (now - born) / life), r = fx.r ?? 30;
      ctx.globalAlpha = 1 - t;
      const ring = (radius: number, color: string, width: number) => {
        ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath(); ctx.arc(fx.x, fx.y, radius, 0, TAU); ctx.stroke();
      };
      switch (fx.k) {
        case "shot":
          ctx.strokeStyle = "#fff3c4"; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(fx.x, fx.y); ctx.lineTo(fx.x2!, fx.y2!); ctx.stroke(); break;
        case "flame": case "acid":
          ctx.fillStyle = fx.k === "flame" ? "#ff7a1f" : "#a9c94a";
          for (let i = 1; i <= 6; i++) this.disc(fx.x + ((fx.x2! - fx.x) * i) / 6, fx.y + ((fx.y2! - fx.y) * i) / 6 + (Math.random() - 0.5) * i * 7, 3 + i * 2.6);
          break;
        case "boom": ctx.fillStyle = "#ffb04a"; this.disc(fx.x, fx.y, r * Math.sqrt(t)); break;
        case "flash": ctx.fillStyle = "#fffbe8"; this.disc(fx.x, fx.y, r); break;
        case "telegraph": ring(r * (1.3 - t * 0.3), sonar ? "#ffe0a0" : "#5a2610", 5); break;
        case "breach": ring(r + t * 90, sonar ? "#ffcf80" : "#fff0cc", 8 * (1 - t)); break;
        case "emp": ring(r * t, "#a8e4ff", 6); break;
        case "scan": ring(r * t, "#8fd0ff", 3); break;
        case "thump": ring(10 + t * 110, sonar ? "#ff9a3a" : "#7a4a22", 3); break;
        case "heal": ring(8 + t * 14, "#a7e07a", 3); break;
        case "melee": ring(6 + t * 12, "#f4fbff", 3); break;
        case "shield": ring(15 + t * 6, "#bfe6ff", 3); break;
      }
    }
    ctx.globalAlpha = 1;
  }

  /** Screen-space effects: Fremen sand ripples, stealth and storm vignettes, flash blindness, ride balance. */
  private drawOverlay(s: Snapshot, cw: number, ch: number, dpr: number, time: number) {
    const { ctx } = this;
    const cx = cw / 2, cy = ch / 2;
    const edge = (a: number, inset: number) => {
      const c = Math.cos(a), q = Math.sin(a);
      const k = Math.min((cx - inset * dpr) / Math.abs(c || 1e-6), (cy - inset * dpr) / Math.abs(q || 1e-6));
      return { x: cx + c * k, y: cy + q * k };
    };
    const offscreen = (p: { x: number; y: number }) =>
      Math.abs(p.x - this.cam.x) * this.cam.zoom > cx || Math.abs(p.y - this.cam.y) * this.cam.zoom > cy;
    const bearing = (p: { x: number; y: number }) => Math.atan2(p.y - this.cam.y, p.x - this.cam.x);

    const underground = s.you.faction === "worm";
    const ripples = underground
      ? (s.emitters ?? []).filter(offscreen).map((e) => ({ a: bearing(e), s: e.s }))
      : s.ripples ?? [];
    for (const r of ripples) {
      const at = edge(r.a, 34);
      for (let i = 0; i < 3; i++) {
        const phase = (time * 0.9 + i / 3) % 1;
        ctx.strokeStyle = `rgba(${underground ? "255,138,42" : "40,120,215"},${(1 - phase) * Math.min(1, 0.35 + r.s * 1.5)})`;
        ctx.lineWidth = (2 + r.s * 5) * dpr;
        ctx.beginPath(); ctx.arc(at.x, at.y, (8 + phase * (20 + r.s * 70)) * dpr, r.a + Math.PI - 1, r.a + Math.PI + 1); ctx.stroke();
      }
    }
    if (s.you.faction === "fremen") {
      // Sand-gold pointers to the current goals; everything else has to be sensed.
      const goals = s.you.riding ? [FORTRESS] : s.score.fuse > 0 ? [SIETCH] : s.units.filter((u) => u.kind === "outpost");
      for (const g of goals.filter(offscreen)) {
        const a = bearing(g), at = edge(a, 20);
        ctx.save(); ctx.translate(at.x, at.y); ctx.rotate(a); ctx.scale(dpr, dpr);
        ctx.fillStyle = "#fff0b8"; ctx.strokeStyle = "#5a3410"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(-7, -9); ctx.lineTo(-7, 9); ctx.closePath(); ctx.stroke(); ctx.fill();
        ctx.restore();
      }
    }
    const vignette = (rgb: string, strength: number, inner: number) => {
      const g = ctx.createRadialGradient(cx, cy, Math.min(cx, cy) * inner, cx, cy, Math.hypot(cx, cy));
      g.addColorStop(0, `rgba(${rgb},0)`); g.addColorStop(1, `rgba(${rgb},${strength})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, cw, ch);
    };
    if (s.you.faction === "worm") vignette("0,0,0", 0.75 * this.blend, 0.7);
    if (s.you.faction === "fremen" && s.you.stealth && s.you.alive) vignette("12,8,30", 0.5, 0.75);
    if (s.you.shieldOn) vignette("70,150,220", 0.35, 0.7);
    if (s.you.storm && s.you.faction !== "worm") vignette("176,118,62", 0.97, 0.05);
    if (s.you.alive && s.you.faction !== "worm" && s.you.hp < s.you.maxHp * 0.35) vignette("150,10,0", 0.5, 0.6);
    if (s.you.blind) { ctx.fillStyle = "rgba(245,222,180,.88)"; ctx.fillRect(0, 0, cw, ch); }
    if (s.you.riding) {
      const w = 260 * dpr, y = ch * 0.68;
      ctx.fillStyle = "rgba(20,13,8,.72)"; ctx.fillRect(cx - w / 2, y, w, 14 * dpr);
      ctx.fillStyle = Math.abs(s.you.balance) > 0.6 ? "#ff5a36" : "#e9c46a";
      ctx.fillRect(cx + (s.you.balance * w) / 2 - 4 * dpr, y - 5 * dpr, 8 * dpr, 24 * dpr);
    }
  }

  private disc(x: number, y: number, r: number) {
    this.ctx.beginPath(); this.ctx.arc(x, y, Math.max(0, r), 0, TAU); this.ctx.fill();
  }

  drawMap(canvas: HTMLCanvasElement, s: Snapshot) {
    const c = canvas.getContext("2d")!;
    const k = canvas.width / W;
    c.globalAlpha = 0.85; c.drawImage(this.surface, 0, 0, canvas.width, canvas.height); c.globalAlpha = 1;
    const dot = (x: number, y: number, r: number, color: string) => { c.fillStyle = color; c.beginPath(); c.arc(x * k, y * k, r, 0, TAU); c.fill(); };
    for (const f of s.fields) dot(f.x, f.y, 4, "#c4481288");
    for (const u of s.units) dot(u.x, u.y, u.kind === "outpost" ? 4 : 3, u.kind === "harvester" ? "#ff7a2a" : "#16181a");
    for (const p of s.players) dot(p.x, p.y, 2.2, p.id === s.you.id ? "#fff" : p.faction === "harkonnen" ? "#7cc7ff" : "#ff3b2a");
    if (s.worm) dot(s.worm.x, s.worm.y, 5, "#8d1c0a");
    if (s.storm) { c.fillStyle = "rgba(120,70,30,.5)"; c.beginPath(); c.arc(s.storm.x * k, s.storm.y * k, s.storm.r * k, 0, TAU); c.fill(); }
  }
}

/** Metres to the nearest rock, for the "reach solid ground" hint. */
export function rockDistance(x: number, y: number): number {
  const r = nearest("rock", x, y, 400);
  return r ? Math.hypot(r.x - x, r.y - y) : Infinity;
}
