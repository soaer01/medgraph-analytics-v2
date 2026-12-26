import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { graph, nodeById, hopGraph, egoLinks, neighbours, metaedgeLabel, rankPairs, KIND, KIND_NAME } from '../lib/graph.js';
import { Card, NodeLink, KindTag, Empty, Loading, Score, Pager } from '../components/ui.jsx';
import { KindMark } from '../components/symbols.jsx';
import Search from '../components/Search.jsx';
import NetworkView from '../components/NetworkView.jsx';
import Network3D from '../components/Network3D.jsx';
import { int, sci, fixed } from '../lib/format.js';

const DEFAULT_ID = 'Disease::DOID:10652';   // Alzheimer's disease

const STARTING_POINTS = [
  { id: 'Disease::DOID:10652', name: "Alzheimer's disease", kind: 'Disease', why: 'The usual starting point for repurposing work.' },
  { id: 'Disease::DOID:1612', name: 'breast cancer', kind: 'Disease', why: 'The most connected disease here, at 1,086 edges.' },
  { id: 'Disease::DOID:7148', name: 'rheumatoid arthritis', kind: 'Disease', why: 'Autoimmune, and well covered by existing drugs.' },
  { id: 'Disease::DOID:14330', name: "Parkinson's disease", kind: 'Disease', why: 'Few treatments, so the shortlist is worth reading.' },
  { id: 'Compound::DB00997', name: 'Doxorubicin', kind: 'Compound', why: 'A chemotherapy drug that reaches 553 other entities.' },
  { id: 'Compound::DB00331', name: 'Metformin', kind: 'Compound', why: 'Often raised as a repurposing candidate itself.' },
  { id: 'Compound::DB01234', name: 'Dexamethasone', kind: 'Compound', why: 'A steroid used across many conditions.' },
  { id: 'Gene::7157', name: 'TP53', kind: 'Gene', why: 'The most connected gene in the graph.' },
  { id: 'Gene::348', name: 'APOE', kind: 'Gene', why: "The strongest genetic link to Alzheimer's." },
  { id: 'Gene::1956', name: 'EGFR', kind: 'Gene', why: 'A drug target in several cancers.' },
];

