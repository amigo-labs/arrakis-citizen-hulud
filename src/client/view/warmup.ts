import * as THREE from "three";

/** One way of drawing the scene: into a buffer that is finished afterwards or straight to the screen, with or without shadows. */
interface Way { level: number; at: number }

/**
 * Translates all shaders while the menu is open. A graphics driver needs up to a second for a large one, and otherwise the
 * game would stop at the first harvester, the first shot, or when the automatic graphics change the level.
 */
export class Warmup {
  private ways: Way[] = [];
  private buffer = new THREE.WebGLRenderTarget(1, 1);
  private samples: THREE.Object3D[] = [];
  private known = new Set<number>();

  /** `sample` makes one of everything that is not in the scene yet. It stays in memory, or its shaders would be dropped. */
  constructor(private gl: THREE.WebGLRenderer, private scene: THREE.Scene, private camera: THREE.Camera, private sun: THREE.Light, private sample: () => THREE.Object3D[]) {}

  /** Levels still to prepare, the one in use first. */
  want(levels: number[]) {
    for (const level of levels) if (!this.known.has(level)) { this.known.add(level); this.ways.push({ level, at: 0 }); }
  }

  /** One object per frame. `ready`: all models are made. `free`: the picture is drawn again right after this. */
  step(ready: boolean, free: boolean) {
    const way = this.ways[0];
    if (!way) return;
    if (ready && !this.samples.length) { this.samples = this.sample(); return; }
    const list = [...this.scene.children.filter((o) => !(o instanceof THREE.Light)), ...this.samples];
    if (way.at < list.length) return this.as(way.level, () => this.gl.compile(list[way.at++], this.camera, this.scene));
    // Shadows have shaders of their own, which only drawing translates.
    if (!this.samples.length || !free) return;
    this.as(way.level, () => this.show());
    this.ways.shift();
  }

  private as(level: number, work: () => void) {
    const shadow = this.sun.castShadow, target = this.gl.getRenderTarget();
    this.sun.castShadow = level > 0;
    this.gl.setRenderTarget(level === 2 ? this.buffer : null);
    try { work(); } finally { this.sun.castShadow = shadow; this.gl.setRenderTarget(target); }
  }

  /** Draws everything once, also what is hidden, empty or behind the camera. */
  private show() {
    const back: (() => void)[] = [];
    this.scene.add(...this.samples);
    this.scene.traverse((o) => {
      if (o instanceof THREE.Light) return;
      const { visible, frustumCulled } = o;
      o.visible = true; o.frustumCulled = false;
      back.push(() => { o.visible = visible; o.frustumCulled = frustumCulled; });
      if (o instanceof THREE.InstancedMesh && o.count === 0) { o.count = 1; back.push(() => { o.count = 0; }); }
    });
    try { this.gl.render(this.scene, this.camera); } finally {
      for (const undo of back) undo();
      this.scene.remove(...this.samples);
    }
  }
}
