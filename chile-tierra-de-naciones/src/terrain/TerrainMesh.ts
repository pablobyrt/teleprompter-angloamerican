import * as THREE from 'three';
import { Biome, TerrainData, WATER_LEVEL, MAP_SIZE } from './TerrainGenerator';
import { groundDetail, waterNormals } from '../engine/textures';
import { Noise2D } from '../world/rng';

const C = (hex: number) => new THREE.Color(hex);
const PALETTE = {
  meadow: C(0x6a8236), meadowDry: C(0x9c9450), forest: C(0x3d5426), soil: C(0x7a6240), shore: C(0x948461), path: C(0x9c8460),
  riverbed: C(0x4b4636), rock: C(0x77736a), rockDark: C(0x5a5750), snow: C(0xe9ecef), mud: C(0x5b4a33),
};
const SEASON_TINT = [C(0xffffff), C(0xfff1d6), C(0xf4dcc0), C(0xd8dde0)];

/**
 * Terrain rendering: a heightfield mesh with per-vertex biome colours, a tiled detail texture
 * and fog-of-war darkening of unexplored areas. Seasons tint the vegetation and snow covers
 * higher ground in winter.
 */
export class TerrainMesh {
  mesh: THREE.Mesh;
  water: THREE.Mesh;
  private baseColors: Float32Array;
  private colors: Float32Array;
  private geo: THREE.BufferGeometry;
  private waterTex: THREE.Texture;
  private snowAmount = 0;
  private season = -1;
  private exploredCount = -1;
  private waterUniforms = { uTime: { value: 0 } };
  private wear: Float32Array | null = null;
  private snowNoise: Float32Array;
  private lastIsExplored: ((i: number, j: number) => boolean) | null = null;

