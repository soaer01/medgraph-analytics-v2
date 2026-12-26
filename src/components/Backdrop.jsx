import { useEffect, useRef } from 'react';
import { onTheme, token, tokenAlpha } from '../lib/theme.js';
import { graph, node, rankPairs } from '../lib/graph.js';

/**
 * The page's backdrop: a small biomedical network turning slowly in depth.
 *
 * Compounds, genes and diseases float at different distances, the near ones
 * drifting faster than the far ones, so the depth reads without any
 * explanation. Every few seconds the network acts out what the app is for: a
 * compound sends a pulse through the genes it touches to a disease it has never
 * been linked to, and a dashed candidate link draws in, the same dashed line
 * the interface uses everywhere for a link the graph does not record. The label
 * on it is one of the model's real top candidates.
 *
 * It sits behind the content, never takes the pointer, pauses when the tab is
 * hidden, and is a single still frame for anyone who prefers reduced motion.
 */

const CYCLE = 7.5;          // seconds between discoveries
const SEG = 0.42;           // seconds a pulse takes per link
const CAMERA = 3.4;

// A small seeded generator, so the network is the same on every visit.
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function makeNetwork(small) {
  const rand = rng(20261226);
  const count = { Gene: small ? 28 : 46, Compound: small ? 7 : 12, Disease: small ? 5 : 8 };
  const nodes = [];
  for (const [kind, n] of Object.entries(count)) {
    for (let i = 0; i < n; i++) {
      // Genes fill the middle; compounds and diseases sit further out, the way
      // the real graph has a dense core of genes between drugs and conditions.
      const spread = kind === 'Gene' ? 1 : 1.25;
      nodes.push({
        kind,
        x: (rand() * 2 - 1) * 1.7 * spread,
        y: (rand() * 2 - 1) * 0.95 * spread,
        z: (rand() * 2 - 1) * 1.1,
        phase: rand() * Math.PI * 2,
        bob: 0.035 + rand() * 0.05,
        speed: 0.35 + rand() * 0.9,
      });
    }
  }
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const genes = nodes.map((n, i) => i).filter((i) => nodes[i].kind === 'Gene');
  const links = new Map();
  const add = (a, b, kind = 'link') => { const k = a < b ? `${a}:${b}` : `${b}:${a}`; if (!links.has(k)) links.set(k, { a, b, kind }); };
  nodes.forEach((n, i) => {
    const near = genes.filter((g) => g !== i).sort((p, q) => dist(n, nodes[p]) - dist(n, nodes[q]));
    near.slice(0, n.kind === 'Gene' ? 2 : 3).forEach((g) => add(i, g));
  });
  // A few drugs already treat a disease: solid links the discovery never reuses.
  const compounds = nodes.map((n, i) => i).filter((i) => nodes[i].kind === 'Compound');
  const diseases = nodes.map((n, i) => i).filter((i) => nodes[i].kind === 'Disease');
  compounds.slice(0, 3).forEach((c, k) => add(c, diseases[k % diseases.length], 'treats'));

  const adj = nodes.map(() => []);
  for (const { a, b } of links.values()) { adj[a].push(b); adj[b].push(a); }
  return { nodes, links: [...links.values()], adj, compounds, diseases };
}

/** A path from a compound through genes to a disease it is not linked to. */
function findDiscovery(net, rand, open = () => true) {
  let fallback = null;
  for (let tries = 0; tries < 40; tries++) {
    const c = net.compounds[Math.floor(rand() * net.compounds.length)];
    const prev = new Map([[c, -1]]);
    const queue = [c];
    let goal = null;
    while (queue.length && goal == null) {
      const at = queue.shift();
      for (const nb of net.adj[at].sort(() => rand() - 0.5)) {
        if (prev.has(nb)) continue;
        const kind = net.nodes[nb].kind;
        if (kind === 'Compound') continue;
        prev.set(nb, at);
        if (kind === 'Disease') {
          if (!net.adj[c].includes(nb) && prev.size > 3) { goal = nb; break; }
          continue;
        }
        queue.push(nb);
      }
    }
    if (goal == null) continue;
    const path = [];
    for (let k = goal; k !== -1; k = prev.get(k)) path.unshift(k);
    if (path.length < 3 || path.length > 6) continue;
    if (open(path[0]) && open(path.at(-1))) return path;
    fallback ??= path;
  }
  return fallback;
}

let palette = null;
const readPalette = () => (palette ??= {
  Compound: token('--compound', '#0B6E8C'),
  Disease: token('--disease', '#A83D14'),
  Gene: token('--gene', '#74909C'),
  edge: tokenAlpha('--gene', 1, '#74909C'),
  primary: token('--primary', '#0B5563'),
  glow: tokenAlpha('--primary', 0.22, '#0B5563'),
  ink: token('--muted', '#44555E'),
  paper: token('--paper', '#F4F7F8'),
  dark: document.documentElement.dataset.theme === 'dark',
});
onTheme(() => { palette = null; });

