import type { GameState } from '../world/types';
import { SAVE_VERSION } from '../world/World';

/**
 * Save games. The state is plain JSON (terrain is regenerated from the seed).
 * Slots: 'auto' (autosave) and named manual slots.
 *
 * Two backends:
 *  - cloud: when the game runs as a claude.ai artifact, saves go to the artifact's database, in the
 *    viewer's private subtree (data/users/<id>/…), gzip-compressed and split into chunks. They follow
 *    the player across devices.
 *  - local: IndexedDB in this browser (standalone builds, or when the cloud store is unavailable).
 * If neither works, saves are kept in memory for the current visit only.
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

// ------------------------------------------------------------------ backends
interface Backend {
  kind: 'cloud' | 'local' | 'memory';
  put(meta: SaveMeta, state: GameState): Promise<void>;
  get(slot: string): Promise<GameState | null>;
  list(): Promise<SaveMeta[]>;
  del(slot: string): Promise<void>;
}

const idb: Backend = {
  kind: 'local',
  put: async (meta, state) => { await tx('readwrite', s => s.put({ meta, state: serialize(state) } as SaveRecord, meta.slot)); },
  get: async slot => { const r = await tx<SaveRecord | undefined>('readonly', s => s.get(slot) as IDBRequest<SaveRecord | undefined>); return r ? r.state : null; },
  list: async () => (await tx<SaveRecord[]>('readonly', s => s.getAll() as IDBRequest<SaveRecord[]>)).map(r => r.meta),
  del: async slot => { await tx('readwrite', s => s.delete(slot)); },
};

const mem = new Map<string, { meta: SaveMeta; json: string }>();
const memory: Backend = {
  kind: 'memory',
  put: async (meta, state) => { mem.set(meta.slot, { meta, json: JSON.stringify(state) }); },
  get: async slot => { const r = mem.get(slot); return r ? JSON.parse(r.json) : null; },
  list: async () => [...mem.values()].map(r => r.meta),
  del: async slot => { mem.delete(slot); },
};

// --- compression (gzip + base64); falls back to raw JSON where CompressionStream is missing
async function pack(json: string): Promise<{ enc: 'gz64' | 'json'; data: string }> {
  if (typeof CompressionStream === 'undefined') return { enc: 'json', data: json };
  const buf = new Uint8Array(await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { enc: 'gz64', data: btoa(bin) };
}
async function unpack(enc: string, data: string): Promise<string> {
  if (enc === 'json') return data;
  const bin = atob(data); const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}

/* Minimal shapes of the claude.ai artifact runtime (window.claude.use). */
interface DocSnap { exists: boolean; data(): Record<string, unknown> | undefined }
interface DocRef { get(): Promise<DocSnap>; set(d: Record<string, unknown>): Promise<void>; delete(): Promise<void>; collection(p: string): ColRef }
interface ColRef { doc(id: string): DocRef; get(): Promise<{ docs: DocSnap[] }> }
interface ClaudeDb { doc(p: string): DocRef }
type ClaudeRuntime = { use(name: string): Promise<unknown> };

const CHUNK = 180_000; // characters per chunk document (store limit: 256 KiB per document)

function cloudBackend(db: ClaudeDb, uid: string): Backend {
  const metas = db.doc(`data/users/${uid}/saves`).collection('meta');
  const chunks = db.doc(`data/users/${uid}/blobs`).collection('chunks');
  const key = (slot: string) => slot.replace(/[^A-Za-z0-9_\-]/g, '_');
  return {
    kind: 'cloud',
    async put(meta, state) {
      const { enc, data } = await pack(JSON.stringify(state));
      const n = Math.max(1, Math.ceil(data.length / CHUNK));
      const old = await metas.doc(key(meta.slot)).get();
      const oldN = old.exists ? Number(old.data()!.chunks) || 0 : 0;
      for (let i = 0; i < n; i++) await chunks.doc(`${key(meta.slot)}.${i}`).set({ d: data.slice(i * CHUNK, (i + 1) * CHUNK) });
      await metas.doc(key(meta.slot)).set({ ...meta, chunks: n, enc });
      for (let i = n; i < oldN; i++) await chunks.doc(`${key(meta.slot)}.${i}`).delete();
    },
    async get(slot) {
      const m = await metas.doc(key(slot)).get();
      if (!m.exists) return null;
      const md = m.data()!; let data = '';
      for (let i = 0; i < (Number(md.chunks) || 0); i++) {
        const c = await chunks.doc(`${key(slot)}.${i}`).get();
        if (!c.exists) return null;
        data += String(c.data()!.d ?? '');
      }
      return JSON.parse(await unpack(String(md.enc), data));
    },
    async list() {
      const snap = await metas.get();
      return snap.docs.filter(d => d.exists).map(d => {
        const x = d.data()!;
        return { slot: String(x.slot), name: String(x.name), savedAt: Number(x.savedAt), mode: String(x.mode), missionId: (x.missionId as string | null) ?? null, time: Number(x.time), population: Number(x.population) };
      });
    },
    async del(slot) {
      const m = await metas.doc(key(slot)).get();
      const n = m.exists ? Number(m.data()!.chunks) || 0 : 0;
      await metas.doc(key(slot)).delete();
      for (let i = 0; i < n; i++) await chunks.doc(`${key(slot)}.${i}`).delete();
    },
  };
}

let backendP: Promise<Backend> | null = null;
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p, new Promise<null>(r => setTimeout(() => r(null), ms))]);
}
async function pickBackend(): Promise<Backend> {
  const claude = (globalThis as unknown as { claude?: ClaudeRuntime }).claude;
  if (claude && typeof claude.use === 'function') {
    try {
      const [db, user] = await Promise.all([withTimeout(claude.use('db'), 10000), withTimeout(claude.use('user'), 10000)]);
      const uid = user ? await (user as { id(): Promise<string | null> }).id() : null;
      if (db && uid) {
        const b = cloudBackend(db as ClaudeDb, uid);
        await b.list(); // probe: fails fast if this viewer cannot read their subtree
        return b;
      }
    } catch { /* fall through to local storage */ }
  }
  try { await tx('readonly', s => s.count()); return idb; } catch { return memory; }
}
function backend(): Promise<Backend> { return (backendP ??= pickBackend()); }
// writes run one at a time (an autosave never overlaps a manual save of the same slot)
let writeQueue: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> { const p = writeQueue.then(fn, fn); writeQueue = p.catch(() => {}); return p; }

/** Where saves are kept, for the UI. */
export async function storageKind(): Promise<Backend['kind']> { return (await backend()).kind; }

export async function saveGame(slot: string, name: string, state: GameState): Promise<void> {
  const meta: SaveMeta = {
    slot, name, savedAt: Date.now(), mode: state.mode, missionId: state.missionId, time: state.time,
    population: state.entities.filter(e => e.unit && e.owner === 'player').length,
  };
  const snapshot = serialize(state);
  const b = await backend();
  await serial(() => b.put(meta, snapshot));
}

export async function loadGame(slot: string): Promise<GameState | null> {
  const st = await (await backend()).get(slot);
  return st && validate(st) ? st : null;
}

export async function listSaves(): Promise<SaveMeta[]> {
  return (await (await backend()).list()).sort((a, b) => b.savedAt - a.savedAt);
}

export async function deleteSave(slot: string): Promise<void> { const b = await backend(); await serial(() => b.del(slot)); }
