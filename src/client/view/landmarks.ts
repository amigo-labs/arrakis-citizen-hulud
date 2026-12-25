import * as THREE from "three";
import { FORTRESS, FREIGHTER, SIETCH, WALLS, WALL_HALF, WALL_HEIGHT, ground } from "../../shared/map.ts";
import { mesh, pivot, type Kit, type Look } from "./kit.ts";
import { DISPLAY, uPost } from "./post.ts";
import { U } from "./terrain.ts";

const X = Math.PI / 2;
const STEEL: Look = { c: 0x4a4e56, r: 0.55, m: 0.5, panel: 14 }, PALE: Look = { c: 0x6f757f, r: 0.5, m: 0.5, panel: 10 }, DARK: Look = { c: 0x222428, r: 0.6, m: 0.5 };
const WINDOW: Look = { c: 0xff6408, glow: 0.8 }, RED: Look = { c: 0xff1204, glow: 0.9 }, BANNER: Look = { c: 0x6a1a16, r: 1, sway: 3 }, HAZARD: Look = { c: 0xb97714, r: 0.6 };
const WRECK: Look = { c: 0x5c5a55, r: 0.75, m: 0.45, panel: 11 }, RUST: Look = { c: 0x5e3a26, r: 0.87, m: 0.3 };
const STONE: Look = { c: 0x8a6249, r: 0.87 }, GLOBE: Look = { c: 0xffa548, glow: 1.3 };

/** Wall material with a pattern from world coordinates: carved strata or riveted plates. */
function masonry(color: number, metal: number, pattern: string): THREE.Material {
  const mat = new THREE.MeshStandardMaterial({ color, roughness: metal ? 0.6 : 0.95, metalness: metal });
  // Materials that differ only inside onBeforeCompile would otherwise share one program.
  mat.customProgramCacheKey = () => pattern;
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vW; varying float vTop;").replace("#include <begin_vertex>", `#include <begin_vertex>
      vec4 wp = vec4(position, 1.0);
      vTop = position.y;
      #ifdef USE_INSTANCING
        wp = instanceMatrix * wp;
      #endif
      vW = (modelMatrix * wp).xyz;`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
      varying vec3 vW; varying float vTop;
      float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
      }`).replace("#include <color_fragment>", `#include <color_fragment>\n${pattern}`);
  };
  return mat;
}
const PLATES = `
  vec2 q = vec2(vW.x + vW.z, vW.y) / vec2(26.0, 17.0);
  vec2 e = min(fract(q), 1.0 - fract(q)) * vec2(26.0, 17.0);
  float seam = smoothstep(0.3, 0.9, min(e.x, e.y));
  float rivet = smoothstep(0.55, 0.3, length(vec2(e.y - 2.0, mod(vW.x + vW.z, 3.25) - 1.6)));
  float streak = noise(vec2((vW.x + vW.z) * 0.7, vW.y * 0.06));
  diffuseColor.rgb *= (0.85 + 0.3 * hash(floor(q))) * mix(0.35, 1.0, seam) * (1.0 + 0.5 * rivet) * (0.7 + 0.55 * streak);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.40, 0.22, 0.10), smoothstep(-0.2, -0.5, vTop) * 0.6);`;
const STRATA = `
  float along = vW.x + vW.z * 1.3;
  float bed = vW.y + noise(vec2(along * 0.03, vW.y * 0.05)) * 5.0;
  float layer = noise(vec2(bed * 0.42, 1.0)) * 0.6 + noise(vec2(bed * 1.6, 5.0)) * 0.4;
  float grain = noise(vec2(along * 0.5, vW.y * 0.9)) * 0.6 + noise(vec2(along * 1.9, vW.y * 2.4)) * 0.4;
  float crack = smoothstep(0.62, 0.85, noise(vec2(along * 0.33, vW.y * 0.035)));
  // Hewn blocks in uneven courses, their joints worn wide by the wind.
  float course = floor(vW.y / 8.5), shift = hash(vec2(course, 4.0)) * 19.0;
  vec2 block = vec2((along + shift) / 19.0, vW.y / 8.5), gap = min(fract(block), 1.0 - fract(block)) * vec2(19.0, 8.5);
  float joint = smoothstep(0.1, 0.9, min(gap.x, gap.y) + (grain - 0.5) * 0.9);
  diffuseColor.rgb *= (0.78 + 0.3 * layer) * (0.62 + 0.72 * grain) * (1.0 - 0.18 * crack) * (0.8 + 0.4 * hash(floor(block) + 3.0)) * mix(0.4, 1.0, joint);
  // Blown sand covers the crests and piles up at the foot.
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.60, 0.38, 0.19), max(smoothstep(0.485, 0.5, vTop), smoothstep(-0.2, -0.4, vTop) * 0.7) * 0.75);`;

