import type { World } from '../world/World';
import { Biome, MAP_SIZE } from '../terrain/TerrainGenerator';

/** Wildlife: wandering herds that flee from people; slowly repopulate the valley. */
export function updateAnimals(world: World, dt: number) {
  const units = world.units();
  let count = 0;
  for (const e of world.state.entities) {
    const a = e.animal;
    if (!a || !a.alive || !world.byId.has(e.id)) continue;
    count++;
    a.anim += dt;
    // flee from nearby people
    let fx = 0, fz = 0, near = false;
    for (const u of units) {
      const dx = e.x - u.x, dz = e.z - u.z; const d2 = dx * dx + dz * dz;
      if (d2 < (a.species === 'huemul' ? 20 : 12)) { near = true; const d = Math.sqrt(d2) + 0.01; fx += dx / d; fz += dz / d; }
    }
    if (near && a.fleeing <= 0) {
      a.fleeing = 2.5;
      const len = Math.hypot(fx, fz) || 1;
      a.target = { x: e.x + (fx / len) * 6, z: e.z + (fz / len) * 6 };
    }
    a.fleeing -= dt;
    if (!a.target) {
      a.wait -= dt;
      if (a.wait <= 0) {
        a.target = { x: a.home.x + (world.random() - 0.5) * 14, z: a.home.z + (world.random() - 0.5) * 14 };
        a.wait = 3 + world.random() * 6;
      }
      continue;
    }
    const dx = a.target.x - e.x, dz = a.target.z - e.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.2) { a.target = null; continue; }
    const speed = (a.fleeing > 0 ? 3.6 : 0.8) * (a.species === 'huemul' ? 1.15 : 1);
    const nx = e.x + (dx / d) * speed * dt, nz = e.z + (dz / d) * speed * dt;
    if (world.nav.walkable(Math.floor(nx), Math.floor(nz))) { e.x = nx; e.z = nz; }
    else a.target = null;
    a.heading = Math.atan2(dx, dz);
  }
  // repopulation: roughly one new animal per in-game day when below the valley's capacity
  if (count < 14 && world.random() < dt / 60) {
    for (let tries = 0; tries < 30; tries++) {
      const i = Math.floor(world.random() * MAP_SIZE), j = Math.floor(world.random() * MAP_SIZE);
      if (!world.nav.walkable(i, j) || world.terrain.biome[j * MAP_SIZE + i] !== Biome.Forest) continue;
      if (Math.hypot(i - world.player.fireX, j - world.player.fireZ) < 20) continue;
      const huemul = world.random() < 0.3;
      world.add({
        kind: 'animal', owner: 'nature', x: i + 0.5, z: j + 0.5,
        animal: { species: huemul ? 'huemul' : 'pudu', target: null, wait: 2, heading: 0, alive: true, food: huemul ? 45 : 20, fleeing: 0, home: { x: i + 0.5, z: j + 0.5 }, anim: 0 },
      });
      break;
    }
  }
}
