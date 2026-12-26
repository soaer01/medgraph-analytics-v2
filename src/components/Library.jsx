import { useEffect, useRef, useState } from 'react';
import { indexFile } from '../lib/rag.js';
import { listDocuments, deleteDocument, clearAll } from '../lib/store.js';
import { Loading } from './ui.jsx';
import { bytes, int } from '../lib/format.js';
import { Page } from './symbols.jsx';

/**
 * The documents an answer can cite, kept beside the conversation.
 *
 * This used to be a page of its own, so adding a paper meant leaving the
 * question, uploading, and coming back. Next to the answers, a dropped file is
 * evidence for the very next question, and the reader can see which documents
 * the [D] markers are drawn from.
 */
export default function Library({ onChange, cited = new Set() }) {
  const [docs, setDocs] = useState(null);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [over, setOver] = useState(false);
  const picker = useRef(null);

  const refresh = async () => {
    const d = (await listDocuments()).sort((a, b) => b.added - a.added);
    setDocs(d);
    onChange?.(d);
  };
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

  const sample = async () => {
    const res = await fetch(`${import.meta.env.BASE_URL}samples/reading-note.md`);
    add([new File([await res.blob()], 'reading-note.md')]);
  };

  return (
    <section className="library" aria-labelledby="library-title">
      <header>
        <h2 id="library-title">Your documents</h2>
        <p>{docs?.length ? `Searched with every question. ${docs.length} in this browser.` : 'Add a paper and its passages can be cited as [D] evidence.'}</p>
      </header>

      <div
        className={`drop${over ? ' is-over' : ''}${busy ? ' is-busy' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); add([...e.dataTransfer.files]); }}
      >
        {busy ? (
          <Loading what={busy.stage === 'reading' ? `Reading ${busy.name}` : `Embedding ${int(busy.done ?? 0)} of ${int(busy.total ?? 0)} passages`} />
        ) : (
          <>
            <p>Drop PDF, text, Markdown, CSV or JSON here, up to 8 MB.</p>
            <div className="row" style={{ gap: 6, justifyContent: 'center' }}>
              <button type="button" className="btn small primary" onClick={() => picker.current.click()}>Choose files</button>
              <button type="button" className="btn small quiet" onClick={sample}>Try a sample note</button>
            </div>
            <input ref={picker} type="file" multiple accept=".pdf,.txt,.md,.markdown,.csv,.tsv,.json,.rtf" hidden
              onChange={(e) => { add([...e.target.files]); e.target.value = ''; }} />
          </>
        )}
      </div>
      {error && <p className="note warn" style={{ marginTop: 10 }}>{error}</p>}

      {docs === null ? <Loading /> : docs.length > 0 && (
        <ul className="docs">
          {docs.map((d) => (
            <li key={d.id} className={cited.has(d.id) ? 'is-cited' : undefined}>
              <Page size={15} />
              <div>
                <b title={d.name}>{d.name}</b>
                <span>{int(d.chunks)} passages, {bytes(d.size)}{cited.has(d.id) ? ', cited above' : ''}</span>
              </div>
              <button type="button" className="btn small quiet" aria-label={`Remove ${d.name}`}
                onClick={() => deleteDocument(d.id).then(refresh)}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      {docs?.length > 1 && (
        <button type="button" className="btn small quiet" style={{ marginTop: 8 }} onClick={() => clearAll().then(refresh)}>Remove all</button>
      )}
      <p className="library-note">
        Files stay in this browser. Only each passage's text is sent to Google, once, to make it searchable.
      </p>
    </section>
  );
}
