import { Link } from 'react-router-dom';

/**
 * The four things people come here to do, shown rather than listed.
 *
 * A first-time reader used to meet one candidate and a long table, which says
 * what the tool found but not what it is for. Each card draws its own job in
 * miniature: the ranking sorting itself, a path lighting across a
 * neighbourhood, a new entity tying into the graph, an answer picking up its
 * citation. The four play once on arrival, a beat apart, and again on hover,
 * so the motion answers a question instead of decorating the page.
 *
 * Nothing animates under prefers-reduced-motion; the drawings still read.
 */

function Rank() {
  // Four bars arriving at their sorted heights.
  const bars = [[0, 13], [1, 19], [2, 9], [3, 24]];
  return (
    <svg viewBox="0 0 44 30" aria-hidden="true">
      {bars.map(([i, h], k) => (
        <rect key={i} className="rt-bar" x={2 + i * 11} y={28 - h} width="7" height={h} rx="1.5"
          style={{ '--h': `${h}px`, '--k': k }} />
      ))}
    </svg>
  );
}

function Explore() {
  // A centre with its neighbours; one path lights from the middle outward.
  const spokes = [[8, 6], [37, 9], [6, 24], [38, 25], [22, 2]];
  return (
    <svg viewBox="0 0 44 30" aria-hidden="true">
      {spokes.map(([x, y], k) => (
        <line key={k} className="rt-spoke" x1="22" y1="16" x2={x} y2={y} style={{ '--k': k }} />
      ))}
      {spokes.map(([x, y], k) => <circle key={k} className="rt-dot" cx={x} cy={y} r="2.6" style={{ '--k': k }} />)}
      <circle className="rt-hub" cx="22" cy="16" r="4.6" />
    </svg>
  );
}

function Feed() {
  // A new entity drops in and ties itself to two the graph already has.
  return (
    <svg viewBox="0 0 44 30" aria-hidden="true">
      <line className="rt-tie" x1="22" y1="9" x2="9" y2="23" />
      <line className="rt-tie rt-tie-2" x1="22" y1="9" x2="35" y2="23" />
      <circle className="rt-known" cx="9" cy="23" r="3.4" />
      <circle className="rt-known" cx="35" cy="23" r="3.4" />
      <circle className="rt-new" cx="22" cy="9" r="4.4" />
    </svg>
  );
}

function Cite() {
  // Lines of an answer, and the marker that lands under the claim.
  return (
    <svg viewBox="0 0 44 30" aria-hidden="true">
      {[0, 1, 2].map((k) => (
        <rect key={k} className="rt-line" x="4" y={6 + k * 7} width={k === 2 ? 20 : 30} height="3" rx="1.5"
          style={{ '--k': k }} />
      ))}
      <rect className="rt-mark" x="27" y="19" width="13" height="8" rx="2" />
      <text className="rt-mark-text" x="33.5" y="25.2" textAnchor="middle">G1</text>
    </svg>
  );
}

const ROUTES = [
  { to: '/predictions', art: <Rank />, title: 'Rank the candidates', line: 'Every drug against every disease, filtered to one of either.' },
  { to: '/explorer', art: <Explore />, title: 'Read a neighbourhood', line: 'Open any entity and turn its connections in three dimensions.' },
  { to: '/sources', art: <Feed />, title: 'Add to the graph', line: 'Pull newer entities from Open Targets or STRING, or your own table.' },
  { to: '/ask', art: <Cite />, title: 'Ask, with the receipts', line: 'Answers from your documents and the graph, each claim traceable.' },
];

export default function RouteCards() {
  return (
    <nav className="routes" aria-label="What you can do here">
      {ROUTES.map((r, i) => (
        <Link key={r.to} to={r.to} className="route" style={{ '--i': i }}>
          <span className="route-art">{r.art}</span>
          <b>{r.title}</b>
          <span>{r.line}</span>
        </Link>
      ))}
    </nav>
  );
}
