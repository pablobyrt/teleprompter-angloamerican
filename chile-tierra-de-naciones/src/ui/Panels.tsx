import { useEffect, useState } from 'react';
import { useUI, saveSettings, Settings } from '../store/gameStore';
import { getGame, quitToMenu } from './session';
import { TECHS } from '../world/defs';
import { costText, icon, rname } from './icons';
import { Encyclopedia } from './Encyclopedia';
import { LoadList } from './MainMenu';
import { storageKind } from '../save/SaveSystem';
import encyclopedia from '../data/encyclopedia.json';
import type { ResourceId } from '../world/types';

export function PanelHost() {
  const panel = useUI(s => s.panel);
  const set = useUI(s => s.set);
  if (panel === 'none') return null;
  const close = () => set({ panel: 'none', encyclopediaEntry: null });
  const titles: Record<string, string> = { tech: 'Conocimientos', encyclopedia: 'Enciclopedia histórica', diplomacy: 'Diplomacia e intercambio', save: 'Guardar y cargar', settings: 'Ajustes', menu: 'Menú', help: 'Controles' };
  return (
    <div className="panel-back" onPointerDown={e => { if (e.target === e.currentTarget) close(); }}>
      <div className={`panel ${panel === 'encyclopedia' ? 'wide' : ''}`}>
        <div className="panel-head"><h2>{titles[panel]}</h2><button onClick={close}>✕</button></div>
        <div className="panel-body">
          {panel === 'tech' && <TechPanel />}
          {panel === 'encyclopedia' && <Encyclopedia />}
          {panel === 'diplomacy' && <DiplomacyPanel />}
          {panel === 'save' && <SavePanel />}
          {panel === 'settings' && <SettingsPanel />}
          {panel === 'menu' && <GameMenu />}
          {panel === 'help' && <Help />}
        </div>
      </div>
    </div>
  );
}

