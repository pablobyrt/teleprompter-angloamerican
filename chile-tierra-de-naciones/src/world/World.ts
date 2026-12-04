import { generateTerrain, heightAt, TerrainData, MAP_SIZE, Biome } from '../terrain/TerrainGenerator';
import { NavGrid } from '../terrain/NavGrid';
import { Pathfinder } from '../terrain/Pathfinding';
import { Rng } from './rng';
import { calendar, CalendarInfo } from './Time';
import { BLOCKING, BUILDINGS, MissionDef, MISSIONS, FEMALE_NAMES, MALE_NAMES, DYES } from './defs';
import type {
  Entity, FactionState, GameState, GameMode, OwnerId, Stock, ResourceId, Notification, NodeType, Cost,
} from './types';
import { RESOURCE_IDS } from './types';

export const SAVE_VERSION = 1;

export function emptyStock(): Stock { return { food: 0, wood: 0, stone: 0, clay: 0, fibers: 0, tools: 0, knowledge: 0 }; }

function makeFaction(id: OwnerId, name: string, x: number, z: number): FactionState {
  return {
    id, name, stock: emptyStock(), techs: [],
    stats: { gathered: {}, built: {}, trades: 0, deaths: 0, births: 0 },
    indicators: { food: 60, health: 80, education: 10, happiness: 60, security: 60, employment: 0, cohesion: 55 },
    growth: 0, fireX: x, fireZ: z,
  };
}

/** Transient events produced by the simulation for the renderer/audio (not saved). */
export interface SimEvent { type: 'chop' | 'mine' | 'build' | 'deliver' | 'complete' | 'birth' | 'death' | 'fire' | 'quake' | 'trade' | 'harvest' | 'select'; x: number; z: number; owner?: OwnerId }

/**
 * The World owns the simulation state and the derived, non-serialised helpers
 * (terrain, navigation grid, pathfinder, indices). It has no dependency on rendering.
 */
export class World {
  state: GameState;
  terrain: TerrainData;
  nav: NavGrid;
  pf: Pathfinder;
  rng: Rng;
  byId = new Map<number, Entity>();
  nodeAt: Int32Array;
  mission: MissionDef | null;
  events: SimEvent[] = [];
  removed: number[] = [];
  cal: CalendarInfo;

  constructor(state: GameState) {
    this.state = state;
    this.terrain = generateTerrain(state.seed);
    this.nav = new NavGrid(this.terrain);
    this.pf = new Pathfinder(this.nav);
    this.rng = new Rng(state.rngState);
    this.mission = state.missionId ? MISSIONS[state.missionId] ?? null : null;
    this.nodeAt = new Int32Array(MAP_SIZE * MAP_SIZE);
    for (const e of state.entities) this.index(e);
    this.cal = calendar(state.time, this.mission?.startSeason ?? 0);
  }

  get size() { return MAP_SIZE; }
  get player() { return this.state.factions.player; }
  get ai() { return this.state.factions.ai1; }
  faction(o: OwnerId): FactionState { return this.state.factions[o as 'player' | 'ai1']; }

  private index(e: Entity) {
    this.byId.set(e.id, e);
    if (e.building && BLOCKING.has(e.building.type)) {
      const b = e.building; this.nav.setBlocked(b.tx, b.tz, b.w, b.h, e.id);
    } else if (e.building) {
      const b = e.building;
      for (let j = b.tz; j < b.tz + b.h; j++) for (let i = b.tx; i < b.tx + b.w; i++) if (this.nav.inBounds(i, j)) this.nav.occupied[j * MAP_SIZE + i] = e.id;
    }
    if (e.node) this.nodeAt[e.node.tz * MAP_SIZE + e.node.tx] = e.id;
  }

  add(e: Omit<Entity, 'id'>): Entity {
    const ent = { ...e, id: this.state.nextId++ } as Entity;
    this.state.entities.push(ent);
    this.index(ent);
    return ent;
  }

  remove(id: number) {
    const e = this.byId.get(id);
    if (!e) return;
    this.byId.delete(id);
    if (e.building) {
      const b = e.building;
      this.nav.setBlocked(b.tx, b.tz, b.w, b.h, 0);
    }
    if (e.node && this.nodeAt[e.node.tz * MAP_SIZE + e.node.tx] === id) this.nodeAt[e.node.tz * MAP_SIZE + e.node.tx] = 0;
    this.removed.push(id);
  }

