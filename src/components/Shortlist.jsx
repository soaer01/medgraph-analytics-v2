import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import * as shortlist from '../lib/shortlist.js';
import { Close, Download, Star } from './symbols.jsx';
import { fixed } from '../lib/format.js';

/** Mark one pair to come back to. */
export function SaveStar({ entry, labelled = false }) {
  const [saved, setSaved] = useState(() => shortlist.has(entry.compound.id, entry.disease.id));
  useEffect(() => shortlist.subscribe(() => setSaved(shortlist.has(entry.compound.id, entry.disease.id))), [entry]);
  const verb = saved ? 'Saved' : 'Save for later';
  return (
    <button className={labelled ? 'btn' : 'star'} aria-pressed={saved}
      title={saved ? 'Remove from your shortlist' : 'Save to your shortlist'}
      aria-label={`${saved ? 'Remove' : 'Save'} ${entry.compound.name} with ${entry.disease.name}`}
      onClick={(e) => { e.stopPropagation(); shortlist.toggle(entry); }}>
      <Star filled={saved} size={labelled ? 16 : 15} />
      {labelled && <span>{verb}</span>}
    </button>
  );
}

/** What has been set aside, and the way to take it out of the app. */
export default function ShortlistDrawer() {
  const [items, setItems] = useState(shortlist.all());
  const [open, setOpen] = useState(false);
  useEffect(() => shortlist.subscribe(setItems), []);

  if (!items.length) return null;
  const sorted = items.slice().sort((a, b) => b.probability - a.probability);

  if (!open) {
    return (
      <button className="btn primary drawer" style={{ width: 'auto', padding: '9px 15px' }} onClick={() => setOpen(true)}>
        <Star filled size={15} />
        {items.length} saved
      </button>
    );
  }

  return (
    <aside className="drawer" aria-label="Saved candidates">
      <header className="spread">
        <div>
          <h3>Saved candidates</h3>
          <p style={{ margin: 0, fontSize: 12.5, color: 'var(--muted)' }}>{items.length} pairs, strongest first</p>
        </div>
        <button className="star" onClick={() => setOpen(false)} aria-label="Hide saved candidates"><Close size={15} /></button>
      </header>
      <ul>
        {sorted.map((i) => (
          <li key={i.key}>
            <span className="mono" style={{ color: 'var(--primary)', width: 44, flex: 'none' }}>{fixed(i.probability)}</span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <Link to={`/predictions?compound=${encodeURIComponent(i.compoundId)}&disease=${encodeURIComponent(i.diseaseId)}`}
                onClick={() => setOpen(false)}>
                {i.compoundName} · {i.diseaseName}
              </Link>
            </span>
            <button className="star" onClick={() => shortlist.remove(i.key)} aria-label={`Remove ${i.compoundName} with ${i.diseaseName}`}>
              <Close size={13} />
            </button>
          </li>
        ))}
      </ul>
      <footer>
        <button className="btn primary small" onClick={shortlist.download}><Download size={14} />Export CSV</button>
        <button className="btn small" onClick={() => shortlist.clear()}>Clear all</button>
      </footer>
    </aside>
  );
}
