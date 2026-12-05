import type { World } from './World';
import { updateUnits } from '../units/UnitSystem';
import { updateAnimals } from '../units/AnimalSystem';
import { updateBuildings } from '../buildings/BuildingSystem';
import { updatePopulation } from '../population/PopulationSystem';
import { updateNeighborAI } from '../ai/NeighborAI';
import { updateDiplomacy } from '../ai/Diplomacy';
import { updateWeather } from './Weather';
import { updateEvents } from './Events';
import { updateMissions } from '../missions/MissionSystem';
import { RATE_PERIOD, SEASON_NAMES } from './Time';

/**
 * Fixed-order system pipeline. Pure simulation: no DOM, no Three.js.
 * Can run headless (see tests/simulation.test.ts).
 */
const STEP = 0.05;
let exploreTimer = 0;

export function simulate(world: World, dt: number) {
  let remaining = Math.min(dt, 1.0);
  while (remaining > 1e-6) {
    const h = Math.min(STEP, remaining);
    tick(world, h);
    remaining -= h;
  }
}

function tick(world: World, dt: number) {
  const st = world.state;
  if (st.missionStatus !== 'running' && st.mode === 'campaign') { /* keep world alive after end */ }
  st.time += dt;
  world.updateCalendar();
  if (world.cal.seasonIndex !== st.lastSeasonIndex) {
    st.lastSeasonIndex = world.cal.seasonIndex;
    const s = world.cal.season;
    const msg = ['Llega la primavera: los cultivos vuelven a crecer.', 'Comienza el verano.', 'Llega el otoño: es tiempo de piñones y de preparar el invierno.', 'Llega el invierno: los huertos descansan y los fogones consumen madera.'][s];
    world.notify(`${SEASON_NAMES[s]}. ${msg}`, s === 3 ? 'warn' : 'info');
  }
  updateWeather(world, dt);
  updateUnits(world, dt);
  updateAnimals(world, dt);
  updateBuildings(world, dt);
  updatePopulation(world, 'player', dt);
  updatePopulation(world, 'ai1', dt);
  updateNeighborAI(world, dt);
  updateDiplomacy(world, dt);
  updateEvents(world, dt);
  updateMissions(world, dt);
  regrowNodes(world, dt);
  exploreTimer -= dt;
  if (exploreTimer <= 0) {
    exploreTimer = 0.4;
    for (const u of world.units('player')) world.explore(u.x, u.z, 8);
    for (const b of world.buildings('player')) world.explore(b.x, b.z, 10);
  }
  world.flushRemovals();
}

function regrowNodes(world: World, dt: number) {
  const s = world.cal.season;
  for (const e of world.state.entities) {
    const n = e.node;
    if (!n || !n.regrow || n.amount >= n.max) continue;
    if (s === 3 && n.type !== 'reeds') continue;
    if (n.type === 'araucaria' && s !== 1 && s !== 2) continue; // cones mature through summer into autumn
    n.amount = Math.min(n.max, n.amount + (n.regrow / RATE_PERIOD) * dt);
  }
}
