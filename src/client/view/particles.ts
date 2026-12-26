import * as THREE from "three";
import { DISPLAY, uPost } from "./post.ts";
import { SUN, U } from "./terrain.ts";

const MAX = 5000;
/** Speed of the steady wind that carries smoke and fine dust away: x, y of the map. */
const BREEZE = { x: 17, y: 9 };

export interface Spray {
  n: number; speed: number; up?: number; life: number; size: number; color: number;
  gravity?: number; grow?: number; alpha?: number; spread?: number;
  /** 0 covers what lies behind like dust, 1 adds light like fire. */
  glow?: number;
  /** How quickly it appears; 12 is at once, smoke that forms out of a fire takes about 3. */
  bloom?: number;
}

/** Light on a ball of dust. It turns slowly and frays with its age, which grows `r`, the distance from its middle. */
const PUFF = /* glsl */ `
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
}
vec3 puff(vec2 at, inout float r, float seed, float age, vec3 sun, float through) {
  float turn = seed * 6.28 + (seed - 0.5) * age * 2.4, s = sin(turn), o = cos(turn);
  mat2 roll = mat2(o, s, -s, o);
  vec2 q = roll * at * 1.7 + seed * 37.0, lee = roll * sun.xy * 0.42;
  float n = noise(q) * 0.52 + noise(q * 2.1) * 0.30 + noise(q * 4.6) * 0.18;
  float toward = noise(q + lee) * 0.60 + noise((q + lee) * 2.1) * 0.40;
  r += (n - 0.46) * (0.62 + 0.75 * age);
  float light = 0.60 + 0.42 * dot(normalize(vec3(at, 0.75)), sun) + (n - toward) * 1.1 + 0.10 * at.y;
  // Shade is bluish from the sky, light is warm; against the sun dust glows at its thin rim.
  return mix(vec3(0.62, 0.61, 0.66), vec3(1.20, 1.13, 1.02), clamp(light, 0.0, 1.0)) + vec3(0.55, 0.40, 0.22) * through * smoothstep(0.1, 0.9, r);
}`;

