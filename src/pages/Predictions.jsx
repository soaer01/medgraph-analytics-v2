import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { graph, rankPairs, nodeById, scoreHistogram, sharedNeighbours, probability, isKnown, metaedgeLabel, KIND } from '../lib/graph.js';
import { Card, NodeLink, Score, Histogram, Empty, Loading, KindTag, Pager } from '../components/ui.jsx';
import Search from '../components/Search.jsx';
import Breakdown from '../components/Breakdown.jsx';
import { SaveStar } from '../components/Shortlist.jsx';
import { int, fixed, pct } from '../lib/format.js';

export default function Predictions() {
  const g = graph();
  const [params, setParams] = useSearchParams();
  const [only, setOnly] = useState('new');
  const [floor, setFloor] = useState(0);
  const [limit, setLimit] = useState(50);
  const [page, setPage] = useState(0);

  const compound = params.get('compound') ? nodeById(params.get('compound')) : null;
  const disease = params.get('disease') ? nodeById(params.get('disease')) : null;
  const pairMode = compound && disease;

  const histogram = useMemo(() => scoreHistogram(40), []);
  // A new filter or page size is a different ranking, so go back to the top of it.
  useEffect(() => { setPage(0); }, [only, floor, limit, compound?.index, disease?.index, pairMode]);

  const result = useMemo(() => rankPairs({
    only, minProbability: floor, limit, offset: page * limit,
    compound: compound?.index ?? null,
    disease: pairMode ? null : disease?.index ?? null,
  }), [only, floor, limit, page, compound, disease, pairMode]);

  const setFilter = (key, node) => {
    const next = new URLSearchParams(params);
    if (node) next.set(key, node.id); else next.delete(key);
    setParams(next, { replace: true });
  };

  return (
    <div className="page-enter">
      <div className="page-head">
        <h1>Repurposing candidates</h1>
        <p>Every compound scored against every disease. Filter to one drug or one disease to read its own ranking.</p>
      </div>

      {pairMode ? (
        <PairDetail compound={compound} disease={disease} onClear={() => setParams({}, { replace: true })} />
      ) : (
        <>
          <Card title="Filters">
            <div className="grid cols-2" style={{ gap: 16 }}>
              <div>
                <label htmlFor="f-compound">Compound</label>
                <Search kinds={[KIND.COMPOUND]} placeholder={compound ? compound.name : 'Any compound'} onPick={(n) => setFilter('compound', n)} />
                {compound && <button className="btn small" style={{ marginTop: 6 }} onClick={() => setFilter('compound', null)}>Clear {compound.name}</button>}
              </div>
              <div>
                <label htmlFor="f-disease">Disease</label>
                <Search kinds={[KIND.DISEASE]} placeholder={disease ? disease.name : 'Any disease'} onPick={(n) => setFilter('disease', n)} />
                {disease && <button className="btn small" style={{ marginTop: 6 }} onClick={() => setFilter('disease', null)}>Clear {disease.name}</button>}
              </div>
            </div>
            <div className="row" style={{ marginTop: 16, gap: 20 }}>
              <div>
                <label>Show</label>
                <div className="seg">
                  {[['new', 'Not already recorded'], ['known', 'Known treatments'], ['all', 'Both']].map(([v, l]) => (
                    <button key={v} aria-pressed={only === v} onClick={() => setOnly(v)}>{l}</button>
                  ))}
                </div>
              </div>
              <div style={{ minWidth: 190 }}>
                <label htmlFor="floor">Minimum score: <span className="mono">{fixed(floor, 2)}</span></label>
                <input id="floor" type="range" min="0" max="0.95" step="0.05" value={floor} style={{ width: '100%' }}
                  onChange={(e) => setFloor(Number(e.target.value))} />
              </div>
              <div>
                <label htmlFor="rows">Rows</label>
                <select id="rows" value={limit} onChange={(e) => setLimit(Number(e.target.value))} style={{ width: 90 }}>
                  {[25, 50, 100, 250].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
            </div>
          </Card>

          <div className="grid cols-2" style={{ marginTop: 'var(--gap)' }}>
            <Card title="How the scores are spread" note={`All ${int(g.meta.compounds * g.meta.diseases)} pairs. Dark columns are above the 0.5 threshold.`}>
              <Histogram counts={histogram} threshold={0.5} label={<><span>score 0</span><span>0.5</span><span>1</span></>} />
            </Card>
            <Card title="What the filter matched">
              <p style={{ fontSize: 14, color: 'var(--muted)' }}>
                {int(result.considered)} pairs match, showing {int(result.from)}&ndash;{int(result.to)} of them.
                {only === 'new' && ' Pairs already recorded as treatments are hidden, so what is left is the shortlist.'}
              </p>
              <p className="note warn" style={{ marginTop: 10 }}>
                A high score means a pair looks structurally like known treatments. Many top pairs will be well-studied
                drugs and well-studied diseases, because the model can see how connected each one is.
              </p>
            </Card>
          </div>

          <Card title="Ranked pairs" className="readout" note={`Sorted by score${floor > 0 ? `, at or above ${fixed(floor, 2)}` : ''}`}>
            {result.rows.length === 0 ? (
              <Empty title="Nothing matches">Lower the minimum score, or clear a filter.</Empty>
            ) : (
              <table>
                <thead>
                  <tr><th style={{ width: 30 }} /><th>Compound</th><th>Disease</th><th style={{ width: 190 }}>Score</th><th style={{ width: 150 }}>Evidence</th></tr>
                </thead>
                <tbody>
                  {result.rows.map((r, i) => (
                    <tr key={`${r.compound.id}-${r.disease.id}`}>
                      <td className="mono" style={{ color: 'var(--faint)', fontSize: 12 }}>{int(result.offset + i + 1)}</td>
                      <td><NodeLink node={r.compound} /></td>
                      <td><NodeLink node={r.disease} /></td>
                      <td><Score value={r.probability} delay={Math.min(i, 24) * 22} /></td>
                      <td>
                        <span className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                          <button className="btn small" onClick={() => setParams({ compound: r.compound.id, disease: r.disease.id })}>
                            {r.known ? 'Known · examine' : 'Examine'}
                          </button>
                          <span className="on-hover"><SaveStar entry={r} /></span>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <Pager
              from={result.from} to={result.to} total={result.considered}
              step={limit} more={result.more} unit="pairs"
              onPrevious={() => setPage((p) => Math.max(0, p - 1))}
              onNext={() => setPage((p) => p + 1)}
            />
          </Card>
        </>
      )}
    </div>
  );
}

/** One pair, with the graph evidence that explains the score. */
function PairDetail({ compound, disease, onClear }) {
  const [shared, setShared] = useState(null);
  const p = probability(compound.index, disease.index);
  const known = isKnown(compound.index, disease.index);

  useEffect(() => {
    let live = true;
    setShared(null);
    sharedNeighbours(compound.index, disease.index, 30).then((s) => live && setShared(s));
    return () => { live = false; };
  }, [compound.index, disease.index]);

  return (
    <>
      <Card
        title={`${compound.name} for ${disease.name}`}
        note={known ? 'Hetionet already records this as a treatment.' : 'Hetionet does not record this pair as a treatment.'}
        right={
          <span className="row" style={{ gap: 8 }}>
            <SaveStar entry={{ compound, disease, probability: p, known }} />
            <button className="btn small" onClick={onClear}>Back to the ranking</button>
          </span>
        }
      >
        <div className="row" style={{ gap: 28, alignItems: 'flex-start' }}>
          <div>
            <div className="k" style={{ fontSize: 11.5, letterSpacing: '.05em', color: 'var(--faint)', textTransform: 'uppercase' }}>Model score</div>
            <div className="mono" style={{ fontSize: 40, lineHeight: 1.1 }}>{fixed(p, 3)}</div>
            <Score value={p} width={190} />
          </div>
          <div style={{ flex: 1, minWidth: 260 }}>
            <table>
              <tbody>
                <tr><td>Compound</td><td><NodeLink node={compound} /> <span className="mono" style={{ color: 'var(--faint)', fontSize: 12 }}>{compound.id}</span></td></tr>
                <tr><td>Disease</td><td><NodeLink node={disease} /> <span className="mono" style={{ color: 'var(--faint)', fontSize: 12 }}>{disease.id}</span></td></tr>
                <tr><td>Edges</td><td className="mono">{int(compound.degree)} · {int(disease.degree)}</td></tr>
                <tr><td>Communities</td><td className="mono">{compound.louvain} · {disease.louvain} {compound.louvain === disease.louvain ? '(same)' : '(different)'}</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </Card>

      <Card title="What they have in common" note="Entities linked to both. This is the evidence a reader can actually check."
        style={{ marginTop: 'var(--gap)' }}>
        {!shared ? <Loading what="Reading the graph" /> : shared.total === 0 ? (
          <Empty title="No shared neighbours">
            These two are not linked through any single entity, so the score rests on their centrality alone. Treat it with care.
          </Empty>
        ) : (
          <>
            <p style={{ fontSize: 14, color: 'var(--muted)' }}>
              {int(shared.total)} entities link to both, {shared.shared.length} strongest shown.
            </p>
            <table>
              <thead><tr><th>Shared entity</th><th>Kind</th><th>Link to {compound.name}</th><th>Link to {disease.name}</th></tr></thead>
              <tbody>
                {shared.shared.map((s) => (
                  <tr key={s.node.id}>
                    <td><NodeLink node={s.node} /></td>
                    <td><KindTag kind={s.node.kind} /></td>
                    <td style={{ color: 'var(--muted)', fontSize: 13.5 }}>{metaedgeLabel(s.viaA)}</td>
                    <td style={{ color: 'var(--muted)', fontSize: 13.5 }}>{metaedgeLabel(s.viaB)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </Card>

      <Breakdown compound={compound} disease={disease} />
    </>
  );
}
