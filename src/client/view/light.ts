import * as THREE from "three";
import { FullScreenQuad, Pass } from "three/examples/jsm/postprocessing/Pass.js";
import { SUN } from "./terrain.ts";

const UV = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
const DEPTH = /* glsl */ `
varying vec2 vUv; uniform highp sampler2D tDepth; uniform mat4 uUnproject; uniform vec2 uRange;
float away(float d) { return uRange.x * uRange.y / (uRange.y - d * (uRange.y - uRange.x)); }
vec3 spot(vec2 uv) {
  float d = texture2D(tDepth, uv).r;
  vec4 p = uUnproject * vec4(vec3(uv, d) * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`;

/** Clouds of dust that catch the light: x, y (up), z in Three.js axes and radius, plus how dense each is. */
export const DUST = { at: [0, 1, 2].map(() => new THREE.Vector4(0, 0, 0, 1)), dense: [0, 0, 0] };

/**
 * Works on the depth of the finished picture: corners and the ground under things get darker (ambient occlusion, after
 * GTAO), and sunlight becomes visible in the dust, with the shadows of rocks, walls and the worm cut into it.
 * Both are computed at half size and smoothed on the way up. High quality only.
 */
export class Light extends Pass {
  private half = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
  private quad = new FullScreenQuad();
  private probe: THREE.ShaderMaterial;
  private blend: THREE.ShaderMaterial;

