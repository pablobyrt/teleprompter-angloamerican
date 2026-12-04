import type { World } from '../world/World';
import type { Entity, ResourceId, UnitTask, OwnerId } from '../world/types';
import { BUILDINGS, NODE_RESOURCE } from '../world/defs';
import { MAP_SIZE } from '../terrain/TerrainGenerator';

const CARRY_CAP = 10;
const REACH = 1.25;

/** Task commands (used by player input and AI). */
export function command(world: World, unit: Entity, task: UnitTask) {
  const u = unit.unit!;
  u.task = task; u.path = []; u.timer = 0; u.repath = 0;
  if (task.type === 'move') { /* path set by caller */ }
}

export function commandMove(world: World, unit: Entity, x: number, z: number, spread = 0): boolean {
  const u = unit.unit!;
  const gi = Math.floor(x), gj = Math.floor(z);
  const p = world.pf.find(Math.floor(unit.x), Math.floor(unit.z), gi, gj);
  u.task = { type: 'move' }; u.timer = 0;
  if (!p) { u.task = { type: 'idle' }; u.path = []; return false; }
  if (p.length) { p[p.length - 1] = { x: x + spread * 0.3, z: z + spread * 0.3 }; }
  if (!world.nav.walkable(Math.floor(p[p.length - 1].x), Math.floor(p[p.length - 1].z))) p[p.length - 1] = { x: Math.floor(p[p.length - 1].x) + 0.5, z: Math.floor(p[p.length - 1].z) + 0.5 };
  u.path = p.slice(1);
  return true;
}

function pathTo(world: World, unit: Entity, tx: number, tz: number): boolean {
  const u = unit.unit!;
  const p = world.pf.find(Math.floor(unit.x), Math.floor(unit.z), Math.floor(tx), Math.floor(tz));
  if (!p) { u.path = []; return false; }
  u.path = p.slice(1);
  return true;
}

function nearestDropoff(world: World, unit: Entity): Entity | null {
  let best: Entity | null = null, bd = 1e9;
  for (const b of world.buildings(unit.owner)) {
    const bc = b.building!;
    if (!bc.done || !BUILDINGS[bc.type].dropoff) continue;
    const d = world.distToBuilding(unit.x, unit.z, b);
    if (d < bd) { bd = d; best = b; }
  }
  return best;
}

export function findNearestNode(world: World, x: number, z: number, type: string, radius: number, owner?: OwnerId): Entity | null {
  let best: Entity | null = null, bd = radius * radius;
  const r = Math.ceil(radius);
  const ci = Math.floor(x), cj = Math.floor(z);
  for (let j = Math.max(0, cj - r); j <= Math.min(MAP_SIZE - 1, cj + r); j++)
    for (let i = Math.max(0, ci - r); i <= Math.min(MAP_SIZE - 1, ci + r); i++) {
      const id = world.nodeAt[j * MAP_SIZE + i];
      if (!id) continue;
      const n = world.get(id);
      if (!n || n.node!.type !== type || n.node!.amount < 1) continue;
      if (owner === 'player' && !world.isExplored(i, j)) continue;
      const d = (i + 0.5 - x) ** 2 + (j + 0.5 - z) ** 2;
      if (d < bd) { bd = d; best = n; }
    }
  return best;
}

function seasonalYield(world: World, type: string): number {
  const s = world.cal.season;
  if (type === 'berry') return s === 3 ? 0 : s === 1 ? 1.3 : 1;
  if (type === 'araucaria') return s === 2 ? 1 : 0; // piñones only in autumn
  if (type === 'reeds') return s === 3 ? 0.5 : 1;
  return 1;
}

/** advance along the path; returns true when the path is finished */
function followPath(world: World, e: Entity, dt: number): boolean {
  const u = e.unit!;
  if (!u.path.length) return true;
  const wp = u.path[0];
  const dx = wp.x - e.x, dz = wp.z - e.z;
  const d = Math.hypot(dx, dz);
  const i = Math.floor(e.x), j = Math.floor(e.z);
  const c = world.nav.inBounds(i, j) ? (world.nav.base[j * MAP_SIZE + i] || 1) : 1;
  let sp = u.speed / Math.sqrt(c);
  if (world.state.weather.kind === 'snow') sp *= 0.75;
  if (world.state.weather.kind === 'storm' || world.state.weather.kind === 'rain') sp *= 0.9;
  if (world.faction(e.owner).stock.food <= 0) sp *= 0.8;
  const step = sp * dt;
  if (d <= step) { e.x = wp.x; e.z = wp.z; u.path.shift(); }
  else { e.x += (dx / d) * step; e.z += (dz / d) * step; }
  const targetHeading = Math.atan2(dx, dz);
  let dh = targetHeading - u.heading;
  while (dh > Math.PI) dh -= Math.PI * 2; while (dh < -Math.PI) dh += Math.PI * 2;
  u.heading += dh * Math.min(1, dt * 10);
  u.anim = u.carry ? 'carry' : 'walk';
  return u.path.length === 0;
}

