import { useEffect, useState } from 'react';
import { useUI } from '../store/gameStore';
import { getGame } from './session';
import { icon } from './icons';
import { TUTORIAL } from '../missions/Tutorial';
import { MISSIONS } from '../world/defs';
import encyclopedia from '../data/encyclopedia.json';
import { quitToMenu } from './session';

const RES_ORDER = ['food', 'wood', 'stone', 'clay', 'fibers', 'tools', 'knowledge'] as const;
const RES_NAMES: Record<string, string> = { food: 'Alimentos', wood: 'Madera', stone: 'Piedra', clay: 'Greda', fibers: 'Fibras', tools: 'Herramientas', knowledge: 'Conocimiento' };
const IND: [keyof NonNullable<ReturnType<typeof useUI.getState>['hud']>['indicators'], string, string][] = [
  ['food', 'Alimentación', '🍲'], ['health', 'Salud', '❤️'], ['happiness', 'Felicidad', '🙂'], ['cohesion', 'Cohesión comunitaria', '🤝'],
  ['education', 'Educación / saberes', '📚'], ['security', 'Seguridad', '🛡️'], ['employment', 'Empleo', '⚒️'],
];
const SEASON_ICON = ['🌱', '☀️', '🍂', '❄️'];

export function TopBar() {
  const hud = useUI(s => s.hud)!;
  const set = useUI(s => s.set);
  const compact = useUI(s => s.compact);
  const minimapOpen = useUI(s => s.minimapOpen);
  const g = getGame();
  return (
    <div className="topbar">
      <div className="res-group">
        {RES_ORDER.map(k => {
          const v = Math.floor(hud.stock[k]);
          const capped = k !== 'tools' && k !== 'knowledge';
          const full = capped && v >= hud.cap - 1;
          const low = k === 'food' && v < hud.pop * 3;
          return (
            <div key={k} className={`res ${full ? 'full' : ''} ${low ? 'low' : ''}`} title={`${RES_NAMES[k]}${capped ? ` (capacidad ${hud.cap})` : ''}`}>
              <span className="ri">{icon(k)}</span><span className="rv">{v}</span>
            </div>
          );
        })}
        <div className="res pop" title={`Población / viviendas. Desocupados: ${hud.idle}. Progreso hacia el próximo habitante: ${Math.round(hud.growth * 100)}%`}>
          <span className="ri">👥</span><span className="rv">{hud.pop}<small>/{hud.housing}</small></span>
          {hud.idle > 0 && <button className="idle-badge" onClick={() => getGame()?.selectIdle()} title="Seleccionar habitante desocupado (tecla .)">{hud.idle} libres</button>}
        </div>
      </div>
      <div className="indicators">
        {IND.map(([k, label, ic]) => {
          const v = Math.round(hud.indicators[k]);
          return <div key={k} className="ind" title={`${label}: ${v}%`}><span>{ic}</span><div className="bar"><i style={{ width: `${v}%`, background: v < 30 ? '#c8553d' : v < 55 ? '#d9a441' : '#7fa86a' }} /></div></div>;
        })}
      </div>
      <div className="date" title="Calendario ficticio comprimido del juego">
        <span>{SEASON_ICON[hud.season]}</span> {hud.date} <span className="weather">· {hud.weather}</span>
      </div>
      <div className="speed">
        <button className={hud.paused ? 'on' : ''} onClick={() => g?.togglePause()} title="Pausa (Espacio)">{hud.paused ? '▶' : '❚❚'}</button>
        {[1, 2, 4].map(s => <button key={s} className={!hud.paused && hud.speed === s ? 'on' : ''} onClick={() => g?.setSpeed(s)} title={`Velocidad x${s}`}>x{s}</button>)}
      </div>
      <div className="top-actions">
        <button onClick={() => set({ panel: 'tech' })} title="Conocimientos (T)">📜</button>
        <button onClick={() => set({ panel: 'diplomacy' })} title="Diplomacia (G)">🤝</button>
        <button onClick={() => set({ panel: 'encyclopedia' })} title="Enciclopedia (H)">📖</button>
        <button onClick={() => set({ panel: 'save' })} title="Guardar / cargar">💾</button>
        {compact && <button className={minimapOpen ? 'on' : ''} onClick={() => set({ minimapOpen: !minimapOpen })} title="Minimapa">🗺</button>}
        <button onClick={() => set({ panel: 'menu' })} title="Menú (Esc)">☰</button>
      </div>
    </div>
  );
}

