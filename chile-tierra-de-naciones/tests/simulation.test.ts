import { describe, it, expect } from 'vitest';
import { createScenario } from '../src/world/Scenario';
import { simulate } from '../src/world/Simulation';
import { World } from '../src/world/World';
import { assignTarget, findNearestNode } from '../src/units/UnitSystem';
import { tryPlace, findSpot, checkPlacement } from '../src/buildings/BuildingSystem';
import { Biome, MAP_SIZE } from '../src/terrain/TerrainGenerator';
import { serialize, validate } from '../src/save/SaveSystem';
import { evaluateOffer, executeTrade } from '../src/ai/Diplomacy';
import { research } from '../src/economy/Economy';

const run = (w: World, seconds: number) => { for (let t = 0; t < seconds; t += 0.25) simulate(w, 0.25); };

describe('escenario', () => {
  it('genera terreno, asentamientos y recursos', () => {
    const w = createScenario('campaign');
    expect(w.units('player').length).toBe(6);
    expect(w.units('ai1').length).toBe(7);
    expect(w.buildings('player').length).toBe(2);
    const nodes = w.state.entities.filter(e => e.node);
    expect(nodes.filter(n => n.node!.type === 'tree').length).toBeGreaterThan(300);
    expect(nodes.some(n => n.node!.type === 'reeds')).toBe(true);
    expect(nodes.some(n => n.node!.type === 'clay')).toBe(true);
    expect(w.state.entities.filter(e => e.animal).length).toBeGreaterThan(8);
  });

  it('el río separa ambos lof y los vados permiten cruzarlo', () => {
    const w = createScenario('campaign');
    let water = 0;
    for (let i = 0; i < MAP_SIZE * MAP_SIZE; i++) if (w.terrain.biome[i] === Biome.Water) water++;
    expect(water).toBeGreaterThan(300);
    const p = w.player, a = w.ai;
    const path = w.pf.find(Math.floor(p.fireX) + 2, Math.floor(p.fireZ) + 2, Math.floor(a.fireX) + 2, Math.floor(a.fireZ) + 2, 60000);
    expect(path).not.toBeNull();
    const last = path![path!.length - 1];
    expect(Math.hypot(last.x - a.fireX, last.z - a.fireZ)).toBeLessThan(5);
  });
});

describe('simulación sin renderizado', () => {
  it('los habitantes recolectan y entregan madera', () => {
    const w = createScenario('campaign');
    const u = w.units('player')[0];
    const tree = findNearestNode(w, u.x, u.z, 'tree', 30)!;
    expect(tree).toBeTruthy();
    assignTarget(w, u, tree, tree.x, tree.z);
    const before = w.player.stock.wood;
    run(w, 60);
    expect(w.player.stats.gathered.wood ?? 0).toBeGreaterThan(5);
    expect(w.player.stock.wood).toBeGreaterThan(before - 5);
  });

  it('construye una ruka por etapas con trabajadores', () => {
    const w = createScenario('campaign');
    w.player.stock.wood = 100; w.player.stock.fibers = 50;
    const spot = findSpot(w, 'player', 'ruka', w.player.fireX, w.player.fireZ, 5, 14)!;
    expect(spot).toBeTruthy();
    const b = tryPlace(w, 'player', 'ruka', spot.tx, spot.tz)!;
    expect(b).toBeTruthy();
    for (const u of w.units('player').slice(0, 3)) assignTarget(w, u, b, b.x, b.z);
    run(w, 30);
    expect(b.building!.progress).toBeGreaterThan(0.3);
    run(w, 40);
    expect(b.building!.done).toBe(true);
    expect(w.housing('player')).toBe(10);
  });

  it('rechaza construir en el agua y en territorio vecino', () => {
    const w = createScenario('campaign');
    let wx = -1, wz = -1;
    for (let i = 0; i < MAP_SIZE * MAP_SIZE; i++) if (w.terrain.biome[i] === Biome.Water) { wx = i % MAP_SIZE; wz = Math.floor(i / MAP_SIZE); break; }
    expect(checkPlacement(w, 'player', 'ruka', wx, wz).ok).toBe(false);
    expect(checkPlacement(w, 'player', 'ruka', Math.floor(w.ai.fireX) + 3, Math.floor(w.ai.fireZ) + 3).ok).toBe(false);
  });

  it('la IA vecina crece por sí sola', () => {
    const w = createScenario('free');
    const before = w.buildings('ai1').length;
    run(w, 420);
    expect(w.buildings('ai1').length).toBeGreaterThan(before);
    expect(w.ai.stats.gathered.food ?? 0).toBeGreaterThan(20);
  });

  it('el comercio requiere contacto y valora según necesidades', () => {
    const w = createScenario('campaign');
    w.player.stock.wood = 100;
    expect(evaluateOffer(w, { wood: 20 }, { food: 10 }).accept).toBe(false);
    w.state.diplomacy.contacted = true;
    w.ai.stock.wood = 5; // la IA necesita madera
    expect(evaluateOffer(w, { wood: 30 }, { food: 20 }).accept).toBe(true);
    expect(evaluateOffer(w, { wood: 2 }, { food: 80 }).accept).toBe(false);
    expect(executeTrade(w, { wood: 30 }, { food: 20 })).toBe(true);
    expect(w.player.stats.trades).toBe(1);
  });

  it('las tecnologías cuestan recursos y aplican efectos', () => {
    const w = createScenario('campaign');
    w.player.stock.knowledge = 100; w.player.stock.stone = 50;
    expect(research(w, 'player', 'piedra_pulida')).toBe(true);
    expect(w.mult('player', 'gather.wood')).toBeCloseTo(1.3);
    expect(research(w, 'player', 'secado_ahumado')).toBe(false); // requiere alfarería
  });

  it('la población consume alimentos y crece con vivienda disponible', () => {
    const w = createScenario('free');
    w.player.stock.food = 140;
    w.placeBuilding('player', 'ruka', Math.floor(w.player.fireX) + 6, Math.floor(w.player.fireZ) + 4, true);
    w.placeBuilding('player', 'almacen', Math.floor(w.player.fireX) - 9, Math.floor(w.player.fireZ) + 6, true);
    run(w, 120);
    expect(w.units('player').length).toBeGreaterThan(6);
  });

  it('serializa y restaura el estado completo', () => {
    const w = createScenario('campaign');
    run(w, 20);
    const s = serialize(w.state);
    expect(validate(s)).toBe(true);
    const w2 = new World(s);
    expect(w2.units('player').length).toBe(w.units('player').length);
    expect(w2.state.entities.length).toBe(w.state.entities.length);
    run(w2, 10);
    expect(w2.state.time).toBeGreaterThan(w.state.time);
  });
});
