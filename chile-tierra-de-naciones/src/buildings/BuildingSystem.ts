import type { World } from '../world/World';
import type { Entity, OwnerId, ResourceId } from '../world/types';
import { BUILDINGS } from '../world/defs';
import { Biome, MAP_SIZE, tileSlope } from '../terrain/TerrainGenerator';
import { workerPresent } from '../units/UnitSystem';

export interface PlacementCheck { ok: boolean; reason?: string; fertility?: number }

export const TERRITORY_RADIUS = 26;
export const AI_TERRITORY_RADIUS = 16;

/** Validate a building placement (footprint, slope, water, territory, special rules). */
export function checkPlacement(world: World, owner: OwnerId, type: string, tx: number, tz: number): PlacementCheck {
  const def = BUILDINGS[type];
  if (!def) return { ok: false, reason: 'Edificio desconocido' };
  const [w, h] = def.footprint;
  const N = MAP_SIZE;
  let fert = 0, nearWater = false;
  for (let j = tz; j < tz + h; j++) for (let i = tx; i < tx + w; i++) {
    if (i < 1 || j < 1 || i >= N - 1 || j >= N - 1) return { ok: false, reason: 'Fuera del mapa' };
    const k = j * N + i;
    if (world.nav.occupied[k]) return { ok: false, reason: 'Terreno ocupado' };
    const b = world.terrain.biome[k];
    if (b === Biome.Water || b === Biome.Ford) return { ok: false, reason: 'No se puede construir sobre el agua' };
    if (b === Biome.Snow || b === Biome.Rock) return { ok: false, reason: 'Terreno rocoso o demasiado alto' };
    if (tileSlope(world.terrain, i, j) > 1.1) return { ok: false, reason: 'Pendiente excesiva' };
    const nid = world.nodeAt[k];
    if (nid) {
      const n = world.get(nid)!.node!;
      if (n.type === 'tree' || n.type === 'stone' || n.type === 'araucaria' || n.type === 'clay') return { ok: false, reason: 'Hay árboles o rocas: despeja primero el terreno' };
    }
    if (owner === 'player' && !world.isExplored(i, j)) return { ok: false, reason: 'Terreno inexplorado' };
    fert += world.terrain.fertility[k];
  }
  // shore rule: some tile within 1 of the footprint is water
  for (let j = tz - 1; j <= tz + h && !nearWater; j++) for (let i = tx - 1; i <= tx + w; i++) {
    if (i < 0 || j < 0 || i >= N || j >= N) continue;
    const b = world.terrain.biome[j * N + i];
    if (b === Biome.Water) { nearWater = true; break; }
  }
  fert /= w * h;
  if (def.placement === 'shore' && !nearWater) return { ok: false, reason: 'Debe estar junto al agua' };
  if (def.placement === 'fertile' && fert < 0.3) return { ok: false, reason: 'Suelo poco fértil', fertility: fert };
  const cx = tx + w / 2, cz = tz + h / 2;
  const own = world.buildings(owner).some(b => Math.hypot(b.x - cx, b.z - cz) < TERRITORY_RADIUS);
  if (!own) return { ok: false, reason: 'Demasiado lejos de tu comunidad' };
  const other: OwnerId = owner === 'player' ? 'ai1' : 'player';
  const of = world.faction(other);
  if (Math.hypot(of.fireX - cx, of.fireZ - cz) < AI_TERRITORY_RADIUS) return { ok: false, reason: 'Territorio de la otra comunidad' };
  if (def.maxCount && world.buildings(owner).filter(b => b.building!.type === type).length >= def.maxCount) return { ok: false, reason: `Máximo ${def.maxCount}` };
  return { ok: true, fertility: fert };
}

export function tryPlace(world: World, owner: OwnerId, type: string, tx: number, tz: number): Entity | null {
  const def = BUILDINGS[type];
  const chk = checkPlacement(world, owner, type, tx, tz);
  if (!chk.ok) { if (owner === 'player') world.notify(chk.reason!, 'warn'); return null; }
  if (!world.canAfford(owner, def.cost)) { if (owner === 'player') world.notify('Faltan materiales para ' + def.name, 'warn'); return null; }
  world.pay(owner, def.cost);
  const e = world.placeBuilding(owner, type, tx, tz, false);
  e.building!.playerBuilt = true;
  return e;
}

export function demolish(world: World, e: Entity) {
  const bc = e.building!;
  const def = BUILDINGS[bc.type];
  world.refund(e.owner, def.cost, bc.done ? 0.25 : 0.75);
  for (const id of bc.workers) { const u = world.get(id); if (u?.unit) { u.unit.task = { type: 'idle' }; u.unit.path = []; } }
  world.remove(e.id);
}

function seasonFactor(world: World, type: string): number {
  const s = world.cal.season;
  if (type === 'huerto') return [1, 1.1, 0.75, 0][s];
  if (type === 'pesca') return [1, 1.1, 0.9, 0.5][s];
  return 1;
}

