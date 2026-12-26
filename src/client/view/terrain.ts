import * as THREE from "three";
import { DISPLAY, uPost } from "./post.ts";
import { H, W, WALLS, dune, ground, rockDepth } from "../../shared/map.ts";
import { relief } from "./relief.ts";

const vec4s = (n: number) => Array.from({ length: n }, () => new THREE.Vector4());

/** Uniforms shared by everything that has to know about sonar vision and ground markings. */
export const U = {
  uTime: { value: 0 },
  /** 1 = seismic X-ray, 0 = daylight. */
  uSonar: { value: 0 },
  /** x, y, strength: the 16 loudest vibrations. */
  uEmitters: { value: vec4s(16) },
  /** x, y, radius, richness of spice fields. */
  uFields: { value: vec4s(8) },
  /** x, y, radius, opacity of rings on the ground, plus their colours. */
  uMarks: { value: vec4s(20) },
  uMarkColors: { value: Array.from({ length: 20 }, () => new THREE.Vector3()) },
  /** x, y, height of the bow wave above a worm that travels below the surface. */
  uWorm: { value: new THREE.Vector4() },
  /** 0 leaves out fine surface noise and high clouds on slow machines. */
  uFine: { value: 1 },
  uHeat: { value: null as THREE.Texture | null },
};

const COMMON = /* glsl */ `
uniform float uTime, uSonar;
uniform vec3 uSunAt;
uniform vec4 uEmitters[16], uFields[8], uMarks[20], uWorm;
uniform vec3 uMarkColors[20];
uniform sampler2D uHeat;
varying vec3 vW; varying float vRock; varying vec2 vTilt; uniform float uFine;
// Stays random for coordinates in the thousands, where simpler ones run out of digits and draw a grid.
float hash(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f);
  // hash() of all four corners at once: they share most of the work.
  vec4 a = fract(vec4(i, i + 1.0) * 0.1031), x = a.xzxz, y = a.yyww, d = x * (x + 2.0 * y + 66.66) + 33.33 * y;
  vec4 h = fract((x + y + 2.0 * d) * (x + d));
  vec2 v = mix(h.xz, h.yw, f.x);
  return mix(v.x, v.y, f.y);
}
const vec2 WIND = vec2(0.877, 0.480);
/** Height of weathered stone: chipped along the layers on a wall, lumpy with pebbles on flat ground. */
float stone(vec2 p, float face) {
  vec2 q = mat2(0.88, 0.47, -0.47, 0.88) * vec2((p.x + p.y) * 0.55, vW.y * 0.9);
  return noise(p * 0.45) + mix(noise(p * 0.9) * 0.45 + noise(mat2(0.80, 0.60, -0.60, 0.80) * p * 2.3) * 0.30, noise(q) * 0.55 + noise(mat2(0.42, -0.91, 0.91, 0.42) * q * 2.2) * 0.35, face);
}
/** Wind ripples of one length: slope along the wind (x) and height (y). Gentle on the windward side, steep behind. */
vec2 ripple(float a) { return vec2(-(cos(a) + 0.6 * cos(2.0 * a)), -(sin(a) + 0.3 * sin(2.0 * a))); }
`;

