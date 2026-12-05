import { create } from 'zustand';
import type { Indicators, Notification, PendingEvent, Stock, Cost, GameMode } from '../world/types';
import type { Quality } from '../engine/Renderer';

/** UI-facing state. The simulation publishes read-only snapshots here a few times per second. */
export interface UnitInfo { id: number; name: string; female: boolean; task: string; carry: string | null; skills: string[]; owner: string }
export interface BuildingInfo {
  id: number; type: string; name: string; owner: string; done: boolean; progress: number; hp: number; maxHp: number;
  workers: { id: number; name: string }[]; maxWorkers: number; burning: boolean; description: string; status: string; growth: number;
}
export interface NodeInfo { id: number; label: string; amount: number; max: number; resource: string; note?: string }
export interface Selection { kind: 'none' | 'units' | 'building' | 'node' | 'animal'; units: UnitInfo[]; building?: BuildingInfo; node?: NodeInfo; animal?: { species: string; food: number } }

export interface Hud {
  stock: Stock; cap: number; pop: number; housing: number; idle: number; indicators: Indicators; date: string; season: number; weather: string;
  growth: number; explored: number; techs: string[]; paused: boolean; speed: number; time: number;
  objectives: { id: string; text: string; status: string; progress: number; main: boolean }[];
  missionStatus: string; missionTitle: string; tutorialStep: number;
  diplomacy: { contacted: boolean; relation: number; offer: { give: Cost; receive: Cost; expires: number } | null; complaints: number; aiPop: number; aiStock: Stock };
  stats: { births: number; deaths: number; trades: number; gathered: Record<string, number> };
  mode: GameMode;
}

export type Panel = 'none' | 'tech' | 'encyclopedia' | 'diplomacy' | 'save' | 'settings' | 'menu' | 'help';

export interface Settings { quality: Quality; master: number; music: number; sfx: number; ambient: number; edgeScroll: boolean; educational: boolean }

interface UIState {
  screen: 'menu' | 'loading' | 'game';
  loadingText: string;
  hud: Hud | null;
  selection: Selection;
  notifications: Notification[];
  event: PendingEvent | null;
  panel: Panel;
  encyclopediaEntry: string | null;
  buildMode: string | null;
  buildError: string | null;
  hover: { text: string; x: number; y: number } | null;
  settings: Settings;
  introOpen: boolean;
  touch: boolean;
  compact: boolean;
  placeOk: boolean;
  minimapOpen: boolean;
  learnQueue: string[];
  /** Incremented on every game start so the game screen remounts (also when loading from inside a game). */
  session: number;
  set: (p: Partial<UIState>) => void;
}

const savedSettings = (() => { try { return JSON.parse(localStorage.getItem('ctn-settings') ?? 'null'); } catch { return null; } })();
const isTouch = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
export function isCompact() { return typeof window !== 'undefined' && (window.innerWidth < 900 || window.innerHeight < 560); }
const smallScreen = typeof window !== 'undefined' && isTouch && Math.min(window.screen.width, window.screen.height) < 600;
export const defaultSettings: Settings = { quality: smallScreen ? 'low' : 'medium', master: 0.8, music: 0.5, sfx: 0.8, ambient: 0.7, edgeScroll: true, educational: true };

export const useUI = create<UIState>(set => ({
  screen: 'menu', loadingText: '', hud: null,
  selection: { kind: 'none', units: [] }, notifications: [], event: null,
  panel: 'none', encyclopediaEntry: null, buildMode: null, buildError: null, hover: null,
  settings: { ...defaultSettings, ...(savedSettings ?? {}) },
  introOpen: false, learnQueue: [], session: 0,
  touch: isTouch, compact: isCompact(), placeOk: false, minimapOpen: false,
  set: p => set(p),
}));

export function saveSettings(s: Settings) { try { localStorage.setItem('ctn-settings', JSON.stringify(s)); } catch { /* storage unavailable */ } useUI.getState().set({ settings: s }); }
