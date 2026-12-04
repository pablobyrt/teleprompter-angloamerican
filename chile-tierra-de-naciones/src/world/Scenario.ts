import { World, newGameState } from './World';
import { Biome, MAP_SIZE } from '../terrain/TerrainGenerator';
import { Rng } from './rng';
import { MISSIONS } from './defs';
import type { GameMode, ResourceId } from './types';
import { BUILDINGS } from './defs';

/**
 * Builds the initial world for a mission / mode: natural resources, fauna and the two
 * settlements (the player's lof and the AI-controlled neighbouring lof).
 */
export function createScenario(mode: GameMode, missionId = 'mision1'): World {
  const mission = MISSIONS[missionId];
  const seed = mission.seed;
  const state = newGameState(mode, mode === 'campaign' ? missionId : null, seed);
  if (mode !== 'campaign') state.missionId = null;
  const world = new World(state);
  world.mission = mission; // map & start conditions come from the mission, objectives only in campaign
  if (mode !== 'campaign') world.mission = { ...mission, objectives: [] };
  if (mode === 'survival') {
    world.mission = {
      ...mission, objectives: [
        { id: 'v1', text: 'Sobrevivir dos inviernos con al menos 8 habitantes', type: 'surviveUntil', season: 0, year: 3, minPopulation: 8, main: true },
        { id: 'v2', text: 'Opcional: alcanzar 20 habitantes', type: 'population', amount: 20, main: false },
      ],
    };
    state.objectives = world.mission.objectives.map(o => ({ id: o.id, status: 'active', progress: 0 }));
  }
  const t = world.terrain;
  const rng = new Rng(seed ^ 0x5eed);
  const N = MAP_SIZE;
  const ps = t.playerStart, as = t.aiStart;
  const nearStart = (i: number, j: number, r: number) => Math.hypot(i - ps.x, j - ps.z) < r || Math.hypot(i - as.x, j - as.z) < r;

  // ---- settlements
  const setupSettlement = (owner: 'player' | 'ai1', sx: number, sz: number, extra: string[], villagers: number) => {
    const f = world.faction(owner);
    const fire = world.placeBuilding(owner, 'fogon', Math.round(sx) - 1, Math.round(sz) - 1, true);
    f.fireX = fire.x; f.fireZ = fire.z;
    const spots = [[3, -4], [-6, -3], [-5, 3], [3, 3], [-1, -7], [6, -1]];
    let s = 0;
    for (const type of extra) {
      const [w, h] = BUILDINGS[type].footprint;
      const [ox, oz] = spots[s++];
      world.placeBuilding(owner, type, Math.round(sx) + ox, Math.round(sz) + oz, true).building!.playerBuilt = false;
      void w; void h;
    }
    for (let i = 0; i < villagers; i++) {
      const a = (i / villagers) * Math.PI * 2;
      world.spawnVillager(owner, sx + Math.cos(a) * 2.6, sz + Math.sin(a) * 2.6, i % 2 === 0);
    }
  };
  setupSettlement('player', ps.x, ps.z, mission.start.buildings.filter(b => b !== 'fogon'), mission.start.villagers);
  setupSettlement('ai1', as.x, as.z, ['ruka', 'ruka', 'huerto'], 7);
  for (const [k, v] of Object.entries(mission.start.resources)) world.player.stock[k as ResourceId] = v;
  if (mode === 'survival') { world.player.stock.food = 40; world.player.stock.wood = 25; }
  if (mode === 'free') { world.player.stock.wood += 40; world.player.stock.food += 40; }
  Object.assign(world.ai.stock, { food: 120, wood: 60, stone: 20, clay: 10, fibers: 30, tools: 6, knowledge: 10 });

  // ---- natural resources
  const free = (i: number, j: number) => world.nodeAt[j * N + i] === 0 && world.nav.occupied[j * N + i] === 0;
  const H = (i: number, j: number) => world.height(i + 0.5, j + 0.5);
  for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) {
    if (!free(i, j) || nearStart(i, j, 5)) continue;
    const k = j * N + i, b = t.biome[k], fd = t.forest[k], h = H(i, j);
    const r = rng.next();
    if (b === Biome.Forest && r < 0.3 + fd * 0.35) {
      const sp = rng.next();
      const variant = sp < 0.42 ? 0 : sp < 0.78 ? 1 : sp < 0.9 ? 2 : 3;
      world.addNode('tree', i, j, 30 + Math.floor(rng.next() * 25), 0, variant, 0.75 + rng.next() * 0.55);
    } else if ((b === Biome.Meadow || b === Biome.Rock) && h > 6 && h < 14 && r < 0.05) {
      world.addNode('araucaria', i, j, 40, 6, 0, 0.85 + rng.next() * 0.5);
    } else if (b === Biome.Meadow && fd > 0.12 && r < 0.035) {
      world.addNode('tree', i, j, 35, 0, rng.next() < 0.5 ? 1 : 0, 0.8 + rng.next() * 0.5);
    } else if (b === Biome.Meadow && fd > 0.15 && r < 0.065) {
      world.addNode('berry', i, j, 25, 5, 0, 0.8 + rng.next() * 0.4);
    } else if (b === Biome.Rock && r < 0.06 && h < 16) {
      world.addNode('stone', i, j, 80, 0, Math.floor(rng.next() * 3), 0.8 + rng.next() * 0.6);
    } else if (b === Biome.Shore && r < 0.05) {
      world.addNode('clay', i, j, 50, 0, 0, 1);
    } else if (b === Biome.Shore && r < 0.3) {
      world.addNode('reeds', i, j, 25, 4, 0, 0.8 + rng.next() * 0.4);
    }
  }
  // guarantee resources around both settlements (fair, readable start)
  const ring = (sx: number, sz: number, type: 'berry' | 'stone' | 'clay' | 'reeds' | 'tree', count: number, rMin: number, rMax: number, amount: number, regrow: number) => {
    let placed = 0;
    for (let tries = 0; tries < 400 && placed < count; tries++) {
      const a = rng.next() * Math.PI * 2, r = rMin + rng.next() * (rMax - rMin);
      const i = Math.round(sx + Math.cos(a) * r), j = Math.round(sz + Math.sin(a) * r);
      if (i < 1 || j < 1 || i >= N - 1 || j >= N - 1 || !free(i, j) || !world.nav.walkable(i, j)) continue;
      const b = t.biome[j * N + i];
      if (b === Biome.Water || b === Biome.Ford) continue;
      // keep clusters: stones and clay spawn as small groups
      const cluster = type === 'stone' || type === 'clay' ? 3 : 1;
      for (let c = 0; c < cluster && placed < count; c++) {
        const ci = i + (c % 2), cj = j + Math.floor(c / 2);
        if (!free(ci, cj)) continue;
        world.addNode(type, ci, cj, amount, regrow, type === 'tree' ? Math.floor(rng.next() * 3) : Math.floor(rng.next() * 3), 0.8 + rng.next() * 0.4);
        placed++;
      }
    }
  };
  for (const [sx, sz] of [[ps.x, ps.z], [as.x, as.z]]) {
    ring(sx, sz, 'berry', 8, 7, 13, 25, 5);
    ring(sx, sz, 'stone', 6, 9, 15, 80, 0);
    ring(sx, sz, 'tree', 22, 8, 16, 40, 0);
  }
  ring(ps.x, ps.z, 'clay', 3, 8, 16, 50, 0);

  // ---- fauna
  const herds: { species: 'pudu' | 'huemul'; n: number; food: number }[] = [
    { species: 'pudu', n: 3, food: 20 }, { species: 'pudu', n: 2, food: 20 }, { species: 'pudu', n: 3, food: 20 },
    { species: 'huemul', n: 3, food: 45 }, { species: 'huemul', n: 2, food: 45 }, { species: 'pudu', n: 2, food: 20 },
  ];
  for (const herd of herds) {
    for (let tries = 0; tries < 200; tries++) {
      const i = Math.floor(rng.next() * N), j = Math.floor(rng.next() * N);
      if (!world.nav.walkable(i, j) || nearStart(i, j, 14)) continue;
      const b = t.biome[j * N + i];
      if (herd.species === 'pudu' && b !== Biome.Forest) continue;
      if (herd.species === 'huemul' && !(b === Biome.Meadow && H(i, j) > 3)) continue;
      for (let a = 0; a < herd.n; a++) {
        world.add({
          kind: 'animal', owner: 'nature', x: i + 0.5 + rng.next(), z: j + 0.5 + rng.next(),
          animal: { species: herd.species, target: null, wait: rng.next() * 4, heading: rng.next() * 6.28, alive: true, food: herd.food, fleeing: 0, home: { x: i + 0.5, z: j + 0.5 }, anim: rng.next() * 10 },
        });
      }
      break;
    }
  }

  world.explore(ps.x, ps.z, 16);
  world.notify('Tu comunidad se establece junto al río. ¡Bienvenido/a!', 'good');
  world.updateCalendar();
  return world;
}
