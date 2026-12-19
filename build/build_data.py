"""Turn the Hetionet CSV exports into compact binary artifacts the browser can read directly.

v1 loaded 20 MB of CSV into a Render dyno on every cold start. v2 precomputes
everything here, so the app only ever fetches static files from a CDN and, for
neighbours, a byte range of one file.

Outputs (all in public/data):
  meta.json        counts, kinds, metaedges, model report, build time
  nodes.bin        per node: kind, degrees, pagerank, betweenness, eigenvector, clustering, louvain
  names.json       node names and ids, in node-index order
  adj_offsets.bin  uint32[n+1], the CSR row offsets into adj.bin
  adj.bin          uint32 per incident edge: neighbour << 8 | metaedge << 1 | direction
  predictions.bin  uint16 per compound-disease pair, probability * 65535, compound-major
  pairs.json       compound and disease node indices, in prediction order, plus known pairs
"""
import csv, json, struct, sys, time, hashlib
from pathlib import Path
import numpy as np

SRC = Path(sys.argv[1] if len(sys.argv) > 1 else r"E:\BS DS Batch 2023\Semester 6\Artificial Intelligence S6 2026\Project\All Combined - Original")
OUT = Path(__file__).resolve().parent.parent / "public" / "data"
OUT.mkdir(parents=True, exist_ok=True)

KINDS = ["Compound", "Disease", "Gene"]
# Hetionet metaedge abbreviations, spelled out so the interface never shows a code alone.
METAEDGE_LABEL = {
    "CtD": "treats", "CpD": "palliates", "CdG": "downregulates", "CuG": "upregulates",
    "CbG": "binds", "CrC": "resembles", "DaG": "associates", "DdG": "downregulates",
    "DuG": "upregulates", "DrD": "resembles", "DlA": "localizes", "GiG": "interacts",
    "GcG": "covaries", "Gr>G": "regulates", "AeG": "expresses", "AuG": "upregulates",
    "AdG": "downregulates", "CcSE": "causes", "PCiC": "includes", "GpBP": "participates",
    "GpCC": "participates", "GpMF": "participates", "GpPW": "participates",
}
ENDPOINTS = {"C": "Compound", "D": "Disease", "G": "Gene", "A": "Anatomy"}


def log(*a):
    print("[build]", *a, flush=True)


