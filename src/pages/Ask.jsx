import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { buildContext, refineContext } from '../lib/rag.js';
import { ask, userKey } from '../lib/api.js';
import { NodeLink } from '../components/ui.jsx';
import Answer from '../components/Answer.jsx';
import Library from '../components/Library.jsx';
import { fixed } from '../lib/format.js';

const EXAMPLES = [
  'What does the graph connect Cocaine to, and what might it be repurposed for?',
  "Which drugs score highest for Alzheimer's disease, and what do they share with it?",
  'How are metformin and type 2 diabetes connected, and what lies two hops out?',
  'Summarise what my documents say, and check it against the graph.',
];

const STAGE = {
  retrieving: 'Reading the graph and your documents',
  answering: 'Writing a first answer',
  refining: 'Checking the answer against more evidence',
};

/**
 * Questions answered from the graph and the reader's own documents.
 *
 * An answer can take two calls. The first is written from what the question
 * names. If that draft leans on entities the evidence never mentioned, or the
 * question asks how things connect, more evidence is read in the light of the
 * draft and a second call writes the final answer from all of it. Questions a
 * first pass answers fully stop there, so the second call costs nothing when
 * it is not needed.
 */
export default function Ask({ server }) {
  const [question, setQuestion] = useState('');
  const [turns, setTurns] = useState([]);
  const [busy, setBusy] = useState(false);
  const [docs, setDocs] = useState([]);
  const abort = useRef(null);
  const end = useRef(null);
  const input = useRef(null);

  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [turns.length]);

  const needsKey = server && !server.serverKey && !userKey();
  const cited = new Set(turns.flatMap((t) => t.sources.filter((s) => s.kind === 'document').map((s) => s.doc)));

  async function send(text) {
    const q = (text ?? question).trim();
    if (!q || busy) return;
    setQuestion('');
    setBusy(true);
    const history = turns.slice(-3).flatMap((t) => [{ role: 'user', text: t.question }, { role: 'model', text: t.answer }]);
    setTurns((t) => [...t, { question: q, answer: '', draft: null, sources: [], error: null, stage: 'retrieving', passes: 1, reasons: [] }]);
    const update = (patch) => setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, ...(typeof patch === 'function' ? patch(x) : patch) } : x)));

    try {
      const first = await buildContext(q);
      update({ sources: first.sources, stage: 'answering' });
      abort.current = new AbortController();
      const draft = await ask({ question: q, context: first.context, history }, (full) => update({ answer: full }), abort.current.signal);

      const more = await refineContext(q, draft, first).catch(() => null);
      if (more) {
        update({ stage: 'refining', draft, reasons: more.reasons, sources: [...first.sources, ...more.sources], passes: 2 });
        await ask(
          { question: q, context: [...first.context, ...more.context], history, draft },
          (full) => update({ answer: full, final: true }),
          abort.current.signal,
        );
      }
    } catch (e) {
      if (e.name === 'AbortError') update((x) => ({ stopped: true, answer: x.answer || '' }));
      else update((x) => (x.answer ? { warning: e.message } : { error: e.message }));
    } finally {
      update({ stage: null });
      setBusy(false);
      abort.current = null;
      input.current?.focus();
    }
  }

  return (
    <div className="page-enter">
      <div className="page-head">
        <h1>Ask</h1>
        <p>Answers come from two places at once: facts read out of the knowledge graph, and passages from the documents beside the conversation. Every claim carries a marker you can open.</p>
      </div>

      {needsKey && (
        <p className="note warn">
          This copy has no Gemini key set. Add your own free key on the <Link to="/methods">Methods</Link> page to ask questions. Everything else works without one.
        </p>
      )}

      <div className="ask-layout">
        <div className="ask-main">
          {turns.length === 0 && (
            <section className="ask-start">
              <h2>Start with one of these</h2>
              <div className="ask-examples">
                {EXAMPLES.map((e) => (
                  <button key={e} type="button" className="ask-example" onClick={() => send(e)} disabled={needsKey}>{e}</button>
                ))}
              </div>
              <p>Misspellings are fine: the graph is searched for the closest name, and the answer says how it read the question.</p>
            </section>
          )}

          <ol className="turns">
            {turns.map((t, i) => <Turn key={i} turn={t} />)}
          </ol>
          <div ref={end} />

          <form className="composer" onSubmit={(e) => { e.preventDefault(); send(); }}>
            <label htmlFor="ask-input" className="sr-only">Your question</label>
            <input id="ask-input" ref={input} type="text" value={question} autoComplete="off"
              placeholder={turns.length ? 'Ask a follow-up' : 'Ask about a drug, a disease, a gene, or your documents'}
              onChange={(e) => setQuestion(e.target.value)} disabled={needsKey} />
            {busy ? (
              <button type="button" className="btn" onClick={() => abort.current?.abort()}>Stop</button>
            ) : (
              <button type="submit" className="btn primary" disabled={!question.trim() || needsKey}>Ask</button>
            )}
          </form>
          <p className="note" style={{ marginTop: 10 }}>
            A language model writes the answer from the evidence it is shown, and can still be wrong. This is a research tool, not medical advice.
          </p>
        </div>

        <aside className="ask-side">
          <Library onChange={setDocs} cited={cited} />
          {docs.length === 0 && turns.length === 0 && (
            <p className="note" style={{ marginTop: 12 }}>The graph alone answers a lot. Documents add evidence of your own, cited as [D1], [D2] and so on.</p>
          )}
        </aside>
      </div>
    </div>
  );
}

