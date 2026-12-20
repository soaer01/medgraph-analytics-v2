import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { graph, rankPairs, topBy, KIND } from '../lib/graph.js';
import { Card, Stat, NodeLink, Score, Bars, KindTag } from '../components/ui.jsx';
import Search from '../components/Search.jsx';
import { SaveStar } from '../components/Shortlist.jsx';
import { Guide as GuideMark } from '../components/symbols.jsx';
import Candidate from '../components/Candidate.jsx';
import RouteCards from '../components/Routes.jsx';
import { int, fixed, sci } from '../lib/format.js';

const SEEN = 'medgraph.seenGuide';

export default function Dashboard() {
  const g = graph();
  // Shown once. Somebody who already knows the app should not meet it again.
  const [showHint, setShowHint] = useState(() => !localStorage.getItem(SEEN));
  const dismiss = () => { localStorage.setItem(SEEN, '1'); setShowHint(false); };
  const { rows } = useMemo(() => rankPairs({ only: 'new', limit: 12 }), []);
  const hubs = useMemo(() => topBy('pagerank', { limit: 6 }), []);
  const diseases = useMemo(() => topBy('betweenness', { kinds: [KIND.DISEASE], limit: 6 }), []);
  const best = g.meta.model.models.at(-1);

  return (
    <div className="page-enter">

      <div className="page-head spread">
        <div>
          <h1>Which known drugs might treat something else?</h1>
          <p>
            {int(g.meta.nodes)} biomedical entities and {int(g.meta.edges)} relationships from Hetionet, with a model
            that scores every one of the {int(g.meta.compounds * g.meta.diseases)} drug and disease pairs.
          </p>
        </div>
        <div style={{ width: 290, flex: 'none' }}><Search /></div>
      </div>

      {/* One candidate, read out in full, before the ranked list behind it. */}
      <Candidate rows={rows} />

      {/* Then what the tool is for, before the long table of what it found. */}
      <RouteCards />

      {showHint && (
        <div className="hint">
          <GuideMark size={19} style={{ color: 'var(--primary)', marginTop: 2, flex: 'none' }} />
          <div style={{ flex: 1 }}>
            <p><b>New here?</b> The Guide lays out the five things people come to this tool to do, with the steps for each.</p>
            <p style={{ marginTop: 6, color: 'var(--muted)' }}>Press <kbd>/</kbd> at any time to jump to a page or look up a drug, disease or gene.</p>
          </div>
          <span className="row" style={{ gap: 7, flexWrap: 'nowrap' }}>
            <Link className="btn small" to="/guide" onClick={dismiss}>Open the guide</Link>
            <button className="btn small quiet" onClick={dismiss}>Dismiss</button>
          </span>
        </div>
      )}

      <Card
        title="Highest-scoring pairs the graph does not already record"
        note="Scores run 0 to 1 on a shared scale. The hairline marks the 0.5 decision threshold."
        right={<Link className="btn small" to="/predictions">All candidates</Link>}
        className="readout"
      >
        <table>
          <thead>
            <tr><th style={{ width: 28 }} /><th>Compound</th><th>Disease</th><th style={{ width: 190 }}>Model score</th><th>Evidence</th></tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={`${r.compound.id}-${r.disease.id}`}>
                <td className="mono" style={{ color: 'var(--faint)', fontSize: 12 }}>{i + 1}</td>
                <td><NodeLink node={r.compound} /></td>
                <td><NodeLink node={r.disease} /></td>
                <td><Score value={r.probability} delay={i * 28} /></td>
                <td>
                  <Link to={`/predictions?compound=${encodeURIComponent(r.compound.id)}&disease=${encodeURIComponent(r.disease.id)}`}>What they share</Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="note" style={{ marginTop: 14 }}>
          A score ranks how much a pair looks like the 755 treatments already in the graph. It is a shortlist for
          reading, not evidence that a drug works.
        </p>
      </Card>

      <div className="grid cols-3" style={{ marginTop: 'var(--gap)' }}>
        <Stat label="Compounds" value={int(g.meta.compounds)} note={`${int(g.meta.knownPairs)} known treatments`} />
        <Stat label="Diseases" value={int(g.meta.diseases)} />
        <Stat label="Genes" value={int(g.meta.kindCounts.Gene)} note="92% of all nodes" />
        <Stat label="Model ROC-AUC" value={fixed(best.rocAuc, 3)} note={`${fixed(best.cvRocAucMean, 3)} ± ${fixed(best.cvRocAucStd, 3)} in 5-fold cross-validation`} />
        <Stat label="Pairs scored" value={int(g.meta.compounds * g.meta.diseases)} note="precomputed, so ranking is instant" />
        <Stat label="Graph ready in" value={`${g.loadMs} ms`} note="static files, no server to wake" />
      </div>

      <div className="grid cols-2" style={{ marginTop: 'var(--gap)' }}>
        <Card title="Most central entities" note="PageRank over the whole graph">
          <Bars data={hubs.map((n) => ({ label: n.name, value: n.value, href: `/explorer/${encodeURIComponent(n.id)}` }))} format={(v) => sci(v)} />
          <p className="note" style={{ marginTop: 10 }}>Central nodes join many parts of the graph, which is also what makes them easy for the model to score highly.</p>
        </Card>
        <Card title="Diseases that bridge the graph" note="Betweenness centrality">
          <Bars data={diseases.map((n) => ({ label: n.name, value: n.value, href: `/explorer/${encodeURIComponent(n.id)}` }))} format={(v) => sci(v)} colour="var(--disease)" />
        </Card>
      </div>

      <Card title="What is in the graph" note="Every relationship type, with how often it appears" style={{ marginTop: 'var(--gap)' }}>
        <table>
          <thead><tr><th>Relationship</th><th>Code</th><th className="num">Edges</th><th style={{ width: '38%' }} /></tr></thead>
          <tbody>
            {g.metaedges.slice().sort((a, b) => b.count - a.count).map((m) => (
              <tr key={m.code}>
                <td><KindTag kind={m.from} /> <span style={{ color: 'var(--muted)' }}>{m.label}</span> <KindTag kind={m.to} /></td>
                <td className="mono" style={{ color: 'var(--faint)', fontSize: 12.5 }}>{m.code}</td>
                <td className="num">{int(m.count)}</td>
                <td><span className="bar"><i style={{ width: `${(m.count / g.metaedges[0].count * 100).toFixed(1)}%`, background: 'var(--ev-3)' }} /></span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
