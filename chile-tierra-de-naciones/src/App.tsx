import { useUI } from './store/gameStore';
import { MainMenu } from './ui/MainMenu';
import { GameScreen } from './ui/GameScreen';

export function App() {
  const screen = useUI(s => s.screen);
  const session = useUI(s => s.session);
  return screen === 'menu' ? <MainMenu /> : <GameScreen key={session} />;
}
