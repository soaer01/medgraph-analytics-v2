import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { search, KIND } from '../lib/graph.js';
import { KindTag } from './ui.jsx';
import { int } from '../lib/format.js';

/** Search across every node. Opens with the slash key from anywhere. */
export default function Search({ kinds = null, placeholder = 'Search the graph', onPick = null, autoFocus = false }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState([]);
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const input = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    setHits(q.trim() ? search(q, { kinds, limit: 8 }) : []);
    setActive(0);
  }, [q, kinds]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === '/' && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    const onClick = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onClick);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('pointerdown', onClick); };
  }, []);

  const choose = (n) => {
    setOpen(false);
    setQ(onPick ? '' : n.name);
    if (onPick) onPick(n);
    else navigate(`/explorer/${encodeURIComponent(n.id)}`);
  };

  return (
    <div ref={box} style={{ position: 'relative' }}>
      <input ref={input} type="search" value={q} autoFocus={autoFocus} placeholder={placeholder}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, hits.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          else if (e.key === 'Enter' && hits[active]) { e.preventDefault(); choose(hits[active]); }
          else if (e.key === 'Escape') setOpen(false);
        }}
        role="combobox" aria-expanded={open && hits.length > 0} aria-controls="search-results" />
      {open && hits.length > 0 && (
        <ul id="search-results" role="listbox"
          style={{ position: 'absolute', zIndex: 20, top: 'calc(100% + 4px)', left: 0, right: 0, margin: 0, padding: 4, listStyle: 'none', background: 'var(--surface)', border: '1px solid var(--rule-strong)', borderRadius: 'var(--radius)', boxShadow: 'var(--shadow)', maxHeight: 340, overflow: 'auto' }}>
          {hits.map((n, i) => (
            <li key={n.id} role="option" aria-selected={i === active}
              onPointerEnter={() => setActive(i)} onClick={() => choose(n)}
              style={{ padding: '6px 8px', borderRadius: 2, cursor: 'pointer', background: i === active ? 'var(--primary-wash)' : undefined, display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
              <span style={{ minWidth: 0 }}>
                <span style={{ display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{n.name}</span>
                <span className="mono" style={{ fontSize: 11.5, color: 'var(--faint)' }}>{n.id} · {int(n.degree)} edges</span>
              </span>
              <KindTag kind={n.kind} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
export { KIND };
