import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { graph, matchByName, metaedgeLabel, overlayCount } from '../lib/graph.js';
import { FILE_SOURCE, SOURCES, VOCABULARY_WORDS, parseTable, sourceById } from '../lib/sources.js';
import * as overlay from '../lib/overlay.js';
import { Card, Empty, KindTag, Loading, Pager } from '../components/ui.jsx';
import { Close, Download, KindMark } from '../components/symbols.jsx';
import { int, when } from '../lib/format.js';

/**
 * The intake bench.
 *
 * The snapshot this tool ships with was exported in 2017, so anything newer is
 * simply missing. Here a researcher pulls an entity and its relationships from
 * Open Targets, reads what arrived, and decides whether to keep it. The point
 * of the preview is the split between what is new and what already exists:
 * an addition that connects to entities the graph already knows is worth far
 * more than one that lands on its own.
 */
export default function Sources() {
  const [sourceId, setSourceId] = useState(() => localStorage.getItem('medgraph.source') ?? SOURCES[0].id);
  const source = sourceById(sourceId);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState([]);
  const [searching, setSearching] = useState(false);
  const [parcel, setParcel] = useState(null);
  const [fetching, setFetching] = useState(null);
  const [error, setError] = useState(null);
  const [added, setAdded] = useState(() => overlay.state.parcels);
  const [saving, setSaving] = useState(false);
  const live = useRef(null);
  const file = useRef(null);

  useEffect(() => overlay.subscribe((s) => setAdded([...s.parcels])), []);

  const runSearch = useCallback(async (text) => {
    live.current?.abort();
    const ctrl = new AbortController();
    live.current = ctrl;
    setError(null);
    if (!text.trim()) { setHits([]); setSearching(false); return; }
    setSearching(true);
    try {
      setHits(await source.search(text, ctrl.signal));
    } catch (e) {
      if (e.name !== 'AbortError') setError(e.message);
    } finally {
      if (!ctrl.signal.aborted) setSearching(false);
    }
  }, [source]);

  // Wait for a pause in typing; every keystroke would be a request otherwise.
  useEffect(() => {
    const id = setTimeout(() => runSearch(query), 320);
    return () => clearTimeout(id);
  }, [query, runSearch]);

  async function open(hit) {
    setFetching(hit.id);
    setError(null);
    setParcel(null);
    try {
      setParcel(await source.fetch(hit, { limit: 25, match: matchByName }));
    } catch (e) {
      setError(e.message);
    } finally {
      setFetching(null);
    }
  }

  async function keep() {
    setSaving(true);
    try {
      await overlay.commit(parcel);
      setParcel(null);
      setQuery('');
      setHits([]);
    } catch (e) {
      setError(`Could not save that: ${e.message}`);
    } finally {
      setSaving(false);
    }
  }

  const counts = overlayCount();

  return (
    <div className="page-enter">
      <div className="page-head">
        <h1>Add to the graph</h1>
        <p>
          The graph shipped with this tool was exported in 2017, so newer drugs and findings are not in it.
          Pull an entity from Open Targets or STRING, or bring a table of your own, read what comes back,
          and keep it if it is useful.
        </p>
      </div>

      <Card
        title="Find something to add"
        note={`${source.note}`}
        right={
          <div className="seg">
            {SOURCES.map((s) => (
              <button key={s.id} aria-pressed={s.id === sourceId}
                onClick={() => {
                  setSourceId(s.id);
                  localStorage.setItem('medgraph.source', s.id);
                  setHits([]); setParcel(null); setError(null);
                }}>{s.name}</button>
            ))}
          </div>
        }
      >
        <input
          type="search" value={query} autoFocus
          placeholder={source.placeholder}
          onChange={(e) => setQuery(e.target.value)}
          aria-label={`Search ${source.name}`}
        />
        {searching && <div style={{ marginTop: 10 }}><Loading what={`Searching ${source.name}`} /></div>}
        {error && <p className="note warn" style={{ marginTop: 10 }}>{error}</p>}

        {hits.length > 0 && (
          <ul className="hits">
            {hits.map((h) => (
              <li key={h.id}>
                <button onClick={() => open(h)} disabled={fetching === h.id}>
                  <KindMark kind={h.kind} size={16} />
                  <span className="hit-name">{h.name}</span>
                  <span className="hit-kind">{h.kind}</span>
                  {fetching === h.id ? <span className="spin" /> : <span className="hit-go">Fetch</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
        {!searching && query.trim() && !hits.length && !error && (
          <p className="note" style={{ marginTop: 12 }}>
            Nothing matched in {source.name}. {source.id === 'string'
              ? 'STRING holds proteins only, so a drug or a disease will not be found here.'
              : 'Try the generic drug name, or a disease as it is usually written.'}
          </p>
        )}
      </Card>

      <FromFile onParcel={setParcel} onError={setError} />

      {parcel && (
        <Parcel parcel={parcel} onKeep={keep} onDiscard={() => setParcel(null)} saving={saving} />
      )}

      <Card
        title="What you have added"
        note={counts.nodes ? `${int(counts.nodes)} entities and ${int(counts.edges)} relationships on top of the snapshot` : 'Nothing yet'}
        right={
          <div className="row" style={{ gap: 7 }}>
            <input ref={file} type="file" accept=".json" hidden onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              try { await overlay.importOverlay(await f.text()); }
              catch (err) { setError(err.message); }
            }} />
            <button className="btn small" onClick={() => file.current.click()}>Load a file</button>
            <button className="btn small" disabled={!counts.nodes} onClick={download}>
              <Download size={14} /> Save
            </button>
          </div>
        }
        style={{ marginTop: 'var(--gap)' }}
      >
        {!added.length ? (
          <Empty title="The graph is as it shipped">
            Anything you add is kept in this browser and layered on top. It shows up in the explorer and in search,
            marked so you can tell it from the original snapshot.
          </Empty>
        ) : (
          <table>
            <thead><tr><th>Added</th><th>Kind</th><th className="num">Entities</th><th className="num">Links</th><th>When</th><th /></tr></thead>
            <tbody>
              {added.map((p) => (
                <tr key={p.id}>
                  <td>{p.title}</td>
                  <td><KindTag kind={p.kind} /></td>
                  <td className="num">{int(p.nodes)}</td>
                  <td className="num">{int(p.edges)}</td>
                  <td style={{ color: 'var(--muted)' }}>{when(p.added)}</td>
                  <td className="right">
                    <button className="btn small quiet" onClick={() => overlay.removeParcel(p.id)}>Remove</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="note" style={{ marginTop: 14 }}>
          Added entities carry no centrality figures. Those were computed once over the original graph, and the model
          scores were precomputed from them, so a prediction still reflects the snapshot alone.
          The <Link to="/methods">Methods</Link> page explains what that means for reading a score.
        </p>
      </Card>
    </div>
  );
}

/**
 * Relationships from a table of your own.
 *
 * A public API only has what someone published. This takes a CSV or TSV, so
 * results from a lab notebook or a paper that is not in any database can go
 * into the graph alongside the rest.
 */
function FromFile({ onParcel, onError }) {
  const [over, setOver] = useState(false);
  const picker = useRef(null);

  async function read(file) {
    if (!file) return;
    onError(null);
    try {
      const parcel = parseTable(await file.text(), { name: file.name, match: matchByName });
      onParcel(parcel);
    } catch (e) {
      onError(`${file.name}: ${e.message}`);
    }
  }

  return (
    <Card
      title="Or bring a table of your own"
      note={FILE_SOURCE.note}
      style={{ marginTop: 'var(--gap)' }}
    >
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); read(e.dataTransfer.files?.[0]); }}
        style={{
          border: `1px dashed ${over ? 'var(--primary)' : 'var(--rule-strong)'}`,
          background: over ? 'var(--primary-wash)' : 'var(--paper)',
          borderRadius: 'var(--radius)', padding: '20px 18px', textAlign: 'center',
        }}
      >
        <p style={{ margin: '0 0 10px', color: 'var(--muted)' }}>Drop a CSV or TSV here, or</p>
        <div className="row" style={{ gap: 8, justifyContent: 'center' }}>
          <button className="btn" onClick={() => picker.current.click()}>Choose a file</button>
          <button className="btn quiet" onClick={async () => {
            const res = await fetch(`${import.meta.env.BASE_URL}samples/relationships.csv`);
            read(new File([await res.blob()], 'relationships.csv'));
          }}>Try the sample</button>
        </div>
        <input ref={picker} type="file" accept=".csv,.tsv,.txt" hidden
          onChange={(e) => { read(e.target.files?.[0]); e.target.value = ''; }} />
      </div>

      <h3 style={{ margin: '16px 0 7px' }}>What the file needs</h3>
      <p style={{ fontSize: 14.5 }}>
        A first row naming the columns <code>from</code>, <code>relationship</code> and <code>to</code>, and
        optionally <code>score</code>. The relationship word decides what each end is, so nothing else needs labelling.
      </p>
      <pre className="sample">{`from,relationship,to,score
Metformin,treats,Alzheimer's disease,0.72
TP53,interacts,MDM2,0.99
Ibuprofen,binds,PTGS2,`}</pre>
      <p className="note" style={{ marginTop: 12 }}>
        Words it understands: {VOCABULARY_WORDS.join(', ')}. Any row it cannot read is reported rather than skipped
        quietly, and names that already exist in the graph are matched to them.
      </p>
    </Card>
  );
}

function download() {
  const blob = new Blob([overlay.exportOverlay()], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `medgraph-additions-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** What arrived, before anything is written. */
const PARCEL_ROWS = 25;

function Parcel({ parcel, onKeep, onDiscard, saving }) {
  const linked = parcel.knownNodes.length;
  const fresh = parcel.newNodes.length;
  const [page, setPage] = useState(0);
  // A different parcel is a different list, so start it at the top.
  useEffect(() => { setPage(0); }, [parcel]);
  const start = page * PARCEL_ROWS;
  const rows = parcel.edges.slice(start, start + PARCEL_ROWS);
  return (
    <Card
      className="parcel"
      title={parcel.title}
      note={parcel.subtitle}
      right={parcel.externalUrl && (
        <a className="btn small quiet" href={parcel.externalUrl} target="_blank" rel="noreferrer">
          See the record
        </a>
      )}
      style={{ marginTop: 'var(--gap)' }}
    >
      <div className="parcel-summary">
        <Figure value={parcel.edges.length} label="relationships" tone="ev-4" />
        <Figure value={linked} label={`already in the graph`} tone="ev-5" />
        <Figure value={fresh} label="new to the graph" tone="ev-2" />
      </div>

      {parcel.problems?.length > 0 && (
        <p className="note warn">
          {parcel.problems.length} row{parcel.problems.length === 1 ? '' : 's'} could not be read and
          {parcel.problems.length === 1 ? ' is' : ' are'} not included: {parcel.problems.slice(0, 3).join(' ')}
          {parcel.problems.length > 3 && ` And ${parcel.problems.length - 3} more.`}
        </p>
      )}

      {linked === 0 && (
        <p className="note warn">
          None of these connect to entities the graph already has, so this will sit apart from the rest of it.
          Adding a gene or disease it shares first would tie it in.
        </p>
      )}

      <h3 style={{ margin: '16px 0 8px' }}>Relationships</h3>
      <div className="parcel-rows">
        <table>
          <thead><tr><th>From</th><th>Relationship</th><th>To</th><th className="num">Score</th></tr></thead>
          <tbody>
            {rows.map((e, i) => (
              <tr key={start + i}>
                <td><EndPoint id={e.source} parcel={parcel} /></td>
                <td style={{ color: 'var(--muted)', fontSize: 13.5 }}>{e.via ?? labelFor(e.metaedge)}</td>
                <td><EndPoint id={e.target} parcel={parcel} /></td>
                <td className="num">{e.score == null ? '—' : e.score.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager
        from={start + 1} to={start + rows.length} total={parcel.edges.length}
        step={PARCEL_ROWS} more={start + rows.length < parcel.edges.length} unit="relationships"
        onPrevious={() => setPage((p) => Math.max(0, p - 1))}
        onNext={() => setPage((p) => p + 1)}
      />
      {parcel.edges.length > PARCEL_ROWS && (
        <p className="note" style={{ marginTop: 10 }}>
          Paging only changes what is listed here. All {int(parcel.edges.length)} are added if you keep this.
        </p>
      )}

      <div className="row" style={{ marginTop: 18, gap: 9 }}>
        <button className="btn primary" onClick={onKeep} disabled={saving}>
          {saving ? 'Adding…' : `Add ${int(fresh)} ${fresh === 1 ? 'entity' : 'entities'} and ${int(parcel.edges.length)} links`}
        </button>
        <button className="btn quiet" onClick={onDiscard} disabled={saving}><Close size={14} /> Discard</button>
      </div>
    </Card>
  );
}

function Figure({ value, label, tone }) {
  return (
    <div className="figure">
      <span className="figure-v" style={{ color: `var(--${tone})` }}>{int(value)}</span>
      <span className="figure-l">{label}</span>
    </div>
  );
}

/** Endpoints are either an id from the snapshot or one this parcel brought. */
function EndPoint({ id, parcel }) {
  const own = parcel.nodes.find((n) => n.id === id || n.existingId === id);
  if (!own) return <span className="mono" style={{ fontSize: 12 }}>{id}</span>;
  return (
    <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
      <KindMark kind={own.kind} size={14} />
      <span>{own.name}</span>
      {own.existingIndex !== null && <span className="chip">in graph</span>}
    </span>
  );
}

const labelFor = (code) => {
  try {
    const i = graph().metaedges.findIndex((m) => m.code === code);
    return i >= 0 ? metaedgeLabel(i) : code;
  } catch { return code; }
};