// Nearly every pixel is only sand or only rock, so each side works out just what will be seen of it. Slopes between
// neighbouring pixels (fwidth) have to be taken before the first branch.
const SURFACE = /* glsl */ `
vec2 p = vW.xz;
float n1 = noise(p * 0.02), n2 = noise(p * 0.35), n3 = noise(p * 1.7), away = distance(cameraPosition, vW);
float far = smoothstep(120.0, 420.0, away), wide = fwidth(p.x) + fwidth(p.y), across = fwidth(dot(p, WIND)) * 1.15, chip = length(fwidth(vW));
float k = vRock < -4.0 ? 0.0 : vRock > 23.0 ? 1.0 : smoothstep(4.0, 15.0, vRock + (noise(p * 0.12) - 0.5) * 16.0);
float face = 1.0 - smoothstep(0.72, 0.95, vUp);
vec2 small = vec2(0.0), large = vec2(0.0);
vec3 sand = mix(vec3(0.490, 0.292, 0.148), vec3(0.640, 0.425, 0.238), n1 * 0.7 + n2 * 0.3) * (0.92 + 0.14 * n3) * (0.93 + 0.13 * smoothstep(-6.0, 16.0, vW.y)), rock = sand;
// Wind keeps blowing sand onto the flat tops.
if (k > 0.0 && vUp > 0.93) k *= 1.0 - 0.5 * smoothstep(0.62, 0.8, noise(p * 0.028 + 7.0)) * smoothstep(0.93, 0.99, vUp);
if (k < 1.0) {
  // Slip faces are swept smooth by the sand that slides down; everywhere else the wind draws ripples in two sizes.
  float lee = smoothstep(0.10, 0.34, dot(vTilt, WIND)), calm = (1.0 - lee) * smoothstep(0.80, 0.93, vUp);
  float fineSeen = calm * (1.0 - smoothstep(0.45, 1.25, across * 1.35)), broadSeen = calm * (1.0 - smoothstep(0.45, 1.25, across * 0.21));
  if (broadSeen > 0.0) {
    float bend = noise(p * 0.021) * 11.0 + noise(p * 0.083) * 3.4, down = dot(p, WIND);
    large = ripple(down * 0.21 + bend * 0.8 + noise(p * 0.05 + 4.0) * 2.2) * smoothstep(0.42, 0.8, noise(p * 0.011 + 8.0) * 0.7 + noise(p * 0.04 + 1.0) * 0.3) * broadSeen;
    if (fineSeen > 0.0) small = ripple(down * 1.35 + bend * 1.9 + noise(p * 0.31) * 1.7) * (0.35 + 0.65 * smoothstep(0.2, 0.65, noise(p * 0.017 + 3.0))) * fineSeen;
  }
  // Coarse dark grains gather in the troughs, pale fine sand on the crests of dunes.
  sand *= 1.0 + 0.085 * small.y + 0.03 * large.y;
  // Small slides leave tongues on the slip face.
  if (lee > 0.0) {
    float slide = noise(vec2(dot(p, vec2(-0.480, 0.877)) * 0.16, dot(p, WIND) * 0.018));
    sand = mix(sand, sand * mix(vec3(0.86, 0.80, 0.77), vec3(1.06, 1.05, 1.03), smoothstep(0.35, 0.65, slide)), lee * 0.7);
  }
  if (uFine > 0.5 && away < 1100.0) {
    // Sand streams with the wind, close to the ground: it bends around slopes and gathers on the windward crests.
    float along = dot(p, WIND), over = dot(p, vec2(-0.480, 0.877)) + vW.y * 1.4 + (noise(p * 0.013) - 0.5) * 60.0;
    float gust = smoothstep(0.42, 0.8, noise(vec2(along * 0.006 - uTime * 0.22, over * 0.011)));
    if (gust > 0.0) {
      float strand = noise(vec2(along * 0.021 - uTime * 1.5, over * 0.24)) * 0.6 + noise(vec2(along * 0.05 - uTime * 2.7, over * 0.42 + 5.0)) * 0.4;
      float veil = gust * smoothstep(0.42, 0.78, strand) * (0.35 + 0.65 * smoothstep(2.0, 20.0, vW.y));
      sand = mix(sand, vec3(0.78, 0.575, 0.375), veil * 0.34 * (1.0 - smoothstep(500.0, 1100.0, away)));
    }
  }
}
if (k > 0.0) {
  // Sandstone: massive banks between thin beds, upright joints, and dark varnish where water once ran down.
  float lay = vW.y * 0.42 + noise(p * 0.018) * 3.2 + (n2 - 0.5) * 0.5;
  float bank = noise(vec2(lay * 0.23, 3.0)), beds = noise(vec2(lay * 1.1, 13.0)) * 0.55 + noise(vec2(lay * 3.7, 9.0)) * 0.45;
  // On gentle slopes the layers would smear into streaks.
  beds = mix(0.5, mix(0.25 + 0.5 * noise(p * 0.09), beds, 0.2 + 0.8 * face), 0.35 + 0.65 * smoothstep(0.35, 0.7, noise(p * 0.03 + vW.y * 0.06 + 21.0)));
  float grit = noise(p * 0.22) * 0.5;
  if (face < 1.0) grit += (noise(p * 0.8) * 0.3 + noise(p * 2.3) * 0.2) * (1.0 - face);
  if (face > 0.0) grit += (noise(vec2(p.x + p.y, vW.y * 2.2) * 0.9) * 0.3 + noise(vec2(p.x - p.y, vW.y * 1.4) * 2.1) * 0.2) * face;
  rock = mix(vec3(0.235, 0.118, 0.070), vec3(0.395, 0.238, 0.148), smoothstep(0.25, 0.75, bank) * 0.6 + grit * 0.4);
  rock *= mix(0.72, 1.14, smoothstep(0.2, 0.75, beds));
  rock = mix(rock, vec3(0.50, 0.365, 0.255), smoothstep(0.70, 0.82, beds) * 0.35);
  if (face > 0.0) {
    vec2 wall = vec2((p.x - p.y) * 0.7, (p.x + p.y) * 0.7);
    float streak = noise(wall * 0.23 + vec2(0.0, vW.y * 0.012)) * 0.6 + noise(wall * 0.61 + vec2(vW.y * 0.02, 5.0)) * 0.4;
    rock = mix(rock, vec3(0.105, 0.062, 0.046), face * smoothstep(0.52, 0.80, streak) * smoothstep(0.25, 0.6, noise(p * 0.02 + 33.0) + vW.y * 0.004) * 0.72);
  }
  rock *= 0.62 + 0.62 * grit * (0.75 + 0.25 * n3);
  if (face < 1.0) {
    // The flat tops are desert pavement: dark pebbles that the wind has laid bare, with sand between them.
    float pebbles = noise(p * 0.9) * 0.45 + noise(mat2(0.80, 0.60, -0.60, 0.80) * p * 2.3) * 0.55;
    vec3 pavement = mix(vec3(0.300, 0.180, 0.112), vec3(0.205, 0.122, 0.082), smoothstep(0.35, 0.65, pebbles)) * (0.8 + 0.4 * noise(p * 0.05 + 4.0));
    rock = mix(pavement, rock, 0.15 + 0.85 * face);
    // Sand lies on every ledge.
    if (vUp > 0.86) rock = mix(rock, sand * 0.85, smoothstep(0.86, 0.985, vUp) * smoothstep(0.38, 0.62, noise(p * 0.045 + 2.0) * 0.6 + n1 * 0.4) * 0.7);
  }
}
diffuseColor.rgb = mix(sand, rock, k);
for (int i = 0; i < 8; i++) {
  vec4 f = uFields[i];
  float d = distance(p, f.xy);
  if (f.z <= 0.0 || d > f.z * 1.25) continue;
  d = d / f.z + (noise(p * 0.06) - 0.5) * 0.5;
  float s = (1.0 - smoothstep(0.55, 1.0, d)) * (0.35 + 0.65 * f.w);
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.285, 0.098, 0.040), vec3(0.400, 0.165, 0.070), n3 * 0.6 + n2 * 0.4) * (1.0 + 0.10 * small.y), s * (1.0 - k));
}
`;

