import type { World } from './World';
import type { PendingEvent, OwnerId, ResourceId } from './types';
import { BUILDINGS } from './defs';
import { Biome, MAP_SIZE } from '../terrain/TerrainGenerator';

/**
 * Dynamic events (droughts, storms, fires, earthquakes, traders, discoveries…).
 * Some require a decision with consequences. Every event declares its "nature" so the
 * UI can label it (all events here are game fiction inspired by plausible situations).
 */
interface EventDef {
  id: string; seasons: number[]; weight: number;
  condition?: (w: World) => boolean;
  create: (w: World) => PendingEvent | null;
}

const addMod = (w: World, name: string, key: string, value: number, duration: number) =>
  w.state.modifiers.push({ name, key, value, until: w.state.time + duration });

const EVENTS: EventDef[] = [
  {
    id: 'comerciantes', seasons: [0, 1, 2], weight: 1.2,
    create: () => ({
      id: 'comerciantes', title: 'Viajeros de la costa', nature: 'ficcion',
      text: 'Un grupo de viajeros que viene de la costa ofrece greda y fibras a cambio de alimentos.',
      choices: [{ label: 'Intercambiar 25 alimentos por 15 greda y 15 fibras', effect: 'trade_coast' }, { label: 'Agradecer y declinar', effect: 'none' }],
    }),
  },
  {
    id: 'sequia', seasons: [1], weight: 1,
    condition: w => w.buildings('player').some(b => b.building!.type === 'huerto' && b.building!.done),
    create: () => ({
      id: 'sequia', title: 'Semanas sin lluvia', nature: 'ficcion',
      text: 'El verano viene seco y los cultivos sufren. Se puede acarrear agua desde el río, lo que cansa a la comunidad.',
      choices: [{ label: 'Acarrear agua (felicidad −8, cultivos al 85%)', effect: 'drought_water' }, { label: 'Esperar la lluvia (cultivos al 45%)', effect: 'drought_wait' }],
    }),
  },
  {
    id: 'temporal', seasons: [2, 3], weight: 1,
    create: w => {
      const near = w.buildings('player').filter(b => b.building!.done && b.building!.type === 'pesca');
      for (const b of near) b.building!.hp = Math.max(5, b.building!.hp - 35);
      addMod(w, 'temporal', 'weather', 3, 70);
      w.state.weatherTimer = 0;
      return {
        id: 'temporal', title: 'Temporal de lluvia y viento', nature: 'ficcion',
        text: 'Un fuerte temporal azota el valle. El río crece' + (near.length ? ' y daña las instalaciones de pesca. Repáralas con clic derecho.' : '. Por suerte no hay instalaciones en la ribera.'),
        choices: [{ label: 'Entendido', effect: 'none' }],
      };
    },
  },
  {
    id: 'incendio', seasons: [1], weight: 0.8,
    condition: w => w.buildings('player').filter(b => b.building!.done && b.building!.type !== 'fogon').length >= 2,
    create: w => {
      const opts = w.buildings('player').filter(b => b.building!.done && b.building!.type !== 'fogon');
      const b = opts[Math.floor(w.random() * opts.length)];
      b.building!.burning = 30;
      w.notify(`¡Incendio en ${BUILDINGS[b.building!.type].name}!`, 'bad', b.x, b.z);
      return {
        id: 'incendio', title: 'Fuego en el asentamiento', nature: 'ficcion',
        text: `Una chispa del fogón alcanzó la techumbre de ${BUILDINGS[b.building!.type].name}. Selecciona habitantes y haz clic derecho sobre el edificio para apagarlo y repararlo.`,
        choices: [{ label: 'Ir a apagarlo', effect: 'focus:' + b.id }],
      };
    },
  },
  {
    id: 'mala_cosecha', seasons: [2], weight: 1,
    condition: w => w.player.stock.food > 40,
    create: () => ({
      id: 'mala_cosecha', title: 'Plaga en las reservas', nature: 'ficcion',
      text: 'Humedad y roedores han estropeado parte de los alimentos guardados (−15%).',
      choices: [{ label: 'Racionar (consumo −20% por 2 días, felicidad −10)', effect: 'ration' }, { label: 'Compartir lo que queda (cohesión +8)', effect: 'share' }],
    }),
  },
  {
    id: 'descubrimiento', seasons: [0, 1, 2, 3], weight: 0.8,
    create: w => {
      const f = w.player;
      for (let tries = 0; tries < 80; tries++) {
        const a = w.random() * Math.PI * 2, r = 12 + w.random() * 14;
        const i = Math.floor(f.fireX + Math.cos(a) * r), j = Math.floor(f.fireZ + Math.sin(a) * r);
        if (i < 2 || j < 2 || i > MAP_SIZE - 4 || j > MAP_SIZE - 4) continue;
        const b = w.terrain.biome[j * MAP_SIZE + i];
        if (b === Biome.Water || b === Biome.Ford || !w.nav.walkable(i, j)) continue;
        const type = w.random() < 0.5 ? 'stone' : 'clay';
        let n = 0;
        for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) if (!w.nodeAt[(j + dj) * MAP_SIZE + i + di] && !w.nav.occupied[(j + dj) * MAP_SIZE + i + di]) { w.addNode(type, i + di, j + dj, type === 'stone' ? 90 : 60, 0, n % 3, 1); n++; }
        if (!n) continue;
        w.explore(i, j, 4);
        w.notify(`Se ha descubierto un depósito de ${type === 'stone' ? 'piedra' : 'greda'}.`, 'good', i, j);
        return { id: 'descubrimiento', title: 'Descubrimiento', nature: 'ficcion', text: `Un recolector encontró un buen depósito de ${type === 'stone' ? 'piedra' : 'greda'} cerca del asentamiento.`, choices: [{ label: 'Ver el lugar', effect: `focuspos:${i},${j}` }, { label: 'Continuar', effect: 'none' }] };
      }
      return null;
    },
  },
  {
    id: 'familia', seasons: [0, 1], weight: 0.9,
    condition: w => w.player.stock.food > 30,
    create: () => ({
      id: 'familia', title: 'Parientes piden unirse', nature: 'ficcion',
      text: 'Una pareja emparentada con tu comunidad pide instalarse en el lof. Traerán manos para trabajar, pero necesitarán alimento y techo.',
      choices: [{ label: 'Recibirlos (+2 habitantes, −20 alimentos)', effect: 'family_yes' }, { label: 'Pedirles que esperen (cohesión −4)', effect: 'family_no' }],
    }),
  },
  {
    id: 'sismo', seasons: [0, 1, 2, 3], weight: 0.35,
    create: w => {
      for (const b of w.buildings()) if (b.building!.done) b.building!.hp = Math.max(10, b.building!.hp - (10 + w.random() * 25));
      w.events.push({ type: 'quake', x: w.player.fireX, z: w.player.fireZ });
      return {
        id: 'sismo', title: 'Temblor', nature: 'documentado',
        text: 'La tierra se sacude. El territorio de Chile es uno de los más sísmicos del mundo, por la subducción de la placa de Nazca bajo la Sudamericana (hecho documentado). Algunos edificios resultaron dañados: repáralos con clic derecho.',
        choices: [{ label: 'Revisar daños', effect: 'none' }],
      };
    },
  },
  {
    id: 'enfermedad', seasons: [3], weight: 1,
    create: () => ({
      id: 'enfermedad', title: 'Enfermedad invernal', nature: 'ficcion',
      text: 'El frío y la humedad traen una enfermedad respiratoria. Las personas con conocimientos de plantas medicinales (lawen) pueden ayudar.',
      choices: [{ label: 'Preparar remedios (−10 conocimiento, salud −5)', effect: 'sick_lawen' }, { label: 'Guardar reposo (salud −18)', effect: 'sick_rest' }],
    }),
  },
];