  /** compact entity array after removals (called once per tick) */
  flushRemovals() {
    if (!this.removed.length) return;
    const dead = new Set(this.removed);
    this.state.entities = this.state.entities.filter(e => !dead.has(e.id));
  }

  get(id: number) { return this.byId.get(id); }
  units(owner?: OwnerId) { return this.state.entities.filter(e => e.unit && (!owner || e.owner === owner) && this.byId.has(e.id)); }
  buildings(owner?: OwnerId) { return this.state.entities.filter(e => e.building && (!owner || e.owner === owner) && this.byId.has(e.id)); }

  height(x: number, z: number) { return heightAt(this.terrain, x, z); }
  random() { const v = this.rng.next(); this.state.rngState = this.rng.state; return v; }

  notify(text: string, level: Notification['level'] = 'info', x?: number, z?: number) {
    // avoid spamming the same message
    if (this.state.notifications.some(n => n.text === text && this.state.time - n.t < 20)) return;
    const n: Notification = { id: this.state.nextNotifId++, t: this.state.time, text, level, x, z };
    this.state.notifications.push(n);
    if (this.state.notifications.length > 40) this.state.notifications.shift();
  }

  // ---- economy helpers
  canAfford(o: OwnerId, cost: Cost) { const s = this.faction(o).stock; return Object.entries(cost).every(([k, v]) => s[k as ResourceId] >= (v ?? 0)); }
  pay(o: OwnerId, cost: Cost) { const s = this.faction(o).stock; for (const [k, v] of Object.entries(cost)) s[k as ResourceId] -= v ?? 0; }
  refund(o: OwnerId, cost: Cost, frac = 1) { const s = this.faction(o).stock; for (const [k, v] of Object.entries(cost)) s[k as ResourceId] += Math.floor((v ?? 0) * frac); }

  /** multiplier from techs and temporary modifiers, e.g. key 'gather.wood' */
  mult(o: OwnerId, key: string): number {
    let m = 1;
    for (const t of this.faction(o).techs) { const eff = TECH_EFFECTS[t]?.[key]; if (eff) m *= eff; }
    for (const md of this.state.modifiers) if (md.key === key && (md.name.startsWith(o + ':') || !md.name.includes(':'))) m *= md.value;
    return m;
  }

  isExplored(i: number, j: number) {
    const k = j * MAP_SIZE + i; return (this.state.explored[k >> 5] & (1 << (k & 31))) !== 0;
  }
  explore(cx: number, cz: number, r: number): number {
    let n = 0;
    const r2 = r * r;
    for (let j = Math.max(0, Math.floor(cz - r)); j <= Math.min(MAP_SIZE - 1, Math.ceil(cz + r)); j++)
      for (let i = Math.max(0, Math.floor(cx - r)); i <= Math.min(MAP_SIZE - 1, Math.ceil(cx + r)); i++) {
        const dx = i + 0.5 - cx, dz = j + 0.5 - cz;
        if (dx * dx + dz * dz > r2) continue;
        const k = j * MAP_SIZE + i;
        const w = k >> 5, bit = 1 << (k & 31);
        if (!(this.state.explored[w] & bit)) { this.state.explored[w] |= bit; n++; }
      }
    return n;
  }
  exploredFraction() {
    let c = 0;
    for (const w of this.state.explored) { let v = w >>> 0; while (v) { v &= v - 1; c++; } }
    return c / (MAP_SIZE * MAP_SIZE);
  }

  storageCap(o: OwnerId): number {
    let cap = 150;
    for (const b of this.buildings(o)) if (b.building!.done) cap += BUILDINGS[b.building!.type].storage;
    return Math.floor(cap * this.mult(o, 'storage'));
  }
  housing(o: OwnerId): number {
    let h = 0;
    for (const b of this.buildings(o)) if (b.building!.done) h += BUILDINGS[b.building!.type].housing;
    return h;
  }

  /** add resources respecting storage capacity (tools/knowledge uncapped). Returns amount stored. */
  store(o: OwnerId, res: ResourceId, amount: number): number {
    const s = this.faction(o).stock;
    if (res === 'tools' || res === 'knowledge') { s[res] += amount; return amount; }
    const cap = this.storageCap(o);
    const add = Math.max(0, Math.min(amount, cap - s[res]));
    s[res] += add;
    return add;
  }

