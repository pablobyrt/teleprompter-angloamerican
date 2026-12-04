import type { World } from '../world/World';
import type { Cost, ResourceId } from '../world/types';
import { BASE_VALUE, costValue } from '../economy/Economy';
import { AI_TERRITORY_RADIUS } from '../buildings/BuildingSystem';

/**
 * Diplomacy between the player's community and the neighbouring lof.
 * The AI's attitude depends on its *situation* (needs, surpluses, relation, history
 * with the player), never on ethnic traits.
 */
export function aiNeeds(world: World): Partial<Record<ResourceId, number>> {
  const s = world.ai.stock, pop = Math.max(1, world.units('ai1').length);
  const want: Record<ResourceId, number> = { food: pop * 8, wood: 70, stone: 25, clay: 15, fibers: 30, tools: 6, knowledge: 20 };
  const need: Partial<Record<ResourceId, number>> = {};
  for (const k of Object.keys(want) as ResourceId[]) {
    const ratio = s[k] / want[k];
    need[k] = ratio < 0.5 ? 1.8 : ratio < 1 ? 1.3 : ratio > 2 ? 0.6 : 1;
  }
  return need;
}

export function evaluateOffer(world: World, give: Cost, receive: Cost): { accept: boolean; reason: string; ratio: number } {
  const d = world.state.diplomacy;
  if (!d.contacted) return { accept: false, reason: 'Aún no has contactado al lof vecino.', ratio: 0 };
  if (d.relation < 20) return { accept: false, reason: 'El lof vecino no desea intercambiar por ahora: la relación está deteriorada.', ratio: 0 };
  if (world.state.time < d.tradeCooldown) return { accept: false, reason: 'Acaban de intercambiar; vuelve a intentarlo más tarde.', ratio: 0 };
  for (const [k, v] of Object.entries(receive)) if ((world.ai.stock[k as ResourceId] ?? 0) < (v ?? 0)) return { accept: false, reason: 'El lof vecino no tiene esa cantidad disponible.', ratio: 0 };
  if (!world.canAfford('player', give)) return { accept: false, reason: 'No tienes esos recursos.', ratio: 0 };
  const need = aiNeeds(world);
  const valueIn = costValue(give, need);
  const keepFactor: Partial<Record<ResourceId, number>> = {};
  for (const k of Object.keys(need) as ResourceId[]) keepFactor[k] = need[k]! > 1 ? need[k]! : 1;
  const valueOut = costValue(receive, keepFactor);
  const generosity = 0.95 + (d.relation - 50) / 250; // better relations → better deals
  const ratio = valueIn * generosity / Math.max(0.01, valueOut);
  return ratio >= 1 ? { accept: true, reason: 'Acepta el intercambio.', ratio } : { accept: false, reason: 'Lo considera un intercambio desigual.', ratio };
}

export function executeTrade(world: World, give: Cost, receive: Cost): boolean {
  const ev = evaluateOffer(world, give, receive);
  if (!ev.accept) { world.notify('Lof vecino: ' + ev.reason, 'warn'); return false; }
  transfer(world, give, receive);
  return true;
}

function transfer(world: World, give: Cost, receive: Cost) {
  const d = world.state.diplomacy;
  world.pay('player', give);
  for (const [k, v] of Object.entries(give)) world.ai.stock[k as ResourceId] += v ?? 0;
  world.pay('ai1', receive);
  for (const [k, v] of Object.entries(receive)) world.store('player', k as ResourceId, v ?? 0);
  d.relation = Math.min(100, d.relation + 6);
  d.lastTrade = world.state.time;
  d.tradeCooldown = world.state.time + 45;
  world.player.stats.trades++;
  world.ai.stats.trades++;
  world.events.push({ type: 'trade', x: world.player.fireX, z: world.player.fireZ });
  world.notify('Trafkintu: intercambio realizado con el lof vecino.', 'good');
}

