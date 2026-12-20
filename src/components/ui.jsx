import { Link } from 'react-router-dom';
import { evidenceColour, fixed, int } from '../lib/format.js';
import { KindMark } from './symbols.jsx';

export function Card({ title, note, right, children, className = '', style }) {
  return (
    <section className={`card ${className}`} style={style}>
      {(title || right) && (
        <header>
          <div>{title && <h2>{title}</h2>}{note && <p>{note}</p>}</div>
          {right}
        </header>
      )}
      <div className="body">{children}</div>
    </section>
  );
}

export function Stat({ label, value, note }) {
  return (
    <div className="card stat">
      <div className="k">{label}</div>
      <div className="v">{value}</div>
      {note && <div className="n">{note}</div>}
    </div>
  );
}

export function KindTag({ kind }) {
  return <span className={`tag k-${kind}`}><KindMark kind={kind} size={12} />{kind}</span>;
}

/** A node's name, linking to its page in the explorer. */
export function NodeLink({ node, showKind = false }) {
  if (!node) return <span>—</span>;
  return (
    <>
      <Link to={`/explorer/${encodeURIComponent(node.id)}`}>{node.name}</Link>
      {showKind && <> <KindTag kind={node.kind} /></>}
    </>
  );
}

/**
 * A score on a fixed 0–1 scale with the decision threshold marked, so two rows
 * can be compared by eye and no row can look strong on its own axis.
 */
export function Score({ value, threshold = 0.5, width = 118, delay = 0 }) {
  return (
    <span className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
      <span className="bar" style={{ width, flex: 'none' }} title={`Score ${fixed(value)} on a 0 to 1 scale`}>
        <i style={{ width: `${Math.max(1.5, value * 100)}%`, background: evidenceColour(value), animationDelay: `${delay}ms` }} />
        <i style={{ left: `${threshold * 100}%`, width: 1, background: 'var(--rule-strong)', animation: 'none' }} />
      </span>
      <span className="mono" style={{ fontSize: 13 }}>{fixed(value)}</span>
    </span>
  );
}

export function Empty({ title, children }) {
  return <div className="empty"><h3>{title}</h3>{children && <p style={{ margin: '0 auto' }}>{children}</p>}</div>;
}

export function Loading({ what = 'Loading' }) {
  return <div className="row" style={{ color: 'var(--muted)', fontSize: 14 }}><span className="spin" />{what}…</div>;
}

export function Bars({ data, format = int, colour = 'var(--ev-4)', max = null }) {
  const top = max ?? Math.max(...data.map((d) => d.value), 1);
  return (
    <table>
      <tbody>
        {data.map((d) => (
          <tr key={d.label}>
            <td style={{ width: '42%' }}>{d.href ? <Link to={d.href}>{d.label}</Link> : d.label}</td>
            <td>
              <span className="bar"><i style={{ width: `${(d.value / top) * 100}%`, background: colour }} /></span>
            </td>
            <td className="num" style={{ width: 86 }}>{format(d.value)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A histogram drawn as a column chart with a marked cut-off. */
export function Histogram({ counts, threshold = null, height = 96, label }) {
  const max = Math.max(...counts, 1);
  return (
    <figure style={{ margin: 0 }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 1, height }}>
        {counts.map((c, i) => (
          <span key={i} title={`${int(c)} pairs`}
            style={{
              flex: 1,
              height: `${Math.max(c ? 1 : 0, (c / max) * 100)}%`,
              background: threshold != null && i / counts.length >= threshold ? 'var(--ev-5)' : 'var(--ev-2)',
            }} />
        ))}
      </div>
      {label && <figcaption style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6, display: 'flex', justifyContent: 'space-between' }}>{label}</figcaption>}
    </figure>
  );
}

/**
 * One page of a longer list.
 *
 * Every long list in this app is a ranking, so the range matters as much as the
 * steps: "61-120 of 1,086" tells a reader the picture is a slice and roughly how
 * deep they are, where a bare "next" leaves them counting clicks. The buttons
 * name how many move, and never read zero, so a disabled step still says what it
 * would do.
 */
export function Pager({ from, to, total, step, more, onPrevious, onNext, unit = '', by = '' }) {
  // Nothing beyond this page and nothing before it: the list fits, so say nothing.
  if (!total || (from === 1 && !more)) return null;
  const back = from > 1;
  return (
    <div className="pager">
      <button disabled={!back} onClick={onPrevious}>Previous {int(step)}</button>
      <span>
        {int(from)}&ndash;{int(to)} of {int(total)}{unit ? ` ${unit}` : ''}{by ? ` ${by}` : ''}
      </span>
      <button disabled={!more} onClick={onNext}>Next {int(more ? Math.min(step, total - to) : step)}</button>
    </div>
  );
}
