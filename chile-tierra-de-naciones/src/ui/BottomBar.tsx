import { useState } from 'react';
import { useUI } from '../store/gameStore';
import { getGame } from './session';
import { BUILDINGS } from '../world/defs';
import { costText } from './icons';

const BUILD_ORDER = ['ruka', 'almacen', 'huerto', 'pesca', 'taller', 'fogon'];
const BUILD_ICON: Record<string, string> = { ruka: '🛖', almacen: '🏺', huerto: '🌽', pesca: '🎣', taller: '🪓', fogon: '🔥' };

export function BottomBar() {
  const sel = useUI(s => s.selection);
  const buildMode = useUI(s => s.buildMode);
  const buildError = useUI(s => s.buildError);
  const stock = useUI(s => s.hud!.stock);
  const set = useUI(s => s.set);
  const compact = useUI(s => s.compact);
  const touch = useUI(s => s.touch);
  const [buildOpen, setBuildOpen] = useState(false);
  const g = getGame();
  const placing = buildMode && buildMode !== 'open';
  const showBuild = !compact || buildOpen || placing;
  const verb = touch ? 'toca' : 'haz clic derecho sobre';
  return (
    <div className="bottombar">
      {compact && <button className={`build-toggle ${showBuild ? 'on' : ''}`} onClick={() => { if (placing) g?.cancelPlacement(); setBuildOpen(!showBuild); }}>🔨 Construir</button>}
      {showBuild && <div className="build">
        {!compact && <div className="build-title">Construir <small>(B)</small></div>}
        <div className="build-grid">
          {BUILD_ORDER.map(id => {
            const d = BUILDINGS[id];
            const afford = Object.entries(d.cost).every(([k, v]) => stock[k as keyof typeof stock] >= (v ?? 0));
            return (
              <button key={id} className={`bbtn ${buildMode === id ? 'on' : ''} ${afford ? '' : 'poor'}`}
                onClick={() => { if (buildMode === id) g?.cancelPlacement(); else g?.startPlacement(id); }}
                title={`${d.name}\n${d.description}\nCoste: ${costText(d.cost)}${d.workers ? `\nTrabajadores: ${d.workers}` : ''}${d.housing ? `\nVivienda: ${d.housing} personas` : ''}`}>
                <span className="bi">{BUILD_ICON[id]}</span>
                <span className="bn">{d.name.replace(' comunitario', '').replace('Taller de herramientas', 'Taller').replace('Zona de pesca', 'Pesca')}</span>
                <span className="bc">{costText(d.cost)}</span>
              </button>
            );
          })}
        </div>
        {placing && (!touch || buildError) && <div className={`build-hint ${buildError && !buildError.startsWith('Fertilidad') ? 'err' : ''}`}>{buildError ?? (touch ? 'Toca el terreno y confirma con ✓' : 'Clic izquierdo: ubicar · Shift: varios · Clic derecho / Esc: cancelar')}</div>}
        {!placing && buildError && <div className="build-hint err" onClick={() => set({ buildError: null })}>{buildError}</div>}
      </div>}
      {(!compact || sel.kind !== 'none') && !(compact && showBuild) && <div className="selection">
        {sel.kind !== 'none' && <button className="desel" onClick={() => g?.clearSelection()} title="Deseleccionar">✕</button>}
        {sel.kind === 'none' && <div className="sel-empty">{touch ? 'Toca un habitante para seleccionarlo (doble toque: todos los visibles; mantén y arrastra: rectángulo). Luego toca árboles, arbustos, rocas, totora, greda, animales u obras para asignar tareas.' : 'Selecciona habitantes con clic izquierdo o arrastrando un rectángulo. Clic derecho sobre árboles, arbustos, rocas, totora, greda, animales u obras para asignar tareas.'}</div>}
        {sel.kind === 'units' && <UnitsPanel />}
        {sel.kind === 'building' && <BuildingPanel />}
        {sel.kind === 'node' && sel.node && (
          <div className="sel-node">
            <b>{sel.node.label}</b>
            <div>{sel.node.resource}: {sel.node.amount} / {sel.node.max}</div>
            {sel.node.note && <small>{sel.node.note}</small>}
            <small>Selecciona habitantes y {verb} este recurso para recolectar.</small>
          </div>
        )}
        {sel.kind === 'animal' && sel.animal && (
          <div className="sel-node"><b>{sel.animal.species}</b><div>Alimento: {sel.animal.food}</div><small>Selecciona habitantes y {verb} el animal para cazarlo.</small></div>
        )}
      </div>}
    </div>
  );
}