function TechPanel() {
  const hud = useUI(s => s.hud)!;
  const cats = encyclopedia.categories as Record<string, { label: string; color: string }>;
  return (
    <div className="techs">
      <p className="muted">El conocimiento se acumula cuando los habitantes desocupados conversan junto al fogón y, en menor medida, con el trabajo diario. Tienes {Math.floor(hud.stock.knowledge)} {icon('knowledge')}.</p>
      <div className="tech-grid">
        {Object.entries(TECHS).map(([id, t]) => {
          const owned = hud.techs.includes(id);
          const reqOk = t.requires.every(r => hud.techs.includes(r));
          const afford = Object.entries(t.cost).every(([k, v]) => hud.stock[k as ResourceId] >= (v ?? 0));
          const nat = t.nature === 'documentado' ? cats.documentado : cats.ficcion;
          return (
            <div key={id} className={`tech ${owned ? 'owned' : ''} ${!reqOk ? 'locked' : ''}`}>
              <b>{t.name}</b>
              <p>{t.description}</p>
              <span className="cat small" style={{ background: nat.color }}>{t.nature === 'documentado' ? 'Práctica documentada' : 'Efecto simplificado'}</span>
              {t.requires.length > 0 && <small>Requiere: {t.requires.map(r => TECHS[r].name).join(', ')}</small>}
              {owned ? <div className="owned-tag">✔ Desarrollado</div> :
                <button className="menu-btn small primary" disabled={!reqOk || !afford} onClick={() => getGame()?.research(id)}>Desarrollar · {costText(t.cost)}</button>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const TRADE_RES: ResourceId[] = ['food', 'wood', 'stone', 'clay', 'fibers', 'tools'];

function DiplomacyPanel() {
  const hud = useUI(s => s.hud)!;
  const d = hud.diplomacy;
  const [give, setGive] = useState<ResourceId>('wood');
  const [giveN, setGiveN] = useState(20);
  const [recv, setRecv] = useState<ResourceId>('food');
  const [recvN, setRecvN] = useState(15);
  const g = getGame();
  if (!d.contacted) return (
    <div className="diplo">
      <p>Aún no has contactado al <b>lof de la otra ribera</b>. Envía habitantes a explorar al otro lado del río (cruza por los vados, zonas de agua poco profunda) hasta acercarte a su fogón.</p>
      <p className="muted">Consejo: selecciona un habitante y usa «🧭 Explorar», o haz clic derecho en el minimapa sobre la zona este.</p>
    </div>
  );
  const rel = Math.round(d.relation);
  const relLabel = rel >= 75 ? 'Muy buena' : rel >= 55 ? 'Buena' : rel >= 35 ? 'Neutral' : rel >= 20 ? 'Tensa' : 'Deteriorada';
  return (
    <div className="diplo">
      <div className="diplo-head">
        <div><b>Lof de la otra ribera</b><small>Comunidad vecina (ficticia) · {d.aiPop} habitantes</small></div>
        <div className="rel"><span>Relación: {relLabel} ({rel})</span><div className="bar"><i style={{ width: `${rel}%`, background: rel < 30 ? '#c8553d' : rel < 55 ? '#d9a441' : '#7fa86a' }} /></div></div>
      </div>
      {d.complaints > 0 && <p className="warn">Han reclamado {d.complaints} {d.complaints === 1 ? 'vez' : 'veces'} por la extracción de recursos dentro de su territorio.</p>}
      {d.offer && <div className="offer">
        <b>Propuesta del lof vecino</b>
        <p>Piden {costText(d.offer.give)} y ofrecen {costText(d.offer.receive)}.</p>
        <div className="row"><button className="menu-btn small primary" onClick={() => g?.acceptOffer()}>Aceptar</button><button className="menu-btn small" onClick={() => g?.rejectOffer()}>Rechazar</button></div>
      </div>}
      <div className="trade">
        <b>Proponer un trafkintu (intercambio)</b>
        <div className="trade-row">
          <span>Entregar</span>
          <input type="number" min={1} max={200} value={giveN} onChange={e => setGiveN(Math.max(1, +e.target.value))} />
          <select value={give} onChange={e => setGive(e.target.value as ResourceId)}>{TRADE_RES.map(r => <option key={r} value={r}>{icon(r)} {rname(r)}</option>)}</select>
        </div>
        <div className="trade-row">
          <span>Recibir</span>
          <input type="number" min={1} max={200} value={recvN} onChange={e => setRecvN(Math.max(1, +e.target.value))} />
          <select value={recv} onChange={e => setRecv(e.target.value as ResourceId)}>{TRADE_RES.map(r => <option key={r} value={r}>{icon(r)} {rname(r)}</option>)}</select>
        </div>
        <small className="muted">Disponible en el lof vecino: {TRADE_RES.map(r => `${Math.floor(d.aiStock[r])}${icon(r)}`).join(' ')}</small>
        <button className="menu-btn small primary" disabled={give === recv} onClick={() => g?.proposeTrade({ [give]: giveN }, { [recv]: recvN })}>Proponer intercambio</button>
        <small className="muted">El lof vecino valora más lo que le falta. Una mejor relación facilita los acuerdos.</small>
      </div>
      <div className="trade">
        <b>Ofrecer un obsequio</b>
        <div className="row">
          <button className="menu-btn small" onClick={() => g?.gift('food', 15)}>15 {icon('food')}</button>
          <button className="menu-btn small" onClick={() => g?.gift('wood', 20)}>20 {icon('wood')}</button>
          <button className="menu-btn small" onClick={() => g?.gift('tools', 3)}>3 {icon('tools')}</button>
        </div>
      </div>
    </div>
  );
}

function SavePanel() {
  const [name, setName] = useState('Mi comunidad');
  const [msg, setMsg] = useState('');
  const [key, setKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [where, setWhere] = useState<string>('');
  useEffect(() => { storageKind().then(k => setWhere(k)).catch(() => {}); }, []);
  const save = async (slot: string) => {
    setBusy(true); setMsg('Guardando…');
    try { await getGame()?.save(slot, name || 'Partida'); setMsg('Guardado.'); setKey(k => k + 1); } catch (e) { setMsg('Error al guardar: ' + e); }
    setBusy(false);
  };
  return (
    <div className="savepanel">
      <div className="row">
        <input value={name} onChange={e => setName(e.target.value)} maxLength={40} />
        <button className="menu-btn small primary" disabled={busy} onClick={() => save('slot-' + Date.now())}>Guardar como nueva</button>
      </div>
      {msg && <div className={msg.startsWith('Error') ? 'error' : ''}>{msg}</div>}
      <small className="muted">
        {where === 'cloud' ? 'Las partidas se guardan en tu cuenta de Claude (solo tú las ves) y puedes seguirlas desde otro dispositivo.'
          : where === 'local' ? 'Las partidas se guardan en este navegador.'
          : where === 'memory' ? 'Este navegador no permite guardar datos: las partidas solo duran mientras la página esté abierta.' : 'Buscando dónde guardar…'}
        {' '}Además, el juego guarda automáticamente cada 2 minutos de juego en «Guardado automático».
      </small>
      <h3>Partidas guardadas</h3>
      <LoadList key={key} inGame onSaved={setMsg} />
    </div>
  );
}

export function SettingsPanel() {
  const s = useUI(st => st.settings);
  const upd = (p: Partial<Settings>) => saveSettings({ ...s, ...p });
  const inGame = !!getGame();
  return (
    <div className="settings">
      <label>Calidad gráfica
        <select value={s.quality} onChange={e => upd({ quality: e.target.value as Settings['quality'] })}>
          <option value="low">Baja (sin sombras ni vegetación menor)</option>
          <option value="medium">Media</option>
          <option value="high">Alta (sombras 4K, más vegetación)</option>
        </select>
      </label>
      {inGame && <small className="muted">La calidad gráfica se aplica al iniciar o cargar una partida.</small>}
      {(['master', 'music', 'sfx', 'ambient'] as const).map(k => (
        <label key={k}>{{ master: 'Volumen general', music: 'Música', sfx: 'Efectos', ambient: 'Ambiente' }[k]}
          <input type="range" min={0} max={1} step={0.05} value={s[k]} onChange={e => upd({ [k]: +e.target.value })} />
        </label>
      ))}
      <label className="check"><input type="checkbox" checked={s.edgeScroll} onChange={e => upd({ edgeScroll: e.target.checked })} /> Desplazar la cámara al acercar el mouse a los bordes</label>
      <label className="check"><input type="checkbox" checked={s.educational} onChange={e => upd({ educational: e.target.checked })} /> Modo educativo (fichas históricas al construir)</label>
    </div>
  );
}

function GameMenu() {
  const set = useUI(s => s.set);
  const [sure, setSure] = useState(false);
  return (
    <div className="gamemenu">
      <button className="menu-btn" onClick={() => set({ panel: 'none' })}>Continuar</button>
      <button className="menu-btn" onClick={() => set({ panel: 'save' })}>Guardar / cargar</button>
      <button className="menu-btn" onClick={() => set({ panel: 'settings' })}>Ajustes</button>
      <button className="menu-btn" onClick={() => set({ panel: 'help' })}>Controles</button>
      <button className="menu-btn" onClick={() => { if (sure) quitToMenu(); else setSure(true); }}>{sure ? 'Confirmar: se perderá lo no guardado' : 'Salir al menú principal'}</button>
    </div>
  );
}

function Help() {
  const rows: [string, string][] = [
    ['Clic izquierdo', 'Seleccionar habitante, edificio o recurso'], ['Arrastrar clic izquierdo', 'Selección múltiple por rectángulo'], ['Shift + clic', 'Añadir/quitar de la selección'],
    ['Doble clic en habitante', 'Seleccionar todos los visibles'], ['Clic derecho', 'Ordenar: recolectar, cazar, construir, trabajar, reparar, mover'], ['Arrastrar clic derecho', 'Girar e inclinar la cámara'],
    ['Botón central (arrastrar)', 'Desplazar la cámara'], ['W A S D / flechas / bordes', 'Desplazar la cámara'], ['Q / E', 'Girar'], ['R / F', 'Inclinar'], ['Rueda', 'Zoom'],
    ['Espacio', 'Pausa'], ['1 / 2 / 3', 'Velocidad x1 / x2 / x4'], ['B', 'Menú de construcción'], ['T', 'Conocimientos'], ['G', 'Diplomacia'], ['H', 'Enciclopedia'],
    ['.', 'Siguiente habitante desocupado'], ['X', 'Detener selección'], ['Supr', 'Desmantelar edificio seleccionado'], ['Inicio', 'Centrar en el fogón'], ['Esc', 'Cancelar / cerrar / menú'],
  ];
  return <table className="help"><tbody>{rows.map(([k, v]) => <tr key={k}><td><kbd>{k}</kbd></td><td>{v}</td></tr>)}</tbody></table>;
}
