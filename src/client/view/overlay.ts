import { CLASSES } from "../../shared/config.ts";
import { FORTRESS, FREIGHTER, H, SIETCH, W, ground, type Vec3 } from "../../shared/map.ts";
import { unsteady } from "../../shared/move.ts";
import { CALLS, type CallKind, type Snapshot } from "../../shared/protocol.ts";
import { U, bakeMap } from "./terrain.ts";
import { reachOf, type Scene, type View } from "./scene.ts";

const TAU = Math.PI * 2;

/** A call from a team mate, shown until `until` (seconds). */
import { nameOf, t } from "../lang.ts";

export interface Call { kind: CallKind; x: number; y: number; id: number; name: string; until: number }
export const CALL_COLOR: Record<CallKind, string> = { look: "#ffffff", danger: "#ff5a3a", help: "#ffd23a", coming: "#8fe07a" };

interface Marker { x: number; y: number; z: number; label: string; color: string }

const HIT = { 1: { color: "#7cc7ff", size: 6, time: 0.22 }, 2: { color: "#ffffff", size: 7, time: 0.25 }, 3: { color: "#ff4a2a", size: 11, time: 0.6 } };

/** Everything flat that is drawn over the 3D picture: names, markers, ripples, crosshair, vignettes. */
export class Overlay {
  private ctx: CanvasRenderingContext2D;
  private chart: HTMLCanvasElement | null = null;

  calls: Call[] = [];

  constructor(private canvas: HTMLCanvasElement, private scene: Scene) {
    this.ctx = canvas.getContext("2d")!;
  }

  clear() {
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  draw(s: Snapshot, view: View, aim: Vec3, time: number) {
    const { canvas, ctx } = this, dpr = Math.min(2, devicePixelRatio || 1);
    const w = innerWidth, h = innerHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    }
    this.clear();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.vignettes(s, w, h);
    this.calls = this.calls.filter((c) => c.until > time);
    if (U.uSonar.value < 0.5) this.names(s);
    this.ripples(s, view, w, h, time);
    for (const m of markers(s)) this.marker(m, s, view, w, h);
    for (const c of this.calls) {
      if (c.id === s.you.id && c.kind !== "look" && c.kind !== "danger") continue;
      this.marker({ x: c.x, y: c.y, z: ground(c.x, c.y) + 26, label: `${c.name}: ${t(CALLS[c.kind].label)} ·`, color: CALL_COLOR[c.kind] }, s, view, w, h);
    }
    if (s.you.alive && s.you.faction !== "worm" && !s.you.riding) { this.crosshair(s, aim, w / 2, h / 2); this.hitMark(time, w / 2, h / 2); }
    if (s.you.riding) this.balance(s, w, h);
  }

  private names(s: Snapshot) {
    const { ctx } = this;
    ctx.textAlign = "center"; ctx.font = "600 12px system-ui, sans-serif"; ctx.lineWidth = 3; ctx.strokeStyle = "rgba(0,0,0,.6)";
    const bar = (x: number, y: number, len: number, v: number, color: string) => {
      ctx.fillStyle = "rgba(0,0,0,.55)"; ctx.fillRect(x - len / 2, y, len, 4);
      ctx.fillStyle = color; ctx.fillRect(x - len / 2, y, len * Math.max(0, v), 4);
    };
    for (const p of s.players) {
      if (p.id === s.you.id || p.mounted) continue;
      const ally = p.faction === s.you.faction, d = Math.hypot(p.x - s.you.x, p.y - s.you.y);
      const at = this.scene.project(p.x, p.y, p.z + 22);
      if (!at || d > (ally ? 900 : 420)) continue;
      ctx.fillStyle = ally ? "#fff4d8" : p.marked ? "#ff3b2a" : "#ffb49a";
      if (d < 260) { const name = nameOf(p); ctx.strokeText(name, at.x, at.y - 7); ctx.fillText(name, at.x, at.y - 7); }
      bar(at.x, at.y - 3, 34, p.hp / p.maxHp, ally ? "#a7e07a" : "#ff6a4a");
    }
    for (const u of s.units) {
      if (u.hp >= u.maxHp || u.id === s.you.mount) continue;
      const at = this.scene.project(u.x, u.y, u.z + (u.kind === "outpost" ? 82 : 46));
      if (at && Math.hypot(u.x - s.you.x, u.y - s.you.y) < 800) bar(at.x, at.y, 64, u.hp / u.maxHp, s.you.faction === "harkonnen" ? "#8fd0ff" : "#ff8560");
    }
  }

