import { describe, it, expect } from 'vitest';
import { createScenario } from '../src/world/Scenario';
import { simulate } from '../src/world/Simulation';
import type { World } from '../src/world/World';
import type { Entity } from '../src/world/types';
import { assignTarget, findNearestNode } from '../src/units/UnitSystem';
import { findSpot, tryPlace } from '../src/buildings/BuildingSystem';
import { BUILDINGS } from '../src/world/defs';
import { resolveEvent } from '../src/world/Events';
import { executeTrade } from '../src/ai/Diplomacy';
import { research } from '../src/economy/Economy';

/**
 * A simple scripted player (no knowledge of internals beyond the public commands the UI
 * uses) plays "El nacimiento de una comunidad". Verifies the mission is winnable and that
 * its pacing fits the intended 20–30 minute session.
 */
function bot(w: World) {
  const f = w.player, units = w.units('player');
  if (w.state.pendingEvent) resolveEvent(w, w.state.pendingEvent.choices[0].effect);
  const count = (t: string) => w.buildings('player').filter(b => b.building!.type === t).length;
  const pending = w.buildings('player').filter(b => !b.building!.done);
  const want = ['ruka', 'huerto', 'ruka', 'almacen', 'ruka', 'pesca', 'huerto', 'ruka', 'taller'];
  if (pending.length === 0) {
    const have: Record<string, number> = {};
    for (const t of want) {
      have[t] = (have[t] ?? 0) + 1;
      if (count(t) - (t === 'ruka' ? 1 : 0) >= have[t]) continue;
      if (w.canAfford('player', BUILDINGS[t].cost)) {
        const spot = findSpot(w, 'player', t, f.fireX, f.fireZ, 4, 20);
        if (spot) { const b = tryPlace(w, 'player', t, spot.tx, spot.tz); if (b) units.slice(0, 2).forEach(u => assignTarget(w, u, b, b.x, b.z)); }
      }
      break;
    }
  }
  for (const b of w.buildings('player')) {
    const def = BUILDINGS[b.building!.type];
    if (b.building!.done && def.workers && b.building!.workers.length < def.workers && !(b.building!.type === 'huerto' && w.cal.season === 3)) {
      const u = units.find(x => x.unit!.task.type === 'idle' || x.unit!.task.type === 'gatherAtFire'); if (u) assignTarget(w, u, b, b.x, b.z);
    }
  }
  // explorer goes to contact the neighbours
  if (!w.state.diplomacy.contacted && w.state.time > 200) {
    const scout = units[units.length - 1];
    if (scout.unit!.task.type !== 'explore') { scout.unit!.task = { type: 'explore', tx: w.ai.fireX - 6, tz: w.ai.fireZ }; scout.unit!.path = []; }
  }
  if (w.state.diplomacy.contacted && f.stats.trades === 0 && f.stock.wood > 30) executeTrade(w, { wood: 25 }, { food: 15 });
  for (const t of ['seleccion_semillas', 'piedra_pulida', 'alfareria']) if (research(w, 'player', t)) break;
  let i = 0;
  for (const u of units) {
    const t = u.unit!.task.type;
    if (t !== 'idle' && t !== 'gatherAtFire') continue;
    i++;
    const s = w.cal.season;
    const order = f.stock.fibers < 25 ? ['reeds', 'tree', 'berry'] : f.stock.wood < 60 ? ['tree', 'berry', 'reeds'] : s === 2 ? ['araucaria', 'berry', 'tree'] : ['berry', 'tree', 'stone', 'clay'];
    const type = order[i % order.length];
    let n: Entity | null = findNearestNode(w, u.x, u.z, type, 30, 'player');
    if (!n) n = findNearestNode(w, u.x, u.z, 'tree', 30, 'player');
    if (n) assignTarget(w, u, n, n.x, n.z);
  }
}

describe('misión 1 jugable de principio a fin', () => {
  it('un jugador simple completa la misión en un tiempo razonable', () => {
    const w = createScenario('campaign');
    let wonAt = -1;
    for (let t = 0; t < 1800 && wonAt < 0; t += 0.5) {
      simulate(w, 0.5);
      if (Math.round(t * 2) % 4 === 0) bot(w);
      if (w.state.missionStatus === 'won') wonAt = w.state.time;
      if (w.state.missionStatus === 'lost') break;
    }
    const report = w.state.objectives.map(o => `${o.id}:${o.status}:${o.progress.toFixed(2)}`).join(' ');
    console.log('Ganada a los', (wonAt / 60).toFixed(1), 'min ·', report, '· pob', w.units('player').length, '· IA', w.units('ai1').length, 'hab /', w.buildings('ai1').length, 'edif. · técnicas', w.faction('player').techs.length, '· saber', Math.floor(w.faction('player').stock.knowledge));
    expect(w.state.missionStatus).toBe('won');
    expect(wonAt).toBeGreaterThan(15 * 60);
    expect(wonAt).toBeLessThan(30 * 60);
  }, 60000);
});
