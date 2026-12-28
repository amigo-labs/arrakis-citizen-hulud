import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { ground } from "../../shared/map.ts";
import type { Clay } from "./sculpt.ts";
import { U } from "./terrain.ts";

export type V3 = [number, number, number];

/** How a surface looks: colour, roughness (cloth from 0.88), metalness, glow, skin, and one of cloth sway or panel seams of the given size. */
export interface Look { c: number; skin?: boolean; r?: number; m?: number; glow?: number; sway?: number; panel?: number }

/** Small things get by with fewer triangles. */
const spheres = ([[8, 6], [12, 9], [20, 14]] as const).map(([w, h]) => new THREE.SphereGeometry(1, w, h));
const rounded = new Map<string, THREE.BufferGeometry>();
const BLOCK = new THREE.BoxGeometry(1, 1, 1), PEBBLE = new THREE.SphereGeometry(1, 6, 4);
const UP = new THREE.Vector3(0, 1, 0);

/** Which bones move a point, as pairs of bone and share that add up to 1; at most four pairs. */
export type Weigh = (x: number, y: number, z: number) => number[];
interface Joint { weigh: Weigh; at: V3 }

/**
 * Collects many small shapes and bakes them into one geometry with one material, so a richly detailed model costs
 * a single draw call per moving part. Models look along +x, y is up, +z is their right side.
 */
export class Kit {
  private parts: THREE.BufferGeometry[] = [];
  private pieces: { clay: Clay; joint: Joint | null }[] = [];
  private joint: Joint | null = null;
  /** Coarse kits build the same model for the distance with a fraction of the triangles. */
  constructor(private coarse = false) {}

