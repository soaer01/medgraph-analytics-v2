import { Link } from 'react-router-dom';
import { graph } from '../lib/graph.js';
import { Card } from '../components/ui.jsx';
import { Compound, Disease, Intake, Flask, Lattice, Page, Query, Rank, Readout, Star } from '../components/symbols.jsx';
import { int } from '../lib/format.js';

/**
 * The guide is arranged by what someone came here to do, because nobody arrives
 * wanting to use a feature. Each task names the pages it passes through, so it
 * doubles as a map of the app.
 */
const TASKS = [
  {
    Mark: Intake,
    title: 'Bring something newer into the graph',
    blurb: 'The graph was exported in 2017. If a drug or a finding is missing, pull it in and it becomes part of the network you explore.',
    steps: [
      <>Open <Link to="/sources">Add to the graph</Link> and pick a source: Open Targets for drugs and diseases, STRING for genes, or a CSV of your own.</>,
      <>Read what comes back. The count that matters is <b>already in the graph</b>: those are the points where the new material ties into what is there.</>,
      <>Keep it, and the entity turns up in search and in the explorer, marked as added.</>,
      <>Save the file if you want the additions elsewhere. Model scores stay as they were, because they were computed from the original graph.</>,
    ],
  },
  {
    Mark: Disease,
    title: 'Find drugs that might treat a disease',
    blurb: 'The common starting point. You have a condition in mind and want a shortlist worth reading.',
    steps: [
      <>Open <Link to="/predictions">Repurposing</Link> and set the disease filter, for example Alzheimer's disease.</>,
      <>Leave <b>Not already recorded</b> selected, so known treatments are hidden and what is left is new.</>,
      <>Read down the scores. Press <b>Examine</b> on anything that looks worth checking.</>,
      <>Save the ones you want to keep with the star, then export them as a CSV.</>,
    ],
  },
  {
    Mark: Compound,
    title: 'See what else a drug might be good for',
    blurb: 'The same question from the other end: one compound, every disease it scores well against.',
    steps: [
      <>Press <kbd>/</kbd> and type the drug name, for example Doxorubicin.</>,
      <>Its page shows what it connects to and the model's highest scores for it.</>,
      <>Follow any of them through to the pair to see the genes behind the score.</>,
    ],
  },
  {
    Mark: Rank,
    title: 'Decide whether a candidate is worth believing',
    blurb: 'A score on its own means little. These are the two things that tell you how much weight it can carry.',
    steps: [
      <>On any pair, read <b>What they have in common</b>: the genes linked to both. That is evidence you can check.</>,
      <>Open <b>Why this score</b> to see what the model was looking at, and whether it was mostly how well connected each one is.</>,
      <>A pair with many shared genes is a different proposition from one that scores highly on centrality alone.</>,
    ],
  },
  {
    Mark: Query,
    title: 'Ask questions about your own papers',
    blurb: 'Bring a paper in and have it answered against the graph at the same time.',
    steps: [
      <>Drop files into the documents panel on <Link to="/ask">Ask</Link>. They are split, embedded and kept in this browser.</>,
      <>Ask on <Link to="/ask">Ask</Link>. Passages from your files and facts from the graph are both retrieved.</>,
      <>Every claim carries a marker. Open the evidence below the answer and check it.</>,
    ],
  },
  {
    Mark: Lattice,
    title: 'Understand how two things are connected',
    blurb: 'Sometimes the question is not a score but a path through the biology.',
    steps: [
      <>Open either entity in the <Link to="/explorer">Graph explorer</Link>.</>,
      <>Switch the neighbourhood filter to <b>Drugs and diseases</b> to cut the 20,945 genes out of the picture.</>,
      <>Select any node in the drawing to move to it and keep going.</>,
    ],
  },
];