/** Wind ripples and rough stone catch the light close to the camera. */
const RELIEF = /* glsl */ `#include <normal_fragment_maps>
if (uFine > 0.5) {
  vec2 bump = vec2(0.0);
  float ledge = 0.0;
  if (k < 1.0) {
    bump = WIND * (small.x * 0.16 + large.x * 0.07) * (1.0 - k);
    // Single grains, as long as they are larger than a pixel.
    float grains = (1.0 - smoothstep(0.12, 0.5, wide)) * (1.0 - k);
    if (grains > 0.0) {
      // Two turned layers, or the grid of the noise would look like cloth.
      vec2 g1 = mat2(0.80, 0.60, -0.60, 0.80) * p * 4.1, g2 = mat2(0.42, -0.91, 0.91, 0.42) * p * 9.7;
      bump += (vec2(noise(g1) + noise(g2), noise(g1 + 31.0) + noise(g2 + 17.0)) - 1.0) * 0.13 * grains;
    }
  }
  if (k > 0.0) {
    // Ledges between the layers throw a line of shade.
    if (face > 0.0) {
      float at = noise(p * 0.018) * 11.84;
      ledge = noise(vec2((vW.y + 0.35) * 0.42 * 3.7 + at, 9.0)) - noise(vec2(vW.y * 0.42 * 3.7 + at, 9.0));
    }
    // From afar single chips would only flicker.
    float chips = 1.0 - smoothstep(0.25, 1.1, chip);
    if (chips > 0.0) {
      float c0 = stone(p, face);
      bump += vec2(stone(p + vec2(0.4, 0.0), face) - c0, stone(p + vec2(0.0, 0.4), face) - c0) * 1.9 * k * chips;
    }
  }
  normal = normalize(normal - (viewMatrix * vec4(bump.x, ledge * 1.6 * k * face, bump.y, 0.0)).xyz * (1.0 - far * k));
}
`;

