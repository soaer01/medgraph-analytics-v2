import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { graph, nodeById, egoGraph, egoLinks, neighbours, metaedgeLabel, rankPairs, KIND, KIND_NAME } from '../lib/graph.js';
import { Card, NodeLink, KindTag, Empty, Loading, Score } from '../components/ui.jsx';
import Search from '../components/Search.jsx';
import NetworkView from '../components/NetworkView.jsx';
import Network3D from '../components/Network3D.jsx';
import { int, sci, fixed } from '../lib/format.js';

export default function Explorer() {
  const g = graph();
  const { id } = useParams();
  const navigate = useNavigate();
  const node = id ? nodeById(decodeURIComponent(id)) : null;
  const [ego, setEgo] = useState(null);
  const [edges, setEdges] = useState(null);
  const [size, setSize] = useState(35);
  const [kinds, setKinds] = useState(null);
  const [dim, setDim] = useState(() => localStorage.getItem('medgraph.dim') ?? '3d');
  const pickDim = (d) => { setDim(d); localStorage.setItem('medgraph.dim', d); };

  useEffect(() => {
    if (!node) { setEgo(null); setEdges(null); return; }
    let live = true;
    setEgo(null);
    // Draw on the first request, then fill in the links between neighbours.
    egoGraph(node.index, { limit: size, kinds }).then((d) => {
      if (!live) return;
      setEgo(d);
      egoLinks(d).then((full) => live && setEgo(full));
    });
    neighbours(node.index).then((e) => live && setEdges(e));
    return () => { live = false; };
  }, [node?.index, size, kinds]);

  const ranking = useMemo(() => {
    if (!node) return null;
    if (node.kindId === KIND.COMPOUND) return rankPairs({ compound: node.index, only: 'new', limit: 6 });
    if (node.kindId === KIND.DISEASE) return rankPairs({ disease: node.index, only: 'new', limit: 6 });
    return null;
  }, [node?.index]);

  if (!node) {
    return (
      <>
        <div className="page-head">
          <h1>Graph explorer</h1>
          <p>Open any of the {int(g.meta.nodes)} entities to see what it connects to.</p>
        </div>
        <Card title="Find an entity">
          <Search autoFocus />
          <p className="note" style={{ marginTop: 12 }}>Press <code>/</code> anywhere to jump to search. Try Cocaine, Alzheimer's disease, or TP53.</p>
        </Card>
      </>
    );
  }

  const byKind = edges ? tally(edges, g) : null;

  return (
    <div className="page-enter">
      <div className="page-head spread">
        <div>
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

      <div className="split">
        <Card
          title="Neighbourhood"
          note={ego ? `${ego.nodes.length} of ${int(ego.total)} connected entities, most central first, with ${int(ego.linksBetweenNeighbours)} links among them` : 'Reading the graph'}
          right={
            <div className="row" style={{ gap: 8 }}>
              <div className="seg">
                {[['2d', 'Flat'], ['3d', 'Depth']].map(([v, l]) => (
                  <button key={v} aria-pressed={dim === v} onClick={() => pickDim(v)}>{l}</button>
                ))}
              </div>
              <div className="seg">
                {[[null, 'All'], [[KIND.COMPOUND, KIND.DISEASE], 'Drugs and diseases']].map(([v, l]) => (
                  <button key={l} aria-pressed={JSON.stringify(kinds) === JSON.stringify(v)} onClick={() => setKinds(v)}>{l}</button>
                ))}
              </div>
              <select value={size} onChange={(e) => setSize(Number(e.target.value))} style={{ width: 78 }} aria-label="Neighbours shown">
                {[15, 25, 35, 60].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
          }
        >
          {ego ? (
            ego.nodes.length > 1
              ? (dim === '3d'
                  ? <Network3D data={ego} centre={node.index} height={460} onSelect={(n) => navigate(`/explorer/${encodeURIComponent(n.id)}`)} />
                  : <NetworkView data={ego} centre={node.index} onSelect={(n) => n.index !== node.index && navigate(`/explorer/${encodeURIComponent(n.id)}`)} />)
              : <Empty title="Nothing connects here with that filter">Switch the filter back to All.</Empty>
          ) : <Loading what="Laying out the neighbourhood" />}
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

function tally(edges, g) {
  const kinds = { Compound: 0, Disease: 0, Gene: 0 };
  const byEdge = {};
  for (const e of edges) {
    kinds[KIND_NAME[g.kind[e.other]]]++;
    byEdge[e.metaedge] = (byEdge[e.metaedge] ?? 0) + 1;
  }
  return { kinds, edges: Object.entries(byEdge).sort((a, b) => b[1] - a[1]) };
}
