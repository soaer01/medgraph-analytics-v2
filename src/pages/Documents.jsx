import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { indexFile, MAX_FILE_BYTES } from '../lib/rag.js';
import { listDocuments, deleteDocument, clearAll } from '../lib/store.js';
import { Card, Empty, Loading } from '../components/ui.jsx';
import { bytes, int, when } from '../lib/format.js';

export default function Documents() {
  const [docs, setDocs] = useState(null);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [over, setOver] = useState(false);
  const picker = useRef(null);

  const refresh = () => listDocuments().then((d) => setDocs(d.sort((a, b) => b.added - a.added)));
  useEffect(() => { refresh(); }, []);

  async function add(files) {
    setError(null);
    for (const file of files) {
      try {
        await indexFile(file, (p) => setBusy({ name: file.name, ...p }));
        await refresh();
      } catch (e) {
        setError(`${file.name}: ${e.message}`);
      }
    }
    setBusy(null);
  }

  return (
    <div className="page-enter">
      <div className="page-head">
        <h1>Documents</h1>
        <p>Add papers or notes. Their text is split, embedded, and kept in this browser, ready to be used as evidence when you ask a question.</p>
      </div>

      <Card title="Add files" note="PDF, text, Markdown, CSV or JSON, up to 8 MB each">
        <div
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); add([...e.dataTransfer.files]); }}
          style={{
            border: `1px dashed ${over ? 'var(--primary)' : 'var(--rule-strong)'}`,
            background: over ? 'var(--primary-wash)' : 'var(--paper)',
            borderRadius: 'var(--radius)', padding: '26px 18px', textAlign: 'center',
          }}
        >
          {busy ? (
            <div>
              <Loading what={busy.stage === 'reading' ? `Reading ${busy.name}` : `Embedding ${busy.name}, ${int(busy.done ?? 0)} of ${int(busy.total ?? 0)} chunks`} />
            </div>
          ) : (
            <>
              <p style={{ margin: '0 0 10px', color: 'var(--muted)' }}>Drop files here, or</p>
              <div className="row" style={{ gap: 8, justifyContent: 'center' }}>
                <button className="btn primary" onClick={() => picker.current.click()}>Choose files</button>
                <button className="btn quiet" onClick={async () => {
                  const res = await fetch(`${import.meta.env.BASE_URL}samples/reading-note.md`);
                  add([new File([await res.blob()], 'reading-note.md')]);
                }}>Try a sample note</button>
              </div>
              <input ref={picker} type="file" multiple accept=".pdf,.txt,.md,.markdown,.csv,.tsv,.json,.rtf" hidden
                onChange={(e) => { add([...e.target.files]); e.target.value = ''; }} />
            </>
          )}
        </div>
        {error && <p className="note warn" style={{ marginTop: 12 }}>{error}</p>}
        <p className="note" style={{ marginTop: 12 }}>
          Files stay in this browser. Only the text of each chunk is sent to Google's embedding service, once, to turn it into
          numbers for search. Clearing site data removes everything.
        </p>
      </Card>

      <Card title="Your library" note={docs ? `${docs.length} document${docs.length === 1 ? '' : 's'}` : ''}
        right={docs?.length ? <button className="btn small" onClick={() => clearAll().then(refresh)}>Remove all</button> : null}
        style={{ marginTop: 'var(--gap)' }}>
        {!docs ? <Loading /> : docs.length === 0 ? (
          <Empty title="No documents yet">
            Add a paper and its passages become citable evidence on the <Link to="/ask">Ask</Link> page, alongside facts from the graph.
          </Empty>
        ) : (
          <table>
            <thead><tr><th>File</th><th className="num">Chunks</th><th className="num">Characters</th><th className="num">Size</th><th>Added</th><th /></tr></thead>
            <tbody>
              {docs.map((d) => (
                <tr key={d.id}>
                  <td>{d.name}</td>
                  <td className="num">{int(d.chunks)}</td>
                  <td className="num">{int(d.characters)}</td>
                  <td className="num">{bytes(d.size)}</td>
                  <td style={{ color: 'var(--muted)' }}>{when(d.added)}</td>
                  <td className="right"><button className="btn small" onClick={() => deleteDocument(d.id).then(refresh)}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