/** Watchtower over a corner of the fortress. */
function tower(k: Kit) {
  k.lathe(STEEL, [[21, -14], [19, 6], [14, 62], [13.5, 72]], [0, 0, 0], [0, 0, 0], [1, 1, 1], 6);
  k.lathe(PALE, [[14, 70], [19, 77], [19, 88], [15, 91], [0.1, 92]], [0, 0, 0], [0, 0, 0], [1, 1, 1], 6);
  k.tube(DARK, 19.6, 19.6, 1.6, [0, 77.4, 0], [0, 0, 0], 6); k.tube(DARK, 19.8, 19.8, 1.6, [0, 88, 0], [0, 0, 0], 6);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2, n = a + Math.PI / 6;
    k.box(WINDOW, [0.8, 4, 11], [Math.sin(n) * 16.6, 82.5, Math.cos(n) * 16.6], [0, n - X, 0], 0.3);
    k.limb(DARK, [Math.sin(a) * 20.4, 2, Math.cos(a) * 20.4], [Math.sin(a) * 14, 72, Math.cos(a) * 14], 1.5, 1.1);
    k.box(DARK, [0.8, 7, 1.6], [Math.sin(n) * 15.2, 30 + (i % 3) * 12, Math.cos(n) * 15.2], [0, n - X, 0.08], 0.3);
  }
  k.tube(DARK, 0.4, 1, 24, [0, 104, 0]); k.ball(RED, 1.7, [0, 116, 0]); k.tube(DARK, 0.3, 0.3, 14, [6, 98, 0]); k.tube(DARK, 0.3, 0.3, 9, [-5, 96, 4]);
}

