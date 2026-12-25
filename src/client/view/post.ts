import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { Light } from "./light.ts";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";

/** 1 while the scene is drawn into a high-range buffer and finished afterwards. */
export const uPost = { value: 0 };
export const EXPOSURE = 0.95;

const inverse = (m: number[]) => new THREE.Matrix3().fromArray(m).invert().toArray().map((v) => v.toFixed(6)).join(", ");

/**
 * Sky, particles and shields choose their colours as they appear on screen. When the finishing pass applies film
 * tones to everything, `display` undoes them beforehand, so both paths look alike; values above 1 glow.
 */
export const DISPLAY = /* glsl */ `
uniform float uPost;
vec3 display(vec3 c) {
  float top = max(c.r, max(c.g, c.b)), over = max(0.0, top - 0.96);
  // Bright colours keep their hue and only slowly turn white.
  if (over > 0.0) c = mix(c * 0.96 / top, vec3(0.96), min(0.6, over * 0.25));
  if (uPost < 0.5) return c;
  vec3 y = clamp(mat3(${inverse([1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602])}) * c, 0.0, 0.97);
  vec3 a = 1.0 - 0.983729 * y, b = 0.0245786 - 0.432951 * y, d = 0.000090537 + 0.238081 * y;
  vec3 v = (sqrt(b * b + 4.0 * a * d) - b) / (2.0 * a);
  return max(mat3(${inverse([0.59719, 0.076, 0.0284, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777])}) * v, 0.0) * ${(0.6 / EXPOSURE).toFixed(6)} * (1.0 + over);
}`;

/** Shade in corners, light in the dust, glow around bright things, film tones, a warm grade and a soft vignette. Used at high quality only. */
export class Finish {
  private composer: EffectComposer;

  constructor(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, sun: THREE.DirectionalLight, sonar: { value: number }) {
    this.composer = new EffectComposer(gl, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(4, 4) }));
    this.composer.addPass(new RenderPass(scene, camera));
    this.composer.addPass(new Light(camera, sun, sonar));
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(4, 4), 0.32, 0.55, 1.7));
    const grade = new ShaderPass(new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null } },
      vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: `
        varying vec2 vUv; uniform sampler2D tDiffuse;
        void main() {
          gl_FragColor = vec4(texture2D(tDiffuse, vUv).rgb, 1.0);
          #include <tonemapping_fragment>
          vec3 c = gl_FragColor.rgb;
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          // Cool shadows against warm light, a little more depth and colour.
          c = mix(vec3(l), c, 1.07) * mix(vec3(0.93, 0.98, 1.08), vec3(1.02, 1.0, 0.97), smoothstep(0.0, 0.45, l));
          c = mix(c, c * c * (3.0 - 2.0 * c), 0.14);
          vec2 q = vUv - 0.5;
          c *= 1.0 - 0.3 * smoothstep(0.12, 0.62, dot(q, q) * 1.25);
          gl_FragColor = vec4(max(c, 0.0), 1.0);
          #include <colorspace_fragment>
          // Breaks up banding in the sky.
          gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
        }`,
    }));
    this.composer.addPass(grade);
  }

  resize(width: number, height: number, ratio: number) {
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(width, height);
  }
  render() { this.composer.render(); }
}