  /** Goal markers with distance; they stick to the screen edge while the goal is out of view. */
  private marker(m: Marker, s: Snapshot, view: View, w: number, h: number) {
    const { ctx } = this;
    const d = Math.hypot(m.x - s.you.x, m.y - s.you.y);
    if (d < 45) return;
    let at = this.scene.project(m.x, m.y, m.z);
    const inside = at && at.x > 40 && at.x < w - 40 && at.y > 90 && at.y < h - 130;
    if (!inside) {
      const rel = Math.atan2(m.y - s.you.y, m.x - s.you.x) - view.yaw;
      at = { x: w / 2 + Math.sin(rel) * (w / 2 - 46), y: h / 2 - Math.cos(rel) * (h / 2 - 120) };
    }
    ctx.globalAlpha = inside ? 1 : 0.8;
    ctx.fillStyle = m.color; ctx.strokeStyle = "rgba(20,10,4,.85)"; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.moveTo(at!.x, at!.y - 7); ctx.lineTo(at!.x + 6, at!.y); ctx.lineTo(at!.x, at!.y + 7); ctx.lineTo(at!.x - 6, at!.y); ctx.closePath();
    ctx.stroke(); ctx.fill();
    ctx.font = "600 12px system-ui, sans-serif"; ctx.textAlign = "center";
    const text = `${m.label} ${Math.round(d)} m`;
    ctx.strokeText(text, at!.x, at!.y + 21); ctx.fillText(text, at!.x, at!.y + 21);
    ctx.globalAlpha = 1;
  }

  /** Vibrations felt through the sand, as ripples at the edge of the view; up is straight ahead. */
  private ripples(s: Snapshot, view: View, w: number, h: number, time: number) {
    const { ctx } = this, worm = s.you.faction === "worm";
    const list = worm
      ? (s.emitters ?? []).filter((e) => {
        const at = this.scene.project(e.x, e.y, ground(e.x, e.y));
        return !at || at.x < 0 || at.x > w || at.y < 0 || at.y > h;
      }).map((e) => ({ a: Math.atan2(e.y - s.you.y, e.x - s.you.x), s: e.s }))
      : s.ripples ?? [];
    for (const r of list) {
      const rel = r.a - view.yaw, x = w / 2 + Math.sin(rel) * (w / 2 - 28), y = h / 2 - Math.cos(rel) * (h / 2 - 28);
      const inward = Math.atan2(h / 2 - y, w / 2 - x);
      for (let i = 0; i < 3; i++) {
        const phase = (time * 0.9 + i / 3) % 1;
        ctx.strokeStyle = `rgba(${worm ? "255,138,42" : "70,150,255"},${(1 - phase) * Math.min(1, 0.35 + r.s * 1.5)})`;
        ctx.lineWidth = 2 + r.s * 5;
        ctx.beginPath(); ctx.arc(x, y, 8 + phase * (24 + r.s * 80), inward - 1, inward + 1); ctx.stroke();
      }
    }
  }

  private struck = { what: 0 as Snapshot["you"]["hit"], at: -1 };
  /** The own shot has hit something. A kill stays on screen until its time is up. */
  hit(what: Snapshot["you"]["hit"], time: number) {
    if (this.struck.what === 3 && what < 3 && time - this.struck.at < HIT[3].time) return;
    this.struck = { what, at: time };
  }

