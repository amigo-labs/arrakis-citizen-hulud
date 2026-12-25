import * as THREE from "three";
import { DISPLAY, uPost } from "./post.ts";

const MAX = 5000;

export interface Spray {
  n: number; speed: number; up?: number; life: number; size: number; color: number;
  gravity?: number; grow?: number; alpha?: number; spread?: number;
  /** 0 covers what lies behind like dust, 1 adds light like fire. */
  glow?: number;
}

/** One draw call for all dust, smoke, fire and spice. */
export class Particles {
  readonly points: THREE.Points;
  private pos = new Float32Array(MAX * 3);
  private vel = new Float32Array(MAX * 3);
  private col = new Float32Array(MAX * 4);
  /** Random shape and glow per particle. */
  private kind = new Float32Array(MAX * 2);
  private size = new Float32Array(MAX);
  private life = new Float32Array(MAX);
  private span = new Float32Array(MAX);
  private grow = new Float32Array(MAX);
  private fall = new Float32Array(MAX);
  private alpha = new Float32Array(MAX);
  private next = 0;
  private tint = new THREE.Color();
  scale = 1;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("tint", new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("size", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("kind", new THREE.BufferAttribute(this.kind, 2).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uPost, uScale: { value: 600 } },
      vertexShader: `
        attribute vec4 tint; attribute float size; attribute vec2 kind; uniform float uScale; varying vec4 vTint; varying vec3 vKind;
        void main() {
          vTint = tint; vKind = vec3(kind, size);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          // Drawn a little nearer than it is, so puffs do not end in a hard line on the dunes.
          vec4 near = projectionMatrix * (mv + vec4(0.0, 0.0, min(size * 0.7, -mv.z * 0.5), 0.0));
          gl_Position.z = near.z / near.w * gl_Position.w;
          gl_PointSize = tint.a <= 0.0 ? 0.0 : min(size * uScale / max(1.0, -mv.z), 420.0);
        }`,
      fragmentShader: `
        varying vec4 vTint; varying vec3 vKind;
        ${DISPLAY}
        float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
        }
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          vec3 c = vTint.rgb;
          // Large puffs get a ragged outline and are lit from above; small grains stay round.
          if (vKind.z > 5.0) {
            vec2 q = gl_PointCoord * 3.2 + vKind.x * 37.0;
            float n = noise(q) * 0.65 + noise(q * 2.3) * 0.35;
            r += (n - 0.42) * 0.95;
            c *= mix(1.22 - 0.5 * gl_PointCoord.y + (n - 0.5) * 0.35, 1.0, vKind.y);
          }
          // Fire is white-hot in the middle.
          c *= 1.0 + vKind.y * 2.2 * (1.0 - smoothstep(0.0, 0.7, r));
          float a = vTint.a * (1.0 - smoothstep(0.2, 1.0, r)) * (1.0 - smoothstep(0.85, 1.0, length(gl_PointCoord - 0.5) * 2.0));
          if (a < 0.004) discard;
          gl_FragColor = vec4(display(c), 1.0);
          #include <colorspace_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - vKind.y));
        }`,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  setViewport(height: number, fov: number) {
    (this.points.material as THREE.ShaderMaterial).uniforms.uScale.value = height / (2 * Math.tan((fov * Math.PI) / 360));
  }

  spray(x: number, y: number, z: number, s: Spray, dir?: { x: number; y: number; z: number }) {
    const n = Math.max(1, Math.round(s.n * this.scale));
    this.tint.set(s.color);
    for (let c = 0; c < n; c++) {
      const i = this.next;
      this.next = (i + 1) % MAX;
      const a = Math.random() * Math.PI * 2, v = s.speed * (0.3 + Math.random() * 0.7), r = (s.spread ?? 0) * Math.sqrt(Math.random());
      const b = Math.random() * Math.PI * 2;
      this.pos.set([x + Math.cos(b) * r, z, y + Math.sin(b) * r], i * 3);
      if (dir) this.vel.set([dir.x + Math.cos(a) * v, dir.z + (Math.random() - 0.5) * v, dir.y + Math.sin(a) * v], i * 3);
      else this.vel.set([Math.cos(a) * v, (s.up ?? 0) * (0.35 + Math.random() * 0.65), Math.sin(a) * v], i * 3);
      const shade = 0.8 + Math.random() * 0.35;
      this.col.set([this.tint.r * shade, this.tint.g * shade, this.tint.b * shade, 0], i * 4);
      this.span[i] = this.life[i] = s.life * (0.55 + Math.random() * 0.45);
      this.kind[i * 2] = Math.random(); this.kind[i * 2 + 1] = s.glow ?? 0;
      this.size[i] = s.size * (0.6 + Math.random() * 0.8);
      this.grow[i] = s.grow ?? 0;
      this.fall[i] = s.gravity ?? 0;
      this.alpha[i] = s.alpha ?? 0.8;
    }
  }

  update(dt: number) {
    const drag = Math.exp(-1.6 * dt);
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.col[i * 4 + 3] = 0; continue; }
      const o = i * 3;
      this.vel[o] *= drag; this.vel[o + 2] *= drag;
      this.vel[o + 1] = this.vel[o + 1] * (this.fall[i] ? 1 : drag) - this.fall[i] * dt;
      this.pos[o] += this.vel[o] * dt; this.pos[o + 1] += this.vel[o + 1] * dt; this.pos[o + 2] += this.vel[o + 2] * dt;
      this.size[i] += this.grow[i] * dt;
      const t = this.life[i] / this.span[i];
      this.col[i * 4 + 3] = this.alpha[i] * Math.min(1, t * 1.6) * Math.min(1, (1 - t) * 12);
    }
    for (const a of ["position", "tint", "size", "kind"]) this.points.geometry.attributes[a].needsUpdate = true;
  }
}