export default function Explorer() {
  const g = graph();
  const { id } = useParams();
  const navigate = useNavigate();
  // No entity asked for: open one rather than showing an empty search box.
  const node = nodeById(decodeURIComponent(id ?? DEFAULT_ID));
  const landing = !id;
  const [ego, setEgo] = useState(null);
  const [edges, setEdges] = useState(null);
  const [size, setSize] = useState(35);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  // Which kinds are drawn. All three on means no filter.
  const [shown, setShown] = useState(() => new Set([KIND.COMPOUND, KIND.DISEASE, KIND.GENE]));
  const kinds = shown.size === 3 ? null : [...shown].sort();
  const kindKey = kinds ? kinds.join(',') : 'all';
  const [hops, setHops] = useState(() => Number(localStorage.getItem('medgraph.hops') ?? 1));
  const pickHops = (h) => { setHops(h); localStorage.setItem('medgraph.hops', String(h)); };
  const toggleKind = (k) => setShown((s) => {
    const next = new Set(s);
    if (next.has(k)) { if (next.size > 1) next.delete(k); } else next.add(k);
    return next;
  });
  const [dim, setDim] = useState(() => localStorage.getItem('medgraph.dim') ?? '3d');
  const pickDim = (d) => { setDim(d); localStorage.setItem('medgraph.dim', d); };

  // A different entity, filter or page size means a different ranking, so start again at the top of it.
  useEffect(() => { setPage(0); }, [node?.index, size, kindKey, hops]);

  useEffect(() => {
    if (!node) { setEgo(null); setEdges(null); return; }
    let live = true;
    // The previous picture stays up while the next one is read, so changing
    // the depth or a filter morphs the view instead of blanking it.
    setLoading(true);
    hopGraph(node.index, { hops, kinds, limit: size, offset: page * size }).then((d) => {
      if (!live) return;
      setEgo(d);
      setLoading(false);
      // At one hop, fill in the links among the neighbours once they arrive.
      if (hops === 1) egoLinks(d).then((full) => live && setEgo(full));
    });
    neighbours(node.index).then((e) => live && setEdges(e));
    return () => { live = false; };
  }, [node?.index, size, page, kindKey, hops]);

  const ranking = useMemo(() => {
    if (!node) return null;
    if (node.kindId === KIND.COMPOUND) return rankPairs({ compound: node.index, only: 'new', limit: 6 });
    if (node.kindId === KIND.DISEASE) return rankPairs({ disease: node.index, only: 'new', limit: 6 });
    return null;
  }, [node?.index]);

  if (!node) {
    return (
      <div className="page-enter">
        <div className="page-head">
          <h1>Graph explorer</h1>
          <p>Open any of the {int(g.meta.nodes)} entities to see what it connects to.</p>
        </div>
        <Card title="Find an entity">
          <Search autoFocus />
        </Card>
      </div>
    );
  }

  const byKind = edges ? tally(edges, g) : null;

  return (
    <div className="page-enter">
      <div className="page-head spread">
        <div>
          {landing && <p className="eyebrow">Showing one entity to start with</p>}
          <h1>{node.name}</h1>
          <p className="row" style={{ gap: 10 }}>
            <KindTag kind={node.kind} />
            <span className="mono" style={{ fontSize: 13 }}>{node.added ? node.externalId : node.id}</span>
            <span>{int(node.degree)} edges</span>
            {node.added && <span className="chip">added from Open Targets</span>}
          </p>
        </div>
        <div style={{ width: 290, flex: 'none' }}><Search /></div>
      </div>

      {landing && <StartingPoints />}

      <div className="split">
        <Card
          title="Neighbourhood"
          note={ego ? neighbourhoodNote(ego) : 'Reading the graph'}
          right={
            <div>
              <div className="seg" role="group" aria-label="View">
                {[['2d', 'Flat'], ['3d', 'Depth']].map(([v, l]) => (
                  <button key={v} aria-pressed={dim === v} onClick={() => pickDim(v)}>{l}</button>
                ))}
              </div>
            </div>
          }
        >
          <div className="graph-tools">
            <div className="tool">
              <span className="tool-label" id="hops-label">Reach</span>
              <div className="seg hops" role="group" aria-labelledby="hops-label">
                {[1, 2, 3].map((h) => (
                  <button key={h} aria-pressed={hops === h} onClick={() => pickHops(h)}>
                    <HopGlyph hops={h} />{h === 1 ? '1 hop' : `${h} hops`}
                  </button>
                ))}
              </div>
            </div>
            <div className="tool">
              <span className="tool-label" id="kinds-label">Show</span>
              <div className="kind-toggles" role="group" aria-labelledby="kinds-label">
                {[[KIND.COMPOUND, 'Compound', 'Drugs'], [KIND.DISEASE, 'Disease', 'Diseases'], [KIND.GENE, 'Gene', 'Genes']].map(([k, kind, label]) => (
                  <button key={k} className="kind-toggle" data-kind={kind} aria-pressed={shown.has(k)}
                    title={shown.has(k) && shown.size === 1 ? 'At least one kind stays on' : undefined}
                    onClick={() => toggleKind(k)}>
                    <KindMark kind={kind} size={14} />{label}
                  </button>
                ))}
              </div>
            </div>
            <label className="tool">
              <span className="tool-label">First ring</span>
              <select value={size} onChange={(e) => setSize(Number(e.target.value))} aria-label="Entities on the first ring">
                {[15, 25, 35, 60].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            {loading && ego && <span className="tool-busy"><span className="spin" /> Reading {hops > 1 ? `${hops} hops` : 'the graph'}</span>}
          </div>
          {ego ? (
            ego.nodes.length > 1
              ? (dim === '3d'
                  ? <Network3D data={ego} centre={ego.centre} height={460} onSelect={(n) => navigate(`/explorer/${encodeURIComponent(n.id)}`)} />
                  : <NetworkView data={ego} centre={ego.centre} onSelect={(n) => n.index !== node.index && navigate(`/explorer/${encodeURIComponent(n.id)}`)} />)
              : <Empty title="Nothing of that kind within reach">Turn another kind on, or reach further out.</Empty>
          ) : <Loading what="Laying out the neighbourhood" />}

          {ego && (
            <Pager
              from={ego.rank.from} to={ego.rank.to} total={ego.total}
              step={size} more={ego.more} by="by centrality"
              onPrevious={() => setPage((p) => Math.max(0, p - 1))}
              onNext={() => setPage((p) => p + 1)}
            />
          )}
        </Card>

        <div className="grid" style={{ gap: 'var(--gap)', alignContent: 'start' }}>
          <Card title="Measures">
            {node.added ? (
              <>
                <table>
                  <tbody>
                    <tr><td>Relationships</td><td className="num">{int(node.degree)}</td></tr>
                    <tr><td>Source</td><td className="num">Open Targets</td></tr>
                  </tbody>
                </table>
                <p className="note" style={{ marginTop: 12 }}>
                  Centrality was measured once over the original graph, so an entity added since then has none.
                  Model scores were precomputed from those measures, which is why this entity has no score.
                </p>
              </>
            ) : (
              <table>
                <tbody>
                  <tr><td>Out edges</td><td className="num">{int(node.outDegree)}</td></tr>
                  <tr><td>In edges</td><td className="num">{int(node.inDegree)}</td></tr>
                  <tr><td>PageRank</td><td className="num">{sci(node.pagerank)}</td></tr>
                  <tr><td>Betweenness</td><td className="num">{sci(node.betweenness)}</td></tr>
                  <tr><td>Eigenvector</td><td className="num">{sci(node.eigenvector)}</td></tr>
                  <tr><td>Clustering</td><td className="num">{fixed(node.clustering)}</td></tr>
                  <tr><td>Community</td><td className="num">{node.louvain}</td></tr>
                </tbody>
              </table>
            )}
          </Card>

          {byKind && (
            <Card title="Connects to">
              <table>
                <tbody>
                  {Object.entries(byKind.kinds).filter(([, v]) => v).map(([k, v]) => (
                    <tr key={k}><td><KindTag kind={k} /></td><td className="num">{int(v)}</td></tr>
                  ))}
                </tbody>
              </table>
              <h3 style={{ margin: '14px 0 6px', fontSize: 13 }}>By relationship</h3>
              <table>
                <tbody>
                  {byKind.edges.map(([m, v]) => (
                    <tr key={m}><td style={{ fontSize: 13.5, color: 'var(--muted)' }}>{metaedgeLabel(Number(m))}</td><td className="num">{int(v)}</td></tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}

          {ranking?.rows.length > 0 && (
            <Card title="Top model scores" note={node.kindId === KIND.COMPOUND ? 'Diseases this drug is not recorded as treating' : 'Drugs not recorded as treating this disease'}>
              <table>
                <tbody>
                  {ranking.rows.map((r) => {
                    const other = node.kindId === KIND.COMPOUND ? r.disease : r.compound;
                    return (
                      <tr key={other.id}>
                        <td><NodeLink node={other} /></td>
                        <td style={{ width: 120 }}><Score value={r.probability} width={62} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

/** A short, reasoned list beats telling someone to search 22,634 entities. */
function StartingPoints() {
  const byKind = STARTING_POINTS.reduce((acc, p) => {
    (acc[p.kind] ??= []).push(p);
    return acc;
  }, {});
  return (
    <Card
      title="Or start somewhere else"
      note="A few entities worth opening, and why"
      style={{ marginBottom: 'var(--gap)' }}
    >
      <div className="starts">
        {Object.entries(byKind).map(([kind, items]) => (
          <div key={kind}>
            <h3 className="row" style={{ gap: 7, marginBottom: 8 }}>
              <KindMark kind={kind} size={15} />{kind}s
            </h3>
            <ul>
              {items.map((p) => (
                <li key={p.id}>
                  <Link to={`/explorer/${encodeURIComponent(p.id)}`}>{p.name}</Link>
                  <span>{p.why}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Card>
  );
}

/**
 * The neighbourhood is one page of a centrality ranking, so the note says which
 * page: a reader who sees "61-120 of 1,086" knows the picture is a slice and
 * that the rest is a click away, where a bare count would read as the whole.
 */
function neighbourhoodNote(ego) {
  const links = `${int(ego.linksBetweenNeighbours)} links among them`;
  if (ego.hops > 1) {
    const rings = ego.perHop.slice(1, ego.hops + 1).map((n, h) => `${int(n)} at ${h + 1} ${h ? 'hops' : 'hop'}`).join(', ');
    return `${rings}, with ${links}. The first ring is ${int(ego.rank.from)}\u2013${int(ego.rank.to)} of ${int(ego.total)} by centrality.`;
  }
  if (ego.total <= ego.picked.length) return `All ${int(ego.total)} connected entities, with ${links}`;
  return `${int(ego.rank.from)}\u2013${int(ego.rank.to)} of ${int(ego.total)} connected entities, most central first, with ${links}`;
}

/** A small mark for the depth buttons: the centre and the rings it reaches. */
function HopGlyph({ hops }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" style={{ marginRight: 6 }}>
      {[1, 2, 3].map((h) => (
        <circle key={h} cx="8" cy="8" r={h * 2.4} fill="none" stroke="currentColor"
          strokeWidth="1.1" opacity={h <= hops ? 0.9 : 0.22} strokeDasharray={h <= hops ? undefined : '1.5 1.5'} />
      ))}
      <circle cx="8" cy="8" r="1.6" fill="currentColor" />
    </svg>
  );
}

function tally(edges, g) {
  const kinds = { Compound: 0, Disease: 0, Gene: 0 };
  const byEdge = {};
  for (const e of edges) {
    kinds[KIND_NAME[g.kind[e.other]]]++;
    byEdge[e.metaedge] = (byEdge[e.metaedge] ?? 0) + 1;
  }
  return { kinds, edges: Object.entries(byEdge).sort((a, b) => b[1] - a[1]) };
}
