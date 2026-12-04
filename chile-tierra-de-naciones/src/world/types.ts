/**
 * Simulation state types. The whole simulation is a plain JSON-serialisable object
 * (GameState) so it can be saved to IndexedDB and simulated headless (tests) without
 * the renderer or UI.
 *
 * Entities follow a lightweight Entity-Component pattern: every entity has an id, a kind
 * and a position; behaviour lives in optional components (unit, building, node, animal)
 * processed by independent systems (UnitSystem, BuildingSystem, AnimalSystem...).
 */
export type ResourceId = 'food' | 'wood' | 'stone' | 'clay' | 'fibers' | 'tools' | 'knowledge';
export const RESOURCE_IDS: ResourceId[] = ['food', 'wood', 'stone', 'clay', 'fibers', 'tools', 'knowledge'];
export type Stock = Record<ResourceId, number>;
export type Cost = Partial<Record<ResourceId, number>>;

export type OwnerId = 'player' | 'ai1' | 'nature';
export type NodeType = 'tree' | 'araucaria' | 'berry' | 'stone' | 'clay' | 'reeds' | 'meat';
export type GameMode = 'campaign' | 'free' | 'survival';

export interface Vec2 { x: number; z: number }

export type UnitTask =
  | { type: 'idle' }
  | { type: 'move' }
  | { type: 'gather'; nodeId: number }
  | { type: 'hunt'; animalId: number }
  | { type: 'build'; buildingId: number }
  | { type: 'repair'; buildingId: number }
  | { type: 'work'; buildingId: number }
  | { type: 'deliver'; resume?: UnitTask }
  | { type: 'gatherAtFire' }
  | { type: 'explore'; tx: number; tz: number };

export interface UnitComp {
  name: string;
  female: boolean;
  task: UnitTask;
  path: Vec2[];          // remaining waypoints (world coords)
  carry: { res: ResourceId | 'pinon'; amount: number } | null;
  timer: number;         // generic action timer
  anim: 'idle' | 'walk' | 'work' | 'carry';
  heading: number;
  speed: number;
  hunger: number;        // 0..1 personal satisfaction (visual/indicator)
  skill: Partial<Record<string, number>>; // learned trades (aprender oficios)
  color: number;         // clothing dye
  repath: number;
}

export interface BuildingComp {
  type: string;
  progress: number;      // 0..1 construction progress
  done: boolean;
  hp: number;
  maxHp: number;
  workers: number[];     // unit ids assigned
  cycle: number;         // production timer
  growth: number;        // crop growth 0..1 (huerto)
  rotation: number;      // 0..3 quarter turns
  tx: number; tz: number; w: number; h: number; // tile footprint
  burning: number;       // seconds of fire left (events)
  playerBuilt: boolean;
}

export interface NodeComp {
  type: NodeType;
  amount: number;
  max: number;
  regrow: number;        // units per day (0 = depletes)
  variant: number;       // visual variant / species
  scale: number;
  tx: number; tz: number;
}

export interface AnimalComp {
  species: 'pudu' | 'huemul' | 'guanaco';
  target: Vec2 | null;
  wait: number;
  heading: number;
  alive: boolean;
  food: number;
  fleeing: number;
  home: Vec2;
  anim: number;
}

export interface Entity {
  id: number;
  kind: 'unit' | 'building' | 'node' | 'animal';
  owner: OwnerId;
  x: number; z: number;
  unit?: UnitComp;
  building?: BuildingComp;
  node?: NodeComp;
  animal?: AnimalComp;
}

export interface FactionState {
  id: OwnerId;
  name: string;
  stock: Stock;
  techs: string[];
  stats: { gathered: Record<string, number>; built: Record<string, number>; trades: number; deaths: number; births: number };
  indicators: Indicators;
  growth: number;       // progress toward next inhabitant
  fireX: number; fireZ: number;
}

export interface Indicators {
  food: number; health: number; education: number; happiness: number;
  security: number; employment: number; cohesion: number;
}

export interface WeatherState { kind: 'clear' | 'cloudy' | 'rain' | 'storm' | 'fog' | 'snow'; wind: number; intensity: number }

export interface Notification { id: number; t: number; text: string; level: 'info' | 'good' | 'warn' | 'bad'; x?: number; z?: number }

export interface PendingEvent { id: string; title: string; text: string; nature: string; choices: { label: string; effect: string }[] }

export interface ObjectiveState { id: string; status: 'active' | 'done' | 'failed'; progress: number }

export interface DiplomacyState {
  contacted: boolean;
  relation: number;   // 0..100
  lastTrade: number;
  tradeCooldown: number;
  offer: { give: Cost; receive: Cost; expires: number } | null;
  complaints: number;
}

export interface GameState {
  version: number;
  seed: number;
  mode: GameMode;
  missionId: string | null;
  time: number;          // game seconds since start
  rngState: number;
  nextId: number;
  entities: Entity[];
  factions: Record<'player' | 'ai1', FactionState>;
  weather: WeatherState;
  weatherTimer: number;
  explored: number[];    // run-length-free: packed bitset (32 tiles per number)
  notifications: Notification[];
  nextNotifId: number;
  objectives: ObjectiveState[];
  missionStatus: 'running' | 'won' | 'lost';
  pendingEvent: PendingEvent | null;
  eventTimer: number;
  modifiers: { name: string; until: number; key: string; value: number }[];
  diplomacy: DiplomacyState;
  tutorialStep: number;
  difficulty: number;    // 1 normal, 1.5 survival
  lastSeasonIndex: number;
}