export function updateBuildings(world: World, dt: number) {
  for (const e of world.buildings()) {
    const bc = e.building!;
    const def = BUILDINGS[bc.type];
    // clean worker list
    bc.workers = bc.workers.filter(id => world.get(id)?.unit);
    // construction finished?
    if (!bc.done && bc.progress >= 1) {
      bc.done = true; bc.hp = bc.maxHp;
      const f = world.faction(e.owner);
      f.stats.built[bc.type] = (f.stats.built[bc.type] ?? 0) + 1;
      world.events.push({ type: 'complete', x: e.x, z: e.z, owner: e.owner });
      if (e.owner === 'player') world.notify(`${def.name} terminado.`, 'good', e.x, e.z);
      // builders switch to working there if it needs workers
      if (def.workers > 0) {
        for (const u of world.units(e.owner)) {
          const t = u.unit!.task;
          if (t.type === 'build' && t.buildingId === e.id && bc.workers.length < def.workers) {
            bc.workers.push(u.id); u.unit!.task = { type: 'work', buildingId: e.id }; u.unit!.path = [];
          }
        }
      }
    }
    // fire
    if (bc.burning > 0) {
      bc.hp -= dt * 2.2;
      bc.burning -= dt * (world.state.weather.kind === 'rain' || world.state.weather.kind === 'storm' ? 1.5 : 0.25);
      if (bc.hp <= 0) {
        if (e.owner === 'player') world.notify(`${def.name} fue destruido por el fuego.`, 'bad', e.x, e.z);
        for (const id of bc.workers) { const u = world.get(id); if (u?.unit) u.unit.task = { type: 'idle' }; }
        world.remove(e.id);
        continue;
      }
    }
    if (!bc.done) continue;
    const efficiency = bc.hp < bc.maxHp * 0.5 ? 0.5 : 1;
    const present = bc.workers.filter(id => workerPresent(world, id, e)).length;
    if (bc.type === 'huerto') {
      const sf = seasonFactor(world, 'huerto');
      if (sf === 0) { bc.growth = Math.max(0, bc.growth - dt * 0.002); continue; }
      const fert = avgFertility(world, e);
      const rate = (present / def.workers) * sf * (0.55 + fert * 0.7) * world.mult(e.owner, 'produce.huerto') * efficiency;
      bc.growth += (dt / def.cycle!) * rate;
      if (bc.growth >= 1) {
        bc.growth = 0;
        const amount = Math.round(def.produces!.food! * (1 + (present - 1) * 0.15));
        const got = world.store(e.owner, 'food', amount);
        world.faction(e.owner).stats.gathered['food'] = (world.faction(e.owner).stats.gathered['food'] ?? 0) + got;
        world.events.push({ type: 'harvest', x: e.x, z: e.z, owner: e.owner });
      }
    } else if (def.produces && present > 0) {
      const canRun = !def.consumes || world.canAfford(e.owner, def.consumes);
      if (!canRun) continue;
      bc.cycle += dt * seasonFactor(world, bc.type) * world.mult(e.owner, 'produce.' + bc.type) * efficiency * (bc.type === 'pesca' ? present : 1);
      if (bc.cycle >= def.cycle!) {
        bc.cycle = 0;
        if (def.consumes) world.pay(e.owner, def.consumes);
        for (const [k, v] of Object.entries(def.produces)) {
          const got = world.store(e.owner, k as ResourceId, v ?? 0);
          const f = world.faction(e.owner);
          f.stats.gathered[k] = (f.stats.gathered[k] ?? 0) + got;
        }
        world.events.push({ type: bc.type === 'taller' ? 'build' : 'harvest', x: e.x, z: e.z, owner: e.owner });
      }
    }
  }
}

export function avgFertility(world: World, e: Entity): number {
  const bc = e.building!; let f = 0;
  for (let j = bc.tz; j < bc.tz + bc.h; j++) for (let i = bc.tx; i < bc.tx + bc.w; i++) f += world.terrain.fertility[j * MAP_SIZE + i];
  return f / (bc.w * bc.h);
}

/** spiral search for a valid placement near a point (used by the AI and by events) */
export function findSpot(world: World, owner: OwnerId, type: string, cx: number, cz: number, rMin = 4, rMax = 18): { tx: number; tz: number } | null {
  const [w, h] = BUILDINGS[type].footprint;
  for (let r = rMin; r <= rMax; r++) {
    const steps = Math.max(8, Math.floor(r * 5));
    const off = world.random() * Math.PI * 2;
    for (let s = 0; s < steps; s++) {
      const a = off + (s / steps) * Math.PI * 2;
      const tx = Math.round(cx + Math.cos(a) * r - w / 2), tz = Math.round(cz + Math.sin(a) * r - h / 2);
      // keep a 1-tile gap around blocking buildings so paths stay open
      let gap = true;
      for (let j = tz - 1; j <= tz + h && gap; j++) for (let i = tx - 1; i <= tx + w; i++) {
        if (i < 0 || j < 0 || i >= MAP_SIZE || j >= MAP_SIZE) continue;
        if (world.nav.occupied[j * MAP_SIZE + i]) { gap = false; break; }
      }
      if (!gap) continue;
      if (checkPlacement(world, owner, type, tx, tz).ok) return { tx, tz };
    }
  }
  return null;
}
