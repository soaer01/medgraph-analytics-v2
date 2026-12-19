import { useState } from 'react';
import { Link } from 'react-router-dom';
import { graph } from '../lib/graph.js';
import { setUserKey, userKey } from '../lib/api.js';
import { Card, Stat } from '../components/ui.jsx';
import { bytes, fixed, int, pct } from '../lib/format.js';

export default function Methods({ server }) {
  const g = graph();
  const m = g.meta.model;
  const [key, setKey] = useState(userKey());
  const [saved, setSaved] = useState(false);
  const files = Object.entries(g.meta.files);
  const total = files.reduce((s, [, v]) => s + v, 0);

  return (
    <div className="page-enter">
      <div className="page-head">
        <h1>Methods</h1>
        <p>What the data is, how the model was built and tested, what it cannot tell you, and how the app runs without a server.</p>
      </div>

      <Card title="The data">
        <p>
          Hetionet v1.0, a public biomedical knowledge graph, exported from Neo4j as {int(g.meta.nodes)} nodes and {int(g.meta.edges)} edges.
          Compounds are drugs, diseases are conditions, and genes join them. The graph also carries {int(g.meta.knownPairs)} edges
          recording that a drug treats a disease; those are the examples the model learns from.
        </p>
        <p>
          Centrality measures (PageRank, betweenness, eigenvector, clustering) and Louvain communities were computed once
          with the Neo4j Graph Data Science library and are shipped with the graph.
        </p>
      </Card>

      <Card title="The model" note="Random Forest over graph structure, trained on the recorded treatments" style={{ marginTop: 'var(--gap)' }}>
        <table>
          <thead>
            <tr><th>Features</th><th className="num">ROC-AUC</th><th className="num">5-fold CV</th><th className="num">Accuracy</th><th className="num">Precision</th><th className="num">Recall</th><th className="num">F1</th></tr>
          </thead>
          <tbody>
            {m.models.map((row) => (
              <tr key={row.name}>
                <td>{row.name}</td>
                <td className="num">{fixed(row.rocAuc)}</td>
                <td className="num">{fixed(row.cvRocAucMean)} ± {fixed(row.cvRocAucStd)}</td>
                <td className="num">{fixed(row.accuracy)}</td>
                <td className="num">{fixed(row.precision)}</td>
                <td className="num">{fixed(row.recall)}</td>
                <td className="num">{fixed(row.f1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p style={{ marginTop: 12, fontSize: 14, color: 'var(--muted)' }}>
          Trained on {int(m.trainSize)} pairs and tested on {int(m.testSize)} held out, balanced between {int(g.meta.knownPairs)} recorded
          treatments and the same number of pairs with no treatment edge. Adding graph structure to plain edge counts is
          worth about {fixed(m.models[1].rocAuc - m.models[0].rocAuc, 3)} ROC-AUC; tuning on top of that changed little.
        </p>

        <h3 style={{ margin: '18px 0 8px' }}>What the model leans on</h3>
        <table>
          <tbody>
            {m.importances.slice(0, 8).map((f) => (
              <tr key={f.feature}>
                <td style={{ width: '38%' }}>{f.feature.replace(/_/g, ' ')}</td>
                <td><span className="bar"><i style={{ width: `${(f.importance / m.importances[0].importance) * 100}%`, background: 'var(--ev-3)' }} /></span></td>
                <td className="num" style={{ width: 70 }}>{pct(f.importance)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card title="Keeping the graph current" style={{ marginTop: 'var(--gap)' }}>
        <p>
          Hetionet v1.0 was assembled in 2017. Rather than pretend that is still current, the tool lets you extend it:
          the <Link to="/sources">Add to the graph</Link> page pulls entities and relationships from the
          Open Targets Platform, which publishes target&ndash;disease associations, drug mechanisms and indications under CC0.
        </p>
        <p>
          Incoming material is matched against the snapshot by name, and the preview separates what is genuinely new
          from what lands on entities already present. That split is the useful part: an addition that ties into the
          existing network can be explored alongside it, while one that does not will sit on its own.
        </p>
        <p>
          Additions are kept in your browser and layered over the snapshot, never merged into it. Two consequences
          follow, and both are deliberate. Added entities have no centrality figures, because those were computed once
          over the original graph. And no model score changes, because all {int(g.meta.compounds * g.meta.diseases)} of
          them were precomputed from those same figures. A score you read is always a statement about the 2017 graph,
          whatever you have added on top.
        </p>
      </Card>

      <Card title="What this cannot tell you" style={{ marginTop: 'var(--gap)' }}>
        <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--muted)', fontSize: 14.5, lineHeight: 1.65 }}>
          <li><b style={{ color: 'var(--ink)' }}>A score is a ranking, not a finding.</b> It says a pair resembles known treatments in graph structure. It is not evidence a drug works, and nothing here is medical advice.</li>
          <li><b style={{ color: 'var(--ink)' }}>Popularity leaks in.</b> Well-studied drugs and well-studied diseases have more edges, and the model can see that. Expect famous names near the top.</li>
          <li><b style={{ color: 'var(--ink)' }}>Negatives are assumed.</b> Pairs with no treats edge were treated as non-treatments during training. Some of them are simply untested.</li>
          <li><b style={{ color: 'var(--ink)' }}>The graph is a snapshot.</b> Hetionet v1.0 is from 2017, so recent drugs and recent findings are missing.</li>
          <li><b style={{ color: 'var(--ink)' }}>Answers are generated.</b> The assistant reads the retrieved evidence, but language models still make mistakes. The markers are there so you can check each claim.</li>
        </ul>
      </Card>

      <Card title="How it runs" note="No server to wake, no database to host" style={{ marginTop: 'var(--gap)' }}>
        <p>
          Version 1 was a FastAPI service and a Streamlit interface on a free dyno. It read {bytes(20_000_000)} of CSV on every
          cold start, and the host put it to sleep when nobody visited.
        </p>
        <p>
          Version 2 moves all of that into the build. Scores for every pair, the graph itself and the centrality measures
          are computed once and written as compact binary files served from a CDN. The browser reads them as typed arrays,
          so searching, ranking and neighbour lookups happen locally with nothing to wait for. The adjacency list is
          {' '}{bytes(g.meta.files['adj.bin'] ?? 0)}, and the app asks for only the bytes of the node you opened, using an HTTP
          range request.
        </p>
        <p>
          Two small serverless functions remain, and both only forward a request to Google so the API key is never exposed:
          one for embeddings, one to stream an answer. They hold no state, which is why the app can sit on a free plan
          and still answer instantly.
        </p>
        <div className="grid cols-3" style={{ marginTop: 14 }}>
          <Stat label="Data shipped" value={bytes(total)} note="cached for a year" />
          <Stat label="Graph ready in" value={`${g.loadMs} ms`} note="this visit, after download" />
          <Stat label="Pairs precomputed" value={int(g.meta.compounds * g.meta.diseases)} />
        </div>
        <h3 style={{ margin: '18px 0 8px' }}>Files</h3>
        <table>
          <thead><tr><th>File</th><th className="num">Size</th><th>What it holds</th></tr></thead>
          <tbody>
            {files.map(([name, size]) => (
              <tr key={name}>
                <td className="mono" style={{ fontSize: 13 }}>{name}</td>
                <td className="num">{bytes(size)}</td>
                <td style={{ color: 'var(--muted)', fontSize: 13.5 }}>{FILE_NOTES[name] ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card title="Gemini key" note={server?.serverKey ? 'This deployment has its own key, so you do not need one.' : 'Needed only for the Ask page.'} style={{ marginTop: 'var(--gap)' }}>
        <p style={{ fontSize: 14.5 }}>
          Answers and embeddings use {server?.models?.text ?? 'Gemini'} through Google AI Studio. Get a free key at{' '}
          <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">aistudio.google.com/apikey</a>.
          A key you paste here stays in this browser and is sent only with your own requests.
        </p>
        <div className="row" style={{ gap: 8, flexWrap: 'nowrap', maxWidth: 520 }}>
          <input type="password" value={key} placeholder="AIza…" autoComplete="off"
            onChange={(e) => { setKey(e.target.value); setSaved(false); }} aria-label="Gemini API key" />
          <button className="btn primary" onClick={() => { setUserKey(key); setSaved(true); }}>Save</button>
          {key && <button className="btn" onClick={() => { setKey(''); setUserKey(''); setSaved(false); }}>Clear</button>}
        </div>
        {saved && <p className="note" style={{ marginTop: 8 }}>Saved in this browser.</p>}
      </Card>

      <Card title="Credits" style={{ marginTop: 'var(--gap)' }}>
        <p style={{ fontSize: 14.5 }}>
          Graph data from <a href="https://het.io" target="_blank" rel="noreferrer">Hetionet</a> (Himmelstein et al., CC0).
          Built by Mian Afzal Saeed. Data built {g.meta.built}.
        </p>
      </Card>
    </div>
  );
}

const FILE_NOTES = {
  'adj.bin': 'Every edge, twice, packed into one integer each. Read by byte range.',
  'adj_offsets.bin': 'Where each node\'s edges start.',
  'nodes.bin': 'Degrees, centrality measures and community for every node.',
  'names.json': 'Names and identifiers.',
  'predictions.bin': 'A score for every compound and disease pair.',
  'pairs.json': 'Which nodes the scores belong to, and the recorded treatments.',
  'meta.json': 'Counts, relationship types and the model report.',
};