function UnitsPanel() {
  const sel = useUI(s => s.selection);
  const g = getGame();
  const units = sel.units;
  const own = units.filter(u => u.owner === 'player');
  if (units.length === 1) {
    const u = units[0];
    return (
      <div className="sel-unit">
        <div className="portrait">{u.female ? '👩🏽' : '👨🏽'}</div>
        <div className="sel-info">
          <b>{u.name}</b>{u.owner !== 'player' && <span className="tag">lof vecino</span>}
          <div>{u.task}</div>
          {u.carry && <div className="muted">Lleva: {u.carry}</div>}
          {u.skills.length > 0 && <div className="muted">Oficios aprendidos: {u.skills.join(', ')}</div>}
          <small className="muted">Nombre ficticio.</small>
        </div>
        {own.length > 0 && <div className="sel-actions"><button onClick={() => g?.sendExplore()} title="Caminar hacia la zona inexplorada más cercana">🧭 Explorar</button><button onClick={stop} title="Detener (X)">✋ Detener</button></div>}
      </div>
    );
  }
  return (
    <div className="sel-multi">
      <div className="sel-multi-head"><b>{units.length} habitantes</b>
        <div className="sel-actions row"><button onClick={() => g?.sendExplore()}>🧭 Explorar</button><button onClick={stop}>✋ Detener</button></div></div>
      <div className="unit-chips">
        {units.map(u => <button key={u.id} className="chip" onClick={() => g?.selectEntity(u.id, false)} title={u.task}>{u.female ? '👩🏽' : '👨🏽'} {u.name}<small>{u.task.split(':')[0].split(' en ')[0]}</small></button>)}
      </div>
    </div>
  );
}
function stop() { getGame()?.stopSelected(); }

function BuildingPanel() {
  const b = useUI(s => s.selection.building)!;
  const set = useUI(s => s.set);
  const g = getGame();
  const own = b.owner === 'player';
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const confirming = confirmId === b.id;
  return (
    <div className="sel-building">
      <div className="sel-info">
        <b>{b.name}</b>{!own && <span className="tag">lof vecino</span>}
        <div className={b.burning ? 'bad' : ''}>{b.status}</div>
        <div className="hp"><span>Estado</span><div className="bar"><i style={{ width: `${(b.hp / b.maxHp) * 100}%`, background: b.hp < b.maxHp * 0.5 ? '#c8553d' : '#7fa86a' }} /></div></div>
        {b.type === 'huerto' && b.done && <div className="hp"><span>Cosecha</span><div className="bar"><i style={{ width: `${b.growth * 100}%`, background: '#b6c45a' }} /></div></div>}
        <small className="muted">{b.description}</small>
      </div>
      {own && <div className="sel-actions">
        {b.maxWorkers > 0 && b.done && <div className="workers">
          <span>Trabajadores {b.workers.length}/{b.maxWorkers}</span>
          {b.workers.map(w => <button key={w.id} className="chip" onClick={() => g?.unassignWorker(w.id)} title="Quitar de este puesto">{w.name} ✕</button>)}
          {b.workers.length < b.maxWorkers && <button onClick={() => g?.assignIdleTo(b.id)}>+ Asignar desocupado</button>}
        </div>}
        {!b.done && <button onClick={() => g?.assignIdleTo(b.id)}>+ Enviar constructor</button>}
        {b.done && b.hp < b.maxHp && <button onClick={() => g?.assignIdleTo(b.id)}>🔧 Enviar a reparar</button>}
        <button onClick={() => set({ panel: 'encyclopedia', encyclopediaEntry: BUILDINGS[b.type].encyclopedia })}>📖 Historia</button>
        <button className="danger" onClick={() => { if (confirming) { setConfirmId(null); g?.demolishSelected(); } else setConfirmId(b.id); }} onBlur={() => setConfirmId(null)}>
          {confirming ? (b.done ? '¿Seguro? Recuperas 25%' : '¿Seguro? Recuperas 75%') : b.done ? 'Desmantelar' : 'Cancelar obra'}</button>
      </div>}
    </div>
  );
}
