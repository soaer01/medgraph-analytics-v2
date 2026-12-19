import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { isKnown, sharedNeighbours } from '../lib/graph.js';
import { SaveStar } from './Shortlist.jsx';
import { Chevron, KindMark } from './symbols.jsx';
import { int } from '../lib/format.js';
import Dial from './Dial.jsx';

/**
 * One candidate, read out like an instrument.
 *
 * The ranked table answers "what is at the top". This answers the question
 * underneath it, which is what anyone actually asks first: is this one worth my
 * time? So it shows the score next to the thing that qualifies it, the number
 * of genes linking both ends, and steps through the shortlist in place.
 */
export default function Candidate({ rows }) {
  const [i, setI] = useState(0);
  const [shared, setShared] = useState(null);
  const row = rows[i];

  useEffect(() => {
    let live = true;
    setShared(null);
    sharedNeighbours(row.compound.index, row.disease.index, 1)
      .then((s) => live && setShared(s.total))
      .catch(() => live && setShared(undefined));
    return () => { live = false; };
  }, [row.compound.index, row.disease.index]);

  const step = (delta) => setI((n) => (n + delta + rows.length) % rows.length);
  const known = isKnown(row.compound.index, row.disease.index);

  return (
    <section className="candidate card" aria-label="Candidate under examination">
      <header>
        <h2>Worth a look</h2>
        <div className="stepper">
          <button className="icon-btn" onClick={() => step(-1)} aria-label="Previous candidate">
            <Chevron size={15} style={{ transform: 'rotate(180deg)' }} />
          </button>
          <span className="mono">{i + 1} <span style={{ color: 'var(--faint)' }}>of {rows.length}</span></span>
          <button className="icon-btn" onClick={() => step(1)} aria-label="Next candidate">
            <Chevron size={15} />
          </button>
        </div>
      </header>

      <div className="candidate-body">
        <Dial value={row.probability} />

        <div className="candidate-read">
          <p className="candidate-pair">
            <KindMark kind="Compound" size={17} />
            <Link to={`/explorer/${encodeURIComponent(row.compound.id)}`}>{row.compound.name}</Link>
            <span className="joiner">for</span>
            <KindMark kind="Disease" size={17} />
            <Link to={`/explorer/${encodeURIComponent(row.disease.id)}`}>{row.disease.name}</Link>
          </p>

          <dl className="facts">
            <div>
              <dt>Genes linked to both</dt>
              <dd>{shared === null ? <span className="shimmer" /> : shared === undefined ? '—' : int(shared)}</dd>
            </div>
            <div>
              <dt>In the graph</dt>
              <dd>{known ? 'Recorded as a treatment' : 'No treatment edge'}</dd>
            </div>
            <div>
              <dt>Rank</dt>
              <dd>{i + 1} of {int(rows.length)} shown</dd>
            </div>
          </dl>

          <div className="row" style={{ gap: 8 }}>
            <Link className="btn primary" to={`/predictions?compound=${encodeURIComponent(row.compound.id)}&disease=${encodeURIComponent(row.disease.id)}`}>
              See what they share
            </Link>
            <SaveStar entry={row} labelled />
          </div>
        </div>
      </div>
    </section>
  );
}