const FINISH = /* glsl */ `
if (uFine > 0.5 && k < 0.5 && wide < 0.28) {
  // Here and there a grain of quartz mirrors the sun.
  float lit = dot(reflectedLight.directDiffuse, vec3(0.333));
  vec2 g = floor(p * 5.0);
  vec3 facet = normalize(vec3(hash(g) - 0.5, 0.9, hash(g + 7.7) - 0.5)), half_ = normalize(normalize(cameraPosition - vW) + uSunAt);
  outgoingLight += vec3(1.0, 0.86, 0.66) * lit * 7.0 * smoothstep(0.986, 0.998, dot(facet, half_)) * (1.0 - smoothstep(0.10, 0.34, length(fract(p * 5.0) - 0.5))) * step(0.82, hash(g + 3.1)) * (1.0 - smoothstep(0.05, 0.28, wide));
}
if (uSonar > 0.0) {
  vec2 q = vW.xz;
  float grain = noise(q * 0.5);
  vec3 x = vec3(0.030, 0.018, 0.004) * (0.6 + grain) + vec3(0.05, 0.030, 0.006) * max(0.0, vW.y / 40.0) * step(vRock, 0.0);
  // Contour lines keep the shape of the dunes readable in the dark.
  float line = abs(fract(vW.y / 9.0) - 0.5);
  x += vec3(0.10, 0.06, 0.012) * smoothstep(0.46, 0.5, line) * step(vRock, 0.0);
  if (vRock > 0.0) {
    float hatch = step(0.72, fract((q.x + q.y) / 22.0));
    float rim = 1.0 - smoothstep(0.0, 7.0, vRock);
    x = vec3(0.045, 0.004, 0.003) + vec3(0.16, 0.012, 0.008) * hatch + vec3(0.9, 0.07, 0.04) * rim;
  }
  // Same ring maths as the PP_SandwormSonar shader in the spec.
  vec3 glow = vec3(0.0);
  for (int i = 0; i < 16; i++) {
    vec4 e = uEmitters[i];
    if (e.z <= 0.01) continue;
    float d = distance(q, e.xy);
    float reach = 60.0 + e.z * 420.0;
    if (d > reach) continue;
    float loud = min(1.0, e.z * 2.2);
    float wave = 0.0;
    for (int j = 0; j < 3; j++) {
      float r = fract(uTime * 0.8 - float(i) * 0.13 + float(j) / 3.0) * reach;
      wave += smoothstep(5.0 + loud * 9.0, 0.0, abs(d - r));
    }
    float fall = 1.0 - d / reach;
    vec3 c = mix(vec3(0.10, 0.38, 1.0), vec3(1.0, 0.34, 0.05), smoothstep(0.15, 0.45, loud));
    glow += c * wave * fall * (0.25 + loud) + c * loud * pow(fall, 8.0) * 1.5;
  }
  float heat = sqrt(texture2D(uHeat, q / vec2(${W}.0, ${H}.0)).r);
  x += glow + vec3(0.9, 0.34, 0.05) * heat * heat * step(vRock, 4.0);
  outgoingLight = mix(outgoingLight, x, uSonar);
}
vec3 rings = vec3(0.0); float ringA = 0.0;
for (int i = 0; i < 20; i++) {
  vec4 m = uMarks[i];
  if (m.w <= 0.0) continue;
  float d = abs(distance(vW.xz, m.xy) - m.z);
  float a = (1.0 - smoothstep(1.5, 5.0, d)) * m.w;
  rings += uMarkColors[i] * a; ringA = max(ringA, a);
}
outgoingLight = mix(outgoingLight, rings / max(ringA, 0.001), min(ringA, 0.9));
`;