export function Notifications() {
  const notes = useUI(s => s.notifications);
  const [now, setNow] = useState(Date.now());
  const [born] = useState(() => new Map<number, number>());
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(i); }, []);
  for (const n of notes) if (!born.has(n.id)) born.set(n.id, Date.now());
  const compact = useUI(s => s.compact);
  let visible = notes.filter(n => now - (born.get(n.id) ?? now) < 9000);
  if (compact) visible = visible.slice(-3);
  return (
    <div className="notes">
      {visible.map(n => (
        <div key={n.id} className={`note ${n.level}`} onClick={() => { if (n.x !== undefined && n.z !== undefined) getGame()?.focus(n.x, n.z); }} style={{ cursor: n.x !== undefined ? 'pointer' : 'default' }}>{n.text}</div>
      ))}
    </div>
  );
}

export function MissionPanel() {
  const hud = useUI(s => s.hud)!;
  const [open, setOpen] = useState(() => !useUI.getState().compact);
  if (!hud.objectives.length) return (
    <div className="missions-panel compact"><b>{hud.missionTitle}</b><small>Sin objetivos obligatorios · explorado {Math.round(hud.explored * 100)}%</small></div>
  );
  const main = hud.objectives.filter(o => o.main), side = hud.objectives.filter(o => !o.main);
  const done = main.filter(o => o.status === 'done').length;
  return (
    <div className={`missions-panel ${open ? '' : 'closed'}`}>
      <div className="mp-head" onClick={() => setOpen(!open)}><b>{hud.missionTitle}</b><span>{done}/{main.length} {open ? '▾' : '▸'}</span></div>
      {open && <>
        <ul>{main.map(o => <Obj key={o.id} o={o} />)}</ul>
        {side.length > 0 && <><div className="mp-sub">Secundarios</div><ul>{side.map(o => <Obj key={o.id} o={o} />)}</ul></>}
      </>}
    </div>
  );
}
function Obj({ o }: { o: { text: string; status: string; progress: number } }) {
  return (
    <li className={o.status}>
      <span className="chk">{o.status === 'done' ? '✔' : o.status === 'failed' ? '✖' : '○'}</span>
      <div><span>{o.text}</span>{o.status === 'active' && o.progress > 0 && <div className="obar"><i style={{ width: `${o.progress * 100}%` }} /></div>}</div>
    </li>
  );
}

export function TutorialBox() {
  const step = useUI(s => s.hud?.tutorialStep ?? -1);
  const intro = useUI(s => s.introOpen);
  const touch = useUI(s => s.touch);
  const [min, setMin] = useState(false);
  const placing = useUI(s => (s.touch && !!s.buildMode && s.buildMode !== 'open') || (s.compact && s.minimapOpen));
  if (step < 0 || step >= TUTORIAL.length || intro || placing) return null;
  const t = TUTORIAL[step];
  return (
    <div className="tutorial">
      <div className="tut-head"><b onClick={() => setMin(!min)}>Tutorial {step + 1}/{TUTORIAL.length} · {t.title} {min ? '▸' : ''}</b><button onClick={() => getGame()?.skipTutorial()}>Saltar</button></div>
      {!min && <p onClick={() => setMin(true)}>{touch ? t.touchText : t.text}</p>}
    </div>
  );
}

export function Tooltip() {
  const h = useUI(s => s.hover);
  const touch = useUI(s => s.touch);
  if (!h || touch) return null;
  return <div className="tooltip" style={{ left: h.x + 16, top: h.y + 12 }}>{h.text}</div>;
}

export function EventModal() {
  const ev = useUI(s => s.event);
  if (!ev) return null;
  const nature = (encyclopedia.categories as Record<string, { label: string; color: string }>)[ev.nature];
  return (
    <div className="modal-back">
      <div className="modal event">
        <div className="modal-tag" style={{ background: nature?.color }}>{nature?.label}</div>
        <h2>{ev.title}</h2>
        <p>{ev.text}</p>
        <div className="choices">{ev.choices.map((c, i) => <button key={i} className="menu-btn" onClick={() => getGame()?.resolveEvent(c.effect)}>{c.label}</button>)}</div>
      </div>
    </div>
  );
}