  add(geo: THREE.BufferGeometry, look: Look, at: V3 = [0, 0, 0], turn: V3 = [0, 0, 0], size: V3 = [1, 1, 1]) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), new THREE.Vector3(...size));
    return this.put(geo, look, m);
  }

  /** Sculpted pieces, already coloured vertex by vertex. They take time and are worked out by `finish`. */
  clay(...pieces: Clay[]) { for (const clay of pieces) this.pieces.push({ clay, joint: this.joint }); return this; }
  /** Everything that follows hangs on the skeleton: moved to `at` and weighed point by point. */
  on(weigh: Weigh, at: V3 = [0, 0, 0]) { this.joint = { weigh, at }; return this; }
  get heavy() { return this.pieces.length > 0; }

  private put(geo: THREE.BufferGeometry, look: Look, m: THREE.Matrix4) {
    const painted = "color" in geo.attributes;
    const g = geo.clone();
    if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
    for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal" && !(painted && name === "color")) g.deleteAttribute(name);
    g.clearGroups();
    g.applyMatrix4(m);
    if (this.joint) this.hang(g, this.joint);
    const n = g.attributes.position.count, c = new THREE.Color(look.c);
    const color = new Float32Array(n * 3), surf = new Float32Array(n * 4);
    const s = [look.r ?? 0.7, look.m ?? 0, look.skin ? -1 : look.glow ?? 0, look.panel ? -look.panel : 0];
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!;
    for (let i = 0; i < n; i++) {
      if (!painted) color.set([c.r, c.g, c.b], i * 3);
      // Cloth hangs still at its upper edge and moves most at its hem.
      if (look.sway) s[3] = look.sway * ((max.y - g.attributes.position.getY(i)) / Math.max(0.01, max.y - min.y));
      surf.set(s, i * 4);
    }
    if (!painted) g.setAttribute("color", new THREE.BufferAttribute(color, 3));
    g.setAttribute("surf", new THREE.BufferAttribute(surf, 4));
    this.parts.push(g);
    return this;
  }

  private hang(g: THREE.BufferGeometry, { weigh, at }: Joint) {
    g.translate(...at);
    const p = g.attributes.position, index = new Uint16Array(p.count * 4), weight = new Float32Array(p.count * 4);
    for (let i = 0; i < p.count; i++) {
      const w = weigh(p.getX(i), p.getY(i), p.getZ(i));
      for (let j = 0; j < w.length; j += 2) { index[i * 4 + j / 2] = w[j]; weight[i * 4 + j / 2] = w[j + 1]; }
    }
    g.setAttribute("skinIndex", new THREE.BufferAttribute(index, 4));
    g.setAttribute("skinWeight", new THREE.BufferAttribute(weight, 4));
  }

  /** Box with softened edges; `soft` is the edge radius. */
  box(look: Look, size: V3, at: V3, turn?: V3, soft = Math.min(...size) * 0.22) {
    if (this.coarse) return this.add(BLOCK, look, at, turn, size);
    const key = [...size, soft].join();
    let g = rounded.get(key);
    if (!g) rounded.set(key, (g = new RoundedBoxGeometry(...size, Math.min(...size) < 1.2 ? 1 : 2, soft)));
    return this.add(g, look, at, turn);
  }
  ball(look: Look, size: V3 | number, at: V3, turn?: V3) {
    const s: V3 = typeof size === "number" ? [size, size, size] : size, big = Math.max(...s);
    if (this.coarse) return big < 0.2 ? this : this.add(PEBBLE, look, at, turn, s);
    return this.add(spheres[big < 0.6 ? 0 : big < 1.6 ? 1 : 2], look, at, turn, s);
  }
  /** Upright cylinder or cone. */
  tube(look: Look, top: number, bottom: number, height: number, at: V3, turn?: V3, sides = Math.max(top, bottom) < 0.5 ? 8 : 16) {
    return this.add(new THREE.CylinderGeometry(top, bottom, height, this.coarse ? Math.min(6, sides) : sides), look, at, turn);
  }
  /** Ring around the y axis; a partial arc is centred on +x when `from` is half of it. */
  ring(look: Look, radius: number, thick: number, at: V3, turn: V3 = [0, 0, 0], size: V3 = [1, 1, 1], arc = Math.PI * 2, from = 0) {
    const g = new THREE.TorusGeometry(radius, thick, this.coarse ? 3 : thick < 0.25 ? 5 : 7, this.coarse ? 8 : radius < 2.5 ? 18 : 32, arc);
    g.rotateX(Math.PI / 2).rotateY(from);
    return this.add(g, look, at, turn, size);
  }
  /** Tapered limb between two points with rounded ends. */
  limb(look: Look, a: V3, b: V3, ra: number, rb = ra, sides = ra < 0.4 ? 7 : 11) {
    const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b), d = to.clone().sub(from), len = d.length();
    const m = new THREE.Matrix4().compose(from.clone().addScaledVector(d, 0.5), new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()), new THREE.Vector3(1, 1, 1));
    this.put(new THREE.CylinderGeometry(rb, ra, len, this.coarse ? 5 : sides, 1, !this.coarse), look, m);
    if (this.coarse) return this;
    return this.ball(look, ra, a).ball(look, rb, b);
  }
  /** Bent pipe or hose through several points. */
  hose(look: Look, radius: number, points: V3[]) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    return this.add(new THREE.TubeGeometry(curve, points.length * (this.coarse ? 1 : 3), radius, this.coarse ? 3 : radius < 0.3 ? 5 : 8), look);
  }
  /** Turned shape: outline as [radius, height] pairs from bottom to top. */
  lathe(look: Look, outline: [number, number][], at: V3, turn?: V3, size?: V3, sides = 24, from = 0, arc = Math.PI * 2) {
    return this.add(new THREE.LatheGeometry(outline.map(([r, h]) => new THREE.Vector2(r, h)), this.coarse ? Math.min(8, sides) : sides, from, arc), look, at, turn, size);
  }
  /** Flat outline in the x-y plane, thickened along z. */
  plate(look: Look, outline: [number, number][], thick: number, at: V3, turn?: V3) {
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y))), { depth: thick, bevelEnabled: !this.coarse, bevelSize: thick * 0.25, bevelThickness: thick * 0.25, bevelSegments: 1 });
    g.translate(0, 0, -thick / 2);
    return this.add(g, look, at, turn);
  }
  /** The same on the left (-1) and on the right (1). */
  both(build: (side: number) => void) { build(-1); build(1); return this; }

  *finish(): Generator<void, THREE.BufferGeometry> {
    for (const { clay, joint } of this.pieces) {
      const g = yield* clay.build(this.coarse);
      this.joint = joint;
      this.put(g, clay.look, new THREE.Matrix4());
    }
    this.pieces = [];
    const g = mergeGeometries(this.parts);
    for (const p of this.parts) p.dispose();
    this.parts = [];
    g.computeBoundingSphere();
    return g;
  }
}

