import { useEffect, useRef } from 'react';
import { getGame } from './session';
import { Biome, MAP_SIZE } from '../terrain/TerrainGenerator';

const SIZE = 184;

/** Minimap: terrain, fog of war, settlements, people and the camera's view. Click to move, right-click to send selection. */
export function Minimap() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!; const ctx = c.getContext('2d')!;
    const g = getGame(); if (!g) return;
    const w = g.world;
    const base = document.createElement('canvas'); base.width = base.height = MAP_SIZE;
    const bctx = base.getContext('2d')!;
    const img = bctx.createImageData(MAP_SIZE, MAP_SIZE);
    const colors: Record<number, [number, number, number]> = {
      [Biome.Water]: [52, 86, 96], [Biome.Ford]: [96, 120, 118], [Biome.Shore]: [138, 122, 88], [Biome.Meadow]: [112, 128, 66],
      [Biome.Forest]: [56, 78, 40], [Biome.Rock]: [118, 114, 104], [Biome.Snow]: [225, 228, 232],
    };
    let last = -1;
    const drawBase = () => {
      for (let j = 0; j < MAP_SIZE; j++) for (let i = 0; i < MAP_SIZE; i++) {
        const k = j * MAP_SIZE + i; const col = colors[w.terrain.biome[k]] ?? [0, 0, 0];
        const h = w.height(i + 0.5, j + 0.5); const shade = 0.85 + Math.min(0.3, h * 0.012);
        const f = w.isExplored(i, j) ? 1 : 0.18;
        img.data[k * 4] = col[0] * shade * f; img.data[k * 4 + 1] = col[1] * shade * f; img.data[k * 4 + 2] = col[2] * shade * f; img.data[k * 4 + 3] = 255;
      }
      bctx.putImageData(img, 0, 0);
    };
    let raf = 0, t = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      if (++t % 6) return;
      const explored = w.state.explored.reduce((a, b) => a + (b ? 1 : 0) + (b & 7), 0);
      if (explored !== last || t % 120 === 0) { last = explored; drawBase(); }
      const s = SIZE / MAP_SIZE;
      ctx.drawImage(base, 0, 0, SIZE, SIZE);
      for (const e of w.state.entities) {
        if (!w.byId.has(e.id)) continue;
        const ex = w.isExplored(Math.floor(e.x), Math.floor(e.z));
        if (e.building && (ex || e.owner === 'player')) {
          ctx.fillStyle = e.owner === 'player' ? '#f1e3b0' : '#d08a3a';
          ctx.fillRect(e.building.tx * s, e.building.tz * s, Math.max(2, e.building.w * s), Math.max(2, e.building.h * s));
        } else if (e.unit && (ex || e.owner === 'player')) {
          ctx.fillStyle = e.owner === 'player' ? '#ffffff' : '#f0a040';
          ctx.fillRect(e.x * s - 1, e.z * s - 1, 2.5, 2.5);
        } else if (e.animal && ex) {
          ctx.fillStyle = '#c9b38a'; ctx.fillRect(e.x * s - 1, e.z * s - 1, 2, 2);
        }
      }
      const poly = g.renderer.viewPolygon();
      ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1;
      ctx.beginPath(); poly.forEach((p, i) => i ? ctx.lineTo(p.x * s, p.z * s) : ctx.moveTo(p.x * s, p.z * s)); ctx.closePath(); ctx.stroke();
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, []);
  const handle = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.type === 'pointermove' && e.buttons !== 1) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * MAP_SIZE, z = ((e.clientY - r.top) / r.height) * MAP_SIZE;
    getGame()?.minimapClick(x, z, e.button === 2);
  };
  return (
    <div className="minimap">
      <canvas ref={ref} width={SIZE} height={SIZE} onPointerDown={handle} onPointerMove={handle} onContextMenu={e => e.preventDefault()} />
      <div className="mm-legend"><span className="d you" />Tu lof <span className="d ai" />Lof vecino</div>
    </div>
  );
}