export function IntroModal() {
  const open = useUI(s => s.introOpen);
  const touch = useUI(s => s.touch);
  if (!open) return null;
  const m = MISSIONS.mision1;
  return (
    <div className="modal-back">
      <div className="modal intro">
        <div className="modal-kicker">Campaña I · Los primeros habitantes</div>
        <h2>{m.title}</h2>
        {m.intro.map((p, i) => <p key={i}>{p}</p>)}
        {touch ? <div className="controls-help">
          <div><b>Tocar</b> seleccionar · con habitantes elegidos, <b>tocar</b> un recurso, animal u obra da la orden · <b>doble toque</b> todos en pantalla</div>
          <div><b>Arrastrar un dedo</b> mover cámara · <b>pellizcar</b> zoom · <b>girar dos dedos</b> rotar</div>
          <div><b>Mantener y arrastrar</b> selección múltiple · <b>✕</b> en el panel inferior deselecciona</div>
        </div> : <div className="controls-help">
          <div><b>Clic izquierdo</b> seleccionar · <b>arrastrar</b> selección múltiple · <b>doble clic</b> todos en pantalla</div>
          <div><b>Clic derecho</b> ordenar (recolectar, cazar, construir, trabajar) · <b>arrastrar con clic derecho</b> girar cámara</div>
          <div><b>WASD / flechas</b> mover · <b>Q/E</b> girar · <b>R/F</b> inclinar · <b>rueda</b> zoom · <b>Espacio</b> pausa · <b>1/2/3</b> velocidad</div>
        </div>}
        <button className="menu-btn primary" onClick={() => useUI.getState().set({ introOpen: false })}>Comenzar</button>
      </div>
    </div>
  );
}

export function EndModal() {
  const hud = useUI(s => s.hud)!;
  const [dismissed, setDismissed] = useState<string | null>(null);
  if (hud.missionStatus === 'running' || dismissed === hud.missionStatus) return null;
  const won = hud.missionStatus === 'won';
  const m = MISSIONS.mision1;
  const failed = hud.objectives.filter(o => o.status === 'failed');
  return (
    <div className="modal-back">
      <div className="modal intro">
        <div className="modal-kicker">{won ? 'Misión cumplida' : 'Misión no superada'}</div>
        <h2>{hud.missionTitle}</h2>
        {won ? (hud.mode === 'campaign' ? m.outro : ['Tu comunidad resistió los inviernos.']).map((p, i) => <p key={i}>{p}</p>) : <p>La comunidad no logró sostenerse. Puedes cargar una partida anterior o volver a empezar.</p>}
        <div className="end-stats">
          <div><b>{hud.pop}</b><small>habitantes</small></div>
          <div><b>{hud.stats.births}</b><small>nuevos miembros</small></div>
          <div><b>{hud.stats.trades}</b><small>intercambios</small></div>
          <div><b>{Math.round(hud.explored * 100)}%</b><small>valle explorado</small></div>
          <div><b>{Math.floor(hud.time / 60)} min</b><small>tiempo de juego</small></div>
        </div>
        {failed.length > 0 && <p className="muted">Objetivos no cumplidos: {failed.map(f => f.text).join('; ')}.</p>}
        <div className="row">
          {won && <button className="menu-btn primary" onClick={() => setDismissed(hud.missionStatus)}>Seguir jugando (modo libre)</button>}
          <button className="menu-btn" onClick={() => quitToMenu()}>Volver al menú</button>
        </div>
      </div>
    </div>
  );
}

export function LearnCard() {
  const q = useUI(s => s.learnQueue);
  const set = useUI(s => s.set);
  if (!q.length) return null;
  const entry = encyclopedia.entries.find(e => e.id === q[0]);
  if (!entry) { set({ learnQueue: q.slice(1) }); return null; }
  const cat = (encyclopedia.categories as Record<string, { label: string; color: string }>)[entry.category];
  return (
    <div className="learn">
      <div className="learn-head"><span>📖 Modo educativo</span><button onClick={() => set({ learnQueue: q.slice(1) })}>✕</button></div>
      <b>{entry.title}</b>
      <span className="cat" style={{ background: cat.color }}>{cat.label}</span>
      <p>{entry.body[0]}</p>
      <button className="link" onClick={() => set({ panel: 'encyclopedia', encyclopediaEntry: entry.id, learnQueue: q.slice(1) })}>Leer ficha completa y fuentes →</button>
    </div>
  );
}
