import { useEffect, useRef } from 'react';
import { useUI } from '../store/gameStore';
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
  useEffect(() => { if (canvas.current && overlay.current) mountGame(canvas.current, overlay.current); }, []);
  return (
    <div className="game">
      <canvas ref={canvas} className="view" />
      <canvas ref={overlay} className="overlay" />
      {screen === 'loading' && <div className="loading"><div className="spinner" /><p>{loadingText}</p></div>}
      {hud && <>
        <TopBar />
        <Notifications />
        <MissionPanel />
        <TutorialBox />
        <Minimap />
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