export default function Backdrop({ route }) {
  const canvas = useRef(null);
  const kick = useRef({ at: -10, dir: 1 });

  // A change of page swings the camera, so moving between pages feels like
  // moving around one object rather than swapping screens.
  useEffect(() => {
    kick.current = { at: performance.now() / 1000, dir: kick.current.dir * -1 };
  }, [route]);

  useEffect(() => {
    const c = canvas.current;
    const ctx = c.getContext('2d');
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const small = window.innerWidth < 760;
    const net = makeNetwork(small);
    const rand = rng(7);
    let w = 0, h = 0, raf = 0, last = 0;
    const pointer = { x: 0, y: 0, tx: 0, ty: 0 };

    // Real candidates for the label, read once the graph is in memory.
    let candidates = [];
    try {
      if (graph()) {
        candidates = rankPairs({ limit: 24 }).map((p) => ({
          text: `${node(p.compound).name} for ${node(p.disease).name}`,
          score: (p.raw / 65535).toFixed(2),
        }));
      }
    } catch { /* the graph is not loaded: the discovery simply goes unlabelled */ }

    let discovery = null;
    let nextAt = 1.6;
    let picked = 0;

    const resize = () => {
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      w = window.innerWidth; h = window.innerHeight;
      c.width = w * dpr; c.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const onResize = () => { resize(); if (still) start(); };
    window.addEventListener('resize', onResize);
    const onMove = (e) => { pointer.tx = (e.clientX / w) * 2 - 1; pointer.ty = (e.clientY / h) * 2 - 1; };
    window.addEventListener('pointermove', onMove, { passive: true });

    const frame = (ms) => {
      const t = ms / 1000;
      // About 40 frames a second is plenty for something this slow.
      if (!still && ms - last < 24) { raf = requestAnimationFrame(frame); return; }
      last = ms;
      const pal = readPalette();
      pointer.x += (pointer.tx - pointer.x) * 0.04;
      pointer.y += (pointer.ty - pointer.y) * 0.04;

      // Camera: a slow turn, a lean toward the pointer, and the swing on a page change.
      const since = t - kick.current.at;
      const swing = since < 1.6 ? Math.sin((since / 1.6) * Math.PI) * 0.55 * kick.current.dir : 0;
      const dolly = since < 1.6 ? 1 + Math.sin((since / 1.6) * Math.PI) * 0.06 : 1;
      const yaw = (still ? 0.5 : t * 0.045) + pointer.x * 0.16 + swing;
      const pitch = -0.12 + pointer.y * 0.09;
      const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
      const scale = Math.max(w, h * 1.4) * 0.3 * dolly;
      const scroll = window.scrollY;

      const pts = net.nodes.map((n) => {
        // Each entity floats on its own; nearer layers move faster, which is
        // most of what makes a flat canvas read as deep.
        const drift = still ? 0 : Math.sin(t * n.speed * 0.6 + n.phase) * n.bob;
        const x = n.x, y = n.y + drift, z = n.z + (still ? 0 : Math.cos(t * n.speed * 0.4 + n.phase) * n.bob * 0.6);
        const x1 = x * cy - z * sy, z1 = x * sy + z * cy;
        const y1 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;
        const d = CAMERA / (CAMERA + z2);
        return { sx: w * 0.58 + x1 * scale * d, sy: h * 0.48 + y1 * scale * d - scroll * 0.06 * d, d, z: z2, n };
      });

      // The discovery, when one is running.
      if (!still && t > nextAt && !discovery) {
        // Prefer a drug and a disease that sit in open space, not under a
        // panel, so the moment is seen rather than played behind the content.
        const open = (i) => {
          const p = pts[i];
          if (p.sx < 8 || p.sy < 8 || p.sx > w - 8 || p.sy > h - 8) return false;
          return !document.elementsFromPoint(p.sx, p.sy).some((el) => el.closest?.('.card, .route, .turn, .library, .ask-start, .rail, .composer, input, h1, p, table'));
        };
        const path = findDiscovery(net, rand, open);
        if (path) discovery = { path, start: t, label: candidates.length ? candidates[picked++ % candidates.length] : null };
        nextAt = t + CYCLE;
      }
      let lit = null, litLinks = null, pulse = null, arc = 0, fade = 1, ring = null;
      if (discovery) {
        const { path, start } = discovery;
        const e = t - start;
        const travel = (path.length - 1) * SEG;
        const done = 0.5 + travel;
        lit = new Set(); litLinks = new Set();
        const reached = Math.max(0, Math.min(path.length - 1, Math.floor((e - 0.5) / SEG) + 1));
        for (let k = 0; k <= reached && e > 0; k++) lit.add(path[k]);
        for (let k = 1; k <= reached; k++) litLinks.add(`${Math.min(path[k - 1], path[k])}:${Math.max(path[k - 1], path[k])}`);
        if (e < 0.5) ring = { i: path[0], p: e / 0.5 };
        else if (e < done) {
          const s = (e - 0.5) / SEG;
          const k = Math.min(path.length - 2, Math.floor(s));
          const f = s - k;
          const a = pts[path[k]], b = pts[path[k + 1]];
          pulse = { x: a.sx + (b.sx - a.sx) * f, y: a.sy + (b.sy - a.sy) * f };
        } else {
          arc = Math.min(1, (e - done) / 0.9);
          if (e - done < 0.7) ring = { i: path.at(-1), p: (e - done) / 0.7 };
        }
        fade = e > done + 3.4 ? Math.max(0, 1 - (e - done - 3.4) / 0.9) : 1;
        if (e > done + 4.3) discovery = null;
        c.dataset.discovery = discovery ? 'running' : 'idle';
      }

      ctx.clearRect(0, 0, w, h);
      const fog = (p) => Math.max(0.18, Math.min(1, (p.d - 0.62) * 2.2));

      for (const l of net.links) {
        const a = pts[l.a], b = pts[l.b];
        const key = `${Math.min(l.a, l.b)}:${Math.max(l.a, l.b)}`;
        const on = litLinks?.has(key);
        ctx.globalAlpha = on ? 0.85 * fade : (l.kind === 'treats' ? 0.34 : 0.22) * fog({ d: (a.d + b.d) / 2 });
        ctx.strokeStyle = on ? pal.primary : pal.edge;
        ctx.lineWidth = on ? 1.8 : 1;
        ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
      }

      // The candidate link, drawn in as a dashed curve.
      if (discovery && arc > 0) {
        const a = pts[discovery.path[0]], b = pts[discovery.path.at(-1)];
        const mx = (a.sx + b.sx) / 2, my = (a.sy + b.sy) / 2 - Math.hypot(b.sx - a.sx, b.sy - a.sy) * 0.28;
        ctx.globalAlpha = 0.95 * fade;
        ctx.strokeStyle = pal.primary;
        ctx.lineWidth = 1.8;
        ctx.setLineDash([5, 5]);
        ctx.lineDashOffset = -t * 18;
        ctx.beginPath();
        // Draw only the part of the curve that has "arrived".
        const steps = 32;
        for (let s = 0; s <= steps * arc; s++) {
          const u = s / steps;
          const x = (1 - u) ** 2 * a.sx + 2 * (1 - u) * u * mx + u * u * b.sx;
          const y = (1 - u) ** 2 * a.sy + 2 * (1 - u) * u * my + u * u * b.sy;
          if (s === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.setLineDash([]);
        if (arc === 1 && discovery.label) {
          ctx.globalAlpha = 0.85 * fade;
          ctx.font = '500 12px "IBM Plex Sans", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = pal.ink;
          ctx.fillText(`Candidate: ${discovery.label.text}`, mx, my - 6);
          ctx.font = '500 11px "IBM Plex Mono", monospace';
          ctx.fillStyle = pal.primary;
          ctx.fillText(`model score ${discovery.label.score}`, mx, my + 9);
        }
      }

      // Entities, far ones first.
      const order = pts.map((p, i) => i).sort((p, q) => pts[q].z - pts[p].z);
      for (const i of order) {
        const p = pts[i];
        const on = lit?.has(i);
        const r = (p.n.kind === 'Gene' ? 3.2 : p.n.kind === 'Compound' ? 7 : 7.4) * p.d;
        ctx.globalAlpha = on ? fade : (p.n.kind === 'Gene' ? 0.62 : 0.85) * fog(p);
        ctx.fillStyle = pal[p.n.kind];
        ctx.strokeStyle = pal[p.n.kind];
        if (p.n.kind === 'Compound') {
          // A compound is a ring: the aromatic hexagon the rest of the app uses.
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          for (let k = 0; k <= 6; k++) {
            const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
            const x = p.sx + Math.cos(a) * r, y = p.sy + Math.sin(a) * r;
            if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
          ctx.stroke();
        } else if (p.n.kind === 'Disease') {
          ctx.beginPath(); ctx.arc(p.sx, p.sy, r * 0.55, 0, Math.PI * 2); ctx.fill();
          ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2); ctx.stroke();
        } else {
          ctx.beginPath(); ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2); ctx.fill();
        }
        if (on) {
          ctx.globalAlpha = 0.5 * fade;
          ctx.fillStyle = pal.glow;
          ctx.beginPath(); ctx.arc(p.sx, p.sy, r + 6, 0, Math.PI * 2); ctx.fill();
        }
      }

      if (ring) {
        const p = pts[ring.i];
        ctx.globalAlpha = (1 - ring.p) * 0.8;
        ctx.strokeStyle = pal.primary;
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(p.sx, p.sy, 6 + ring.p * 26, 0, Math.PI * 2); ctx.stroke();
      }
      if (pulse) {
        ctx.globalAlpha = 1;
        ctx.fillStyle = pal.glow;
        ctx.beginPath(); ctx.arc(pulse.x, pulse.y, 9, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = pal.primary;
        ctx.beginPath(); ctx.arc(pulse.x, pulse.y, 3.2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (!still) raf = requestAnimationFrame(frame);
    };

    const start = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(frame); };
    const onVisible = () => { if (document.hidden) cancelAnimationFrame(raf); else start(); };
    document.addEventListener('visibilitychange', onVisible);
    const offTheme = onTheme(() => { if (still) start(); });
    start();
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('visibilitychange', onVisible);
      offTheme?.();
    };
  }, []);

  return <canvas ref={canvas} className="backdrop" aria-hidden="true" />;
}