/** The one material of all models: vertex colours plus procedural wear, dust, seams, glow and wind. */
export const finish = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide });
finish.customProgramCacheKey = () => "kit";
finish.onBeforeCompile = (s) => {
  s.uniforms.uTime = U.uTime;
  s.uniforms.uFine = U.uFine;
  s.vertexShader = s.vertexShader
    .replace("#include <common>", `#include <common>
      attribute vec4 surf; uniform float uTime;
      varying vec4 vS; varying vec3 vO, vON; varying mat3 vTurn;`)
    .replace("#include <begin_vertex>", `#include <begin_vertex>
      vS = surf; vO = position; vON = normal; vTurn = normalMatrix;
      #ifdef USE_SKINNING
        vTurn = normalMatrix * mat3(bindMatrixInverse * (skinWeight.x * boneMatX + skinWeight.y * boneMatY + skinWeight.z * boneMatZ + skinWeight.w * boneMatW) * bindMatrix);
      #endif
      if (surf.w > 0.0) {
        float gust = uTime * 4.3 + position.y * 0.55 + modelMatrix[3].x * 0.1;
        transformed.x += (sin(gust) + 0.5 * sin(gust * 2.3 + position.z)) * 0.5 * surf.w;
        transformed.z += sin(gust * 1.4 + position.x) * 0.4 * surf.w;
      }`);
  s.fragmentShader = s.fragmentShader
    .replace("#include <common>", `#include <common>
      uniform float uFine; varying vec4 vS; varying vec3 vO, vON; varying mat3 vTurn;
      float h3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
      float n3(vec3 p) {
        vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + 1.0), f.x), f.y), f.z);
      }
      // Fine relief: woven threads and creases, pores, or dents and hammering.
      float relief(vec3 p) {
        if (vS.z < -0.5) return n3(p * 15.0) * 0.010 + n3(p * 5.0) * 0.012;
        if (vS.x > 0.88) return sin((p.x + p.z) * 60.0) * sin(p.y * 70.0) * 0.0011 + n3(p * vec3(3.0, 1.6, 3.0)) * 0.07 + n3(p * 9.0) * 0.012;
        return n3(p * 2.4) * 0.018 + n3(p * 11.0) * 0.006;
      }`)
    .replace("#include <color_fragment>", `#include <color_fragment>
      float cell = max(1.0, -vS.w);
      float coarse = 0.5, fine = 0.5;
      if (uFine > 0.5) { coarse = n3(vO * (vS.w < 0.0 ? 0.16 : 0.55) + 11.0); fine = n3(vO * (vS.w < 0.0 ? 0.9 : 3.1)); }
      float wear = coarse * 0.6 + fine * 0.4, solid = 1.0 - step(0.01, vS.z), skin = step(vS.z, -0.5);
      float seam = 1.0;
      diffuseColor.rgb *= mix(1.0, mix(0.72 + 0.56 * wear, 0.9 + 0.2 * wear, skin), solid);
      if (vS.w < 0.0) {
        vec3 a = abs(vON);
        vec2 q = (a.y > a.x && a.y > a.z ? vO.xz : a.x > a.z ? vO.zy : vO.xy) / vec2(cell * 1.45, cell);
        vec2 e = min(fract(q), 1.0 - fract(q)) * vec2(cell * 1.45, cell);
        float w = max(0.12, fwidth(vO.x) + fwidth(vO.y) + fwidth(vO.z));
        seam = smoothstep(0.05, 0.05 + w, min(e.x, e.y));
        diffuseColor.rgb *= (0.88 + 0.24 * h3(vec3(floor(q), 7.0))) * mix(0.45, 1.0, seam);
      }
      // Wind-blown sand settles on everything that faces up.
      float dust = smoothstep(0.35, 0.95, inverseTransformDirection(vTurn * vON, viewMatrix).y) * smoothstep(0.35, 0.75, wear) * mix(0.34, 0.08, skin) * solid;
      // Bare streaks where paint and polish have been scratched.
      if (uFine > 0.5 && vS.y > 0.2) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.29, 0.28), smoothstep(0.78, 0.9, n3(vO * vec3(1.1, 9.0, 4.6))) * 0.16);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.33, 0.15), dust);`)
    .replace("#include <roughnessmap_fragment>", "float roughnessFactor = clamp(vS.x + (wear - 0.5) * 0.35 + dust, 0.08, 1.0);")
    .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vS.y * (1.0 - dust);")
    .replace("#include <normal_fragment_maps>", `
      if (uFine > 0.5 && vS.z <= 0.0) {
        // Threads finer than a pixel would only flicker.
        float near = 1.0 - smoothstep(0.03, 0.14, length(fwidth(vO)));
        if (near > 0.0) {
          const vec2 e = vec2(0.012, 0.0);
          float at = relief(vO);
          vec3 slope = vec3(relief(vO + e.xyy), relief(vO + e.yxy), relief(vO + e.yyx)) - at;
          normal = normalize(normal - normalize(vTurn[0]) * slope.x / e.x * near - normalize(vTurn[1]) * slope.y / e.x * near - normalize(vTurn[2]) * slope.z / e.x * near);
        }
      }`)
    .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += diffuseColor.rgb * max(0.0, vS.z);")
    .replace("#include <opaque_fragment>", `
      // Light travels a little way through skin and reddens where it comes out.
      if (skin > 0.5) outgoingLight += diffuseColor.rgb * vec3(0.16, 0.07, 0.04) * (0.5 + pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.0));
      #include <opaque_fragment>`);
};

