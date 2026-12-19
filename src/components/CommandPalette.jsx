import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { search } from '../lib/graph.js';
import { KindMark, Readout, Rank, Lattice, Page, Query, Flask, Guide as GuideMark, Keys } from './symbols.jsx';

/**
 * One keystroke to anywhere.
 *
 * Opening with a slash or Ctrl+K and typing takes you to a page or straight to
 * any of the 22,634 entities, so nothing in the app is more than a few letters
 * away. It is the main answer to "where do I find X".
 */
const PLACES = [
  { to: '/', title: 'Overview', note: 'The leading candidates, with the threshold marked', Mark: Readout, words: 'home dashboard readout start' },
  { to: '/predictions', title: 'Repurposing', note: 'Every pair, filtered and ranked', Mark: Rank, words: 'candidates scores ranking predictions filter' },
  { to: '/explorer', title: 'Graph explorer', note: 'Any entity and what it connects to', Mark: Lattice, words: 'network neighbours node search graph' },
  { to: '/documents', title: 'Documents', note: 'Add papers to answer questions from', Mark: Page, words: 'upload pdf papers files library' },
  { to: '/ask', title: 'Ask', note: 'Questions answered from your documents and the graph', Mark: Query, words: 'chat question rag answer' },
  { to: '/guide', title: 'Guide', note: 'What this does and how to work through it', Mark: GuideMark, words: 'help how tour start use cases' },
  { to: '/methods', title: 'Methods', note: 'The data, the model and its limits', Mark: Flask, words: 'model limits data about settings key' },
];

export default function CommandPalette({ open, onClose }) {
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const navigate = useNavigate();
  const input = useRef(null);
  const listRef = useRef(null);

  const results = useMemo(() => {
    const term = q.trim().toLowerCase();
    const places = PLACES
      .filter((p) => !term || p.title.toLowerCase().includes(term) || p.words.includes(term) || p.note.toLowerCase().includes(term))
      .map((p) => ({ kind: 'place', ...p }));
    const nodes = term.length >= 2
      ? search(term, { limit: 7 }).map((n) => ({
          kind: 'node', to: `/explorer/${encodeURIComponent(n.id)}`,
          title: n.name, note: `${n.kind} · ${n.degree.toLocaleString()} edges`, node: n,
        }))
      : [];
    return [...places, ...nodes];
  }, [q]);

  useEffect(() => { setActive(0); }, [q]);
  useEffect(() => {
    if (open) { setQ(''); setActive(0); requestAnimationFrame(() => input.current?.focus()); }
  }, [open]);

  // Keep the highlighted row in view when arrowing through a long list.
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  if (!open) return null;

  const choose = (item) => { onClose(); navigate(item.to); };

  return (
    <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Go to">
        <input ref={input} type="text" value={q} placeholder="Go to a page, or find a drug, disease or gene"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            else if (e.key === 'Enter' && results[active]) { e.preventDefault(); choose(results[active]); }
            else if (e.key === 'Escape') onClose();
          }}
          role="combobox" aria-expanded="true" aria-controls="palette-list" aria-activedescendant={`palette-${active}`} />
        <ul id="palette-list" ref={listRef} role="listbox">
          {results.length === 0 && (
            <li aria-disabled="true" style={{ color: 'var(--muted)', cursor: 'default' }}>
              Nothing matches. Try a drug name, a disease, or a page.
            </li>
          )}
          {results.map((item, i) => (
            <li key={`${item.kind}-${item.to}`} id={`palette-${i}`} role="option" aria-selected={i === active}
              onPointerEnter={() => setActive(i)} onClick={() => choose(item)}>
              {item.kind === 'place'
                ? <item.Mark size={17} style={{ color: 'var(--primary)' }} />
                : <KindMark kind={item.node.kind} size={17} />}
              <span className="what">
                <b>{item.title}</b>
                <span>{item.note}</span>
              </span>
              {item.kind === 'place' && <kbd>page</kbd>}
            </li>
          ))}
        </ul>
        <footer>
          <span><kbd>↑</kbd> <kbd>↓</kbd> move</span>
          <span><kbd>enter</kbd> open</span>
          <span><kbd>esc</kbd> close</span>
        </footer>
      </div>
    </div>
  );
}

/** The trigger in the rail, which also teaches the shortcut. */
export function PaletteButton({ onOpen }) {
  return (
    <button className="btn" onClick={onOpen}
      style={{ width: '100%', justifyContent: 'space-between', color: 'var(--muted)' }}>
      <span className="row" style={{ gap: 7 }}><Keys size={15} />Go to…</span>
      <kbd>/</kbd>
    </button>
  );
}
