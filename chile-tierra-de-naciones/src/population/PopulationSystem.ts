import type { World } from '../world/World';
import type { OwnerId } from '../world/types';
import { RATE_PERIOD } from '../world/Time';

/**
 * Needs, consumption, indicators, growth and mortality of each community.
 * Indicators approach target values smoothly so the player can see trends.
 */
const approach = (v: number, target: number, rate: number) => v + (Math.max(0, Math.min(100, target)) - v) * Math.min(1, rate);

export function updatePopulation(world: World, owner: OwnerId, dt: number) {
  const f = world.faction(owner);
  const units = world.units(owner);
  const pop = units.length;
  const s = f.stock;
  const winter = world.cal.season === 3;
  const diff = owner === 'player' ? world.state.difficulty : 1;
  if (pop === 0) return;

  // --- consumption: 2 food / person / day (more in winter); spoilage of stored food
  const eat = pop * (2 / RATE_PERIOD) * dt * (winter ? 1.25 : 1) * diff * world.mult(owner, 'consumption');
  s.food = Math.max(0, s.food - eat);
  const spoil = s.food * (0.012 / RATE_PERIOD) * dt * world.mult(owner, 'spoilage') * (world.cal.season === 1 ? 1.5 : 1);
  s.food = Math.max(0, s.food - spoil);
  const starving = s.food <= 0.01;

  // --- heating: in winter (and cold nights of autumn) the fires burn wood
  const needHeat = winter || (world.cal.season === 2 && world.cal.isNight);
  let cold = false;
  if (needHeat) {
    const burn = pop * (0.5 / RATE_PERIOD) * dt * (winter ? 1 : 0.5) * diff;
    if (s.wood >= burn) s.wood -= burn; else { s.wood = 0; cold = true; }
  }

  const housing = world.housing(owner);
  const homeless = Math.max(0, pop - housing);
  const busy = units.filter(u => { const t = u.unit!.task.type; return t !== 'idle' && t !== 'gatherAtFire' && t !== 'move'; }).length;

  // --- knowledge: people gathered around the fire at night share knowledge
  const atFire = units.filter(u => u.unit!.task.type === 'gatherAtFire' && Math.hypot(u.x - f.fireX, u.z - f.fireZ) < 3.6).length;
  if (atFire > 0) s.knowledge += atFire * 0.06 * dt * (1 + f.indicators.cohesion / 200);
  // a smaller trickle from experience during the day
  s.knowledge += busy * 0.004 * dt;

  // --- indicators
  const I = f.indicators;
  const k = dt / 8;
  const foodTarget = starving ? 0 : Math.min(100, (s.food / Math.max(1, pop * 5)) * 100);
  I.food = approach(I.food, foodTarget, k * 2);
  const coldResist = world.mult(owner, 'coldResist');
  let healthT = 85 - (starving ? 45 : 0) - (cold ? 35 * coldResist : 0) - (homeless / pop) * 25 - (winter ? 8 * coldResist : 0);
  healthT += modSum(world, owner, 'healthAdd');
  I.health = approach(I.health, healthT, k * 0.35);
  I.education = approach(I.education, 10 + f.techs.length * 14 + Math.min(20, s.knowledge / 5), k);
  I.employment = approach(I.employment, (busy / pop) * 100, k * 2);
  const cohesionT = 45 + Math.min(25, atFire * 4) + Math.min(15, f.stats.trades * 5) + modSum(world, owner, 'cohesionAdd') - homeless * 3;
  I.cohesion = approach(I.cohesion, cohesionT, k * 0.3);
  const happyT = 45 + (I.food - 50) * 0.3 + (homeless ? -15 : 10) + (I.cohesion - 50) * 0.3 + (cold ? -20 : 0) + modSum(world, owner, 'happinessAdd');
  I.happiness = approach(I.happiness, happyT, k * 0.5);
  const d = world.state.diplomacy;
  const burning = world.buildings(owner).some(b => b.building!.burning > 0);
  const secT = 55 + (d.contacted ? (d.relation - 50) * 0.5 : 0) + (housing >= pop ? 15 : -10) - (burning ? 25 : 0) + modSum(world, owner, 'securityAdd');
  I.security = approach(I.security, secT, k);
  for (const u of units) u.unit!.hunger = I.food / 100;

  // --- growth: new families join when there is room, food and wellbeing
  if (pop < housing && I.food > 45 && I.health > 50 && I.happiness > 40 && s.food > pop * 3) {
    const rate = (1 / (38 * diff)) * (winter ? 0.4 : 1) * (0.6 + I.happiness / 100);
    f.growth += dt * rate;
    if (f.growth >= 1) {
      f.growth = 0;
      const u = world.spawnVillager(owner, f.fireX + (world.random() - 0.5) * 3, f.fireZ + 2.5);
      f.stats.births++;
      world.events.push({ type: 'birth', x: u.x, z: u.z, owner });
      if (owner === 'player') world.notify(`${u.unit!.name} se suma a la comunidad.`, 'good', u.x, u.z);
    }
  } else f.growth = Math.max(0, f.growth - dt * 0.002);

  // --- mortality under severe hardship
  if (I.health < 22 && pop > 0 && world.random() < (dt / RATE_PERIOD) * 0.6 * ((22 - I.health) / 22)) {
    const victim = units[Math.floor(world.random() * units.length)];
    const name = victim.unit!.name;
    for (const b of world.buildings(owner)) { const w = b.building!.workers; const i = w.indexOf(victim.id); if (i >= 0) w.splice(i, 1); }
    world.remove(victim.id);
    f.stats.deaths++;
    I.cohesion = Math.max(0, I.cohesion - 5);
    world.events.push({ type: 'death', x: victim.x, z: victim.z, owner });
    if (owner === 'player') world.notify(`Ha fallecido ${name}. La comunidad despide a uno de los suyos.`, 'bad');
  }

  if (owner === 'player') {
    if (starving && world.random() < dt / 20) world.notify('¡No quedan alimentos! La salud de la comunidad empeora.', 'bad');
    if (cold && world.random() < dt / 20) world.notify('Sin madera para los fogones: la comunidad pasa frío.', 'bad');
  }
}

function modSum(world: World, owner: OwnerId, key: string): number {
  let s = 0;
  for (const m of world.state.modifiers) if (m.key === key && (m.name.startsWith(owner + ':') || !m.name.includes(':'))) s += m.value;
  return s;
}
