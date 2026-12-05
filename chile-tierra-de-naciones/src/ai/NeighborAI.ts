import type { World } from '../world/World';
import type { Entity, OwnerId, ResourceId } from '../world/types';
import { BUILDINGS } from '../world/defs';
import { findSpot, tryPlace } from '../buildings/BuildingSystem';
import { assignTarget, findNearestNode } from '../units/UnitSystem';
import { aiNeeds, maybeCreateOffer } from './Diplomacy';
import { research } from '../economy/Economy';

/**
 * Utility-based AI for a neighbouring community. Every few seconds it:
 *  1. evaluates needs (food per person, housing, materials, season ahead),
 *  2. decides what to build (housing, fields, storage, fishing),
 *  3. distributes idle people among jobs weighted by need,
 *  4. develops techniques when it has spare knowledge,
 *  5. proposes trades based on its surpluses/deficits (Diplomacy).
 * Its "profile" is situational: a prosperous AI expands; a struggling one prioritises
 * food; when the player's community grows much larger, the AI favours trade.
 */
export interface AIProfile { expansion: number; caution: number; tradeOpenness: number }

export function aiProfile(world: World): AIProfile {
  const aiPop = world.units('ai1').length, plPop = world.units('player').length;
  const prosperity = Math.min(1.5, world.ai.stock.food / Math.max(1, aiPop * 6));
  return {
    expansion: 0.5 + prosperity * 0.4,
    caution: world.cal.season >= 2 ? 0.8 : 0.4,           // stockpile before winter
    tradeOpenness: 0.4 + Math.min(0.5, Math.max(0, plPop - aiPop) * 0.05) + world.state.diplomacy.relation / 200,
  };
}

let brainTimer = 0;
export function resetAI() { brainTimer = 0; }

export function updateNeighborAI(world: World, dt: number) {
  brainTimer -= dt;
  if (brainTimer > 0) return;
  brainTimer = 4;
  const owner: OwnerId = 'ai1';
  const f = world.ai;
  const units = world.units(owner);
  const pop = units.length;
  if (!pop) return;
  const prof = aiProfile(world);
  const s = f.stock;
  const blds = world.buildings(owner);
  const count = (t: string) => blds.filter(b => b.building!.type === t).length;
  const pending = blds.filter(b => !b.building!.done);

  // ---- 1. construction decisions (one site at a time)
  if (pending.length === 0) {
    let want: string | null = null;
    if (world.housing(owner) <= pop + 1 && count('ruka') < 5) want = 'ruka';
    else if (count('huerto') < Math.ceil(pop / 5) && world.cal.season < 2) want = 'huerto';
    else if (count('almacen') === 0 && pop >= 8) want = 'almacen';
    else if (count('pesca') === 0 && pop >= 9) want = 'pesca';
    else if (count('taller') === 0 && pop >= 10) want = 'taller';
    else if (prof.expansion > 0.9 && count('ruka') < 5) want = 'ruka';
    if (want && world.canAfford(owner, BUILDINGS[want].cost)) {
      const spot = findSpot(world, owner, want, f.fireX, f.fireZ, 4, want === 'pesca' ? 30 : 16);
      if (spot) {
        const b = tryPlace(world, owner, want, spot.tx, spot.tz);
        if (b) {
          const builders = units.filter(u => u.unit!.task.type === 'idle' || u.unit!.task.type === 'gather').slice(0, 2);
          for (const u of builders) assignTarget(world, u, b, b.x, b.z);
        }
      }
    }
  } else {
    // make sure someone is building
    const site = pending[0];
    const builders = units.filter(u => u.unit!.task.type === 'build');
    if (builders.length < 2) {
      const u = units.find(u => u.unit!.task.type === 'idle') ?? units.find(u => u.unit!.task.type === 'gather');
      if (u) assignTarget(world, u, site, site.x, site.z);
    }
  }

  // ---- 2. staff production buildings
  for (const b of blds) {
    const bc = b.building!; const def = BUILDINGS[bc.type];
    if (!bc.done || def.workers === 0) continue;
    if (bc.type === 'huerto' && world.cal.season === 3) continue;
    while (bc.workers.length < def.workers) {
      const u = units.find(u => u.unit!.task.type === 'idle');
      if (!u) break;
      assignTarget(world, u, b, b.x, b.z);
    }
  }
  // damaged buildings
  for (const b of blds) if (b.building!.done && (b.building!.burning > 0 || b.building!.hp < b.building!.maxHp * 0.6)) {
    const u = units.find(u => u.unit!.task.type === 'idle' || u.unit!.task.type === 'gather');
    if (u) assignTarget(world, u, b, b.x, b.z);
  }

  // ---- 3. distribute idle people by need
  const need = aiNeeds(world);
  const weights: [string, ResourceId, number][] = [
    ['berry', 'food', need.food! * (1 + prof.caution)],
    ['tree', 'wood', need.wood! * (world.cal.season >= 2 ? 1.3 : 1)],
    ['reeds', 'fibers', need.fibers!],
    ['stone', 'stone', need.stone! * 0.7],
    ['clay', 'clay', need.clay! * 0.5],
  ];
  if (world.cal.season === 2) weights.push(['araucaria', 'food', need.food! * 1.2]);
  if (world.cal.season === 3) weights[0][2] = 0; // no berries in winter
  for (const u of units) {
    const tt = u.unit!.task.type; if (tt !== 'idle' && tt !== 'gatherAtFire') continue;
    const total = weights.reduce((a, w) => a + w[2], 0);
    let r = world.random() * total, pick = weights[0];
    for (const w of weights) { r -= w[2]; if (r <= 0) { pick = w; break; } }
    let node: Entity | null = findNearestNode(world, u.x, u.z, pick[0], 24);
    if (!node && pick[1] === 'food') {
      // hunt if no berries
      const prey = world.state.entities.find(a => a.animal?.alive && Math.hypot(a.x - f.fireX, a.z - f.fireZ) < 26);
      if (prey) { assignTarget(world, u, prey, prey.x, prey.z); continue; }
    }
    if (!node) node = findNearestNode(world, u.x, u.z, 'tree', 24);
    if (node) assignTarget(world, u, node, node.x, node.z);
  }

  // ---- 4. techniques
  for (const t of ['seleccion_semillas', 'piedra_pulida', 'alfareria', 'redes']) {
    if (!f.techs.includes(t) && s.knowledge > 45) { research(world, owner, t); break; }
  }

  // ---- 5. trade
  if (world.random() < prof.tradeOpenness) maybeCreateOffer(world);
}