  /** Four strokes around the crosshair: blue if a shield has stopped the shot, white for a wound, red and larger for a kill. */
  private hitMark(time: number, x: number, y: number) {
    const { ctx, struck } = this, age = time - struck.at;
    if (!struck.what || age > HIT[struck.what].time) return;
    const { color, size, time: long } = HIT[struck.what], from = 7 + 4 * (age / long);
    ctx.globalAlpha = 1 - (age / long) ** 2;
    for (const [c, width] of [["rgba(0,0,0,.6)", 4.5], [color, 2.2]] as const) {
      ctx.strokeStyle = c; ctx.lineWidth = width;
      ctx.beginPath();
      for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { ctx.moveTo(x + dx * from, y + dy * from); ctx.lineTo(x + dx * (from + size), y + dy * (from + size)); }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  private gap = 5;
  private crosshair(s: Snapshot, aim: Vec3, x: number, y: number) {
    const { ctx } = this;
    const d = Math.hypot(aim.x - s.you.x, aim.y - s.you.y);
    const foe = s.players.some((p) => p.faction !== s.you.faction && Math.hypot(p.x - aim.x, p.y - aim.y) < 12 && Math.abs(aim.z - p.z - 8) < 14);
    ctx.globalAlpha = d <= reachOf(s) + 10 ? 1 : 0.4;
    // The gap shows how far shots stray: wider in a run and in the air, narrow for those who stand still.
    const gun = CLASSES[s.you.cls].primary, stray = !s.you.mount && gun.kind === "hitscan" ? (gun.spread ?? 0) * unsteady(s.you) : 0;
    this.gap += (5 + Math.min(34, stray * y * 0.55) - this.gap) * 0.25;
    const g = this.gap;
    for (const [color, width] of [["rgba(0,0,0,.6)", 4], [foe ? "#ff5a3a" : "#fff6e0", 1.6]] as const) {
      ctx.strokeStyle = color; ctx.lineWidth = width;
      ctx.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(x + dx * g, y + dy * g); ctx.lineTo(x + dx * (g + 7), y + dy * (g + 7)); }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  private vignettes(s: Snapshot, w: number, h: number) {
    const { ctx } = this, { you } = s, person = you.faction !== "worm";
    const shade = (rgb: string, strength: number, inner: number) => {
      const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.5 * inner, w / 2, h / 2, Math.hypot(w, h) / 2);
      g.addColorStop(0, `rgba(${rgb},0)`); g.addColorStop(1, `rgba(${rgb},${strength})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    };
    if (!person) shade("0,0,0", 0.7 * U.uSonar.value, 0.8);
    if (you.faction === "fremen" && you.stealth && you.alive) shade("12,8,30", 0.45, 0.8);
    if (you.shieldOn) shade("70,150,220", 0.32, 0.75);
    if (you.storm && person) shade("150,96,48", 0.85, 0.2);
    if (you.alive && person && you.hp < you.maxHp * 0.35) shade("150,10,0", 0.5, 0.6);
    if (you.blind) { ctx.fillStyle = "rgba(245,222,180,.9)"; ctx.fillRect(0, 0, w, h); }
    if (!you.alive && person) { ctx.fillStyle = "rgba(30,12,4,.45)"; ctx.fillRect(0, 0, w, h); }
  }

  private balance(s: Snapshot, w: number, h: number) {
    const { ctx } = this, len = 260, y = h * 0.66;
    ctx.fillStyle = "rgba(20,13,8,.72)"; ctx.fillRect((w - len) / 2, y, len, 14);
    ctx.fillStyle = Math.abs(s.you.balance) > 0.6 ? "#ff5a36" : "#e9c46a";
    ctx.fillRect(w / 2 + (s.you.balance * len) / 2 - 4, y - 5, 8, 24);
  }

  /** Harkonnen battle map. */
  map(canvas: HTMLCanvasElement, s: Snapshot, yaw: number) {
    this.chart ??= bakeMap(canvas.width, canvas.height);
    const c = canvas.getContext("2d")!, k = canvas.width / W;
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.globalAlpha = 0.88; c.drawImage(this.chart, 0, 0); c.globalAlpha = 1;
    const dot = (x: number, y: number, r: number, color: string) => { c.fillStyle = color; c.beginPath(); c.arc(x * k, y * k, r, 0, TAU); c.fill(); };
    for (const f of s.fields) dot(f.x, f.y, 6, "#c44812a0");
    dot(SIETCH.x, SIETCH.y, 5, "#3d6ea5");
    for (const u of s.units) {
      if (u.alarm && u.kind === "outpost") dot(u.x, u.y, 9, "#ff3b2a90");
      dot(u.x, u.y, u.kind === "outpost" ? 5 : 4, u.kind === "harvester" ? "#ff7a2a" : u.kind === "ornithopter" ? "#cfe0ee" : "#16181a");
    }
    for (const p of s.players) if (p.id !== s.you.id) dot(p.x, p.y, 3, p.faction === "harkonnen" ? "#7cc7ff" : "#ff3b2a");
    if (s.worm) dot(s.worm.x, s.worm.y, 7, "#8d1c0a");
    if (s.storm) { c.fillStyle = "rgba(120,70,30,.5)"; c.beginPath(); c.arc(s.storm.x * k, s.storm.y * k, s.storm.r * k, 0, TAU); c.fill(); }
    for (const q of this.calls) {
      c.strokeStyle = CALL_COLOR[q.kind]; c.lineWidth = 3;
      c.beginPath(); c.arc(q.x * k, q.y * k, 9, 0, TAU); c.stroke();
    }
    c.save(); c.translate(s.you.x * k, s.you.y * k); c.rotate(yaw);
    c.fillStyle = "#fff"; c.strokeStyle = "#000"; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(8, 0); c.lineTo(-5, -5); c.lineTo(-5, 5); c.closePath(); c.stroke(); c.fill(); c.restore();
  }
}

function markers(s: Snapshot): Marker[] {
  const { you } = s;
  const at = (p: { x: number; y: number }, up: number, label: string, color: string): Marker => ({ x: p.x, y: p.y, z: ground(Math.min(W, Math.max(0, p.x)), Math.min(H, Math.max(0, p.y))) + up, label, color });
  if (!you.alive) return [];
  if (you.faction === "worm") return [];
  const outposts = s.units.filter((u) => u.kind === "outpost");
  if (you.faction === "harkonnen") {
    return [
      ...s.units.filter((u) => u.kind === "harvester").map((u) => at(u, 62, u.state === "evac" ? `${t("Carryall in {0} s", Math.ceil(u.timer))} ·` : t("Harvester"), "#ff9a4a")),
      ...outposts.filter((u) => u.alarm).map((u) => at(u, 84, t("Under attack!"), "#ff4a3a")),
      ...(s.score.fuse > 0 ? [at(SIETCH, 40, t("Guard the charge"), "#ff4a3a")] : []),
    ];
  }
  if (s.score.fuse > 0) return [at(SIETCH, 40, t("Defuse the charge"), "#ff4a3a")];
  if (you.riding) return [at(FORTRESS, 90, t("Fortress"), "#ffe9a8")];
  return [
    ...outposts.map((u) => at(u, 84, t(u.state === "moving" ? "Crawling outpost" : "Outpost"), "#ffe9a8")),
    ...(s.salvage && you.satchels === 0 ? [at(FREIGHTER, 34, t("Freighter salvage"), "#9fe0ff")] : []),
  ];
}
