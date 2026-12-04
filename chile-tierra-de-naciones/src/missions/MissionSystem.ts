import type { World } from '../world/World';
import type { ObjectiveDef } from '../world/defs';

/** Evaluates mission objectives from JSON definitions (data-driven, campaign-agnostic). */
export function evaluateObjective(world: World, o: ObjectiveDef): { progress: number; done: boolean; failed?: boolean } {
  const f = world.player;
  const amt = o.amount ?? 1;
  switch (o.type) {
    case 'gathered': { const v = f.stats.gathered[o.resource!] ?? 0; return { progress: Math.min(1, v / amt), done: v >= amt }; }
    case 'stock': { const v = f.stock[o.resource as keyof typeof f.stock] ?? 0; return { progress: Math.min(1, v / amt), done: v >= amt }; }
    case 'built': { const v = f.stats.built[o.building!] ?? 0; return { progress: Math.min(1, v / amt), done: v >= amt }; }
    case 'population': { const v = world.units('player').length; return { progress: Math.min(1, v / amt), done: v >= amt }; }
    case 'techs': { const v = f.techs.length; return { progress: Math.min(1, v / amt), done: v >= amt }; }
    case 'trade': { const v = f.stats.trades; return { progress: Math.min(1, v / amt), done: v >= amt }; }
    case 'explored': { const v = world.exploredFraction(); return { progress: Math.min(1, v / amt), done: v >= amt }; }
    case 'stockAtSeason': {
      const reached = world.cal.season === o.season || world.cal.seasonIndex > (o.season ?? 3);
      const v = f.stock.food;
      if (reached) return { progress: Math.min(1, v / amt), done: v >= amt, failed: v < amt };
      return { progress: Math.min(1, v / amt), done: false };
    }
    case 'surviveUntil': {
      const targetIndex = ((o.year ?? 2) - 1) * 4 + (o.season ?? 0);
      const pop = world.units('player').length;
      const prog = Math.min(1, world.cal.seasonIndex / targetIndex + world.cal.seasonProgress / targetIndex);
      if (world.cal.seasonIndex >= targetIndex) return { progress: 1, done: pop >= (o.minPopulation ?? 1), failed: pop < (o.minPopulation ?? 1) };
      return { progress: prog, done: false };
    }
  }
  return { progress: 0, done: false };
}

let timer = 0;
export function updateMissions(world: World, dt: number) {
  timer -= dt;
  if (timer > 0) return;
  timer = 0.5;
  const st = world.state;
  if (!world.mission || st.missionStatus !== 'running') return;
  const defs = world.mission.objectives;
  for (const os of st.objectives) {
    if (os.status !== 'active') continue;
    const def = defs.find(d => d.id === os.id);
    if (!def) continue;
    const r = evaluateObjective(world, def);
    os.progress = r.progress;
    if (r.done) {
      os.status = 'done';
      world.notify('Objetivo cumplido: ' + def.text, 'good');
    } else if (r.failed) {
      os.status = 'failed';
      if (def.failable && def.type === 'stockAtSeason') {
        world.notify('El invierno llega con pocas reservas. La comunidad deberá racionar.', 'bad');
        st.modifiers.push({ name: 'player:reservas', key: 'happinessAdd', value: -10, until: st.time + 240 });
      } else world.notify('Objetivo fallido: ' + def.text, 'bad');
    }
  }
  if (world.units('player').length === 0) { st.missionStatus = 'lost'; return; }
  const mains = st.objectives.filter(o => defs.find(d => d.id === o.id)?.main);
  const blocking = mains.filter(o => { const d = defs.find(x => x.id === o.id)!; return o.status === 'active' || (o.status === 'failed' && !d.failable); });
  if (mains.some(o => o.status === 'failed' && !defs.find(x => x.id === o.id)!.failable)) { st.missionStatus = 'lost'; return; }
  if (mains.length && blocking.length === 0) st.missionStatus = 'won';
}

export function resetMissionTimer() { timer = 0; }