/** AI-initiated offer: give a surplus, ask for something it lacks. */
export function maybeCreateOffer(world: World) {
  const d = world.state.diplomacy;
  if (!d.contacted || d.offer || d.relation < 25 || world.state.time < d.tradeCooldown + 30) return;
  if (world.random() > 0.25) return;
  const need = aiNeeds(world);
  const keys = Object.keys(need).filter(k => k !== 'knowledge') as ResourceId[];
  const lacks = keys.filter(k => need[k]! > 1 && world.player.stock[k] > 25).sort((a, b) => need[b]! - need[a]!);
  const surplus = keys.filter(k => need[k]! < 1 && world.ai.stock[k] > 30);
  if (!lacks.length || !surplus.length) return;
  const want = lacks[0], give = surplus[Math.floor(world.random() * surplus.length)];
  const wantAmt = Math.min(20, Math.floor(world.player.stock[want] * 0.5));
  const giveAmt = Math.max(5, Math.round((wantAmt * BASE_VALUE[want] * 1.15) / BASE_VALUE[give]));
  if (giveAmt > world.ai.stock[give] - 10) return;
  d.offer = { give: { [want]: wantAmt }, receive: { [give]: giveAmt }, expires: world.state.time + 90 };
  world.notify('El lof vecino propone un intercambio (abre Diplomacia).', 'info');
}

export function acceptOffer(world: World): boolean {
  const d = world.state.diplomacy;
  if (!d.offer) return false;
  const { give, receive } = d.offer;
  if (!world.canAfford('player', give)) { world.notify('No tienes los recursos solicitados.', 'warn'); return false; }
  for (const [k, v] of Object.entries(receive)) if (world.ai.stock[k as ResourceId] < (v ?? 0)) { d.offer = null; return false; }
  d.offer = null;
  transfer(world, give, receive);
  return true;
}

export function rejectOffer(world: World) {
  const d = world.state.diplomacy;
  if (!d.offer) return;
  d.offer = null; d.relation = Math.max(0, d.relation - 1);
}

export function sendGift(world: World, res: ResourceId, amount: number) {
  if (world.player.stock[res] < amount) { world.notify('No tienes suficiente para ofrecer.', 'warn'); return; }
  world.player.stock[res] -= amount;
  world.ai.stock[res] += amount;
  const d = world.state.diplomacy;
  const gain = Math.min(12, (amount * BASE_VALUE[res]) / 4);
  d.relation = Math.min(100, d.relation + gain);
  world.notify(`Ofreces ${amount} de ${res === 'food' ? 'alimentos' : res} al lof vecino. La relación mejora.`, 'good');
}

/** Territorial awareness: the neighbours object to resource extraction inside their territory. */
export function updateDiplomacy(world: World, dt: number) {
  const d = world.state.diplomacy;
  const ai = world.ai;
  if (d.offer && world.state.time > d.offer.expires) { d.offer = null; }
  // contact on proximity
  if (!d.contacted) {
    for (const u of world.units('player')) {
      if (Math.hypot(u.x - ai.fireX, u.z - ai.fireZ) < 15) {
        d.contacted = true;
        world.explore(ai.fireX, ai.fireZ, 12);
        world.state.pendingEvent = {
          id: 'contacto', title: 'Encuentro con el lof vecino', nature: 'ficcion',
          text: 'Tus exploradores llegan al lof de la otra ribera. Su lonko os recibe junto a su fogón. ¿Cómo quieres iniciar la relación?',
          choices: [
            { label: 'Ofrecer 20 alimentos como gesto de amistad', effect: 'contact_gift' },
            { label: 'Presentarse con palabras y retirarse', effect: 'contact_words' },
          ],
        };
        break;
      }
    }
    return;
  }
  // relation drifts slowly towards neutral
  d.relation += (50 - d.relation) * dt * 0.0008;
  // territory: gathering inside the neighbour's territory
  for (const u of world.units('player')) {
    const t = u.unit!.task;
    if ((t.type === 'gather' || t.type === 'hunt') && u.unit!.anim === 'work' && Math.hypot(u.x - ai.fireX, u.z - ai.fireZ) < AI_TERRITORY_RADIUS + 2) {
      d.relation = Math.max(0, d.relation - dt * 0.25);
      if (world.random() < dt / 25) {
        d.complaints++;
        world.notify('El lonko vecino reclama: estáis tomando recursos de su territorio.', 'warn', u.x, u.z);
      }
    }
  }

}
