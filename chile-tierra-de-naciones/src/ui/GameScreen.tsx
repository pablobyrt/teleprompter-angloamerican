import { useEffect, useRef } from 'react';
import { useUI, isCompact } from '../store/gameStore';
import { getGame } from './session';
import { mountGame } from './session';
import { TopBar, Notifications, MissionPanel, TutorialBox, Tooltip, EventModal, IntroModal, EndModal, LearnCard } from './Hud';
import { BottomBar } from './BottomBar';
import { Minimap } from './Minimap';
import { PanelHost } from './Panels';

export function GameScreen() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const screen = useUI(s => s.screen);
  const loadingText = useUI(s => s.loadingText);
  const hud = useUI(s => s.hud);
  const compact = useUI(s => s.compact);
  const touch = useUI(s => s.touch);
  const minimapOpen = useUI(s => s.minimapOpen);
  useEffect(() => { if (canvas.current && overlay.current) mountGame(canvas.current, overlay.current); }, []);
  useEffect(() => {
    const onResize = () => { const c = isCompact(); if (c !== useUI.getState().compact) useUI.getState().set({ compact: c }); };
    window.addEventListener('resize', onResize); window.addEventListener('orientationchange', onResize);
    return () => { window.removeEventListener('resize', onResize); window.removeEventListener('orientationchange', onResize); };
  }, []);
  return (
    <div className={`game ${compact ? 'compact' : ''} ${touch ? 'touch' : ''}`} onContextMenu={e => e.preventDefault()}>
      <canvas ref={canvas} className="view" />
      <canvas ref={overlay} className="overlay" />
      {screen === 'loading' && <div className="loading"><div className="spinner" /><p>{loadingText}</p></div>}
      {hud && <>
        <TopBar />
        <Notifications />
        <MissionPanel />
        <TutorialBox />
        {(!compact || minimapOpen) && <Minimap />}
        <PlacementBar />
        <BottomBar />
        <Tooltip />
        <PanelHost />
        <EventModal />
        <IntroModal />
        <EndModal />
        <LearnCard />
      </>}
    </div>
  );
}

/** Touch placement: the ghost follows taps; these buttons confirm or cancel. Also shown on desktop when touch was used. */
function PlacementBar() {
  const buildMode = useUI(s => s.buildMode);
  const touch = useUI(s => s.touch);
  const ok = useUI(s => s.placeOk);
  if (!touch || !buildMode || buildMode === 'open') return null;
  return (
    <div className="placebar">
      <span>Toca el terreno para mover la obra</span>
      <button className="ok" disabled={!ok} onClick={() => getGame()?.confirmPlacement()}>✓ Construir</button>
      <button onClick={() => getGame()?.cancelPlacement()}>✕ Cancelar</button>
    </div>
  );
}
