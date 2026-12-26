import * as THREE from "three";
import { H, W, ground, rockDepth } from "../../shared/map.ts";
import { surface } from "./relief.ts";
import { SUN, U } from "./terrain.ts";

/** Fixed pseudo-random numbers, so everybody sees the same stones. */
function dice(seed: number) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

const slope = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
function lay(o: THREE.Object3D, x: number, y: number, lift: number, turn: number) {
  slope.set(ground(x - 4, y) - ground(x + 4, y), 8, ground(x, y - 4) - ground(x, y + 4)).normalize();
  o.position.set(x, surface(x, y) + lift, y);
  o.quaternion.setFromUnitVectors(UP, slope).multiply(new THREE.Quaternion().setFromAxisAngle(UP, turn));
}

/** Knee-high stones and dry grass, too small to hide behind, gathered around the rocks. */
export function buildLitter(): THREE.Group {
  const group = new THREE.Group(), rnd = dice(4711), o = new THREE.Object3D(), c = new THREE.Color();
  const stone = new THREE.IcosahedronGeometry(1, 1), p = stone.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 0.8 + 0.22 * Math.sin(x * 4.1 + z * 2.7) + 0.14 * Math.sin(y * 5.3 + x * 3.3);
    p.setXYZ(i, x * k, y * k * 0.7, z * k);
  }
  stone.computeVertexNormals();
  // A tuft: a dozen thin blades leaning outwards.
  const blades: number[] = [];
  for (let i = 0; i < 12; i++) {
    const a = i * 2.4, lean = 0.5 + (i % 4) * 0.35, h = 2.6 + (i % 3) * 0.9, w = 0.13, cx = Math.cos(a), cz = Math.sin(a);
    blades.push(cx * 0.2 - cz * w, 0, cz * 0.2 + cx * w, cx * 0.2 + cz * w, 0, cz * 0.2 - cx * w, cx * (0.2 + lean), h, cz * (0.2 + lean));
  }
  const tuft = new THREE.BufferGeometry();
  tuft.setAttribute("position", new THREE.Float32BufferAttribute(blades, 3));
  tuft.setAttribute("normal", new THREE.Float32BufferAttribute(blades.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  const stoneSkin = new THREE.MeshLambertMaterial({ flatShading: true }), grass = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });

  // Tiles, so what lies behind the camera is not drawn.
  const tiles = new Map<string, { stones: THREE.Matrix4[]; tufts: THREE.Matrix4[] }>();
  for (let tries = 0, n = 0; tries < 60000 && n < 2600; tries++) {
    const x = 30 + rnd() * (W - 60), y = 30 + rnd() * (H - 60), d = rockDepth(x, y);
    if (d < -70 || d > 14 || rnd() > Math.exp(-Math.max(0, -d) / 26)) continue;
    const key = `${Math.floor((x / W) * 5)},${Math.floor((y / H) * 4)}`;
    let t = tiles.get(key);
    if (!t) tiles.set(key, (t = { stones: [], tufts: [] }));
    const isTuft = d < 0 && rnd() < 0.3, size = isTuft ? 0.8 + rnd() * 0.8 : 0.5 + rnd() ** 3 * 2.6;
    lay(o, x, y, isTuft ? -0.2 : size * 0.12, rnd() * 6.3);
    o.scale.set(size, size * (0.7 + rnd() * 0.5), size);
    o.updateMatrix();
    (isTuft ? t.tufts : t.stones).push(o.matrix.clone());
    n++;
  }
  const place = (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], a: number, b: number) => {
    if (!list.length) return;
    const m = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((x, i) => { m.setMatrixAt(i, x); m.setColorAt(i, c.set(a).lerp(new THREE.Color(b), rnd())); });
    m.receiveShadow = true;
    m.computeBoundingSphere();
    group.add(m);
  };
  for (const t of tiles.values()) { place(stone, stoneSkin, t.stones, 0x6b4a35, 0x9a7657); place(tuft, grass, t.tufts, 0x8f7a42, 0xb59a58); }
  return group;
}

const MAX = 700;