function gatherRate(world: World, e: Entity, res: string): number {
  const f = world.faction(e.owner);
  let r = res === 'wood' ? 0.75 : res === 'stone' ? 0.55 : res === 'clay' ? 0.7 : res === 'fibers' ? 0.9 : 1.0;
  r *= world.mult(e.owner, 'gather.' + res);
  if (f.stock.tools > 0) r *= 1.25;
  if (world.cal.isNight) r *= 0.75;
  const w = world.state.weather.kind;
  if (w === 'rain') r *= 0.88; else if (w === 'storm') r *= 0.7; else if (w === 'snow') r *= 0.8;
  // learned trade: practice makes faster (aprender oficios), up to +30%
  r *= 1 + Math.min(0.3, (e.unit!.skill[res] ?? 0) / 300);
  return r;
}

function deliverNow(world: World, e: Entity, resume?: UnitTask) {
  const u = e.unit!;
  u.task = { type: 'deliver', resume }; u.path = []; u.timer = 0;
}

function goIdle(e: Entity) { const u = e.unit!; u.task = { type: 'idle' }; u.path = []; u.timer = 0; u.anim = 'idle'; }

export function updateUnits(world: World, dt: number) {
  const units = world.units();
  for (const e of units) updateUnit(world, e, dt);
  // soft separation (unit-unit collision avoidance)
  for (let a = 0; a < units.length; a++) {
    const A = units[a];
    if (A.unit!.anim === 'work') continue;
    for (let b = a + 1; b < units.length; b++) {
      const B = units[b];
      const dx = B.x - A.x, dz = B.z - A.z; const d2 = dx * dx + dz * dz;
      if (d2 > 0.16 || d2 < 1e-6) continue;
      const d = Math.sqrt(d2), push = (0.4 - d) * 0.5;
      const nx = dx / d, nz = dz / d;
      const ai = Math.floor(A.x - nx * push), aj = Math.floor(A.z - nz * push);
      if (world.nav.walkable(ai, aj)) { A.x -= nx * push; A.z -= nz * push; }
      if (B.unit!.anim !== 'work') {
        const bi = Math.floor(B.x + nx * push), bj = Math.floor(B.z + nz * push);
        if (world.nav.walkable(bi, bj)) { B.x += nx * push; B.z += nz * push; }
      }
    }
  }
}

