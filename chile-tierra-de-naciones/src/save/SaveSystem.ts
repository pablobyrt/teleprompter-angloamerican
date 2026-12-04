import type { GameState } from '../world/types';
import { SAVE_VERSION } from '../world/World';

/**
 * Save games in IndexedDB. The state is plain JSON (terrain is regenerated from the seed).
 * Slots: 'auto' (autosave) and named manual slots.
 */
const DB_NAME = 'chile-tierra-de-naciones';
const STORE = 'saves';

export interface SaveMeta { slot: string; name: string; savedAt: number; mode: string; missionId: string | null; time: number; population: number }
interface SaveRecord { meta: SaveMeta; state: GameState }

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => { const db = req.result; if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(db => new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  }));
}

export function serialize(state: GameState): GameState { return JSON.parse(JSON.stringify(state)); }

export function validate(state: unknown): state is GameState {
  const s = state as GameState;
  return !!s && typeof s === 'object' && s.version === SAVE_VERSION && Array.isArray(s.entities) && !!s.factions?.player && typeof s.seed === 'number';
}

export async function saveGame(slot: string, name: string, state: GameState): Promise<void> {
  const meta: SaveMeta = {
    slot, name, savedAt: Date.now(), mode: state.mode, missionId: state.missionId, time: state.time,
    population: state.entities.filter(e => e.unit && e.owner === 'player').length,
  };
  await tx('readwrite', s => s.put({ meta, state: serialize(state) } as SaveRecord, slot));
}

export async function loadGame(slot: string): Promise<GameState | null> {
  const rec = await tx<SaveRecord | undefined>('readonly', s => s.get(slot) as IDBRequest<SaveRecord | undefined>);
  if (!rec || !validate(rec.state)) return null;
  return rec.state;
}

export async function listSaves(): Promise<SaveMeta[]> {
  const all = await tx<SaveRecord[]>('readonly', s => s.getAll() as IDBRequest<SaveRecord[]>);
  return all.map(r => r.meta).sort((a, b) => b.savedAt - a.savedAt);
}

export async function deleteSave(slot: string): Promise<void> { await tx('readwrite', s => s.delete(slot)); }