export function updateEvents(world: World, dt: number) {
  const st = world.state;
  st.modifiers = st.modifiers.filter(m => m.until > st.time);
  if (st.mode === 'free' && !st.missionId && st.time < 120) return;
  if (st.pendingEvent) return;
  st.eventTimer -= dt;
  if (st.eventTimer > 0) return;
  st.eventTimer = (st.mode === 'survival' ? 75 : 110) + world.random() * 70;
  const season = world.cal.season;
  const pool = EVENTS.filter(e => e.seasons.includes(season) && (!e.condition || e.condition(world)));
  const total = pool.reduce((a, e) => a + e.weight, 0);
  let r = world.random() * total;
  for (const e of pool) { r -= e.weight; if (r <= 0) { const ev = e.create(world); if (ev) st.pendingEvent = ev; break; } }
}

/** Apply a decision. Returns an optional camera focus request for the UI. */
export function resolveEvent(world: World, effect: string): { x: number; z: number } | null {
  const st = world.state;
  const f = world.player;
  const o: OwnerId = 'player';
  st.pendingEvent = null;
  const P = (k: string) => `${o}:${k}`;
  switch (effect) {
    case 'trade_coast':
      if (f.stock.food >= 25) { f.stock.food -= 25; world.store(o, 'clay', 15); world.store(o, 'fibers', 15); world.notify('Intercambio con los viajeros realizado.', 'good'); }
      else world.notify('No hay alimentos suficientes para el intercambio.', 'warn');
      break;
    case 'drought_water': addMod(world, P('sequia'), 'produce.huerto', 0.85, 120); addMod(world, P('sequia'), 'happinessAdd', -8, 120); break;
    case 'drought_wait': addMod(world, P('sequia'), 'produce.huerto', 0.45, 120); break;
    case 'ration': f.stock.food *= 0.85; addMod(world, P('racion'), 'consumption', 0.8, 120); addMod(world, P('racion'), 'happinessAdd', -10, 120); break;
    case 'share': f.stock.food *= 0.85; addMod(world, P('compartir'), 'cohesionAdd', 8, 240); break;
    case 'family_yes':
      f.stock.food = Math.max(0, f.stock.food - 20);
      for (let i = 0; i < 2; i++) { const u = world.spawnVillager(o, f.fireX + 2 + i, f.fireZ + 3); world.notify(`${u.unit!.name} se suma a la comunidad.`, 'good'); }
      break;
    case 'family_no': addMod(world, P('familia'), 'cohesionAdd', -4, 240); break;
    case 'sick_lawen': f.stock.knowledge = Math.max(0, f.stock.knowledge - 10); f.indicators.health -= 5; break;
    case 'sick_rest': f.indicators.health -= 18; break;
    case 'contact_gift':
      if (f.stock.food >= 20) { f.stock.food -= 20; world.ai.stock.food += 20; st.diplomacy.relation = Math.min(100, st.diplomacy.relation + 15); }
      else st.diplomacy.relation += 4;
      world.notify('Has establecido contacto con el lof vecino. Ya puedes intercambiar (Diplomacia).', 'good');
      break;
    case 'contact_words':
      st.diplomacy.relation += 5;
      world.notify('Has establecido contacto con el lof vecino. Ya puedes intercambiar (Diplomacia).', 'good');
      break;
    default:
      if (effect.startsWith('focus:')) { const e = world.get(Number(effect.slice(6))); if (e) return { x: e.x, z: e.z }; }
      if (effect.startsWith('focuspos:')) { const [x, z] = effect.slice(9).split(',').map(Number); return { x, z }; }
  }
  void ({} as ResourceId);
  return null;
}