  spawnVillager(o: OwnerId, x: number, z: number, female?: boolean): Entity {
    const f = female ?? this.random() < 0.5;
    const names = f ? FEMALE_NAMES : MALE_NAMES;
    const used = new Set(this.units().map(u => u.unit!.name));
    let name = names[Math.floor(this.random() * names.length)];
    for (let k = 0; k < names.length && used.has(name); k++) name = names[(names.indexOf(name) + 1) % names.length];
    if (used.has(name)) name = name + ' ' + (['II', 'III', 'IV'][Math.floor(this.random() * 3)]);
    return this.add({
      kind: 'unit', owner: o, x, z,
      unit: {
        name, female: f, task: { type: 'idle' }, path: [], carry: null, timer: 0, anim: 'idle', heading: this.random() * 6.28,
        speed: 2.1 + this.random() * 0.3, hunger: 1, skill: {}, color: DYES[Math.floor(this.random() * DYES.length)], repath: 0,
      },
    });
  }

  placeBuilding(o: OwnerId, type: string, tx: number, tz: number, done = false): Entity {
    const def = BUILDINGS[type];
    const [w, h] = def.footprint;
    const e = this.add({
      kind: 'building', owner: o, x: tx + w / 2, z: tz + h / 2,
      building: {
        type, progress: done ? 1 : 0, done, hp: done ? def.hp : def.hp * 0.3, maxHp: def.hp, workers: [], cycle: 0, growth: 0,
        rotation: 0, tx, tz, w, h, burning: 0, playerBuilt: !done,
      },
    });
    // clear soft nodes (grass, reeds, bushes) under the footprint
    for (let j = tz; j < tz + h; j++) for (let i = tx; i < tx + w; i++) {
      const nid = this.nodeAt[j * MAP_SIZE + i]; if (nid) this.remove(nid);
    }
    return e;
  }

  addNode(type: NodeType, tx: number, tz: number, amount: number, regrow = 0, variant = 0, scale = 1): Entity {
    return this.add({
      kind: 'node', owner: 'nature', x: tx + 0.5, z: tz + 0.5,
      node: { type, amount, max: amount, regrow, variant, scale, tx, tz },
    });
  }

  tileBiome(i: number, j: number): Biome { return this.terrain.biome[j * MAP_SIZE + i]; }

  /** distance from a point to the closest edge of a building footprint */
  distToBuilding(x: number, z: number, e: Entity): number {
    const b = e.building!;
    const dx = Math.max(b.tx - x, 0, x - (b.tx + b.w));
    const dz = Math.max(b.tz - z, 0, z - (b.tz + b.h));
    return Math.hypot(dx, dz);
  }

  updateCalendar() { this.cal = calendar(this.state.time, this.mission?.startSeason ?? 0); }
}

import techs from '../data/techs.json';
const TECH_EFFECTS: Record<string, Record<string, number>> = Object.fromEntries(
  Object.entries(techs as Record<string, { effects: Record<string, number> }>).map(([k, v]) => [k, v.effects]));

export function newGameState(mode: GameMode, missionId: string | null, seed: number): GameState {
  const mission = missionId ? MISSIONS[missionId] : null;
  return {
    version: SAVE_VERSION, seed, mode, missionId, time: 0, rngState: seed * 31 + 7, nextId: 1, entities: [],
    factions: { player: makeFaction('player', 'Tu comunidad', 0, 0), ai1: makeFaction('ai1', 'Lof de la otra ribera', 0, 0) },
    weather: { kind: 'clear', wind: 0.3, intensity: 0 }, weatherTimer: 30,
    explored: new Array(Math.ceil(MAP_SIZE * MAP_SIZE / 32)).fill(0),
    notifications: [], nextNotifId: 1,
    objectives: (mission?.objectives ?? []).map(o => ({ id: o.id, status: 'active' as const, progress: 0 })),
    missionStatus: 'running', pendingEvent: null, eventTimer: 200, modifiers: [],
    diplomacy: { contacted: false, relation: 50, lastTrade: -999, tradeCooldown: 0, offer: null, complaints: 0 },
    tutorialStep: mode === 'campaign' ? 0 : -1,
    difficulty: mode === 'survival' ? 1.35 : 1,
    lastSeasonIndex: 0,
  };
}

export { RESOURCE_IDS };
