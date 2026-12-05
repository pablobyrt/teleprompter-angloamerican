import { useEffect, useState } from 'react';
import campaigns from '../data/campaigns.json';
import { requestStart } from './session';
import { listSaves, loadGame, deleteSave, SaveMeta } from '../save/SaveSystem';
import { getGame } from './session';
import { useUI } from '../store/gameStore';
import { SettingsPanel } from './Panels';
import { Encyclopedia } from './Encyclopedia';

type View = 'main' | 'campaigns' | 'load' | 'settings' | 'encyclopedia' | 'modes';

export function MainMenu() {
  const [view, setView] = useState<View>('main');
  const loading = useUI(s => s.loadingText);
  return (
    <div className="menu-bg">
      <div className="menu-vignette" />
      <div className="menu-wrap">
        <header className="menu-title">
          <div className="menu-kicker">Estrategia histórica</div>
          <h1>Chile <span>·</span> Tierra de Naciones</h1>
          <p>Campaña I · Los primeros habitantes — versión jugable 0.1</p>
        </header>
        {view === 'main' && (
          <nav className="menu-list">
            <button className="menu-btn primary" onClick={() => setView('campaigns')}>Campaña histórica</button>
            <button className="menu-btn" onClick={() => setView('modes')}>Otros modos de juego</button>
            <button className="menu-btn" onClick={() => setView('load')}>Cargar partida</button>
            <button className="menu-btn" onClick={() => setView('encyclopedia')}>Enciclopedia histórica</button>
            <button className="menu-btn" onClick={() => setView('settings')}>Ajustes</button>
            {loading && <div className="menu-note">{loading}</div>}
          </nav>
        )}
        {view === 'campaigns' && <CampaignList back={() => setView('main')} />}
        {view === 'modes' && <ModeList back={() => setView('main')} />}
        {view === 'load' && <LoadList back={() => setView('main')} />}
        {view === 'settings' && <div className="menu-panel"><SettingsPanel /><button className="menu-btn small" onClick={() => setView('main')}>← Volver</button></div>}
        {view === 'encyclopedia' && <div className="menu-panel wide"><Encyclopedia /><button className="menu-btn small" onClick={() => setView('main')}>← Volver</button></div>}
      </div>
      <footer className="menu-foot">
        Prototipo en desarrollo. Contenido histórico clasificado como <b>hecho documentado</b>, <b>interpretación</b> o <b>elemento de jugabilidad</b>. Música y sonidos generados por el juego.
      </footer>
    </div>
  );
}

function CampaignList({ back }: { back: () => void }) {
  const [open, setOpen] = useState('c1');
  return (
    <div className="menu-panel wide">
      <h2>Campañas</h2>
      <div className="campaigns">
        {campaigns.map(c => (
          <div key={c.id} className={`campaign ${c.status} ${open === c.id ? 'open' : ''}`} onClick={() => setOpen(c.id)}>
            <div className="campaign-head"><span className="numeral">{c.numeral}</span><div><b>{c.title}</b><small>{c.period}</small></div>
              <span className={`badge ${c.status}`}>{c.status === 'available' ? 'Disponible' : 'En desarrollo'}</span></div>
            {open === c.id && (
              <div className="campaign-body">
                <p>{c.summary}</p>
                {c.missions.length > 0 && <ul className="missions">
                  {c.missions.map(m => (
                    <li key={m.id} className={m.status}>
                      <div><b>{m.title}</b><small>{m.region}</small></div>
                      {m.status === 'available'
                        ? <button className="menu-btn primary small" onClick={e => { e.stopPropagation(); requestStart('campaign'); }}>Jugar</button>
                        : <span className="badge planned">Planificada</span>}
                    </li>
                  ))}
                </ul>}
              </div>
            )}
          </div>
        ))}
      </div>
      <button className="menu-btn small" onClick={back}>← Volver</button>
    </div>
  );
}

