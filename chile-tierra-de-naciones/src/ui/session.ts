import { Game, setGame, getGame } from '../engine/Game';
import { useUI } from '../store/gameStore';
import type { GameMode, GameState } from '../world/types';
import { audio } from '../audio/AudioSystem';
import { simulate } from '../world/Simulation';

/** Start/stop game sessions (shared by menu and in-game panels). */
let pending: { mode: GameMode; state: GameState | null } | null = null;

export function requestStart(mode: GameMode, state: GameState | null = null) {
  audio.start();
  setGame(null); // stop the running game, if any
  pending = { mode, state };
  useUI.getState().set({ session: useUI.getState().session + 1, screen: 'loading', loadingText: 'Generando el valle…', panel: 'none', selection: { kind: 'none', units: [] }, notifications: [], event: null, hud: null, buildMode: null, introOpen: mode === 'campaign' && !state, learnQueue: [] });
}

/** Called by GameScreen once its canvases exist. */
export function mountGame(canvas: HTMLCanvasElement, overlay: HTMLCanvasElement) {
  if (!pending) return;
  const { mode, state } = pending; pending = null;
  // let the loading screen paint before the heavy generation work
  setTimeout(() => {
    try {
      const g = new Game(canvas, overlay, state, state?.mode ?? mode);
      setGame(g);
      useUI.getState().set({ screen: 'game' });
    } catch (e) {
      console.error(e);
      useUI.getState().set({ screen: 'menu', loadingText: 'No se pudo iniciar el juego: ' + (e as Error).message + '. Verifica que tu navegador soporte WebGL.' });
    }
  }, 50);
}

export function quitToMenu() { setGame(null); useUI.getState().set({ screen: 'menu', hud: null, panel: 'none' }); }
export { getGame };

// Debug/automation hook (used by the end-to-end smoke test).
(window as unknown as { __ctn: unknown }).__ctn = { getGame, useUI, simulate };