export function buildLandmarks(): THREE.Group {
  const group = new THREE.Group();
  const unit = new THREE.BoxGeometry(1, 1, 1), o = new THREE.Object3D();
  const walls = (mat: THREE.Material, count: number) => {
    const m = new THREE.InstancedMesh(unit, mat, count);
    m.castShadow = m.receiveShadow = true;
    group.add(m);
    return m;
  };
  const steel = masonry(0x565b64, 0.45, PLATES), cave = masonry(0x8f735a, 0, STRATA);
  for (const fortress of [false, true]) {
    const list = WALLS.filter((w) => w.fortress === fortress), body = walls(fortress ? steel : cave, list.length);
    const cap = fortress ? walls(new THREE.MeshStandardMaterial({ color: 0x2a2c31, roughness: 0.6, metalness: 0.5 }), list.length) : null;
    list.forEach((w, i) => {
      const x = (w.x1 + w.x2) / 2, y = (w.y1 + w.y2) / 2, length = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
      // Uneven crests make the labyrinth look carved rather than built.
      const top = WALL_HEIGHT + (fortress ? 0 : 5 * Math.sin(i * 2.3) + 5);
      o.position.set(x, ground(x, y) + top / 2 - 5, y);
      o.rotation.y = -Math.atan2(w.y2 - w.y1, w.x2 - w.x1);
      o.scale.set(length + (fortress ? 0 : 7), top + 10, WALL_HALF * 2);
      o.updateMatrix();
      body.setMatrixAt(i, o.matrix);
      if (!cap) return;
      o.position.y = ground(x, y) + top + 0.6;
      o.scale.set(length + 2, 2.4, WALL_HALF * 2 + 2.6);
      o.updateMatrix();
      cap.setMatrixAt(i, o.matrix);
    });
  }

  const f = FORTRESS, base = ground(f.x, f.y), fort = pivot(group, f.x, base, f.y);
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    mesh(pivot(fort, sx * 165, 0, sy * 120), "tower", tower);
    // Landing pads with edge lights.
    mesh(pivot(fort, sx * 100, 0, sy * 72), "pad", (k) => {
      k.box(PALE, [58, 9, 42], [0, 2, 0], [0, 0, 0], 1.4); k.box(DARK, [60, 5, 44], [0, 1, 0], [0, 0, 0], 1);
      k.ring(HAZARD, 14, 0.35, [0, 6.4, 0]); k.ring(HAZARD, 8, 0.25, [0, 6.4, 0]);
      for (const x of [-1, 1]) for (const z of [-1, 0, 1]) k.ball(WINDOW, [1, 0.6, 1], [x * 27, 6.6, z * 18.5]);
    });
  }
  mesh(fort, "gate", (k) => {
    k.both((s) => {
      k.box(STEEL, [11, 124, 11], [s * 40, 52, -96], [0, 0, 0], 1.6); k.box(DARK, [15, 8, 15], [s * 40, 2, -96], [0, 0, 0], 1.4); k.box(PALE, [14, 7, 14], [s * 40, 114, -96], [0, 0, 0], 1.4);
      for (let i = 0; i < 5; i++) k.box(WINDOW, [1.4, 5, 0.6], [s * 40, 40 + i * 14, -101.8], [0, 0, 0], 0.2);
      k.ball(RED, 1.8, [s * 40, 120, -96]);
      k.plate(BANNER, [[-7, 0], [7, 0], [7, -46], [0, -38], [-7, -46]], 0.5, [s * 22, 95, -96]);
    });
    k.box(STEEL, [80, 9, 8], [0, 100, -96], [0, 0, 0], 1.4); k.box(DARK, [80, 2, 10], [0, 95.4, -96]);
  });

  // Smuggler freighter, broken-backed in the sand.
  const wreck = pivot(group, FREIGHTER.x, ground(FREIGHTER.x, FREIGHTER.y), FREIGHTER.y);
  const stern = pivot(wreck, -40, 4, 6), bow = pivot(wreck, 46, 9, -8);
  stern.rotation.set(0, -0.15, -0.12); bow.rotation.set(0.25, 0.2, 0.3);
  mesh(stern, "stern", (k) => {
    k.lathe(WRECK, [[15, -44], [20, -38], [21, -10], [19.5, 26], [18.6, 40]], [0, 0, 0], [0, 0, -X], [1, 1, 1], 20);
    k.lathe(DARK, [[17.4, 40], [16, 10], [0.1, 9]], [0, 0, 0], [0, 0, -X], [1, 1, 1], 20);
    // Bare ribs at the break, three dead engines, cargo doors.
    for (let i = 0; i < 4; i++) k.ring(RUST, 18.6 - i * 0.5, 0.9, [42 + i * 6, 0, 0], [0, i * 0.12, X], [1, 1, 1], 4.6 - i * 0.9, i * 0.8);
    for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2 + 0.5; k.lathe(DARK, [[8, -14], [7, -6], [4, 0], [5.5, 6]], [-46, Math.cos(a) * 9, Math.sin(a) * 9], [0, 0, -X]); k.ring(RUST, 8, 0.6, [-60, Math.cos(a) * 9, Math.sin(a) * 9], [0, 0, X]); }
    for (let i = 0; i < 4; i++) k.ring(DARK, 21, 0.8, [-32 + i * 17, 0, 0], [0, 0, X]);
    k.both((s) => k.plate(WRECK, [[0, 0], [-26, 0], [-34, 40], [-20, 40]], 2, [0, 8, s * 14], [s * 1.2, 0, 0]));
    k.box(WRECK, [24, 9, 12], [-8, 22, 0], [0, 0, 0.05], 2);
    for (let i = 0; i < 4; i++) k.box({ c: 0x14181c, r: 0.2, m: 0.4 }, [0.6, 2.6, 2.2], [4.1, 23, -4.2 + i * 2.8], [0, 0, 0.05], 0.2);
  });
  mesh(bow, "bow", (k) => {
    k.lathe(WRECK, [[18, -28], [17, -8], [12, 14], [6, 26], [0.1, 29]], [0, 0, 0], [0, 0, -X], [1, 1, 1], 20);
    k.lathe(DARK, [[17, -28], [14, -10], [0.1, -8]], [0, 0, 0], [0, 0, -X], [1, 1, 1], 20);
    for (let i = 0; i < 3; i++) k.ring(RUST, 17.2, 0.9, [-31 - i * 5, 0, 0], [0, i * 0.15, X], [1, 1, 1], 3.6 - i * 0.9, 1 + i);
    k.ring(DARK, 14.6, 0.7, [6, 0, 0], [0, 0, X]); k.limb(RUST, [10, 10, 4], [4, 30, 8], 0.7, 0.4);
  });
  // Scattered plates and crates.
  const junk = pivot(group, FREIGHTER.x, 0, FREIGHTER.y);
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4, r = 34 + (i % 4) * 13, x = Math.cos(a) * r, y = Math.sin(a) * r;
    const m = mesh(pivot(junk, x, ground(FREIGHTER.x + x, FREIGHTER.y + y) + 0.6, y), i % 3 ? "scrap" : "crate", (k) =>
      (i % 3 ? k.plate(RUST, [[-6, -3], [4, -4], [7, 2], [1, 5], [-5, 3]], 0.6, [0, 0, 0], [X, 0, 0]) : k.box(WRECK, [6, 5, 5], [0, 1.4, 0], [0, 0, 0], 0.5)));
    m.rotation.set(0.25 * Math.sin(i), a, 0.3 * Math.cos(i * 1.7));
  }

  // Sietch core: the water basin everything here is about.
  const s = pivot(group, SIETCH.x, ground(SIETCH.x, SIETCH.y), SIETCH.y);
  mesh(s, "basin", (k) => {
    k.lathe(STONE, [[23, -6], [22, 0.6], [19.6, 1], [19, 4.6], [17.6, 5.4], [15, 5.2], [14.4, 3]], [0, 0, 0], [0, 0, 0], [1, 1, 1], 32);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2, x = Math.cos(a) * 19.4, z = Math.sin(a) * 19.4;
      k.lathe(STONE, [[2.2, 0], [1.4, 2], [1.2, 9], [1.9, 11]], [x, 0.5, z], [0, 0, 0], [1, 1, 1], 8); k.ball(GLOBE, 1.5, [x, 13.4, z]); k.ring({ c: 0xa57c34, r: 0.4, m: 0.9 }, 1.6, 0.14, [x, 13.4, z], [0.4, 0, 0.3]);
    }
  });
  const water = new THREE.Mesh(new THREE.CircleGeometry(15, 40).rotateX(-X), new THREE.ShaderMaterial({
    uniforms: { uPost, uTime: U.uTime, uSonar: U.uSonar },
    vertexShader: "varying vec3 w; varying vec2 q; void main() { q = position.xz; vec4 p = modelMatrix * vec4(position, 1.0); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }",
    fragmentShader: `varying vec3 w; varying vec2 q; uniform float uTime, uSonar;
      ${DISPLAY}
      void main() {
        float a = sin(length(q) * 2.2 - uTime * 1.7), b = sin(q.x * 1.3 + uTime * 1.1) + sin(q.y * 1.7 - uTime * 0.9 + q.x * 0.6);
        vec3 n = normalize(vec3(b * 0.05, 1.0, a * 0.05)), v = normalize(cameraPosition - w);
        float f = pow(1.0 - max(dot(n, v), 0.0), 3.0);
        vec3 c = mix(vec3(0.012, 0.11, 0.20), vec3(0.55, 0.62, 0.68), f) + vec3(0.25, 0.65, 0.9) * smoothstep(0.75, 1.0, a * 0.5 + b * 0.35) * 0.35;
        gl_FragColor = vec4(display(c * (1.0 - uSonar * 0.95)), 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  water.position.y = 4.4;
  s.add(water);
  return group;
}