const cache = new Map<string, THREE.BufferGeometry>();
/** Sculpted models still in the making, and the meshes that wait for them with their simpler version. */
interface Job { key: string; steps: Generator<void, THREE.BufferGeometry>; waiting: THREE.Mesh[] }
const jobs: Job[] = [];

/** Set in the thread of `smith.ts`: gets every model that is ready. */
export const sink: { send: ((key: string, geometry: THREE.BufferGeometry) => void) | null } = { send: null };
function store(key: string, g: THREE.BufferGeometry) { cache.set(key, g); sink.send?.(key, g); return g; }

/** A geometry on its way between threads. */
interface Parcel { key: string; sphere: [number, number, number, number]; parts: { name: string; size: number; array: THREE.TypedArray }[] }
export function parcel(key: string, g: THREE.BufferGeometry): Parcel {
  const { center: c, radius } = g.boundingSphere!;
  const parts = Object.entries(g.attributes).map(([name, a]) => ({ name, size: a.itemSize, array: a.array as THREE.TypedArray }));
  if (g.index) parts.push({ name: "", size: 1, array: g.index.array as THREE.TypedArray });
  return { key, sphere: [c.x, c.y, c.z, radius], parts };
}
export function unwrap({ sphere: [x, y, z, r], parts }: Parcel): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const { name, size, array } of parts) {
    if (name) g.setAttribute(name, new THREE.BufferAttribute(array, size)); else g.setIndex(new THREE.BufferAttribute(array, 1));
  }
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, y, z), r);
  return g;
}

const inbox: Parcel[] = [];
let smith: Worker | null = null;
/** Starts the thread that makes the models. Where that fails, `work` makes them between the frames as before. */
export function hire() {
  const quit = () => { smith?.terminate(); smith = null; };
  try {
    smith = new Worker("/smith.js", { type: "module" });
    smith.onmessage = (e: MessageEvent<Parcel | null>) => { if (e.data) inbox.push(e.data); else quit(); };
    smith.onerror = quit;
  } catch { quit(); }
}

function complete(steps: Generator<void, THREE.BufferGeometry>) { let r = steps.next(); while (!r.done) r = steps.next(); return r.value; }

/** Geometry for a mesh; fine sculptures are only ordered here and `work` delivers them. */
function bake(name: string, build: (k: Kit) => void, coarse: boolean, to: THREE.Mesh | null): THREE.BufferGeometry {
  const key = coarse ? `${name}~` : name;
  let g = cache.get(key);
  if (g) return g;
  let job = coarse ? undefined : jobs.find((j) => j.key === key);
  if (!job) {
    const k = new Kit(coarse);
    build(k);
    if (coarse || !k.heavy) { return store(key, complete(k.finish())); }
    // The latest order comes first: it is what the player is looking at.
    jobs.unshift((job = { key, steps: k.finish(), waiting: [] }));
  }
  if (to && !job.waiting.includes(to)) job.waiting.push(to);
  return bake(name, build, true, null);
}