/** Footprints and scorched sand: flat marks that the wind fills up again. */
export class Prints {
  readonly mesh: THREE.InstancedMesh;
  private info = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  private next = 0;
  private o = new THREE.Object3D();

  constructor() {
    const quad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    quad.setAttribute("info", this.info);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6,
      uniforms: { uTime: U.uTime, uSonar: U.uSonar, uSun: { value: SUN } },
      vertexShader: `attribute vec4 info; varying vec2 q, vSun; varying vec4 vI; uniform vec3 uSun;
        void main() {
          q = position.xz * 2.0; vI = info;
          vSun = vec2(dot(normalize(instanceMatrix[0].xyz), uSun), dot(normalize(instanceMatrix[2].xyz), uSun));
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying vec2 q, vSun; varying vec4 vI; uniform float uTime, uSonar;
        // How deep the sand is pressed in, with a low rim where it was pushed aside.
        float depth(vec2 q) {
          if (vI.z < 0.5) {
            float d = min(length((q - vec2(0.24, 0.0)) / vec2(0.56, 0.62)), length((q + vec2(0.52, 0.0)) / vec2(0.32, 0.48)));
            return 1.0 - smoothstep(0.62, 1.0, d) - 0.35 * smoothstep(0.95, 1.12, d) * (1.0 - smoothstep(1.12, 1.45, d));
          }
          float a = atan(q.y, q.x), d = length(q) + 0.05 * sin(a * 5.0 + vI.x) + 0.03 * sin(a * 11.0 + vI.x * 2.0);
          return (1.0 - smoothstep(0.05, 0.52, d)) - 0.5 * smoothstep(0.44, 0.60, d) * (1.0 - smoothstep(0.60, 0.95, d));
        }
        void main() {
          float age = (uTime - vI.x) / max(vI.y, 0.01);
          if (age < 0.0 || age > 1.0 || uSonar > 0.5) discard;
          float e = 0.09, here = depth(q), scorch = step(0.5, vI.z);
          // The wall towards the sun lies in the shade, the one across from it is lit.
          float shade = (depth(q - vec2(e, 0.0)) - depth(q + vec2(e, 0.0))) * vSun.x + (depth(q - vec2(0.0, e)) - depth(q + vec2(0.0, e))) * vSun.y;
          float dark = max(-shade, 0.0) * 1.1 + max(here, 0.0) * mix(0.34, 0.45, scorch), light = max(shade, 0.0) * 0.75;
          // Soot over the crater, thinning out in rays.
          float a = atan(q.y, q.x), soot = scorch * 0.55 * (1.0 - smoothstep(0.1, 0.95, length(q) + 0.10 * sin(a * 9.0 + vI.x) + 0.07 * sin(a * 23.0)));
          dark = 1.0 - (1.0 - min(dark, 0.9)) * (1.0 - soot);
          vec3 c = mix(mix(vec3(0.17, 0.085, 0.040), vec3(0.03, 0.018, 0.012), scorch * step(light, dark)), vec3(1.0, 0.82, 0.58), step(dark, light));
          gl_FragColor = vec4(c, clamp(max(dark, light), 0.0, 1.0) * vI.w * (1.0 - age * age) * (1.0 - smoothstep(0.86, 1.0, max(abs(q.x), abs(q.y)))));
        }`,
    });
    this.mesh = new THREE.InstancedMesh(quad, mat, MAX);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.clear();
  }

  add(x: number, y: number, turn: number, length: number, width: number, now: number, life: number, scorch: boolean, strength: number) {
    lay(this.o, x, y, 0.35, -turn);
    this.o.scale.set(length, 1, width);
    this.o.updateMatrix();
    this.mesh.setMatrixAt(this.next, this.o.matrix);
    this.info.setXYZW(this.next, now, life, scorch ? 1 : 0, strength);
    this.next = (this.next + 1) % MAX;
    this.mesh.instanceMatrix.needsUpdate = this.info.needsUpdate = true;
  }

  clear() { (this.info.array as Float32Array).fill(-1e6); this.info.needsUpdate = true; }
}