function ModeList({ back }: { back: () => void }) {
  const edu = useUI(s => s.settings.educational);
  const settings = useUI(s => s.settings);
  return (
    <div className="menu-panel">
      <h2>Modos de juego</h2>
      <div className="modes">
        <div className="mode"><div><b>Modo libre</b><p>Construye y administra tu comunidad sin objetivos obligatorios, en el mismo valle del sur.</p></div><button className="menu-btn primary small" onClick={() => requestStart('free')}>Jugar</button></div>
        <div className="mode"><div><b>Supervivencia</b><p>Menos recursos iniciales, mayor consumo y eventos más frecuentes. Objetivo: superar dos inviernos.</p></div><button className="menu-btn primary small" onClick={() => requestStart('survival')}>Jugar</button></div>
        <div className="mode"><div><b>Modo educativo</b><p>Muestra fichas históricas al completar edificios por primera vez y permite consultar la enciclopedia en cualquier momento. Se combina con cualquier modo.</p></div>
          <label className="toggle"><input type="checkbox" checked={edu} onChange={e => useUI.getState().set({ settings: { ...settings, educational: e.target.checked } })} /> {edu ? 'Activado' : 'Desactivado'}</label></div>
        <div className="mode disabled"><div><b>Historia alternativa</b><p>Escenarios hipotéticos claramente diferenciados de la historia real. Aún no implementado.</p></div><span className="badge planned">En desarrollo</span></div>
      </div>
      <button className="menu-btn small" onClick={back}>← Volver</button>
    </div>
  );
}

export function LoadList({ back, inGame, onSaved }: { back?: () => void; inGame?: boolean; onSaved?: (msg: string) => void }) {
  const [saves, setSaves] = useState<SaveMeta[] | null>(null);
  const [err, setErr] = useState('');
  const refresh = () => listSaves().then(setSaves).catch(e => setErr(String(e)));
  useEffect(() => { refresh(); }, []);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState<string | null>(null);
  const overwrite = async (s: SaveMeta) => {
    setBusy(true);
    try { await getGame()?.save(s.slot, s.name); onSaved?.('Guardado.'); await refresh(); } catch (e) { setErr('Error al guardar: ' + e); }
    setBusy(false);
  };
  const del = async (slot: string) => {
    if (sure !== slot) { setSure(slot); return; }
    setSure(null);
    try { await deleteSave(slot); } catch (e) { setErr('Error al borrar: ' + e); }
    refresh();
  };
  const load = async (slot: string) => {
    setBusy(true);
    let s = null;
    try { s = await loadGame(slot); } catch (e) { setErr('Error al cargar: ' + e); setBusy(false); return; }
    setBusy(false);
    if (!s) { setErr('La partida no es compatible con esta versión.'); return; }
    requestStart(s.mode, s);
  };
  const fmt = (t: number) => { const m = Math.floor(t / 60); return `${m} min`; };
  return (
    <div className={inGame ? '' : 'menu-panel'}>
      {!inGame && <h2>Cargar partida</h2>}
      {err && <div className="error">{err}</div>}
      {saves === null ? <p>Cargando…</p> : saves.length === 0 ? <p className="muted">No hay partidas guardadas.</p> : (
        <ul className="saves">
          {saves.map(s => (
            <li key={s.slot}>
              <div><b>{s.name}</b><small>{new Date(s.savedAt).toLocaleString('es-CL')} · {s.mode === 'campaign' ? 'Campaña' : s.mode === 'free' ? 'Modo libre' : 'Supervivencia'} · {fmt(s.time)} de juego · {s.population} hab.</small></div>
              <div className="row">
                <button className="menu-btn small primary" disabled={busy} onClick={() => load(s.slot)}>Cargar</button>
                {inGame && s.slot !== 'auto' && <button className="menu-btn small" disabled={busy} onClick={() => overwrite(s)}>Sobrescribir</button>}
                <button className="menu-btn small danger" disabled={busy} onClick={() => del(s.slot)} onBlur={() => setSure(null)}>{sure === s.slot ? '¿Borrar?' : 'Borrar'}</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {back && <button className="menu-btn small" onClick={back}>← Volver</button>}
    </div>
  );
}
