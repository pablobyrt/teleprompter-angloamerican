import * as THREE from 'three';
import { softSprite } from './textures';

/**
 * CPU particle system rendered as a single Points draw call with per-particle size,
 * colour and alpha (smoke from chimneys and fires, construction dust, sparks).
 */
const VERT = `
attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
varying float vAlpha; varying vec3 vColor;
void main() {
  vAlpha = aAlpha; vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * (300.0 / -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = `
uniform sampler2D uTex; varying float vAlpha; varying vec3 vColor;
void main() { vec4 t = texture2D(uTex, gl_PointCoord); gl_FragColor = vec4(vColor, t.a * vAlpha); if (gl_FragColor.a < 0.01) discard; }`;

interface P { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number; grow: number; r: number; g: number; b: number; a: number }

export class ParticleSystem {
  points: THREE.Points;
  private ps: P[] = [];
  private pos: Float32Array; private size: Float32Array; private alpha: Float32Array; private color: Float32Array;
  constructor(private cap = 2500, additive = false) {
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(cap * 3); this.size = new Float32Array(cap); this.alpha = new Float32Array(cap); this.color = new Float32Array(cap * 3);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.color, 3).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { uTex: { value: softSprite() } }, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }
  emit(x: number, y: number, z: number, o: Partial<P> & { spread?: number } = {}) {
    if (this.ps.length >= this.cap) return;
    const s = o.spread ?? 0.1;
    this.ps.push({
      x: x + (Math.random() - 0.5) * s, y, z: z + (Math.random() - 0.5) * s,
      vx: o.vx ?? (Math.random() - 0.5) * 0.1, vy: o.vy ?? 0.5, vz: o.vz ?? (Math.random() - 0.5) * 0.1,
      life: 0, max: o.max ?? 4, size: o.size ?? 0.6, grow: o.grow ?? 1.5, r: o.r ?? 0.6, g: o.g ?? 0.6, b: o.b ?? 0.6, a: o.a ?? 0.35,
    });
  }
  update(dt: number, wind: number) {
    let n = 0;
    for (let i = this.ps.length - 1; i >= 0; i--) {
      const p = this.ps[i];
      p.life += dt;
      if (p.life >= p.max) { this.ps[i] = this.ps[this.ps.length - 1]; this.ps.pop(); continue; }
      p.x += (p.vx + wind * 0.6) * dt; p.y += p.vy * dt; p.z += (p.vz + wind * 0.3) * dt;
    }
    for (const p of this.ps) {
      const k = p.life / p.max;
      this.pos[n * 3] = p.x; this.pos[n * 3 + 1] = p.y; this.pos[n * 3 + 2] = p.z;
      this.size[n] = p.size * (1 + k * p.grow);
      this.alpha[n] = p.a * Math.min(1, k * 6) * (1 - k);
      this.color[n * 3] = p.r; this.color[n * 3 + 1] = p.g; this.color[n * 3 + 2] = p.b;
      n++;
    }
    const g = this.points.geometry;
    g.setDrawRange(0, n);
    for (const k of ['position', 'aSize', 'aAlpha', 'aColor']) (g.attributes[k] as THREE.BufferAttribute).needsUpdate = true;
  }
}

/** Rain streaks and snowflakes in a volume that follows the camera target. */
export class Precipitation {
  rain: THREE.LineSegments; snow: THREE.Points;
  private rainPos: Float32Array; private snowPos: Float32Array;
  private N = 2200;
  constructor() {
    this.rainPos = new Float32Array(this.N * 6);
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0xaab8c4, transparent: true, opacity: 0.35, depthWrite: false }));
    this.snowPos = new Float32Array(this.N * 3);
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(this.snowPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.snow = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 0.18, transparent: true, opacity: 0.85, depthWrite: false, map: softSprite() }));
    for (let i = 0; i < this.N; i++) { this.rainPos[i * 6 + 1] = Math.random() * 30; this.snowPos[i * 3 + 1] = Math.random() * 30; }
    this.rain.frustumCulled = false; this.snow.frustumCulled = false;
    this.rain.visible = false; this.snow.visible = false;
  }
  update(dt: number, cx: number, cz: number, kind: string, intensity: number, wind: number, radius: number) {
    const rainy = kind === 'rain' || kind === 'storm';
    const snowy = kind === 'snow';
    const count = Math.floor(this.N * Math.min(1, intensity) * (kind === 'storm' ? 1 : 0.6));
    this.rain.visible = rainy && count > 10; this.snow.visible = snowy && count > 10;
    const R = radius;
    if (this.rain.visible) {
      for (let i = 0; i < this.N; i++) {
        let y = this.rainPos[i * 6 + 1] - dt * 22;
        let x = this.rainPos[i * 6], z = this.rainPos[i * 6 + 2];
        if (y < 0 || Math.abs(x - cx) > R || Math.abs(z - cz) > R || i >= count) {
          y = i >= count ? -100 : 18 + Math.random() * 12; x = cx + (Math.random() - 0.5) * 2 * R; z = cz + (Math.random() - 0.5) * 2 * R;
        }
        x += wind * dt * 4;
        this.rainPos[i * 6] = x; this.rainPos[i * 6 + 1] = y; this.rainPos[i * 6 + 2] = z;
        this.rainPos[i * 6 + 3] = x - wind * 0.15; this.rainPos[i * 6 + 4] = y + 0.7; this.rainPos[i * 6 + 5] = z;
      }
      this.rain.geometry.attributes.position.needsUpdate = true;
    }
    if (this.snow.visible) {
      for (let i = 0; i < this.N; i++) {
        let x = this.snowPos[i * 3], y = this.snowPos[i * 3 + 1] - dt * 1.6, z = this.snowPos[i * 3 + 2];
        x += Math.sin(y * 0.9 + i) * dt * 0.4 + wind * dt * 1.2;
        if (y < 0 || Math.abs(x - cx) > R || Math.abs(z - cz) > R || i >= count) {
          y = i >= count ? -100 : 12 + Math.random() * 14; x = cx + (Math.random() - 0.5) * 2 * R; z = cz + (Math.random() - 0.5) * 2 * R;
        }
        this.snowPos[i * 3] = x; this.snowPos[i * 3 + 1] = y; this.snowPos[i * 3 + 2] = z;
      }
      this.snow.geometry.attributes.position.needsUpdate = true;
    }
  }
}