/** One draw call for all dust, smoke, fire and spice. */
export class Particles {
  readonly points: THREE.Points;
  private pos = new Float32Array(MAX * 3);
  private vel = new Float32Array(MAX * 3);
  private col = new Float32Array(MAX * 4);
  /** Random shape, glow and age (0 to 1) per particle. */
  private kind = new Float32Array(MAX * 3);
  private size = new Float32Array(MAX);
  private life = new Float32Array(MAX);
  private span = new Float32Array(MAX);
  private grow = new Float32Array(MAX);
  private fall = new Float32Array(MAX);
  private alpha = new Float32Array(MAX);
  private bloom = new Float32Array(MAX);
  private next = 0;
  private tint = new THREE.Color();
  scale = 1;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("tint", new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("size", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("kind", new THREE.BufferAttribute(this.kind, 3).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uPost, uScale: { value: 600 }, uSun: { value: SUN } },
      vertexShader: `
        attribute vec4 tint; attribute float size; attribute vec3 kind; uniform float uScale; uniform vec3 uSun;
        varying vec4 vTint; varying vec4 vKind; varying vec3 vSun; varying vec2 vAir;
        void main() {
          vTint = tint; vKind = vec4(kind.xy, size, kind.z);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vSun = mat3(viewMatrix) * uSun;
          // Haze in front of it, and how much sunlight shines through towards the eye.
          vAir = vec2(1.0 - exp(-pow(length(mv.xyz) / 2100.0, 1.15)), pow(max(dot(normalize(mv.xyz), vSun), 0.0), 5.0));
          gl_Position = projectionMatrix * mv;
          // Drawn a little nearer than it is, so puffs do not end in a hard line on the dunes.
          vec4 near = projectionMatrix * (mv + vec4(0.0, 0.0, min(size * 0.7, -mv.z * 0.5), 0.0));
          gl_Position.z = near.z / near.w * gl_Position.w;
          gl_PointSize = tint.a <= 0.0 ? 0.0 : min(size * uScale / max(1.0, -mv.z), 420.0);
        }`,
      fragmentShader: `
        varying vec4 vTint; varying vec4 vKind; varying vec3 vSun; varying vec2 vAir;
        ${DISPLAY}
        ${PUFF}
        void main() {
          vec2 at = (gl_PointCoord - 0.5) * vec2(2.0, -2.0);
          float r = length(at);
          vec3 c = vTint.rgb;
          // Large puffs have a sunlit and a shaded side; small grains stay round.
          if (vKind.z > 5.0) c *= mix(puff(at, r, vKind.x, vKind.w, vSun, vAir.y), vec3(1.0), vKind.y);
          c = mix(c, vec3(0.86, 0.75, 0.63), vAir.x * (1.0 - vKind.y));
          // Fire is white-hot in the middle.
          c *= 1.0 + vKind.y * 2.2 * (1.0 - smoothstep(0.0, 0.7, r));
          float a = vTint.a * (1.0 - smoothstep(0.2, 1.0, r)) * (1.0 - smoothstep(0.80, 1.0, length(at)));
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
      this.kind[i * 3] = Math.random(); this.kind[i * 3 + 1] = s.glow ?? 0; this.kind[i * 3 + 2] = 0;
      this.size[i] = s.size * (0.6 + Math.random() * 0.8);
      this.grow[i] = s.grow ?? 0;
      this.fall[i] = s.gravity ?? 0;
      this.alpha[i] = s.alpha ?? 0.8;
      this.bloom[i] = s.bloom ?? 12;
    }
  }

  update(dt: number) {
    const drag = Math.exp(-1.6 * dt), drift = 1 - Math.exp(-0.7 * dt);
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.col[i * 4 + 3] = 0; continue; }
      const o = i * 3;
      this.vel[o] *= drag; this.vel[o + 2] *= drag;
      // Whatever floats goes with the wind sooner or later.
      if (!this.fall[i]) { this.vel[o] += BREEZE.x * drift * 2.3; this.vel[o + 2] += BREEZE.y * drift * 2.3; }
      this.vel[o + 1] = this.vel[o + 1] * (this.fall[i] ? 1 : drag) - this.fall[i] * dt;
      this.pos[o] += this.vel[o] * dt; this.pos[o + 1] += this.vel[o + 1] * dt; this.pos[o + 2] += this.vel[o + 2] * dt;
      this.size[i] += this.grow[i] * dt;
      const t = this.life[i] / this.span[i];
      this.kind[i * 3 + 2] = 1 - t;
      this.col[i * 4 + 3] = this.alpha[i] * Math.min(1, t * 1.6) * Math.min(1, (1 - t) * this.bloom[i]);
    }
    for (const a of ["position", "tint", "size", "kind"]) this.points.geometry.attributes[a].needsUpdate = true;
  }
}

const PUFFS = 260;

/**
 * The front of a Coriolis storm, one unit wide and high: a dense core, and in front of it rolling heads of dust that rise
 * along the wall and dissolve at its top.
 */
export function buildStorm(): THREE.Group {
  const group = new THREE.Group(), uniforms = { uPost, uTime: U.uTime, uSun: { value: SUN } };
  const core = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2 + 0.1), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms,
    vertexShader: `varying vec3 vP, vW, vN;
      void main() {
        vP = position; vec4 w = modelMatrix * vec4(position * vec3(0.97, 0.86, 0.97), 1.0); vW = w.xyz;
        vN = normalize(mat3(transpose(inverse(modelMatrix))) * normal); gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `varying vec3 vP, vW, vN; uniform vec3 uSun; ${DISPLAY}
      void main() {
        vec3 n = normalize(vN), eye = cameraPosition - vW;
        float face = abs(dot(n, normalize(eye)));
        vec3 c = mix(vec3(0.45, 0.305, 0.20), vec3(0.72, 0.54, 0.365), clamp(0.45 + 0.4 * dot(n, uSun) + 0.2 * vP.y, 0.0, 1.0));
        c = mix(c, vec3(0.86, 0.75, 0.63), (1.0 - exp(-pow(length(eye) / 2100.0, 1.15))) * 0.7);
        gl_FragColor = vec4(display(c), smoothstep(0.12, 0.62, face) * (1.0 - smoothstep(0.55, 0.98, vP.y)));
        #include <colorspace_fragment>
      }`,
  }));
  const quad = new THREE.InstancedBufferGeometry(), seeds = new Float32Array(PUFFS * 4);
  quad.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  quad.setIndex([0, 1, 2, 0, 2, 3]);
  for (let i = 0; i < PUFFS; i++) seeds.set([(i * 0.61803) % 1, Math.random(), Math.random(), Math.random()], i * 4);
  quad.setAttribute("seed", new THREE.InstancedBufferAttribute(seeds, 4));
  quad.instanceCount = PUFFS;
  const heads = new THREE.Mesh(quad, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms,
    vertexShader: `attribute vec4 seed; uniform float uTime; uniform vec3 uSun; varying vec2 vAt; varying vec4 vI; varying vec3 vSun;
      void main() {
        // Each head climbs the wall, slower and larger ones below, and starts again at the foot.
        float age = fract(seed.y + uTime * (0.018 + 0.03 * seed.z)), turn = seed.x * 6.2832 + age * 0.35, top = 0.62 + 0.38 * seed.w;
        float high = pow(age, 0.8) * top, wide = sqrt(max(0.0, 1.0 - high * high * 0.75)) * (0.97 + 0.09 * sin(high * 3.1));
        vec4 w = modelMatrix * vec4(cos(turn) * wide, high * 0.86 + 0.03, sin(turn) * wide, 1.0);
        vec3 middle = modelMatrix[3].xyz, eye = cameraPosition - w.xyz;
        float front = dot(normalize(vec3(w.x - middle.x, 0.0, w.z - middle.z)), normalize(vec3(eye.x, 0.0, eye.z)));
        float size = length(modelMatrix[0].xyz) * mix(0.30, 0.17, seed.z) * (0.75 + 0.5 * age);
        vec4 mv = viewMatrix * w;
        vSun = mat3(viewMatrix) * uSun; vAt = position.xy;
        vI = vec4(seed.w, age, smoothstep(0.0, 0.14, age) * (1.0 - smoothstep(0.62, 1.0, age)) * smoothstep(-0.12, 0.10, front), 1.0 - exp(-pow(length(mv.xyz) / 2100.0, 1.15)));
        // What lies behind the core need not be drawn at all.
        gl_Position = front < -0.12 ? vec4(0.0, 0.0, 9.0, 1.0) : projectionMatrix * (mv + vec4(position.xy * size, 0.0, 0.0));
      }`,
    fragmentShader: `varying vec2 vAt; varying vec4 vI; varying vec3 vSun; ${DISPLAY} ${PUFF}
      void main() {
        float r = length(vAt), through = pow(max(-vSun.z, 0.0), 5.0);
        if (r > 1.0) discard;
        vec3 c = vec3(0.74, 0.555, 0.375) * puff(vAt, r, vI.x, vI.y, vSun, through) * mix(0.80, 1.08, vI.y);
        float a = (1.0 - smoothstep(0.25, 1.0, r)) * (1.0 - smoothstep(0.82, 1.0, length(vAt))) * vI.z * 0.92;
        if (a < 0.004) discard;
        gl_FragColor = vec4(display(mix(c, vec3(0.86, 0.75, 0.63), vI.w * 0.7)), a);
        #include <colorspace_fragment>
      }`,
  }));
  heads.frustumCulled = core.frustumCulled = false;
  core.renderOrder = 2; heads.renderOrder = 3;
  group.add(core, heads);
  return group;
}