export default function Guide() {
  const g = graph();
  return (
    <div className="page-enter">
      <div className="page-head">
        <h1>What to do here</h1>
        <p>
          This is a research instrument for drug repurposing. It holds {int(g.meta.nodes)} biomedical entities
          and {int(g.meta.edges)} relationships, and a model that has scored all {int(g.meta.compounds * g.meta.diseases)} drug
          and disease pairs. Below are the things people actually come here to do.
        </p>
      </div>

      <Card title="Watch it first, if you prefer" note="Two and a half minutes, recorded in the app, covering every task with the sample data">
        <video
          controls preload="metadata"
          style={{
            width: '100%', aspectRatio: '1600 / 904', display: 'block',
            borderRadius: 'var(--radius)', border: '1px solid var(--rule)', background: 'var(--ink)',
          }}
          src={`${import.meta.env.BASE_URL}walkthrough.mp4`}
        >
          {/* The same words are burned into the frames; this track makes them
              selectable, searchable and available to a screen reader. */}
          <track
            kind="captions" srcLang="en" label="English"
            src={`${import.meta.env.BASE_URL}walkthrough.vtt`}
          />
        </video>
        <p className="note" style={{ marginTop: 12 }}>
          Every click in it is real: the recording drives the live app, so what you see is what you get.
          Subtitles are on the frames, and also as a caption track. Every flow below has a sample to try,
          so nothing needs you to find data first.
        </p>
      </Card>

      <div className="grid" style={{ gap: 12 }}>
        {TASKS.map((task) => (
          <article className="task" key={task.title}>
            <span className="mark"><task.Mark size={21} /></span>
            <div>
              <h3>{task.title}</h3>
              <p>{task.blurb}</p>
              <ol className="steps">
                {task.steps.map((s, i) => <li key={i}>{s}</li>)}
              </ol>
            </div>
          </article>
        ))}
      </div>

      <div className="grid cols-2">
        <Card title="Getting around">
          <table>
            <tbody>
              <tr><td><kbd>/</kbd></td><td>Go anywhere: a page, or any of the {int(g.meta.nodes)} entities</td></tr>
              <tr><td><kbd>esc</kbd></td><td>Close whatever is open</td></tr>
              <tr><td><span className="row" style={{ gap: 6 }}><Star size={14} />star</span></td><td>Set a pair aside; saved pairs export as a CSV</td></tr>
              <tr><td><span className="row" style={{ gap: 6 }}><Readout size={14} />marks</span></td>
                  <td>
                    <span className="row" style={{ gap: 12 }}>
                      <span className="row" style={{ gap: 5 }}><Compound size={14} className="k-Compound" />drug</span>
                      <span className="row" style={{ gap: 5 }}><Disease size={14} className="k-Disease" />disease</span>
                      <span className="row" style={{ gap: 5 }}><Lattice size={14} />gene</span>
                    </span>
                  </td></tr>
            </tbody>
          </table>
        </Card>

        <Card title="Before you rely on anything">
          <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--muted)', fontSize: 14, lineHeight: 1.6 }}>
            <li>A score ranks how much a pair <i>resembles</i> known treatments. It is not evidence a drug works.</li>
            <li>Well-studied drugs and diseases have more edges, and the model can see that, so famous names float up.</li>
            <li>The graph is Hetionet v1.0, a 2017 snapshot. Recent drugs are missing.</li>
            <li>Answers on the Ask page are generated. The markers are there so you can check each claim.</li>
          </ul>
          <p style={{ marginTop: 12 }}>
            <Link className="btn small" to="/methods"><Flask size={14} />The full method and its limits</Link>
          </p>
        </Card>
      </div>

      <Card title="Where things live">
        <table>
          <thead><tr><th style={{ width: 170 }}>Page</th><th>What it is for</th></tr></thead>
          <tbody>
            {[
              [Readout, 'Overview', '/', 'The leading candidates the graph does not already record, on one shared scale.'],
              [Rank, 'Repurposing', '/predictions', 'Every pair. Filter to one drug or disease, set a floor, and open any pair for its evidence.'],
              [Lattice, 'Graph explorer', '/explorer', 'Any entity: its neighbourhood in flat or three-dimensional view, its measures, and the model\u2019s top scores for it.'],
              [Intake, 'Add to the graph', '/sources', 'Pull entities and relationships from Open Targets into the network, after reading what they bring.'],
              [Page, 'Documents', '/ask', 'Papers and notes you add, beside the questions. Their text stays in this browser.'],
              [Query, 'Ask', '/ask', 'Questions answered from your documents and the graph together, with citations.'],
              [Flask, 'Methods', '/methods', 'The data, the model\u2019s scores, what it cannot tell you, and the Gemini key.'],
            ].map(([Mark, name, to, what]) => (
              <tr key={to}>
                <td><Link className="row" style={{ gap: 7 }} to={to}><Mark size={15} />{name}</Link></td>
                <td style={{ color: 'var(--muted)' }}>{what}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