/** Spends up to `ms` milliseconds on models in the making; returns whether some are left. */
export function work(ms: number): boolean {
  // Few at a time, because each one still has to travel to the graphics card.
  for (let i = 0; i < 3 && inbox.length; i++) {
    const p = inbox.shift()!, at = jobs.findIndex((j) => j.key === p.key);
    if (cache.has(p.key)) continue;
    const g = store(p.key, unwrap(p));
    if (at >= 0) for (const m of jobs.splice(at, 1)[0].waiting) if (!m.userData.coarse) m.geometry = g;
  }
  if (smith || inbox.length) return true;
  const end = performance.now() + ms;
  while (jobs.length && performance.now() < end) {
    const job = jobs[0], r = job.steps.next();
    if (!r.done) continue;
    store(job.key, r.value);
    jobs.shift();
    for (const m of job.waiting) if (!m.userData.coarse) m.geometry = r.value;
  }
  return jobs.length > 0;
}

/** Mesh from a kit that is baked once and shared by everything built under the same name. */
export function mesh(to: THREE.Object3D, name: string, build: (k: Kit) => void): THREE.Mesh { return dress(new THREE.Mesh(undefined, finish), to, name, build); }

/** The same for a mesh that bends with its bones. `rest` says where each bone sits in the model as it was built. */
export function skin(to: THREE.Object3D, name: string, bones: THREE.Bone[], rest: V3[], build: (k: Kit) => void): THREE.SkinnedMesh {
  const m = dress(new THREE.SkinnedMesh(undefined, finish), to, name, build);
  m.bind(new THREE.Skeleton(bones, rest.map(([x, y, z]) => new THREE.Matrix4().makeTranslation(-x, -y, -z))), new THREE.Matrix4());
  // Generous, so that no pose leaves it; measuring every point would cost far more.
  m.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 18);
  return m;
}

function dress<T extends THREE.Mesh>(m: T, to: THREE.Object3D, name: string, build: (k: Kit) => void): T {
  m.geometry = bake(name, build, false, m);
  m.userData = { solid: finish, coarse: false, bake: (coarse: boolean) => bake(name, build, coarse, m) };
  m.castShadow = m.receiveShadow = true;
  to.add(m);
  return m;
}
/** Switches a whole model between its close and its distant version. */
export function coarsen(root: THREE.Object3D, coarse: boolean) {
  if (!!root.userData.coarse === coarse) return;
  root.userData.coarse = coarse;
  root.traverse((o) => { if (o instanceof THREE.Mesh && o.userData.bake) { o.userData.coarse = coarse; o.geometry = o.userData.bake(coarse); } });
}

export function bone(to: THREE.Object3D, x: number, y: number, z: number) {
  const b = new THREE.Bone();
  b.position.set(x, y, z);
  to.add(b);
  return b;
}
export function pivot(to: THREE.Object3D, x: number, y: number, z: number) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  to.add(g);
  return g;
}

const BLOB = new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2);
const SHADE = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
  vertexShader: "varying vec2 q; void main() { q = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
  fragmentShader: "varying vec2 q; void main() { float k = 1.0 - min(1.0, length(q)); gl_FragColor = vec4(0.09, 0.035, 0.012, 0.6 * k * k * (3.0 - 2.0 * k)); }",
});
const slope = new THREE.Vector3();

/** Soft shade where something touches the sand. It ties figures to the ground, even with shadows switched off. */
export function contact(to: THREE.Object3D, radius: number): THREE.Mesh {
  const m = new THREE.Mesh(BLOB, SHADE);
  m.scale.set(radius, 1, radius);
  m.renderOrder = 1;
  to.add(m);
  return m;
}
/** Lays the shade on the slope below its owner; it fades out by shrinking as the owner rises. */
export function settle(m: THREE.Mesh, x: number, y: number, z: number, radius: number) {
  const g = ground(x, y), k = 1 - (z - g) / 60;
  m.visible = k > 0.1;
  if (!m.visible) return;
  slope.set(ground(x - 5, y) - ground(x + 5, y), 10, ground(x, y - 5) - ground(x, y + 5)).normalize();
  m.quaternion.setFromUnitVectors(UP, slope);
  m.position.y = g - z + 0.5;
  m.scale.set(radius * k, 1, radius * k);
}
