import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { buildContext } from '../lib/rag.js';
import { ask, userKey } from '../lib/api.js';
import { listDocuments } from '../lib/store.js';
import { Card, Empty, NodeLink } from '../components/ui.jsx';
import { fixed } from '../lib/format.js';

const EXAMPLES = [
  'What does the graph connect Cocaine to, and what might it be repurposed for?',
  "Which drugs score highest for Alzheimer's disease, and what do they share with it?",
  'Summarise what my documents say, and check it against the graph.',
];

export default function Ask({ server }) {
  const [question, setQuestion] = useState('');
  const [turns, setTurns] = useState([]);
  const [stage, setStage] = useState(null);
  const [docs, setDocs] = useState([]);
  const abort = useRef(null);
  const end = useRef(null);

  useEffect(() => { listDocuments().then(setDocs); }, []);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [turns, stage]);

  const needsKey = server && !server.serverKey && !userKey();

  async function send(text) {
    const q = (text ?? question).trim();
    if (!q || stage) return;
    setQuestion('');
    const turn = { question: q, answer: '', sources: [], error: null };
    setTurns((t) => [...t, turn]);
    const update = (patch) => setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, ...patch } : x)));

    try {
      setStage('retrieving');
      const { context, sources } = await buildContext(q);
      update({ sources });
      setStage('answering');
      abort.current = new AbortController();
      await ask(
        { question: q, context, history: turns.slice(-3).flatMap((t) => [{ role: 'user', text: t.question }, { role: 'model', text: t.answer }]) },
        (full) => update({ answer: full }),
        abort.current.signal,
      );
    } catch (e) {
      if (e.name !== 'AbortError') update({ error: e.message });
    } finally {
      setStage(null);
      abort.current = null;
    }
  }

  return (
    <div className="page-enter">
      <div className="page-head">
        <h1>Ask</h1>
        <p>Questions are answered from two places at once: passages from your documents, and facts read out of the knowledge graph. Every claim carries a marker you can check below the answer.</p>
      </div>

      {needsKey && (
        <p className="note warn">
          This copy has no Gemini key set. Add your own free key on the <Link to="/methods">Methods</Link> page to ask questions. Everything else works without one.
        </p>
      )}

      {turns.length === 0 && (
        <Card title="Try one of these">
          <div className="grid" style={{ gap: 8 }}>
            {EXAMPLES.map((e) => (
              <button key={e} className="btn" style={{ justifyContent: 'flex-start', textAlign: 'left' }} onClick={() => send(e)} disabled={needsKey}>{e}</button>
            ))}
          </div>
          <p className="note" style={{ marginTop: 12 }}>
            {docs.length
              ? `${docs.length} document${docs.length === 1 ? '' : 's'} in your library will be searched too.`
              : <>No documents yet. The graph alone can answer a lot; <Link to="/documents">add a paper</Link> to bring your own evidence in.</>}
          </p>
        </Card>
      )}

      <div className="grid" style={{ gap: 'var(--gap)', marginTop: turns.length ? 0 : 'var(--gap)' }}>
        {turns.map((t, i) => (
          <Card key={i} title={t.question}>
            {t.error ? (
              <p className="note warn">{t.error}</p>
            ) : (
              <>
                <Answer text={t.answer} />
                {!t.answer && stage && i === turns.length - 1 && (
                  <p style={{ color: 'var(--muted)', fontSize: 14 }}>
                    <span className="spin" /> {stage === 'retrieving' ? 'Searching your documents and the graph' : 'Writing the answer'}…
                  </p>
                )}
                {t.sources.length > 0 && <Sources sources={t.sources} />}
              </>
            )}
          </Card>
        ))}
        <div ref={end} />
      </div>

      <form className="row" style={{ gap: 8, flexWrap: 'nowrap' }}
        onSubmit={(e) => { e.preventDefault(); send(); }}>
        <input type="text" value={question} placeholder="Ask about a drug, a disease, or your documents"
          onChange={(e) => setQuestion(e.target.value)} disabled={needsKey} />
        {stage ? (
          <button type="button" className="btn" onClick={() => abort.current?.abort()}>Stop</button>
        ) : (
          <button type="submit" className="btn primary" disabled={!question.trim() || needsKey}>Ask</button>
        )}
      </form>
      <p className="note" style={{ marginTop: 10 }}>
        Answers come from a language model reading the evidence above. It can still be wrong. This is a research tool, not medical advice.
      </p>
    </div>
  );
}

/** Renders the answer, turning [D1] and [G2] markers into visible references. */
function Answer({ text }) {
  if (!text) return null;
  return (
    <div style={{ fontSize: 15 }}>
      {text.split(/\n{2,}/).map((para, i) => (
        <p key={i} style={{ whiteSpace: 'pre-wrap' }}>
          {para.split(/(\[[DG]\d+\])/).map((part, j) =>
            /^\[[DG]\d+\]$/.test(part)
              ? <sup key={j} className="mono" style={{ color: 'var(--primary)', fontSize: 11, padding: '0 1px' }}>{part}</sup>
              : <span key={j}>{part.replace(/\*\*/g, '')}</span>,
          )}
        </p>
      ))}
    </div>
  );
}

function Sources({ sources }) {
  const [open, setOpen] = useState(false);
  return (
    <details open={open} onToggle={(e) => setOpen(e.target.open)} style={{ marginTop: 14, borderTop: '1px solid var(--rule)', paddingTop: 12 }}>
      <summary style={{ cursor: 'pointer', fontSize: 13.5, color: 'var(--muted)' }}>
        {sources.length} {sources.length === 1 ? 'piece' : 'pieces'} of evidence used
      </summary>
      <div className="grid" style={{ gap: 10, marginTop: 10 }}>
        {sources.map((s) => (
          <div key={s.marker} style={{ display: 'grid', gridTemplateColumns: '42px 1fr', gap: 10, fontSize: 13.5 }}>
            <span className="mono" style={{ color: 'var(--primary)' }}>[{s.marker}]</span>
            <div>
              <div style={{ color: 'var(--muted)', marginBottom: 2 }}>
                {s.kind === 'graph'
                  ? <>Graph · {s.node ? <NodeLink node={s.node} /> : s.title}</>
                  : <>Document · chunk {s.ordinal + 1}{s.page ? `, page ${s.page}` : ''} · similarity {fixed(s.score, 2)}</>}
              </div>
              <div style={{ color: 'var(--ink)', background: 'var(--paper)', padding: '7px 9px', borderRadius: 2, maxHeight: 128, overflow: 'auto' }}>
                {s.text.length > 520 ? `${s.text.slice(0, 520)}…` : s.text}
              </div>
            </div>
          </div>
        ))}
      </div>
    </details>
  );
}