  constructor(private camera: THREE.PerspectiveCamera, private sun: THREE.DirectionalLight, sonar: { value: number }) {
    super();
    const shared = { tDepth: { value: null }, uUnproject: { value: new THREE.Matrix4() }, uRange: { value: new THREE.Vector2() } };
    this.probe = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: {
        ...shared, tShadow: { value: null }, uWorld: { value: new THREE.Matrix4() }, uShadow: { value: new THREE.Matrix4() }, uSun: { value: new THREE.Vector3() },
        uScale: { value: 1 }, uTexel: { value: new THREE.Vector2() }, uSonar: sonar, uDust: { value: DUST.at }, uDense: { value: DUST.dense },
      },
      vertexShader: UV,
      fragmentShader: `${DEPTH}
        uniform highp sampler2DShadow tShadow; uniform mat4 uWorld, uShadow; uniform vec3 uSun; uniform float uScale, uSonar, uDense[3]; uniform vec2 uTexel; uniform vec4 uDust[3];
        const float REACH = 15.0;
        float corner(vec3 p, vec3 n, float turn) {
          // In each of three slices the horizon on both sides tells how much of the sky is left.
          float size = REACH * uScale / -p.z;
          if (size < uTexel.y * 2.0) return 1.0;
          size = min(size, 0.22);
          vec3 v = normalize(-p);
          float open = 0.0;
          for (int s = 0; s < 3; s++) {
            float a = (float(s) + turn) * 1.0471976;
            vec2 way = vec2(cos(a), sin(a));
            vec3 across = normalize(cross(vec3(way, 0.0), v)), along = cross(v, across);
            vec3 flat_ = n - across * dot(n, across);
            float len = length(flat_), tilt = atan(dot(flat_, along), dot(flat_, v));
            vec2 high = vec2(-1.0);
            for (int i = 0; i < 4; i++) {
              float r = (float(i) + fract(turn * 7.0 + float(i) * 0.618)) / 4.0; r = r * r * size + uTexel.y * 1.5;
              vec2 o = way * vec2(uTexel.x / uTexel.y, 1.0) * r;
              vec3 l = spot(vUv + o) - p, m = spot(vUv - o) - p;
              float dl = length(l), dm = length(m);
              high.x = max(high.x, mix(dot(l, v) / dl, -1.0, smoothstep(REACH * 0.5, REACH, dl)));
              high.y = max(high.y, mix(dot(m, v) / dm, -1.0, smoothstep(REACH * 0.5, REACH, dm)));
            }
            float h1 = tilt + min(acos(clamp(high.x, -1.0, 1.0)) - tilt, 1.5707963), h2 = tilt + max(-acos(clamp(high.y, -1.0, 1.0)) - tilt, -1.5707963);
            float c = cos(tilt), q = sin(tilt);
            open += len * 0.25 * (-cos(2.0 * h1 - tilt) + c + 2.0 * h1 * q - cos(2.0 * h2 - tilt) + c + 2.0 * h2 * q);
          }
          return clamp(open / 3.0, 0.0, 1.0);
        }
        void main() {
          float d = texture2D(tDepth, vUv).r, far = away(d);
          vec3 p = spot(vUv);
          float g = grain(gl_FragCoord.xy), ao = 1.0;
          if (d < 1.0 && far < 620.0 && uSonar < 0.9) {
            vec2 t = uTexel;
            vec3 r = spot(vUv + vec2(t.x, 0.0)) - p, l = p - spot(vUv - vec2(t.x, 0.0)), u = spot(vUv + vec2(0.0, t.y)) - p, b = p - spot(vUv - vec2(0.0, t.y));
            vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(b.z) ? u : b));
            ao = mix(corner(p, n, g), 1.0, smoothstep(360.0, 620.0, far));
          }
          // Along the view ray: how much dust is lit, and how much would be without any shadow.
          vec3 eye = cameraPosition, ray = (uWorld * vec4(p, 1.0)).xyz - eye;
          float len = length(ray), end = min(len, 420.0), stride = end / 14.0, lit = 0.0;
          ray /= len;
          if (uSonar < 0.9) for (int i = 0; i < 14; i++) {
            vec3 q = eye + ray * (float(i) + g) * stride;
            float dust = 0.00009 * exp(-max(q.y - 20.0, 0.0) / 55.0);
            for (int j = 0; j < 3; j++) {
              float s = distance(q, uDust[j].xyz) / uDust[j].w;
              dust += uDense[j] * (1.0 - smoothstep(0.35, 1.0, s));
            }
            vec3 at = (uShadow * vec4(q, 1.0)).xyz;
            float sun = all(greaterThan(at, vec3(0.0))) && all(lessThan(at, vec3(1.0))) ? texture(tShadow, at) : 1.0;
            lit += sun * dust * stride;
          }
          float toward = dot(ray, uSun);
          // Dust scatters mostly forward, so the light shows best against the sun.
          lit *= 0.35 + 1.5 * pow(max(toward, 0.0), 4.0);
          gl_FragColor = vec4(ao, min(lit, 0.42), min(far, 9000.0), 1.0);
        }`,
    });
    this.blend = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: { ...shared, tDiffuse: { value: null }, tHalf: { value: this.half.texture }, uTexel: { value: new THREE.Vector2() }, uSonar: sonar },
      vertexShader: UV,
      fragmentShader: `${DEPTH}
        uniform sampler2D tDiffuse, tHalf; uniform vec2 uTexel; uniform float uSonar;
        void main() {
          vec3 c = texture2D(tDiffuse, vUv).rgb;
          float far = min(away(texture2D(tDepth, vUv).r), 9000.0);
          vec2 sum = vec2(0.0); float all_ = 0.0;
          for (int y = -2; y < 3; y++) for (int x = -2; x < 3; x++) {
            vec3 h = texture2D(tHalf, vUv + vec2(x, y) * uTexel).rgb;
            float w = exp(-abs(h.b - far) / (0.4 + far * 0.012)) * exp(-0.16 * float(x * x + y * y)) + 1e-5;
            sum += h.rg * w; all_ += w;
          }
          sum /= all_;
          float ao = mix(1.0, sum.x, 0.85 * (1.0 - uSonar)), light = sum.y * (1.0 - uSonar);
          // Sunlit and glowing surfaces lose less, and what bounces between warm walls stays warm.
          float bright = dot(c, vec3(0.2126, 0.7152, 0.0722));
          ao = mix(ao, 1.0, 0.45 * smoothstep(0.5, 1.6, bright));
          c *= mix(vec3(ao), vec3(1.0), (1.0 - ao) * vec3(0.30, 0.14, 0.05));
          gl_FragColor = vec4(mix(c, vec3(1.25, 0.88, 0.52), light), 1.0);
        }`,
    });
  }

  setSize(width: number, height: number) {
    const w = Math.max(1, Math.ceil(width / 2)), h = Math.max(1, Math.ceil(height / 2));
    this.half.setSize(w, h);
    for (const m of [this.probe, this.blend]) m.uniforms.uTexel.value.set(1 / w, 1 / h);
  }

  render(gl: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget) {
    const { probe, blend, camera, sun } = this, u = probe.uniforms, map = sun.shadow.map;
    u.tDepth.value = blend.uniforms.tDepth.value = read.depthTexture;
    u.uUnproject.value.copy(camera.projectionMatrixInverse);
    u.uRange.value.set(camera.near, camera.far);
    u.uWorld.value.copy(camera.matrixWorld);
    u.uScale.value = 0.5 / Math.tan((camera.fov * Math.PI) / 360);
    u.tShadow.value = map?.depthTexture ?? null;
    u.uShadow.value.copy(sun.shadow.matrix);
    u.uSun.value.copy(sun.position).sub(sun.target.position).normalize();
    blend.uniforms.tDiffuse.value = read.texture;
    if (map?.depthTexture) {
      this.quad.material = probe;
      gl.setRenderTarget(this.half);
      this.quad.render(gl);
    }
    this.quad.material = blend;
    gl.setRenderTarget(this.renderToScreen ? null : write);
    this.quad.render(gl);
  }
}

