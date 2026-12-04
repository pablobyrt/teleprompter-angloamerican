import type { World } from '../world/World';
import type { Cost, OwnerId, ResourceId } from '../world/types';
import { TECHS } from '../world/defs';

/** Relative value of goods used by trade evaluation (AI and player offers). */
export const BASE_VALUE: Record<ResourceId, number> = { food: 1, wood: 1, stone: 1.3, clay: 1.4, fibers: 1.2, tools: 4, knowledge: 3 };

export function canResearch(world: World, owner: OwnerId, id: string): { ok: boolean; reason?: string } {
  const t = TECHS[id];
  const f = world.faction(owner);
  if (!t) return { ok: false, reason: 'Desconocido' };
  if (f.techs.includes(id)) return { ok: false, reason: 'Ya desarrollado' };
  for (const r of t.requires) if (!f.techs.includes(r)) return { ok: false, reason: 'Requiere: ' + TECHS[r].name };
  if (!world.canAfford(owner, t.cost)) return { ok: false, reason: 'Recursos insuficientes' };
  return { ok: true };
}

export function research(world: World, owner: OwnerId, id: string): boolean {
  const c = canResearch(world, owner, id);
  if (!c.ok) { if (owner === 'player') world.notify(c.reason!, 'warn'); return false; }
  world.pay(owner, TECHS[id].cost);
  world.faction(owner).techs.push(id);
  if (owner === 'player') world.notify(`Nuevo conocimiento: ${TECHS[id].name}.`, 'good');
  return true;
}

export function costValue(c: Cost, need?: Partial<Record<ResourceId, number>>): number {
  let v = 0;
  for (const [k, n] of Object.entries(c)) v += (n ?? 0) * BASE_VALUE[k as ResourceId] * (need?.[k as ResourceId] ?? 1);
  return v;
}

export function formatCost(c: Cost, icons: Record<string, { icon: string }>): string {
  return Object.entries(c).filter(([, v]) => v).map(([k, v]) => `${v} ${icons[k]?.icon ?? k}`).join('  ');
}
