import { useMemo, useState } from 'react';
import { explainPair } from '../lib/graph.js';
import { Chevron } from './symbols.jsx';
import { pct } from '../lib/format.js';

/**
 * What the model was looking at.
 *
 * A Random Forest cannot be asked why, so this shows its most-weighted inputs
 * and where each one sits among nodes of the same kind. The point is not to
 * dress the score up: a pair that is unusual on nothing but how well connected
 * both ends are should look that way here.
 */
export default function Breakdown({ compound, disease }) {
  const [open, setOpen] = useState(false);
  const rows = useMemo(() => explainPair(compound.index, disease.index), [compound.index, disease.index]);
  const top = rows.slice(0, 8);
  const popularityLed = rows.slice(0, 4).every((r) => r.flag === 'popular');

  return (
    <section className="card" style={{ marginTop: 'var(--gap)' }}>
      <header>
        <button className="row" onClick={() => setOpen((o) => !o)} aria-expanded={open}
          style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', gap: 8, textAlign: 'left' }}>
          <Chevron open={open} size={15} style={{ color: 'var(--muted)' }} />
          <span>
            <h2>Why this score</h2>
            <p>The inputs the model weighs most, and how unusual this pair is on each.</p>
          </span>
        </button>
      </header>
      {open && (
        <div className="body reveal">
          {popularityLed && (
            <p className="note warn" style={{ marginBottom: 14 }}>
              The four heaviest inputs here are all measures of how well connected these two are, and both sit in the
              top tenth. Expect a high score for that reason alone. The shared genes above are the better evidence.
            </p>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px 68px', gap: 10, marginBottom: 8 }}>
            <span style={{ fontSize: 11.5, letterSpacing: '.04em', color: 'var(--faint)' }}>INPUT</span>
            <span style={{ fontSize: 11.5, letterSpacing: '.04em', color: 'var(--faint)' }}>AMONG ITS KIND</span>
            <span style={{ fontSize: 11.5, letterSpacing: '.04em', color: 'var(--faint)', textAlign: 'right' }}>VALUE</span>
          </div>

          {top.map((r) => (
            <div className="feature-row" key={r.feature}>
              <span className="row" style={{ gap: 7 }}>
                <span style={{ color: r.flag === 'popular' ? 'var(--warn)' : 'var(--ink)' }}>{r.label}</span>
                <span className="mono" style={{ fontSize: 11, color: 'var(--faint)' }} title="How much the model weighs this input overall">
                  {pct(r.importance, 0)}
                </span>
              </span>
              <span className="track" title={`Higher than ${pct(r.percentile, 0)} of ${r.feature.startsWith('compound') ? 'compounds' : 'diseases'}`}>
                <i className="band" style={{ left: 0, width: `${r.percentile * 100}%` }} />
                <i className="med" style={{ left: '50%' }} />
                <i className="pin" style={{ left: `calc(${r.percentile * 100}% - 1px)` }} />
              </span>
              <span className="mono right" style={{ fontSize: 12.5 }}>{r.display}</span>
            </div>
          ))}

          <p className="note" style={{ marginTop: 14 }}>
            The bar runs from the least to the most connected {' '}
            {top[0]?.feature.startsWith('compound') ? 'compound' : 'disease'} in the graph, with the midpoint marked.
            Percentages are how much the model relies on that input across all pairs, not how much it moved this one.
          </p>
        </div>
      )}
    </section>
  );
}