function surfaceMaterial(): THREE.Material {
  const mat = new THREE.MeshLambertMaterial();
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U, { uSunAt: { value: SUN } });
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>
        attribute float rock; uniform vec4 uWorm;
        varying vec3 vW; varying float vRock; varying float vUp; varying vec2 vTilt;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vRock = rock; vUp = normal.y; vTilt = normal.xz;
        float bow = distance(position.xz, uWorm.xy) / 46.0;
        if (rock < 0.0) transformed.y += uWorm.z * exp(-bow * bow);
        vW = transformed;`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\n${COMMON}\nvarying float vUp;`)
      .replace("#include <color_fragment>", SURFACE)
      .replace("#include <normal_fragment_maps>", RELIEF)
      .replace("#include <opaque_fragment>", `${FINISH}\n#include <opaque_fragment>`);
  };
  return mat;
}

/** Regular grid over a rectangle, with height and normals taken from a function rather than the mesh. */
function grid(x0: number, y0: number, w: number, h: number, step: number, z: (x: number, y: number) => number, rock: (x: number, y: number) => number) {
  const nx = Math.round(w / step) + 1, ny = Math.round(h / step) + 1;
  const pos = new Float32Array(nx * ny * 3), nor = new Float32Array(nx * ny * 3), dep = new Float32Array(nx * ny);
  const idx = new Uint32Array((nx - 1) * (ny - 1) * 6);
  const v = new THREE.Vector3();
  for (let j = 0, i = 0; j < ny; j++) {
    for (let k = 0; k < nx; k++, i++) {
      const x = x0 + k * step, y = y0 + j * step;
      pos.set([x, z(x, y), y], i * 3);
      v.set(z(x - 4, y) - z(x + 4, y), 8, z(x, y - 4) - z(x, y + 4)).normalize();
      nor.set([v.x, v.y, v.z], i * 3);
      dep[i] = rock(x, y);
    }
  }
  for (let j = 0, i = 0; j < ny - 1; j++) {
    for (let k = 0; k < nx - 1; k++, i += 6) {
      const a = j * nx + k;
      idx.set([a, a + nx, a + 1, a + 1, a + nx, a + nx + 1], i);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  g.setAttribute("rock", new THREE.BufferAttribute(dep, 1));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

/** Cells with steep rock are drawn this many times finer, with ledges and clefts. */
const FINE = 3, CELL = 8;
/** Which cells of a tile hold relief; one more around them, so the fine part ends where the relief is zero. */
function steepCells(x0: number, y0: number, nx: number, ny: number) {
  const at = new Float32Array((nx * FINE + 2 * FINE + 1) * (ny * FINE + 2 * FINE + 1)), row = nx * FINE + 2 * FINE + 1, d = CELL / FINE;
  const hit = new Uint8Array((nx + 2) * (ny + 2)), on = new Uint8Array(nx * ny);
  for (let j = 0; j <= (ny + 2) * FINE; j++) for (let i = 0; i <= (nx + 2) * FINE; i++) {
    const v = at[j * row + i] = relief(x0 + (i - FINE) * d, y0 + (j - FINE) * d);
    if (v === 0) continue;
    for (const a of [Math.floor(i / FINE), Math.ceil(i / FINE) - 1]) for (const b of [Math.floor(j / FINE), Math.ceil(j / FINE) - 1]) if (a >= 0 && b >= 0 && a < nx + 2 && b < ny + 2) hit[b * (nx + 2) + a] = 1;
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) for (let a = 0; a < 9; a++) if (hit[(j + Math.floor(a / 3)) * (nx + 2) + i + (a % 3)]) on[j * nx + i] = 1;
  return { on, height: (i: number, j: number) => at[(j + FINE) * row + i + FINE] };
}

/** The steep cells of a tile, with shared corners. */
function cliffs(x0: number, y0: number, nx: number, ny: number, { on, height }: ReturnType<typeof steepCells>) {
  const pos: number[] = [], nor: number[] = [], dep: number[] = [], idx: number[] = [], known = new Map<number, number>();
  const v = new THREE.Vector3(), d = CELL / FINE, row = nx * FINE + 1;
  const corner = (i: number, j: number) => {
    const key = j * row + i, old = known.get(key);
    if (old !== undefined) return old;
    const x = x0 + i * d, y = y0 + j * d, n = dep.length;
    // The ground keeps its soft normals; only the relief adds sharp ones.
    v.set((ground(x - 4, y) - ground(x + 4, y)) / 8 + (height(i - 1, j) - height(i + 1, j)) / (2 * d), 1, (ground(x, y - 4) - ground(x, y + 4)) / 8 + (height(i, j - 1) - height(i, j + 1)) / (2 * d)).normalize();
    pos.push(x, ground(x, y) + height(i, j), y); nor.push(v.x, v.y, v.z); dep.push(rockDepth(x, y));
    known.set(key, n);
    return n;
  };
  for (let j = 0; j < ny * FINE; j++) for (let i = 0; i < nx * FINE; i++) {
    if (!on[Math.floor(j / FINE) * nx + Math.floor(i / FINE)]) continue;
    const a = corner(i, j), b = corner(i, j + 1), c = corner(i + 1, j), e = corner(i + 1, j + 1);
    idx.push(a, b, c, c, b, e);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("rock", new THREE.Float32BufferAttribute(dep, 1));
  g.setIndex(idx);
  return g;
}

/** `carve(false)` goes back to smooth rock for slow machines. */
export function buildTerrain(): { group: THREE.Group; carve: (on: boolean) => void } {
  const group = new THREE.Group(), fine: THREE.Mesh[] = [], swap: [THREE.BufferGeometry, THREE.BufferAttribute, THREE.BufferAttribute][] = [];
  const mat = surfaceMaterial();
  // Tiles, so the parts behind the camera are not drawn.
  const tx = 5, ty = 4, nx = W / tx / CELL, ny = H / ty / CELL;
  for (let j = 0; j < ty; j++) {
    for (let i = 0; i < tx; i++) {
      const x = (i * W) / tx, y = (j * H) / ty, cells = steepCells(x, y, nx, ny), flat = grid(x, y, W / tx, H / ty, CELL, ground, rockDepth);
      const whole = flat.index!, all = whole.array, rest: number[] = [];
      for (let c = 0; c < nx * ny; c++) if (!cells.on[c]) for (let k = 0; k < 6; k++) rest.push(all[c * 6 + k]);
      flat.setIndex(rest);
      swap.push([flat, whole, flat.index!]);
      for (const g of cells.on.includes(1) ? [flat, cliffs(x, y, nx, ny, cells)] : [flat]) {
        const m = new THREE.Mesh(g, mat);
        m.receiveShadow = m.castShadow = true;
        if (g !== flat) fine.push(m);
        group.add(m);
      }
    }
  }
  // Endless desert beyond the basin; sunk under the map itself.
  const outside = (x: number, y: number) => dune(x, y) - (x > 0 && y > 0 && x < W && y < H ? 90 : 0);
  group.add(new THREE.Mesh(grid(-2400, -2400, W + 4800, H + 4800, 40, outside, () => -100), mat));
  const carve = (on: boolean) => {
    for (const m of fine) m.visible = on;
    for (const [g, whole, rest] of swap) g.setIndex(on ? rest : whole);
  };
  return { group, carve };
}

export function buildSky(): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { ...U, uPost, uSun: { value: SUN }, uDust: { value: 0 } },
    vertexShader: `varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      varying vec3 d; uniform vec3 uSun; uniform float uSonar, uDust, uTime, uFine;
      ${DISPLAY}
      float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
      }
      // A pale day moon: disc, soft terminator and a few craters.
      vec3 moon(vec3 c, vec3 v, vec3 at, float size) {
        vec3 x = normalize(cross(at, vec3(0.0, 1.0, 0.0))), y = cross(x, at);
        vec2 q = vec2(dot(v, x), dot(v, y)) / size;
        float r = length(q);
        if (dot(v, at) < 0.0 || r > 1.0) return c;
        float lit = smoothstep(-0.25, 0.75, dot(vec3(q, sqrt(1.0 - r * r)), normalize(vec3(0.75, 0.35, 0.45))));
        return mix(c, vec3(0.90, 0.88, 0.86) * (0.72 + 0.36 * noise(q * 3.0 + 9.0)), lit * 0.46 * smoothstep(1.0, 0.93, r));
      }
      void main() {
        vec3 v = normalize(d);
        float h = max(v.y, 0.0);
        float s = max(dot(v, uSun), 0.0), near_ = 0.5 + 0.5 * dot(normalize(v.xz + 1e-4), normalize(uSun.xz));
        // Clear air above, dust below: pale and golden around the sun, dull and faintly violet opposite.
        vec3 c = mix(vec3(0.66, 0.65, 0.63), vec3(0.185, 0.315, 0.50), smoothstep(0.02, 0.70, h));
        vec3 low = mix(vec3(0.800, 0.680, 0.570), vec3(0.965, 0.800, 0.595), near_ * near_);
        c = mix(c, low, exp(-h * 6.4) * 0.97);
        if (s > 0.6) c += vec3(1.0, 0.76, 0.46) * (pow(s, 2600.0) * 14.0 + pow(s, 260.0) * 0.55 + pow(s, 14.0) * 0.30);
        c = moon(c, v, normalize(vec3(0.80, 0.30, 0.52)), 0.052);
        c = moon(c, v, normalize(vec3(0.62, 0.42, 0.66)), 0.024);
        // High veils of dust drawn out by the wind.
        if (uFine > 0.5) {
        vec2 q = mat2(0.877, 0.480, -0.480, 0.877) * v.xz / (h + 0.55) * vec2(1.7, 2.5) + vec2(uTime * 0.004, 0.0);
        q += (vec2(noise(q * 0.8), noise(q * 0.8 + 9.0)) - 0.5) * 1.5;
        float veil = noise(q) * 0.48 + noise(q * 2.2) * 0.26 + noise(q * 4.7) * 0.16 + noise(q * vec2(7.0, 13.0)) * 0.10;
        c = mix(c, mix(vec3(0.80, 0.77, 0.75), vec3(1.0, 0.90, 0.76), near_), smoothstep(0.44, 0.92, veil) * smoothstep(0.05, 0.30, h) * 0.45);
        }
        c = mix(c, vec3(0.62, 0.38, 0.19), uDust);
        gl_FragColor = vec4(display(mix(c, vec3(0.004, 0.003, 0.001), uSonar)), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(4200, 32, 16), mat);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  return sky;
}

/** Low enough for long shadows, and across the wind so that slip faces lie in the shade. */
export const SUN = new THREE.Vector3(-0.72, 0.50, -0.34).normalize();

/** Small painted map for the Harkonnen HUD. */
export function bakeMap(width: number, height: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = width; c.height = height;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(width, height);
  for (let j = 0, i = 0; j < height; j++) {
    for (let k = 0; k < width; k++, i += 4) {
      const x = (k / width) * W, y = (j / height) * H;
      const light = (ground(x + 8, y + 8) - ground(x - 8, y - 8)) * 2.4;
      const rgb = rockDepth(x, y) > 0 ? [122, 78, 54] : [214, 156, 92];
      for (let a = 0; a < 3; a++) img.data[i + a] = rgb[a] + light;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  ctx.strokeStyle = "#2a1810";
  ctx.lineWidth = 1;
  for (const w of WALLS) {
    ctx.beginPath(); ctx.moveTo((w.x1 / W) * width, (w.y1 / H) * height); ctx.lineTo((w.x2 / W) * width, (w.y2 / H) * height); ctx.stroke();
  }
  return c;
}
