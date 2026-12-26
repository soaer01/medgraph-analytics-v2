# MedGraph-Analytics v2

Rank new uses for existing drugs across a biomedical knowledge graph, and ask questions that are answered from your own documents and the graph together.

**22,634 entities · 562,106 relationships · 212,624 drug–disease pairs scored**

![Pages: overview, repurposing, graph explorer, documents, ask, methods](docs/banner.svg)

---

## A tour

[**Watch the walkthrough**](public/walkthrough.mp4) — three minutes, recorded in the running app with subtitles on every step: the network behind every page finding a candidate, reading and ranking pairs, reaching two hops out in three dimensions with genes switched off, fetching an entity from Open Targets, importing a CSV, and asking a question that takes a second pass, with every claim's marker opening its source. Every click in it actually happened; nothing is staged.

It is built from the running app rather than shot by hand, so it can be rebuilt whenever the interface changes:

```bash
npm run dev                             # in one terminal
node build/capture_walkthrough.mjs [url]   # drives the app, records every frame + cues
python build/make_walkthrough_video.py      # encodes public/walkthrough.mp4 and walkthrough.vtt
```

## Samples to try

Two files ship with the app, and each has a button next to the thing it is for, so none of the flows need you to find data first.

| File | Where | What it shows |
|---|---|---|
| `public/samples/relationships.csv` | Add to the graph | Twelve relationships across all four types, some landing on entities the graph already has |
| `public/samples/reading-note.md` | Ask | A short note on repurposing metformin, enough to ask questions against |

## What it does

| Page | What you get |
|---|---|
| **Overview** | The highest-scoring drug–disease pairs the graph does not already record, on a shared 0–1 scale with the decision threshold marked. |
| **Repurposing** | Every pair, filterable by drug or disease, with a score histogram. Open any pair to see the genes it shares with the disease — the evidence behind the score. |
| **Graph explorer** | Any of the 22,634 entities and its neighbourhood out to one, two or three hops, drawn flat or as shells in three dimensions. Toggle drugs, diseases and genes; entities reached through hidden ones keep a dashed line. |
| **Add to the graph** | Pull entities and relationships from the Open Targets Platform into the network, after reading what each one brings. |
| **Ask** | Questions answered from facts read out of the graph *and* passages from documents you drop beside the conversation, with a marker on every claim that opens its source. When a first answer leans on entities the evidence never covered, or the question asks how things connect, more evidence is read and a second call writes the final answer. |
| **Methods** | The data, the model's scores with cross-validation, what it cannot tell you, and how the app runs. |

## Why v2 is faster than v1

Version 1 was a FastAPI service plus a Streamlit interface on a free dyno. It parsed 20 MB of CSV on every cold start, and the host put it to sleep when nobody visited — so the first visitor after a quiet hour waited about a minute.

Version 2 moves all of that into the build:

- **Every pair is scored once, at build time.** All 212,624 of them, quantised to `uint16`, which is a 425 KB file. Ranking is then a sort over an array already in memory.
- **The graph ships as binary.** Degrees, four centrality measures and the community for all 22,634 nodes pack into 656 KB that the browser reads as typed arrays with no parsing.
- **Neighbours are read by byte range.** The adjacency list is a 4.5 MB CSR file. Opening a node fetches only that node's slice with an HTTP `Range` request, straight from the CDN. There is no API to call and nothing to wake. (If a host ignores `Range`, the app falls back to fetching the file once.)
- **Only two functions remain,** and both just forward a request to Google so the API key is never exposed. They hold no state.

The graph is ready in roughly 150 ms after the files are cached, and searching, ranking and neighbour lookups all run locally.

## Extending the graph

Hetionet v1.0 dates from 2017, so anything newer is simply absent. Rather than ship a stale graph and say nothing, the app can grow it.

There are three ways in, on the **Add to the graph** page:

| Source | Brings | Licence |
|---|---|---|
| [Open Targets Platform](https://platform.opentargets.org) | Drugs, diseases and genes, with mechanisms, indications and scored associations | CC0 |
| [STRING](https://string-db.org) | Protein–protein interactions, scored by evidence strength | CC BY 4.0 |
| A CSV or TSV of your own | Anything, including data that is in no public database | yours |

Neither API needs a key and both allow browser requests. Fetching an entity returns a parcel:

| Open Targets gives | Becomes |
|---|---|
| Drug → mechanisms of action | Compound–Gene (binds) |
| Drug → indications | Compound–Disease (treats) |
| Disease → associated targets | Disease–Gene (associates) |
| Gene → associated diseases, interactions | Gene–Disease, Gene–Gene |

Each maps onto a relationship type the graph already has, so added links are first-class rather than a parallel category. STRING contributes to `GiG`, the gene–gene interactions that make up the largest share of the original graph.

A file needs a first row naming `from`, `relationship` and `to`, plus an optional `score`. The relationship word decides what each end must be, so no row needs a kind:

```csv
from,relationship,to,score
Metformin,treats,Alzheimer's disease,0.72
TP53,interacts,MDM2,0.99
Ibuprofen,binds,PTGS2,
```

It understands treats, palliates, binds, targets, upregulates, downregulates, associates, interacts, covaries, regulates and resembles. Rows it cannot read are reported rather than dropped quietly.

The preview separates what is new from what lands on entities the snapshot already holds, matched by name. That split is the number worth reading. Fetching semaglutide from Open Targets brings 75 relationships, of which 10 touch entities already present; fetching APOE from STRING brings 25 interactions where every entity is already there, which lays current evidence straight onto the existing network — those are where the new material ties into the existing network. An addition with no such links will sit on its own, and the preview says so.

Additions live in IndexedDB as a layer over the snapshot, never merged into it. They appear in search and in the explorer, marked as added, and can be saved to a file or removed. Two things deliberately do not change:

- **Added entities have no centrality.** PageRank, betweenness and the rest were computed once over the original graph.
- **No model score moves.** All 212,624 were precomputed from those same measures, so a score is always a statement about the 2017 graph, whatever sits on top of it.

## Seeing the graph in three dimensions

A flat drawing of a dense neighbourhood stacks unrelated entities on top of each other, and a crossing is indistinguishable from a connection. The explorer's **Depth** view runs the force layout in three dimensions and renders it to a canvas with perspective, so nearer entities are larger and sharper and distant ones recede.

Depth on a flat screen comes from parallax, so there is a slow drift and you can drag to turn it; without that, a still 3D projection is just a messier 2D picture. The drift stops while you drag and while you hover, so a label is never a moving target, and does not run at all when the system asks for reduced motion. Arrow keys turn the view, plus and minus zoom, and `0` resets it, so the view is not mouse-only. No 3D library: the layout, projection and hit-testing are about 250 lines, which keeps the first load small.

## Light and dark

Both themes are chosen rather than generated. The dark one lifts its surfaces in steps from the canvas instead of inverting the light scale, pulls the hues back so nothing glows, and lifts the instrument teal several steps because the printed one is unreadable on a dark page. Every text, mark and control border on all eight pages clears WCAG AA against its own surface in both.

The choice is resolved before React mounts, so the page never flashes the wrong one, and it follows the system until you pick a side.

## Asking questions

A question retrieves two kinds of evidence at once:

1. **Passages** from your documents — embedded with `gemini-embedding-2` at 768 dimensions, stored in IndexedDB, ranked by cosine similarity in the browser.
2. **Graph facts** — any drug or disease named in the question is matched against the graph, and its edges, centrality and model ranking are pulled in as text.

Both go to `gemini-flash-latest` with instructions to cite each claim as `[D1]` or `[G2]`. Every piece of evidence is shown under the answer, so a claim can be traced to the passage or the graph fact behind it.

A busy model is retried and then tried against another the key can reach, and whatever is left over is reported for what it is: a spent quota, an overloaded model and a rejected key lead to different next steps, so they are not all called a refusal. `GET /api/health?probe=1` times a one-word call against each candidate when something looks wrong.

Documents never leave your browser. Only the text of each chunk is sent once, to turn it into numbers for search.

## Keeping it quick

Three things were slow enough to notice, and each was measured before and after rather than guessed at.

**Ranking took 440 ms.** Finding the top pairs built an object for all 211,869 candidates and sorted the lot, which the overview paid on load and the filters paid on every change. It now keeps a bounded best-of list and skips anything that cannot displace what it already holds: **12 ms**, and the results are identical to the full sort, which is checked against brute force for several limits and filters.

**Opening an entity fired forty requests before drawing anything.** Links between neighbours each need that neighbour's own slice of the adjacency file. Fetching them all up front meant the picture waited on every round trip. The view now draws from the one request it already has and fills in the links as they arrive, with a bounded number of extra fetches.

**Matching an incoming record scanned every name.** A parcel calls that for each entity it carries, so fetching one record from Open Targets meant well over a million string comparisons. It builds an index once instead.

Beyond that the shape of the app does the work: the graph is static binary read as typed arrays, neighbours come from byte ranges, and the data files are immutable with a year-long cache, so a second visit starts from disk.

## Running it

```bash
npm install
npm run data     # builds public/data from the Hetionet CSV exports (~3 min)
npm run dev      # http://localhost:5178
```

`npm run data` reads the CSV exports. Point it somewhere else with an argument:

```bash
python build/build_data.py "path/to/csv/exports"
```

It expects `neo4j_nodes.csv`, `neo4j_edges.csv`, `graph_metrics.csv` and `baseline_ml_dataset.csv`. The generated files land in `public/data`.

```bash
npm test         # checks the chunking rules
npm run build    # production build into dist/
```

### The Gemini key

Everything except the **Ask** page works without one. For answers and embeddings, either:

- set `GEMINI_API_KEY` on the deployment, and nobody needs their own; or
- leave it unset, and each visitor pastes a free key from [aistudio.google.com/apikey](https://aistudio.google.com/apikey) on the Methods page. It stays in their browser.

## Deploying

Both hosts serve the static files from a CDN and the two functions on demand, which is what keeps it inside a free plan and awake.

**Vercel** — `vercel.json` is set up; the functions in `api/` run on the Edge runtime.

```bash
vercel deploy --prod
```

**Netlify** — `netlify.toml` is set up; `netlify/functions/` re-exports the same handlers at the same paths.

```bash
netlify deploy --prod
```

Set `GEMINI_API_KEY` in the project's environment variables if you want answers to work without each visitor supplying a key.

## How it is put together

```
build/build_data.py   CSVs to binary: graph, metrics, trained model, every pair scored
shared/gemini.js      the one Gemini client, used by both hosts
api/                  Vercel Edge functions: chat, embed, health
netlify/functions/    the same handlers, Netlify's layout
src/lib/graph.js      typed-array views, range requests, search, ranking
src/lib/overlay.js    entities and relationships added after the snapshot
src/lib/sources.js    Open Targets client: search, fetch, build a reviewable parcel
src/lib/rag.js        reading files, chunking, retrieval over documents and graph
src/lib/store.js      IndexedDB for documents and vectors
src/pages/            the six pages
test/                 chunking checks
```

## The model

A Random Forest over graph structure, trained on the 755 drug–disease treatment edges in Hetionet against the same number of pairs with no such edge.

| Features | ROC-AUC | 5-fold CV | Accuracy | Precision | Recall |
|---|---|---|---|---|---|
| Degrees only | 0.912 | 0.887 ± 0.003 | 0.838 | 0.812 | 0.828 |
| Graph features | 0.929 | 0.919 ± 0.011 | 0.851 | 0.849 | 0.854 |
| Graph features, tuned | 0.929 | 0.919 ± 0.011 | 0.848 | 0.830 | 0.874 |

Adding centrality and community features to plain edge counts is worth about 0.017 ROC-AUC. Tuning on top of that changed almost nothing.

## What it cannot tell you

- **A score is a ranking, not a finding.** It says a pair resembles known treatments in graph structure. It is not evidence that a drug works.
- **Popularity leaks in.** Well-studied drugs and well-studied diseases have more edges, and the model can see that. Expect famous names near the top.
- **Negatives are assumed.** Pairs with no treatment edge were treated as non-treatments in training. Some are simply untested.
- **The graph is a snapshot.** Hetionet v1.0 dates from 2017.
- **Answers are generated.** The assistant reads the retrieved evidence, but language models still make mistakes. The markers are there so you can check each claim.

This is a research tool. It is not medical advice.

## Credits

Graph data from [Hetionet](https://het.io) (Himmelstein et al., CC0). Centrality and communities computed with the Neo4j Graph Data Science library. Built by [Mian Afzal Saeed](https://www.linkedin.com/in/afzal-phoenix-soaer).
