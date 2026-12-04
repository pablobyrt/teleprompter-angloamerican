import { NavGrid } from './NavGrid';

/**
 * A* over the navigation grid, 8-directional with no corner cutting, binary heap open set
 * and typed arrays reused between searches (no allocation per node). Returns tile centres.
 * Includes line-of-sight path smoothing so units walk naturally instead of zig-zagging.
 */
export class Pathfinder {
  private g: Float32Array;
  private parent: Int32Array;
  private stamp: Uint32Array;
  private closed: Uint32Array;
  private gen = 1;
  private heap: Int32Array;
  private heapF: Float32Array;
  private heapSize = 0;

  constructor(private grid: NavGrid) {
    const n = grid.size * grid.size;
    this.g = new Float32Array(n); this.parent = new Int32Array(n);
    this.stamp = new Uint32Array(n); this.closed = new Uint32Array(n);
    this.heap = new Int32Array(n * 2); this.heapF = new Float32Array(n * 2);
  }

  private push(k: number, f: number) {
    let i = this.heapSize++;
    this.heap[i] = k; this.heapF[i] = f;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.heapF[p] <= this.heapF[i]) break;
      this.swap(i, p); i = p;
    }
  }
  private pop(): number {
    const top = this.heap[0];
    this.heapSize--;
    this.heap[0] = this.heap[this.heapSize]; this.heapF[0] = this.heapF[this.heapSize];
    let i = 0;
    for (;;) {
      const l = i * 2 + 1, r = l + 1; let m = i;
      if (l < this.heapSize && this.heapF[l] < this.heapF[m]) m = l;
      if (r < this.heapSize && this.heapF[r] < this.heapF[m]) m = r;
      if (m === i) break;
      this.swap(i, m); i = m;
    }
    return top;
  }
  private swap(a: number, b: number) {
    const k = this.heap[a]; this.heap[a] = this.heap[b]; this.heap[b] = k;
    const f = this.heapF[a]; this.heapF[a] = this.heapF[b]; this.heapF[b] = f;
  }

  /**
   * Find a path between tiles. If the goal is blocked, the closest reachable tile to it is
   * used (so units can walk *up to* a building or tree). maxNodes bounds the search cost.
   */
  find(si: number, sj: number, gi: number, gj: number, maxNodes = 20000): { x: number; z: number }[] | null {
    const grid = this.grid, N = grid.size;
    if (!grid.inBounds(si, sj) || !grid.inBounds(gi, gj)) return null;
    if (!grid.walkable(si, sj)) {
      const s = grid.nearestWalkable(si, sj, 3); if (!s) return null; si = s.i; sj = s.j;
    }
    const gen = ++this.gen;
    this.heapSize = 0;
    const start = sj * N + si, goal = gj * N + gi;
    this.g[start] = 0; this.stamp[start] = gen; this.parent[start] = -1;
    const h = (i: number, j: number) => { const dx = Math.abs(i - gi), dz = Math.abs(j - gj); return (dx + dz) + (Math.SQRT2 - 2) * Math.min(dx, dz); };
    this.push(start, h(si, sj));
    let best = start, bestH = h(si, sj), expanded = 0;
    const goalBlocked = !grid.walkable(gi, gj);
    while (this.heapSize > 0) {
      const cur = this.pop();
      if (this.closed[cur] === gen) continue;
      this.closed[cur] = gen;
      const ci = cur % N, cj = (cur / N) | 0;
      const ch = h(ci, cj);
      if (ch < bestH) { bestH = ch; best = cur; }
      if (cur === goal || (goalBlocked && ch <= 1.5)) { best = cur; break; }
      if (++expanded > maxNodes) break;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ni = ci + di, nj = cj + dj;
        if (!grid.inBounds(ni, nj)) continue;
        const nk = nj * N + ni;
        const c = grid.cost[nk];
        if (c <= 0 || this.closed[nk] === gen) continue;
        if (di && dj && (grid.cost[cj * N + ni] <= 0 || grid.cost[nj * N + ci] <= 0)) continue; // no corner cutting
        const ng = this.g[cur] + c * (di && dj ? Math.SQRT2 : 1);
        if (this.stamp[nk] !== gen || ng < this.g[nk]) {
          this.stamp[nk] = gen; this.g[nk] = ng; this.parent[nk] = cur;
          this.push(nk, ng + h(ni, nj) * 1.05);
        }
      }
    }
    if (best === start && start !== goal && bestH > 1.5) return null;
    const tiles: number[] = [];
    for (let k = best; k !== -1; k = this.parent[k]) tiles.push(k);
    tiles.reverse();
    return this.smooth(tiles).map(k => ({ x: (k % N) + 0.5, z: ((k / N) | 0) + 0.5 }));
  }

  /** Remove intermediate waypoints when a straight walkable line exists. */
  private smooth(tiles: number[]): number[] {
    if (tiles.length <= 2) return tiles;
    const N = this.grid.size;
    const out = [tiles[0]];
    let anchor = 0;
    for (let i = 2; i < tiles.length; i++) {
      if (!this.lineClear(tiles[anchor] % N, (tiles[anchor] / N) | 0, tiles[i] % N, (tiles[i] / N) | 0)) {
        out.push(tiles[i - 1]); anchor = i - 1;
      }
    }
    out.push(tiles[tiles.length - 1]);
    return out;
  }

  lineClear(x0: number, z0: number, x1: number, z1: number): boolean {
    const grid = this.grid, N = grid.size;
    const base = grid.cost[z0 * N + x0] || 1;
    const steps = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(z1 - z0)) * 2);
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const x = x0 + 0.5 + (x1 - x0) * t, z = z0 + 0.5 + (z1 - z0) * t;
      // check a small footprint to avoid shaving corners
      for (const [ox, oz] of [[0, 0], [0.3, 0.3], [-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3]]) {
        const i = Math.floor(x + ox), j = Math.floor(z + oz);
        if (!grid.inBounds(i, j)) return false;
        const c = grid.cost[j * N + i];
        if (c <= 0 || c > base * 1.9) return false; // keep slow terrain (fords, slopes) as explicit waypoints
      }
    }
    return true;
  }
}