def main():
    t0 = time.time()
    log("reading nodes")
    ids, names, kinds, outd, ind = [], [], [], [], []
    with open(SRC / "neo4j_nodes.csv", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            ids.append(r["id"]); names.append(r["name"]); kinds.append(KINDS.index(r["kind"]))
            outd.append(int(r["out_degree"])); ind.append(int(r["in_degree"]))
    n = len(ids)
    index = {v: i for i, v in enumerate(ids)}
    log(f"{n} nodes")

    log("reading metrics")
    met = {k: np.zeros(n, dtype=np.float32) for k in ("pagerank", "betweenness", "eigenvector", "clustering")}
    louvain = np.zeros(n, dtype=np.uint32)
    seen = 0
    with open(SRC / "graph_metrics.csv", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            i = index.get(r["id"])
            if i is None:
                continue
            seen += 1
            for k in met:
                met[k][i] = float(r[k])
            louvain[i] = int(r["louvain"])
    log(f"metrics for {seen} nodes")

    log("reading edges")
    src, tgt, met_id = [], [], []
    metaedges = []
    mindex = {}
    with open(SRC / "neo4j_edges.csv", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            a, b = index.get(r["source"]), index.get(r["target"])
            if a is None or b is None:
                continue
            m = r["metaedge"]
            if m not in mindex:
                mindex[m] = len(metaedges); metaedges.append(m)
            src.append(a); tgt.append(b); met_id.append(mindex[m])
    src = np.array(src, dtype=np.uint32); tgt = np.array(tgt, dtype=np.uint32)
    met_id = np.array(met_id, dtype=np.uint32)
    e = len(src)
    log(f"{e} edges, {len(metaedges)} kinds")
    if n > 0xFFFFFF or len(metaedges) > 127:
        raise SystemExit("packing assumes < 16.7M nodes and < 128 metaedge types")

    # CSR over both directions: every edge appears on each endpoint's row.
    log("building adjacency")
    row = np.concatenate([src, tgt])
    col = np.concatenate([tgt, src])
    mm = np.concatenate([met_id, met_id])
    direction = np.concatenate([np.zeros(e, np.uint32), np.ones(e, np.uint32)])  # 1 = the edge points at me
    order = np.argsort(row, kind="stable")
    row, col, mm, direction = row[order], col[order], mm[order], direction[order]
    counts = np.bincount(row, minlength=n)
    offsets = np.zeros(n + 1, dtype=np.uint32)
    np.cumsum(counts, out=offsets[1:])
    packed = (col << 8) | (mm << 1) | direction
    (OUT / "adj.bin").write_bytes(packed.astype("<u4").tobytes())
    (OUT / "adj_offsets.bin").write_bytes(offsets.astype("<u4").tobytes())
    log(f"adj.bin {len(packed)*4/1e6:.1f} MB")

    # One record per node, read in the browser as typed array views over one buffer.
    # Four-byte fields first, so the browser can make typed-array views without copying.
    nodes = bytearray()
    nodes += np.array(outd, dtype=np.uint32).astype("<u4").tobytes()
    nodes += np.array(ind, dtype=np.uint32).astype("<u4").tobytes()
    for k in ("pagerank", "betweenness", "eigenvector", "clustering"):
        nodes += met[k].astype("<f4").tobytes()
    nodes += louvain.astype("<u4").tobytes()
    nodes += np.array(kinds, dtype=np.uint8).tobytes()
    (OUT / "nodes.bin").write_bytes(bytes(nodes))

    (OUT / "names.json").write_text(json.dumps({"ids": ids, "names": names}, separators=(",", ":")), encoding="utf-8")

    compounds = [i for i in range(n) if kinds[i] == 0]
    diseases = [i for i in range(n) if kinds[i] == 1]
    log(f"{len(compounds)} compounds x {len(diseases)} diseases = {len(compounds)*len(diseases)} pairs")

    known = set()
    treats = mindex.get("CtD")
    if treats is not None:
        for a, b, m in zip(src.tolist(), tgt.tolist(), met_id.tolist()):
            if m == treats:
                known.add((a, b))
    log(f"{len(known)} known treats edges")

    probs, report = train_and_score(SRC, index, met, louvain, outd, ind, compounds, diseases)
    (OUT / "predictions.bin").write_bytes(probs.astype("<u2").tobytes())
    (OUT / "pairs.json").write_text(json.dumps({
        "compounds": compounds, "diseases": diseases,
        "known": sorted(f"{a}:{b}" for a, b in known),
    }, separators=(",", ":")), encoding="utf-8")

    meta = {
        "built": time.strftime("%Y-%m-%d"),
        "source": "Hetionet v1.0 subset, exported from Neo4j",
        "nodes": n, "edges": e,
        "kinds": KINDS,
        "kindCounts": {KINDS[k]: int(sum(1 for x in kinds if x == k)) for k in range(len(KINDS))},
        "metaedges": [{
            "code": m,
            "label": METAEDGE_LABEL.get(m, m),
            "from": ENDPOINTS.get(m[0], m[0]),
            "to": ENDPOINTS.get(m[-1], m[-1]),
            "count": int((met_id == i).sum()),
        } for i, m in enumerate(metaedges)],
        "compounds": len(compounds), "diseases": len(diseases),
        "knownPairs": len(known),
        "model": report,
        "files": {f.name: f.stat().st_size for f in sorted(OUT.iterdir()) if f.is_file()},
    }
    (OUT / "meta.json").write_text(json.dumps(meta, indent=1), encoding="utf-8")
    log(f"done in {time.time()-t0:.1f}s; total {sum(meta['files'].values())/1e6:.1f} MB")


def train_and_score(src_dir, index, met, louvain, outd, ind, compounds, diseases):
    """Train the graph-feature Random Forest, then score every compound-disease pair.

    Same features and hyper-parameters as v1, so the numbers stay comparable; the
    difference is that v2 scores all pairs once here instead of on request.
    """
    from sklearn.ensemble import RandomForestClassifier
    from sklearn.model_selection import train_test_split, cross_val_score
    from sklearn.metrics import accuracy_score, precision_score, recall_score, f1_score, roc_auc_score

    log("training model")
    rows, labels = [], []
    with open(src_dir / "baseline_ml_dataset.csv", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            a, b = index.get(r["source"]), index.get(r["target"])
            if a is None or b is None:
                continue
            rows.append((a, b)); labels.append(int(r["label"]))
    y = np.array(labels)
    A = np.array([a for a, _ in rows]); B = np.array([b for _, b in rows])

    def feats(a, b):
        return np.column_stack([
            np.asarray(outd)[a], np.asarray(ind)[a], np.asarray(outd)[b], np.asarray(ind)[b],
            met["pagerank"][a], met["pagerank"][b],
            met["betweenness"][a], met["betweenness"][b],
            met["eigenvector"][a], met["eigenvector"][b],
            met["clustering"][a], met["clustering"][b],
            (louvain[a] == louvain[b]).astype(np.float32),
        ]).astype(np.float32)

    FEATURES = ["compound_out_degree", "compound_in_degree", "disease_out_degree", "disease_in_degree",
                "compound_pagerank", "disease_pagerank", "compound_betweenness", "disease_betweenness",
                "compound_eigenvector", "disease_eigenvector", "compound_clustering", "disease_clustering",
                "same_louvain_community"]
    X = feats(A, B)
    base_cols = [0, 1, 2, 3]
    params = dict(bootstrap=True, criterion="entropy", max_depth=10, max_features="sqrt",
                  min_samples_leaf=1, min_samples_split=10, n_estimators=200)

    Xtr, Xte, ytr, yte = train_test_split(X, y, test_size=0.2, random_state=42, stratify=y)
    report = {"features": FEATURES, "params": params, "trainSize": int(len(ytr)), "testSize": int(len(yte)), "models": []}
    for label, cols, p in (("Degrees only", base_cols, dict(n_estimators=100, random_state=42)),
                           ("Graph features", list(range(len(FEATURES))), dict(n_estimators=100, random_state=42)),
                           ("Graph features, tuned", list(range(len(FEATURES))), dict(random_state=42, **params))):
        m = RandomForestClassifier(n_jobs=-1, **p).fit(Xtr[:, cols], ytr)
        pr = m.predict(Xte[:, cols]); pp = m.predict_proba(Xte[:, cols])[:, 1]
        cv = cross_val_score(RandomForestClassifier(n_jobs=-1, **p), X[:, cols], y, cv=5, scoring="roc_auc")
        report["models"].append({
            "name": label,
            "accuracy": float(accuracy_score(yte, pr)), "precision": float(precision_score(yte, pr)),
            "recall": float(recall_score(yte, pr)), "f1": float(f1_score(yte, pr)),
            "rocAuc": float(roc_auc_score(yte, pp)),
            "cvRocAucMean": float(cv.mean()), "cvRocAucStd": float(cv.std()),
        })
        log(f"  {label}: ROC-AUC {roc_auc_score(yte, pp):.3f}, CV {cv.mean():.3f}+-{cv.std():.3f}")
        final = m
    report["importances"] = sorted(
        [{"feature": f, "importance": float(v)} for f, v in zip(FEATURES, final.feature_importances_)],
        key=lambda d: -d["importance"])

    log("scoring every pair")
    out = np.zeros(len(compounds) * len(diseases), dtype=np.uint16)
    D = np.array(diseases)
    for i, c in enumerate(compounds):
        Xc = feats(np.full(len(D), c), D)
        p = final.predict_proba(Xc)[:, 1]
        out[i*len(D):(i+1)*len(D)] = np.round(p * 65535).astype(np.uint16)
    log(f"scored {len(out)} pairs")
    return out, report


if __name__ == "__main__":
    main()