function updateUnit(world: World, e: Entity, dt: number) {
  const u = e.unit!;
  const t = u.task;
  switch (t.type) {
    case 'idle': {
      u.anim = 'idle';
      u.timer += dt;
      if (u.timer > 4) {
        u.timer = 0;
        const f = world.faction(e.owner);
        if (world.cal.isNight && Math.hypot(e.x - f.fireX, e.z - f.fireZ) > 3.5) { u.task = { type: 'gatherAtFire' }; break; }
        // autonomy: help a nearby construction site
        if (e.owner === 'player') {
          const site = world.buildings('player').find(b => !b.building!.done && world.distToBuilding(e.x, e.z, b) < 10);
          if (site) { u.task = { type: 'build', buildingId: site.id }; break; }
          if (u.carry && u.carry.amount > 0) { deliverNow(world, e); break; }
        }
      }
      break;
    }
    case 'move': {
      if (followPath(world, e, dt)) goIdle(e);
      break;
    }
    case 'explore': {
      if (!u.path.length) {
        if (Math.hypot(e.x - t.tx, e.z - t.tz) < 2) { goIdle(e); break; }
        if (!pathTo(world, e, t.tx, t.tz)) { goIdle(e); break; }
      }
      if (followPath(world, e, dt) && Math.hypot(e.x - t.tx, e.z - t.tz) < 2) goIdle(e);
      break;
    }
    case 'gatherAtFire': {
      const f = world.faction(e.owner);
      if (!world.cal.isNight) { goIdle(e); break; }
      const d = Math.hypot(e.x - f.fireX, e.z - f.fireZ);
      if (d > 3.2) {
        if (!u.path.length) {
          const a = (e.id * 2.4) % (Math.PI * 2);
          const tx = f.fireX + Math.cos(a) * 2.2, tz = f.fireZ + Math.sin(a) * 2.2;
          if (!pathTo(world, e, tx, tz)) { goIdle(e); break; }
          u.path.push({ x: tx, z: tz });
        }
        followPath(world, e, dt);
      } else {
        u.path = []; u.anim = 'idle';
        u.heading = Math.atan2(f.fireX - e.x, f.fireZ - e.z);
      }
      break;
    }
    case 'gather': {
      let node = world.get(t.nodeId);
      const nodeOk = node && node.node && node.node.amount >= 1 && seasonalYield(world, node.node.type) > 0;
      if (!nodeOk) {
        const type = node?.node?.type ?? (u.skill['__lastType'] !== undefined ? ['tree', 'berry', 'stone', 'clay', 'reeds', 'araucaria', 'meat'][u.skill['__lastType']!] : null);
        const next = type ? findNearestNode(world, e.x, e.z, type === 'meat' ? 'berry' : type, 14, e.owner) : null;
        if (next && (!node || seasonalYield(world, next.node!.type) > 0)) { t.nodeId = next.id; u.path = []; node = next; }
        else { if (u.carry) deliverNow(world, e); else goIdle(e); break; }
      }
      const n = node!.node!;
      const res = NODE_RESOURCE[n.type] as ResourceId;
      const carryKey: ResourceId | 'pinon' = n.type === 'araucaria' ? 'pinon' : res;
      if (u.carry && (u.carry.res !== carryKey || u.carry.amount >= carryCap(world, e))) { deliverNow(world, e, { type: 'gather', nodeId: node!.id }); break; }
      const d = Math.hypot(e.x - node!.x, e.z - node!.z);
      if (d > REACH) {
        if (!u.path.length) {
          u.repath += 1;
          if (u.repath > 3 || !pathTo(world, e, node!.x, node!.z)) { goIdle(e); break; }
        }
        followPath(world, e, dt);
        break;
      }
      u.path = []; u.repath = 0;
      u.anim = 'work';
      u.heading = Math.atan2(node!.x - e.x, node!.z - e.z);
      u.timer += dt * gatherRate(world, e, res) * seasonalYield(world, n.type);
      if (u.timer >= 1) {
        u.timer -= 1;
        if (!u.carry) u.carry = { res: carryKey, amount: 0 };
        u.carry.amount += 1; n.amount -= 1;
        u.skill[res] = (u.skill[res] ?? 0) + 1;
        u.skill['__lastType'] = ['tree', 'berry', 'stone', 'clay', 'reeds', 'araucaria', 'meat'].indexOf(n.type);
        world.events.push({ type: n.type === 'tree' ? 'chop' : n.type === 'stone' ? 'mine' : 'harvest', x: node!.x, z: node!.z, owner: e.owner });
        if (n.amount < 1 && n.regrow === 0) world.remove(node!.id);
        if (u.carry.amount >= carryCap(world, e)) deliverNow(world, e, { type: 'gather', nodeId: node!.id });
      }
      break;
    }
    case 'hunt': {
      const a = world.get(t.animalId);
      if (!a || !a.animal || !a.animal.alive) { goIdle(e); break; }
      const d = Math.hypot(e.x - a.x, e.z - a.z);
      if (d > 1.4) {
        u.repath -= dt;
        if (!u.path.length || u.repath <= 0) { u.repath = 1.5; if (!pathTo(world, e, a.x, a.z)) { goIdle(e); break; } }
        followPath(world, e, dt);
        break;
      }
      u.anim = 'work'; u.path = [];
      u.heading = Math.atan2(a.x - e.x, a.z - e.z);
      u.timer += dt;
      if (u.timer > 1.6) {
        a.animal.alive = false;
        world.remove(a.id);
        const ti = Math.floor(a.x), tj = Math.floor(a.z);
        let node: Entity | null = null;
        if (!world.nodeAt[tj * MAP_SIZE + ti]) node = world.addNode('meat', ti, tj, a.animal.food, 0, a.animal.species === 'huemul' ? 1 : 0, 1);
        world.events.push({ type: 'harvest', x: a.x, z: a.z, owner: e.owner });
        if (node) { u.task = { type: 'gather', nodeId: node.id }; u.timer = 0; }
        else { u.carry = { res: 'food', amount: Math.min(10, a.animal.food) }; deliverNow(world, e); }
      }
      break;
    }
    case 'deliver': {
      if (!u.carry || u.carry.amount <= 0) { u.carry = null; if (t.resume) { u.task = t.resume; u.path = []; } else goIdle(e); break; }
      const drop = nearestDropoff(world, e);
      if (!drop) { goIdle(e); break; }
      const d = world.distToBuilding(e.x, e.z, drop);
      if (d > REACH) {
        if (!u.path.length) {
          const b = drop.building!;
          if (!pathTo(world, e, b.tx + b.w / 2, b.tz + b.h / 2)) { goIdle(e); break; }
          // path to a blocked building stops adjacent; if it still does not reach, accept proximity
        }
        if (followPath(world, e, dt) && world.distToBuilding(e.x, e.z, drop) > 2.2) { u.path = []; u.repath += 1; if (u.repath > 3) goIdle(e); }
        if (world.distToBuilding(e.x, e.z, drop) > 2.2 || u.path.length) break;
      }
      const res: ResourceId = u.carry.res === 'pinon' ? 'food' : u.carry.res;
      const stored = world.store(e.owner, res, u.carry.amount);
      const f = world.faction(e.owner);
      f.stats.gathered[res] = (f.stats.gathered[res] ?? 0) + stored;
      if (u.carry.res === 'pinon') f.stats.gathered['pinon'] = (f.stats.gathered['pinon'] ?? 0) + stored;
      if (stored < u.carry.amount && e.owner === 'player' && world.random() < 0.2) world.notify('Almacenes llenos: construye un almacén comunitario.', 'warn');
      world.events.push({ type: 'deliver', x: e.x, z: e.z, owner: e.owner });
      u.carry = null; u.repath = 0;
      if (t.resume) { u.task = t.resume; u.path = []; } else goIdle(e);
      break;
    }
    case 'build':
    case 'repair': {
      const b = world.get(t.buildingId);
      if (!b || !b.building) { goIdle(e); break; }
      const bc = b.building;
      if (t.type === 'build' && bc.done) { goIdle(e); break; }
      if (t.type === 'repair' && bc.hp >= bc.maxHp && bc.burning <= 0) { goIdle(e); break; }
      const d = world.distToBuilding(e.x, e.z, b);
      if (d > REACH) {
        if (!u.path.length) {
          u.repath += 1;
          if (u.repath > 4 || !pathTo(world, e, bc.tx + bc.w / 2, bc.tz + bc.h / 2)) { goIdle(e); break; }
        }
        followPath(world, e, dt);
        if (u.path.length || world.distToBuilding(e.x, e.z, b) > 2.0) break;
      }
      u.path = []; u.repath = 0;
      u.anim = 'work';
      u.heading = Math.atan2(b.x - e.x, b.z - e.z);
      const toolBonus = world.faction(e.owner).stock.tools > 0 ? 1.3 : 1;
      if (t.type === 'build') {
        const def = BUILDINGS[bc.type];
        bc.progress = Math.min(1, bc.progress + (dt * toolBonus) / def.buildTime);
        bc.hp = Math.max(bc.hp, def.hp * (0.3 + 0.7 * bc.progress));
        u.timer += dt;
        if (u.timer > 0.9) { u.timer = 0; world.events.push({ type: 'build', x: b.x, z: b.z, owner: e.owner }); }
        u.skill['build'] = (u.skill['build'] ?? 0) + dt;
      } else {
        if (bc.burning > 0) { bc.burning = Math.max(0, bc.burning - dt * 2.5); }
        else {
          const f = world.faction(e.owner);
          u.timer += dt;
          if (u.timer > 1) {
            u.timer = 0;
            if (f.stock.wood < 1) { if (e.owner === 'player') world.notify('No hay madera para reparar.', 'warn'); goIdle(e); break; }
            f.stock.wood -= 1; bc.hp = Math.min(bc.maxHp, bc.hp + 8 * toolBonus);
            world.events.push({ type: 'build', x: b.x, z: b.z, owner: e.owner });
          }
        }
      }
      break;
    }
    case 'work': {
      const b = world.get(t.buildingId);
      if (!b || !b.building || !b.building.done) { goIdle(e); break; }
      const bc = b.building;
      if (!bc.workers.includes(e.id)) { goIdle(e); break; }
      const inside = !BLOCKS_ENTRY(bc.type) && e.x >= bc.tx && e.x <= bc.tx + bc.w && e.z >= bc.tz && e.z <= bc.tz + bc.h;
      const d = world.distToBuilding(e.x, e.z, b);
      if (!inside && d > REACH) {
        if (!u.path.length) {
          u.repath += 1;
          if (u.repath > 4 || !pathTo(world, e, bc.tx + bc.w / 2, bc.tz + bc.h / 2)) { removeWorker(world, e); goIdle(e); break; }
        }
        followPath(world, e, dt);
        break;
      }
      u.repath = 0;
      // field workers walk between rows; others work in place
      if (bc.type === 'huerto' && world.cal.season !== 3) {
        if (u.path.length) { followPath(world, e, dt); u.anim = 'walk'; }
        else {
          u.timer += dt; u.anim = 'work';
          if (u.timer > 4) { u.timer = 0; u.path = [{ x: bc.tx + 0.5 + world.random() * (bc.w - 1), z: bc.tz + 0.5 + world.random() * (bc.h - 1) }]; }
        }
      } else {
        u.path = []; u.anim = world.cal.season === 3 && bc.type === 'huerto' ? 'idle' : 'work';
        u.heading = Math.atan2(b.x - e.x, b.z - e.z);
      }
      u.skill[bc.type] = (u.skill[bc.type] ?? 0) + dt;
      break;
    }
  }
}