  constructor(private t: TerrainData) {
    const N = t.size, W = N + 1;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(W * W * 3);
    const uv = new Float32Array(W * W * 2);
    this.baseColors = new Float32Array(W * W * 3);
    this.colors = new Float32Array(W * W * 3);
    const noise = new Noise2D(77);
    const tmp = new THREE.Color();
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const k = j * W + i;
      const h = t.heights[k];
      pos[k * 3] = i; pos[k * 3 + 1] = h; pos[k * 3 + 2] = j;
      uv[k * 2] = i / 6; uv[k * 2 + 1] = j / 6;
      // biome blend from the 4 adjacent tiles
      const ti = Math.min(N - 1, i), tj = Math.min(N - 1, j);
      const b = t.biome[tj * N + ti];
      const fert = t.fertility[tj * N + ti], fd = t.forest[tj * N + ti];
      const n1 = noise.fbm(i * 0.08, j * 0.08, 3), n2 = noise.noise(i * 0.4, j * 0.4);
      if (h < WATER_LEVEL - 0.3) tmp.copy(PALETTE.riverbed);
      else if (h < 0.5 || b === Biome.Shore || b === Biome.Ford) tmp.copy(PALETTE.shore).lerp(PALETTE.mud, 0.3 + n2 * 0.3);
      else if (b === Biome.Snow) tmp.copy(PALETTE.snow).lerp(PALETTE.rock, Math.max(0, 0.25 + n1 * 0.6));
      else if (b === Biome.Rock) tmp.copy(PALETTE.rock).lerp(PALETTE.rockDark, 0.5 + n2 * 0.5);
      else {
        tmp.copy(PALETTE.meadow).lerp(PALETTE.meadowDry, THREE.MathUtils.clamp(n1 * 1.4 + 0.15 - fert * 0.35, 0, 0.9));
        tmp.lerp(PALETTE.forest, Math.min(1, fd * 1.1));
        if (n2 > 0.35) tmp.lerp(PALETTE.soil, (n2 - 0.35) * 0.8);
      }
      // slight altitude tint
      tmp.offsetHSL(0, -Math.min(0.15, Math.max(0, h - 8) * 0.01), 0);
      this.baseColors[k * 3] = tmp.r; this.baseColors[k * 3 + 1] = tmp.g; this.baseColors[k * 3 + 2] = tmp.b;
    }
    const idx: number[] = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const a = j * W + i, b = a + 1, c = a + W, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    geo.setIndex(idx);
    this.snowNoise = new Float32Array(W * W);
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) this.snowNoise[j * W + i] = noise.fbm(i * 0.11 + 40, j * 0.11 - 17, 3) * 0.5 + 0.5;
    geo.computeVertexNormals();
    // steep slopes show bare rock and earth; low-frequency variation breaks up large flat areas
    const nrm = geo.attributes.normal.array as Float32Array;
    const macro = new Noise2D(303);
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const k = j * W + i;
      tmp.setRGB(this.baseColors[k * 3], this.baseColors[k * 3 + 1], this.baseColors[k * 3 + 2]);
      const ny = nrm[k * 3 + 1];
      const steep = 1 - THREE.MathUtils.smoothstep(ny, 0.72, 0.93);
      if (steep > 0 && pos[k * 3 + 1] > WATER_LEVEL + 0.2) tmp.lerp(ny < 0.8 ? PALETTE.rock : PALETTE.soil, steep * 0.85);
      const m = macro.fbm(i * 0.025, j * 0.025, 2);
      tmp.multiplyScalar(0.94 + m * 0.14);
      this.baseColors[k * 3] = tmp.r; this.baseColors[k * 3 + 1] = tmp.g; this.baseColors[k * 3 + 2] = tmp.b;
    }
    this.geo = geo;
    const detail = groundDetail();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, map: detail, roughness: 0.95, metalness: 0 });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.receiveShadow = true;
    this.mesh.name = 'terrain';

    // water
    this.waterTex = waterNormals();
    this.waterTex.repeat.set(24, 24);
    const wmat = new THREE.MeshStandardMaterial({
      color: 0x2c4f57, roughness: 0.22, metalness: 0.0, envMapIntensity: 0.3, transparent: true, opacity: 0.9,
      normalMap: this.waterTex, normalScale: new THREE.Vector2(0.45, 0.45),
    });
    // depth-aware water: shallow edges turn clear and green-brown, deep water dark blue-green,
    // with animated foam where the water meets the shore
    const half = new Uint16Array(W * W);
    for (let k = 0; k < W * W; k++) half[k] = THREE.DataUtils.toHalfFloat(t.heights[k]);
    const hTex = new THREE.DataTexture(half, W, W, THREE.RedFormat, THREE.HalfFloatType);
    hTex.magFilter = hTex.minFilter = THREE.LinearFilter; hTex.needsUpdate = true;
    const wu = this.waterUniforms;
    wmat.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, { uTime: wu.uTime, uHeights: { value: hTex }, uSize: { value: W }, uLevel: { value: WATER_LEVEL - 0.08 } });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vWPos; uniform sampler2D uHeights; uniform float uSize, uLevel, uTime;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float ground = texture2D(uHeights, (vWPos.xz + 0.5) / uSize).r;
          float depth = max(0.0, uLevel - ground);
          vec3 shallow = vec3(0.12, 0.34, 0.36), deep = vec3(0.01, 0.07, 0.16);
          float caust = pow(abs(sin(vWPos.x * 2.1 + uTime * 0.9 + sin(vWPos.z * 1.7 + uTime * 0.6)) * sin(vWPos.z * 2.3 - uTime * 0.7 + sin(vWPos.x * 1.3))), 6.0);
          diffuseColor.rgb = mix(shallow, deep, smoothstep(0.0, 1.6, depth));
          diffuseColor.rgb += caust * 0.12 * (1.0 - smoothstep(0.0, 1.0, depth));
          float wave = sin(depth * 38.0 - uTime * 1.6 + sin(vWPos.x * 0.7 + uTime * 0.3) * 2.0);
          float foam = smoothstep(0.16, 0.0, depth) * (0.35 + 0.35 * wave);
          foam = max(foam, smoothstep(0.04, 0.0, depth) * 0.8);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.84, 0.82), clamp(foam, 0.0, 1.0) * 0.6);
          diffuseColor.a = mix(0.3, 0.93, smoothstep(0.0, 1.1, depth)) + foam * 0.25;`);
    };
    const wgeo = new THREE.PlaneGeometry(MAP_SIZE + 40, MAP_SIZE + 40, 1, 1);
    wgeo.rotateX(-Math.PI / 2);
    this.water = new THREE.Mesh(wgeo, wmat);
    this.water.position.set(MAP_SIZE / 2, WATER_LEVEL - 0.08, MAP_SIZE / 2);
    this.water.receiveShadow = true;
  }

  update(time: number, season: number, seasonProgress: number, seasonIndex: number, isExplored: (i: number, j: number) => boolean, exploredCount: number) {
    // animate water
    this.waterTex.offset.set(time * 0.012, time * 0.02);
    this.waterUniforms.uTime.value = time;
    // snow progressively covers the valley during winter, melts in spring
    const targetSnow = season === 3 ? Math.min(1, seasonProgress * 3) : season === 0 && seasonIndex > 0 ? Math.max(0, 1 - seasonProgress * 4) : 0;
    const snowChanged = Math.abs(targetSnow - this.snowAmount) > 0.04;
    if (season !== this.season || exploredCount !== this.exploredCount || snowChanged) {
      if (snowChanged) this.snowAmount = targetSnow;
      this.season = season; this.exploredCount = exploredCount;
      this.recolor(isExplored);
    }
  }

  /** Worn ground where people walk often (0..1 per vertex); the terrain turns into dirt paths. */
  setWear(wear: Float32Array) { this.wear = wear; if (this.lastIsExplored) this.recolor(this.lastIsExplored); }

  private recolor(isExplored: (i: number, j: number) => boolean) {
    this.lastIsExplored = isExplored;
    const pathCol = PALETTE.path;
    const N = this.t.size, W = N + 1;
    const tint = SEASON_TINT[this.season] ?? SEASON_TINT[0];
    const snow = PALETTE.snow;
    const pos = this.geo.attributes.position.array as Float32Array;
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const k = j * W + i;
      const ex = isExplored(Math.min(N - 1, i), Math.min(N - 1, j)) || isExplored(Math.max(0, i - 1), Math.max(0, j - 1));
      const f = ex ? 1 : 0.22;
      let r = this.baseColors[k * 3] * tint.r, g = this.baseColors[k * 3 + 1] * tint.g, b = this.baseColors[k * 3 + 2] * tint.b;
      const h = pos[k * 3 + 1];
      if (this.wear && h > WATER_LEVEL + 0.1) {
        const wv = Math.min(0.85, this.wear[k] * 1.4);
        if (wv > 0.02) { r += (pathCol.r - r) * wv; g += (pathCol.g - g) * wv; b += (pathCol.b - b) * wv; }
      }
      if (this.snowAmount > 0 && h > 0.4) {
        // patches: snow settles first where the noise is high and spreads as the winter advances
        const cover = this.snowAmount * (1 + Math.min(0.5, h * 0.04)) * 0.78 - this.snowNoise[k] * 0.9;
        const s = THREE.MathUtils.clamp(cover * 4, 0, 1) * (this.wear ? 1 - Math.min(0.6, this.wear[k]) : 1);
        r += (snow.r - r) * s; g += (snow.g - g) * s; b += (snow.b - b) * s;
      }
      this.colors[k * 3] = r * f; this.colors[k * 3 + 1] = g * f; this.colors[k * 3 + 2] = b * f;
    }
    this.geo.attributes.color.needsUpdate = true;
  }

  /** Ray-march the heightfield (cheaper than triangle raycasting, exact enough for picking). */
  static rayHeightfield(t: TerrainData, origin: THREE.Vector3, dir: THREE.Vector3, heightAt: (x: number, z: number) => number): THREE.Vector3 | null {
    const p = origin.clone();
    const step = 0.25;
    let prevAbove = true;
    for (let s = 0; s < 3000; s++) {
      p.addScaledVector(dir, step);
      if (p.x < -20 || p.z < -20 || p.x > t.size + 20 || p.z > t.size + 20) { if (p.y < -5) break; continue; }
      const h = Math.max(heightAt(p.x, p.z), WATER_LEVEL - 0.08);
      if (p.y <= h) {
        if (prevAbove) {
          // refine
          const q = p.clone().addScaledVector(dir, -step);
          for (let i = 0; i < 8; i++) {
            const m = q.clone().lerp(p, 0.5);
            if (m.y > Math.max(heightAt(m.x, m.z), WATER_LEVEL - 0.08)) q.copy(m); else p.copy(m);
          }
        }
        return p;
      }
      prevAbove = true;
    }
    return null;
  }
}
