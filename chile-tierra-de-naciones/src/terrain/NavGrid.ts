import { Biome, TerrainData, tileSlope } from './TerrainGenerator';

/**
 * Logical navigation grid (one cell per tile). Stores the movement cost of every tile;
 * 0 = blocked. Buildings mark their footprint as blocked; fords are passable but slow.
 */
export class NavGrid {
  readonly size: number;
  readonly cost: Float32Array;
  readonly base: Float32Array;
  readonly occupied: Int32Array; // building entity id occupying a tile (0 = none)

  constructor(terrain: TerrainData) {
    this.size = terrain.size;
    const N = this.size;
    this.base = new Float32Array(N * N);
    this.occupied = new Int32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i;
      const b = terrain.biome[k];
      const s = tileSlope(terrain, i, j);
      let c = 1;
      if (b === Biome.Water) c = 0;
      else if (b === Biome.Ford) c = 3;
      else if (b === Biome.Snow) c = s > 2.5 ? 0 : 4;
      else if (s > 2.8) c = 0;
      else if (s > 1.6) c = 2.5;
      else if (b === Biome.Forest) c = 1.35;
      else if (b === Biome.Shore) c = 1.2;
      this.base[k] = c;
    }
    this.cost = new Float32Array(this.base);
  }

  inBounds(i: number, j: number) { return i >= 0 && j >= 0 && i < this.size && j < this.size; }
  walkable(i: number, j: number) { return this.inBounds(i, j) && this.cost[j * this.size + i] > 0; }

  setBlocked(tx: number, tz: number, w: number, h: number, id: number) {
    for (let j = tz; j < tz + h; j++) for (let i = tx; i < tx + w; i++) {
      if (!this.inBounds(i, j)) continue;
      const k = j * this.size + i;
      this.occupied[k] = id;
      this.cost[k] = id ? 0 : this.base[k];
    }
  }

  /** nearest walkable tile to (i,j) by expanding rings */
  nearestWalkable(i: number, j: number, maxR = 12): { i: number; j: number } | null {
    if (this.walkable(i, j)) return { i, j };
    for (let r = 1; r <= maxR; r++) {
      let best: { i: number; j: number } | null = null, bd = 1e9;
      for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        if (this.walkable(i + di, j + dj)) { const d = di * di + dj * dj; if (d < bd) { bd = d; best = { i: i + di, j: j + dj }; } }
      }
      if (best) return best;
    }
    return null;
  }
}
