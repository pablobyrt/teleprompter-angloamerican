import { Noise2D, Rng } from '../world/rng';

/**
 * Procedural terrain inspired by the southern central valley of Chile: a meandering river
 * flowing from the Andes (east) toward the coast range (west), native forests, fertile
 * meadows and a lake. Fully deterministic for a given seed so it never needs saving.
 */
export const MAP_SIZE = 128;
export const WATER_LEVEL = 0;

export enum Biome { Water = 0, Shore = 1, Meadow = 2, Forest = 3, Rock = 4, Snow = 5, Ford = 6 }

export interface TerrainData {
  size: number;
  /** heights at tile corners, (size+1)^2 */
  heights: Float32Array;
  /** per tile */
  biome: Uint8Array;
  fertility: Float32Array;
  forest: Float32Array;
  river: Vec[];
  playerStart: { x: number; z: number };
  aiStart: { x: number; z: number };
  fords: { x: number; z: number }[];
}
interface Vec { x: number; z: number }

function smoothstep(a: number, b: number, x: number) { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

export function generateTerrain(seed: number): TerrainData {
  const N = MAP_SIZE;
  const noise = new Noise2D(seed);
  const rng = new Rng(seed * 7 + 3);

  // --- river polyline: from NE (mountains) to SW (west), meandering
  const river: Vec[] = [];
  let x = N * 0.92, z = N * 0.18;
  const steps = 90;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const tx = N * (0.92 - 0.98 * t);
    const tz = N * (0.18 + 0.62 * t);
    const wig = noise.noise(t * 3.1, 7.7) * 16;
    x = tx + wig * 0.7; z = tz + wig;
    river.push({ x, z });
  }
  const lake = { x: river[Math.floor(steps * 0.32)].x + 6, z: river[Math.floor(steps * 0.32)].z - 7, r: 7 };

  const distToRiver = (px: number, pz: number) => {
    let best = 1e9;
    for (let i = 0; i < river.length - 1; i++) {
      const a = river[i], b = river[i + 1];
      const abx = b.x - a.x, abz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((px - a.x) * abx + (pz - a.z) * abz) / (abx * abx + abz * abz)));
      const dx = px - (a.x + abx * t), dz = pz - (a.z + abz * t);
      const d = dx * dx + dz * dz;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  };

  const playerStart = { x: 38, z: 64 };
  const aiStart = { x: 84, z: 74 };

  const heights = new Float32Array((N + 1) * (N + 1));
  for (let j = 0; j <= N; j++) {
    for (let i = 0; i <= N; i++) {
      const nx = i / N, nz = j / N;
      let h = noise.fbm(nx * 4, nz * 4, 5) * 3.2 + 1.6;
      // Andes: east edge
      const mtn = smoothstep(0.72, 1.0, nx + noise.noise(nz * 3, 1.3) * 0.08);
      const ridged = 1 - Math.abs(noise.fbm(nx * 6 + 10, nz * 6, 4));
      h += mtn * (14 + ridged * 16);
      // coastal hills: west edge
      const coast = smoothstep(0.12, 0.0, nx);
      h += coast * (4 + noise.fbm(nx * 8, nz * 8 + 5, 3) * 4);
      // northern/southern foothills
      h += smoothstep(0.1, 0.0, nz) * 5 + smoothstep(0.9, 1.0, nz) * 4;
      // river valley carving
      const d = distToRiver(i, j);
      const valley = smoothstep(14, 2, d);
      h = h * (1 - valley * 0.65);
      const channel = smoothstep(2.6, 0.6, d);
      h = h * (1 - channel) + (-1.1) * channel;
      // lake
      const ld = Math.hypot(i - lake.x, j - lake.z) + noise.noise(i * 0.2, j * 0.2) * 2;
      const lk = smoothstep(lake.r + 3, lake.r - 1, ld);
      h = h * (1 - lk) + (-1.4) * lk;
      // flatten settlement areas
      for (const s of [playerStart, aiStart]) {
        const sd = Math.hypot(i - s.x, j - s.z);
        const f = smoothstep(14, 5, sd);
        h = h * (1 - f * 0.75) + 1.2 * f * 0.75;
      }
      heights[j * (N + 1) + i] = h;
    }
  }

  // fords: two shallow crossings
  const fords: Vec[] = [];
  for (const t of [0.48, 0.7]) {
    const p = river[Math.floor(steps * t)];
    fords.push({ x: Math.round(p.x), z: Math.round(p.z) });
    for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) {
      const cx = Math.round(p.x) + i, cz = Math.round(p.z) + j;
      if (cx < 0 || cz < 0 || cx > N || cz > N) continue;
      const k = cz * (N + 1) + cx;
      const w = 1 - Math.hypot(i, j) / 4.3;
      if (w > 0) heights[k] = Math.max(heights[k], heights[k] * (1 - w) + (-0.25) * w);
    }
  }

  const biome = new Uint8Array(N * N);
  const fertility = new Float32Array(N * N);
  const forest = new Float32Array(N * N);
  const hAt = (i: number, j: number) => heights[j * (N + 1) + i];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const h0 = hAt(i, j), h1 = hAt(i + 1, j), h2 = hAt(i, j + 1), h3 = hAt(i + 1, j + 1);
    const h = (h0 + h1 + h2 + h3) / 4;
    const slope = Math.max(h0, h1, h2, h3) - Math.min(h0, h1, h2, h3);
    const k = j * N + i;
    const dr = distToRiver(i + 0.5, j + 0.5);
    const isFord = fords.some(f => Math.hypot(f.x - i, f.z - j) < 2.3);
    let b: Biome;
    if (h < WATER_LEVEL - 0.05) b = isFord ? Biome.Ford : Biome.Water;
    else if (h < 0.45) b = isFord ? Biome.Ford : Biome.Shore;
    else if (h > 19) b = Biome.Snow;
    else if (slope > 1.6 || h > 11) b = Biome.Rock;
    else b = Biome.Meadow;
    const fnoise = noise.fbm(i * 0.06 + 40, j * 0.06, 4);
    let fd = smoothstep(-0.05, 0.25, fnoise);
    for (const s of [playerStart, aiStart]) fd *= smoothstep(9, 15, Math.hypot(i - s.x, j - s.z));
    if (h > 13) fd *= 0.3;
    if (b === Biome.Meadow && fd > 0.45) b = Biome.Forest;
    biome[k] = b;
    forest[k] = b === Biome.Forest || b === Biome.Meadow ? fd : 0;
    fertility[k] = b === Biome.Meadow ? Math.max(0, Math.min(1, 0.55 + noise.noise(i * 0.1, j * 0.1 + 9) * 0.6 + smoothstep(12, 3, dr) * 0.3 - slope * 0.4)) : 0;
  }
  void rng;
  return { size: N, heights, biome, fertility, forest, river, playerStart, aiStart, fords };
}

/** bilinear height sample at world position (1 world unit = 1 tile) */
export function heightAt(t: TerrainData, x: number, z: number): number {
  const N = t.size;
  const cx = Math.max(0, Math.min(N - 0.001, x)), cz = Math.max(0, Math.min(N - 0.001, z));
  const i = Math.floor(cx), j = Math.floor(cz);
  const fx = cx - i, fz = cz - j;
  const H = t.heights, W = N + 1;
  const a = H[j * W + i], b = H[j * W + i + 1], c = H[(j + 1) * W + i], d = H[(j + 1) * W + i + 1];
  return (a * (1 - fx) + b * fx) * (1 - fz) + (c * (1 - fx) + d * fx) * fz;
}

export function tileSlope(t: TerrainData, i: number, j: number): number {
  const W = t.size + 1, H = t.heights;
  const a = H[j * W + i], b = H[j * W + i + 1], c = H[(j + 1) * W + i], d = H[(j + 1) * W + i + 1];
  return Math.max(a, b, c, d) - Math.min(a, b, c, d);
}