/** World units the soft edge may reach, and the depth of the sun's shadow box. */
const SOFT = `
if (shadowRadius > 1.5 && frustumTest) {
  // Soft shadows (after PCSS): sharp where a thing stands, softer the further the shadow falls.
  vec2 texel = 1.0 / shadowMapSize;
  float phi = interleavedGradientNoise(gl_FragCoord.xy) * PI2, near_ = 0.0, mid = 0.0, high = 0.0;
  for (int i = 0; i < 8; i++) {
    vec2 at = shadowCoord.xy + vogelDiskSample(i, 8, phi) * shadowRadius * texel;
    // The map can only be compared with; asking at three depths tells roughly how far away the blocker is.
    near_ += 1.0 - texture(shadowMap, vec3(at, shadowCoord.z));
    mid += 1.0 - texture(shadowMap, vec3(at, shadowCoord.z - 0.014));
    high += 1.0 - texture(shadowMap, vec3(at, shadowCoord.z - 0.042));
  }
  if (near_ > 0.01) {
    float gap = clamp((mid * 0.35 + high * 0.65) / near_, 0.0, 1.0), wide = mix(1.6, shadowRadius, gap);
    shadow = 0.0;
    for (int i = 0; i < 12; i++) shadow += texture(shadowMap, vec3(shadowCoord.xy + vogelDiskSample(i, 12, phi) * wide * texel, shadowCoord.z));
    shadow /= 12.0;
  }
} else `;

/** Teaches the built-in shadow filter soft edges; a shadow radius above 1.5 asks for them. */
export function softenShadows() {
  const chunk = THREE.ShaderChunk as Record<string, string>, src = chunk.shadowmap_pars_fragment;
  // The first of three filters is the one in use (PCF).
  const start = src.indexOf("float getShadow("), test = src.indexOf("if ( frustumTest ) {", start), end = src.indexOf("return mix( 1.0, shadow, shadowIntensity );", start);
  if (src.includes(SOFT)) return;
  if (start < 0 || test < 0 || end < test) { console.warn("Soft shadows: three.js has changed its shadow filter."); return; }
  // Shadows also fade out at the edge of the box instead of ending in a line.
  const fade = "vec2 rim = abs(shadowCoord.xy - 0.5) * 2.0;\nshadow = mix(shadow, 1.0, smoothstep(0.86, 0.99, max(rim.x, rim.y)));\n";
  chunk.shadowmap_pars_fragment = src.slice(0, test) + SOFT + src.slice(test, end) + fade + src.slice(end);
}

/**
 * Dusty air instead of the built-in fog: it thickens evenly with distance, lies in the hollows, and glows towards the sun.
 * `near` and `far` of the fog still say how far one can see, which the storm uses.
 */
export function thickenAir() {
  const chunk = THREE.ShaderChunk as Record<string, string>, sun = SUN.toArray().map((v) => v.toFixed(5)).join(", ");
  chunk.fog_pars_vertex = "#ifdef USE_FOG\n varying vec3 vFogAt;\n#endif";
  chunk.fog_vertex = "#ifdef USE_FOG\n vFogAt = mvPosition.xyz;\n#endif";
  chunk.fog_pars_fragment = "#ifdef USE_FOG\n uniform vec3 fogColor; varying vec3 vFogAt; uniform float fogNear, fogFar;\n#endif";
  chunk.fog_fragment = `#ifdef USE_FOG
    float fogLong = length(vFogAt);
    vec3 fogWay = (vec4(vFogAt / fogLong, 0.0) * viewMatrix).xyz;
    // Dust sinks: looking up or standing high there is less of it.
    float fogLow = exp(-max(0.0, cameraPosition.y + fogWay.y * fogLong * 0.5) / 260.0);
    float fogAmount = max(smoothstep(fogNear, fogFar, fogLong) * 0.96, 1.0 - exp(-pow(fogLong / (fogFar * 0.62), 1.15) * (0.35 + 0.65 * fogLow)));
    float fogSun = max(dot(fogWay, vec3(${sun})), 0.0);
    vec3 fogTint = fogColor * mix(vec3(0.90, 0.95, 1.08), vec3(1.30, 1.12, 0.86), 0.25 * fogSun + 0.75 * pow(fogSun, 6.0));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogTint, fogAmount);
  #endif`;
}
