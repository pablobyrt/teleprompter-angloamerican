import { useState } from 'react';
import data from '../data/encyclopedia.json';
import campaigns from '../data/campaigns.json';
import cultures from '../data/cultures.json';
import { useUI } from '../store/gameStore';

type Cat = { label: string; color: string; help: string };
const CATS = data.categories as Record<string, Cat>;

/** Historical encyclopedia: every entry is labelled documented / interpretation / gameplay. */
export function Encyclopedia() {
  const preset = useUI(s => s.encyclopediaEntry);
  const [id, setId] = useState<string>(preset ?? 'rigor');
  const [tab, setTab] = useState<'entries' | 'timeline' | 'peoples'>('entries');
  const groups = [...new Set(data.entries.map(e => e.group))];
  const entry = data.entries.find(e => e.id === id) ?? data.entries[0];
  const cat = CATS[entry.category];
  return (
    <div className="ency">
      <div className="ency-tabs">
        <button className={tab === 'entries' ? 'on' : ''} onClick={() => setTab('entries')}>Fichas</button>
        <button className={tab === 'timeline' ? 'on' : ''} onClick={() => setTab('timeline')}>Línea de tiempo</button>
        <button className={tab === 'peoples' ? 'on' : ''} onClick={() => setTab('peoples')}>Pueblos originarios</button>
      </div>
      {tab === 'entries' && <div className="ency-body">
        <nav>
          {groups.map(g => <div key={g}><div className="ency-group">{g}</div>
            {data.entries.filter(e => e.group === g).map(e => <button key={e.id} className={e.id === id ? 'on' : ''} onClick={() => setId(e.id)}><i style={{ background: CATS[e.category].color }} />{e.title}</button>)}
          </div>)}
        </nav>
        <article>
          <span className="cat" style={{ background: cat.color }} title={cat.help}>{cat.label}</span>
          <h2>{entry.title}</h2>
          {entry.body.map((p, i) => <p key={i}>{p}</p>)}
          {entry.sources.length > 0 && <div className="sources"><b>Fuentes de referencia</b><ul>{entry.sources.map((s, i) => <li key={i}>{s}</li>)}</ul></div>}
          <div className="legend">{Object.values(CATS).map(c => <span key={c.label}><i style={{ background: c.color }} />{c.label}: {c.help}</span>)}</div>
        </article>
      </div>}
      {tab === 'timeline' && <div className="timeline">
        {campaigns.map(c => <div key={c.id} className={`tl ${c.status}`}><span className="numeral">{c.numeral}</span><div><b>{c.title}</b> <small>{c.period}</small><p>{c.summary}</p></div></div>)}
        <p className="muted">Los periodos son aproximados y se usan para organizar las campañas.</p>
      </div>}
      {tab === 'peoples' && <div className="peoples">
        <p className="muted">{(cultures as Record<string, unknown>)._note as string}</p>
        {Object.entries(cultures).filter(([k]) => k !== '_note').map(([k, v]) => {
          const c = v as { name: string; territory: string; economy: string[]; housing: string; playable: boolean };
          return <div key={k} className="people"><b>{c.name}</b> <small>{c.territory}</small><div>Economía: {c.economy.join(', ')} · Vivienda: {c.housing}</div>{!c.playable && <small className="muted">Jugable en futuras misiones.</small>}</div>;
        })}
      </div>}
    </div>
  );
}