function Turn({ turn: t }) {
  const [open, setOpen] = useState(false);
  const [flash, setFlash] = useState(null);
  const [showDraft, setShowDraft] = useState(false);
  const box = useRef(null);

  // A marker in the answer opens the evidence and points at the right entry.
  const cite = (marker) => {
    setOpen(true);
    setFlash(marker);
    requestAnimationFrame(() => box.current?.querySelector(`[data-marker="${marker}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
    setTimeout(() => setFlash((f) => (f === marker ? null : f)), 1600);
  };

  const refining = t.stage === 'refining' && !t.final;
  return (
    <li className={`turn${t.stage ? ' is-working' : ''}`}>
      <h3 className="turn-q">{t.question}</h3>
      <div className="turn-body">
        {t.error ? (
          <p className="note warn">{t.error}</p>
        ) : (
          <>
            <div className={refining ? 'answer-draft is-refining' : undefined}>
              <Answer text={t.answer} onCite={cite} live={!!t.stage} />
            </div>
            {t.stage && (
              <p className="turn-stage" aria-live="polite">
                <span className="spin" /> {STAGE[t.stage]}
                {t.stage === 'refining' && t.reasons.length > 0 && <span className="turn-why">, because {t.reasons.join(' and ')}</span>}
              </p>
            )}
            {t.warning && <p className="note warn">{t.warning}</p>}
            {t.stopped && <p className="note">Stopped. The answer above is as far as it got.</p>}

            <div className="turn-foot">
              {t.passes === 2 && !t.stage && (
                <span className="pass-mark" title={`Second pass because ${t.reasons.join(' and ')}`}>
                  Checked in two passes
                  {t.draft && (
                    <button type="button" className="link-btn" onClick={() => setShowDraft((s) => !s)} aria-expanded={showDraft}>
                      {showDraft ? 'Hide the first answer' : 'Show the first answer'}
                    </button>
                  )}
                </span>
              )}
              {t.sources.length > 0 && (
                <button type="button" className="link-btn" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
                  {open ? 'Hide' : 'Show'} the {t.sources.length} {t.sources.length === 1 ? 'piece' : 'pieces'} of evidence
                </button>
              )}
            </div>

            {showDraft && t.draft && (
              <div className="first-pass">
                <p className="first-pass-label">First answer, before the extra evidence</p>
                <Answer text={t.draft} onCite={cite} />
              </div>
            )}

            {open && (
              <div className="evidence" ref={box}>
                {t.sources.map((s) => (
                  <div key={s.marker} data-marker={s.marker} className={`evidence-item${flash === s.marker ? ' is-flash' : ''}`}>
                    <span className={`cite cite-${s.marker[0]}`}>{s.marker}</span>
                    <div>
                      <div className="evidence-src">
                        {s.kind === 'graph'
                          ? <>Graph: {s.node ? <NodeLink node={s.node} /> : s.title}{s.node && s.title !== `${s.node.name} in the graph` ? `, ${s.title}` : ''}</>
                          : <>Document passage {s.ordinal + 1}{s.page ? `, page ${s.page}` : ''}, similarity {fixed(s.score, 2)}</>}
                      </div>
                      <div className="evidence-text">{s.text.length > 520 ? `${s.text.slice(0, 520)}…` : s.text}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </li>
  );
}