function BLOCKS_ENTRY(type: string) { return type === 'fogon' || type === 'ruka' || type === 'almacen' || type === 'taller'; }

function carryCap(world: World, e: Entity) { return CARRY_CAP + (world.faction(e.owner).techs.includes('redes') ? 2 : 0); }

export function removeWorker(world: World, e: Entity) {
  for (const b of world.buildings(e.owner)) {
    const w = b.building!.workers; const i = w.indexOf(e.id); if (i >= 0) w.splice(i, 1);
  }
}

/** Is this worker currently present at its workplace? (used by production) */
export function workerPresent(world: World, unitId: number, b: Entity): boolean {
  const u = world.get(unitId);
  if (!u || !u.unit || u.unit.task.type !== 'work' || (u.unit.task as { buildingId: number }).buildingId !== b.id) return false;
  const bc = b.building!;
  const inside = u.x >= bc.tx - 0.1 && u.x <= bc.tx + bc.w + 0.1 && u.z >= bc.tz - 0.1 && u.z <= bc.tz + bc.h + 0.1;
  return inside || world.distToBuilding(u.x, u.z, b) <= REACH + 0.6;
}

/** Assign a unit to the best task for a right-clicked target. Returns a short label for feedback. */
export function assignTarget(world: World, e: Entity, target: Entity | null, x: number, z: number, spread = 0): string {
  removeWorker(world, e);
  const u = e.unit!;
  if (target?.node) {
    const n = target.node;
    if (n.type === 'araucaria' && seasonalYield(world, 'araucaria') === 0) {
      if (e.owner === 'player') world.notify('Los piñones de la araucaria maduran en otoño. Las araucarias no se talan.', 'info');
      commandMove(world, e, x, z, spread); return 'mover';
    }
    if (n.type === 'berry' && seasonalYield(world, 'berry') === 0) {
      if (e.owner === 'player') world.notify('El maqui no tiene frutos en invierno.', 'info');
    }
    command(world, e, { type: 'gather', nodeId: target.id }); return 'recolectar';
  }
  if (target?.animal) { command(world, e, { type: 'hunt', animalId: target.id }); return 'cazar'; }
  if (target?.building && target.owner === e.owner) {
    const bc = target.building;
    if (!bc.done) { command(world, e, { type: 'build', buildingId: target.id }); return 'construir'; }
    if (bc.burning > 0 || bc.hp < bc.maxHp * 0.98) { command(world, e, { type: 'repair', buildingId: target.id }); return 'reparar'; }
    const def = BUILDINGS[bc.type];
    if (def.workers > 0) {
      if (bc.workers.length >= def.workers) { if (e.owner === 'player') world.notify(`${def.name}: no hay más puestos de trabajo.`, 'warn'); return 'lleno'; }
      bc.workers.push(e.id);
      command(world, e, { type: 'work', buildingId: target.id }); return 'trabajar';
    }
    if (def.dropoff && u.carry) { command(world, e, { type: 'deliver' }); return 'entregar'; }
  }
  commandMove(world, e, x, z, spread);
  return 'mover';
}
