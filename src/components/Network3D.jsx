import { useEffect, useMemo, useRef, useState } from 'react';
import { metaedgeLabel } from '../lib/graph.js';
import { onTheme, token, tokenAlpha } from '../lib/theme.js';

/**
 * The neighbourhood in three dimensions, arranged in hop shells.
 *
 * A 2D drawing of a dense neighbourhood puts unrelated entities on top of each
 * other, and there is no way to tell a crossing from a connection. Spreading the
 * layout through a third axis separates them; a slow drift and dragging supply
 * the parallax that makes the depth readable.
 *
 * Distance from the centre means something: an entity one hop away sits on the
 * inner shell, two hops on the next, three on the outer one. The shells are
 * drawn faintly so a reader can count rings instead of tracing lines, and
 * hovering anything lights the path it takes back to the centre.
 */

/**
 * A canvas cannot take var(--compound), so the palette is read off the document
 * at paint time instead of being written twice. It is cached and dropped
 * whenever the theme changes.
 */
let palette = null;
const readPalette = () => (palette ??= {
  Compound: token('--compound', '#0B6E8C'),
  Disease: token('--disease', '#A83D14'),
  Gene: token('--gene', '#74909C'),
  surface: token('--surface', '#FFFFFF'),
  ink: token('--ink', '#10212B'),
  muted: token('--muted', '#5B6B75'),
  rule: token('--rule-strong', '#C9D3DA'),
  primary: token('--primary', '#0B5563'),
  lit: tokenAlpha('--primary', 0.95, '#0B5563'),
  edge: token('--gene', '#8CA4B0'),
});
onTheme(() => { palette = null; });

const CAMERA = 900;     // distance from the eye to the origin, in layout units
const MORPH_MS = 760;   // how long entities take to glide to a new arrangement
const HOP_SIZE = [1.6, 1, 0.86, 0.74];
const ease = (t) => 1 - (1 - t) ** 3;

export default function Network3D({ data, centre, height = 420, onSelect }) {
  const canvas = useRef(null);
  const wrap = useRef(null);
  const hoverRef = useRef(null);
  const focusRef = useRef(false);
  const view = useRef({ yaw: 0.5, pitch: -0.25, dragging: false, last: null, zoom: 1 });
  // Where each entity was last drawn, so a new arrangement grows out of the old
  // one instead of replacing it: an entity that stays glides, a new one emerges
  // from the entity it was reached through.
  const placed = useRef(new Map());
  const [tip, setTip] = useState(null);

  const layout = useMemo(() => build(data, centre), [data, centre]);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !layout) return;
    const ctx = c.getContext('2d');
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf;
    let width = 0;
    const points = new Array(layout.nodes.length);

    // Starting point of the glide for every entity in this arrangement.
    const before = placed.current;
    const from = layout.nodes.map((n) => {
      const had = before.get(n.index);
      if (had) return had;
      const parent = layout.up[layout.nodes.indexOf(n)];
      const p = parent != null ? (before.get(layout.nodes[parent].index) ?? layout.nodes[parent]) : null;
      return p ? { x: p.x * 0.9, y: p.y * 0.9, z: p.z * 0.9 } : { x: 0, y: 0, z: 0 };
    });
    const born = performance.now();
    let settled = false;

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      width = wrap.current.clientWidth;
      c.width = width * dpr;
      c.height = height * dpr;
      c.style.width = `${width}px`;
      c.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap.current);

    const draw = (now) => {
      const v = view.current;
      const pal = readPalette();
      const hover = hoverRef.current;
      if (!v.dragging && hover == null && !still) v.yaw += 0.0019;

      const t = still ? 1 : ease(Math.min(1, (now - born) / MORPH_MS));
      const cosY = Math.cos(v.yaw), sinY = Math.sin(v.yaw);
      const cosP = Math.cos(v.pitch), sinP = Math.sin(v.pitch);
      const cx = width / 2, cy = height / 2;
      const scale = (Math.min(width, height) / 2.15) * v.zoom;
      const project = (x, y, z) => {
        const x1 = x * cosY - z * sinY;
        const z1 = x * sinY + z * cosY;
        const y1 = y * cosP - z1 * sinP;
        const z2 = y * sinP + z1 * cosP;
        const depth = CAMERA / (CAMERA + z2 * scale);
        return { sx: cx + x1 * scale * depth, sy: cy + y1 * scale * depth, depth, z: z2 };
      };

      for (let i = 0; i < layout.nodes.length; i++) {
        const n = layout.nodes[i], f = from[i];
        const x = f.x + (n.x - f.x) * t, y = f.y + (n.y - f.y) * t, z = f.z + (n.z - f.z) * t;
        points[i] = { ...project(x, y, z), node: n };
      }
      if (t === 1 && !settled) {
        settled = true;
        placed.current = new Map(layout.nodes.map((n) => [n.index, { x: n.x, y: n.y, z: n.z }]));
      }

      ctx.clearRect(0, 0, width, height);

      // The shells: one faint sphere outline and its turning equator per ring.
      for (const h of layout.shells) {
        const r = layout.shellRadius[h];
        ctx.globalAlpha = 0.55 * t;
        ctx.strokeStyle = pal.rule;
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 5]);
        ctx.beginPath();
        ctx.arc(cx, cy, r * scale, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 0.35 * t;
        ctx.beginPath();
        for (let a = 0; a <= 64; a++) {
          const th = (a / 64) * Math.PI * 2;
          const p = project(Math.cos(th) * r, 0, Math.sin(th) * r);
          if (a === 0) ctx.moveTo(p.sx, p.sy); else ctx.lineTo(p.sx, p.sy);
        }
        ctx.stroke();
        ctx.globalAlpha = 0.9 * t;
        ctx.fillStyle = pal.muted;
        ctx.font = '11px "IBM Plex Sans", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(h === 1 ? '1 hop' : `${h} hops`, cx + r * scale * 0.71 + 4, cy - r * scale * 0.71 - 2);
      }

      // The lit set: the hovered entity, its neighbours, and its path home.
      const path = new Set();
      const pathEdges = new Set();
      if (hover != null) {
        let k = hover;
        while (k != null) { path.add(k); const u = layout.up[k]; if (u != null) pathEdges.add(`${Math.min(k, u)}:${Math.max(k, u)}`); k = u; }
      }
      const near = hover == null ? null : layout.adj[hover];

      // Far edges first, so nearer material covers them.
      const order = layout.links
        .map((l) => ({ l, mid: (points[l.s].z + points[l.t].z) / 2 }))
        .sort((a, b) => b.mid - a.mid);
      for (const { l } of order) {
        const a = points[l.s], b = points[l.t];
        const onPath = pathEdges.has(`${Math.min(l.s, l.t)}:${Math.max(l.s, l.t)}`);
        const lit = onPath || (hover != null && (l.s === hover || l.t === hover));
        const fog = Math.max(0.05, Math.min(1, ((a.depth + b.depth) / 2 - 0.72) * 2.6));
        ctx.strokeStyle = lit ? pal.lit : pal.edge;
        const base = l.cross ? 0.22 : l.indirect ? 0.42 : 0.5;
        ctx.globalAlpha = (lit ? 1 : (hover == null ? base : 0.08) * fog) * t;
        ctx.lineWidth = onPath ? 2.2 : lit ? 1.6 : 1;
        if (l.indirect) ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      const back = points.map((p, i) => i).sort((a, b) => points[b].z - points[a].z);
      const labels = [];
      for (const i of back) {
        const p = points[i];
        const n = p.node;
        const isCentre = n.index === centre;
        const lit = hover == null || path.has(i) || near?.has(i);
        const r = (isCentre ? 11 : n.kind === 'Gene' ? 4.6 : 7) * (HOP_SIZE[n.hop ?? 1] ?? 0.7) / (isCentre ? 1.6 : 1) * p.depth * 1.12;
        const fog = Math.max(0.22, Math.min(1, (p.depth - 0.7) * 3));

        ctx.globalAlpha = (lit ? fog : fog * 0.25) * Math.max(0.15, t);
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
        ctx.fillStyle = pal[n.kind] ?? pal.Gene;
        ctx.fill();
        ctx.lineWidth = isCentre ? 2.5 : 1.4;
        ctx.strokeStyle = pal.surface;
        ctx.stroke();

        if (isCentre) {
          // The centre carries a ring of the instrument colour, so it reads as
          // the origin of the shells rather than just a large dot.
          ctx.globalAlpha = 0.9;
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, r + 5, 0, Math.PI * 2);
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = pal.primary;
          ctx.stroke();
        }
        if (n.added) {
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, r + 3.5, 0, Math.PI * 2);
          ctx.lineWidth = 1.4;
          ctx.setLineDash([2.5, 2.5]);
          ctx.strokeStyle = pal.primary;
          ctx.stroke();
          ctx.setLineDash([]);
        }

        const labelled = isCentre || hover === i || (hover != null && path.has(i))
          || (hover == null && n.kind !== 'Gene' && p.depth > 0.9);
        if (labelled && t > 0.6) {
          const priority = isCentre ? 0 : hover === i ? 1 : path.has(i) ? 2 : 3 + (1 - p.depth) + (n.hop ?? 1);
          labels.push({ i, p, r, n, isCentre, lit, fog, priority });
        }
      }

      // Labels last, most important first, skipping any that would overlap one
      // already placed: a readable few beat a pile of overprinted names.
      labels.sort((a, b) => a.priority - b.priority);
      const boxes = [];
      for (const { p, r, n, isCentre, lit, fog, priority } of labels) {
        const label = n.name.length > 24 ? `${n.name.slice(0, 23)}…` : n.name;
        const size = (isCentre ? 13 : 11.5) * Math.max(0.8, p.depth);
        ctx.font = `${isCentre ? 600 : 400} ${size}px "IBM Plex Sans", sans-serif`;
        const w = ctx.measureText(label).width;
        const box = { x: p.sx - w / 2 - 2, y: p.sy - r - 5 - size, w: w + 4, h: size + 3 };
        const clash = boxes.some((b) => box.x < b.x + b.w && b.x < box.x + box.w && box.y < b.y + b.h && b.y < box.y + box.h);
        if (clash && priority > 2) continue;
        boxes.push(box);
        ctx.globalAlpha = lit ? Math.min(1, fog + 0.3) : 0.25;
        ctx.textAlign = 'center';
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = pal.surface;
        ctx.strokeText(label, p.sx, p.sy - r - 5);
        ctx.fillStyle = pal.ink;
        ctx.fillText(label, p.sx, p.sy - r - 5);
      }
      if (focusRef.current) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = pal.primary;
        ctx.lineWidth = 2;
        ctx.strokeRect(1, 1, width - 2, height - 2);
      }
      ctx.globalAlpha = 1;
      c.__points = points;
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, [layout, centre, height]);

  // Opening a neighbour keeps the old positions on purpose: the entity just
  // clicked glides into the centre and the ones the two share stay in view.

  const atPointer = (e) => {
    const box = canvas.current.getBoundingClientRect();
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    const pts = canvas.current.__points ?? [];
    let best = null;
    let bestD = 14;
    for (let i = 0; i < pts.length; i++) {
      const d = Math.hypot(pts[i].sx - x, pts[i].sy - y);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  };

  // React attaches wheel at the root as a passive listener, where preventDefault
  // is ignored, so a wheel over the canvas zoomed the graph AND scrolled the page
  // behind it. A non-passive listener on the canvas itself keeps the gesture
  // local, pinch included.
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const onWheel = (e) => {
      e.preventDefault();
      const v = view.current;
      const step = e.ctrlKey ? Math.exp(-e.deltaY / 180) : (e.deltaY > 0 ? 0.92 : 1.08);
      v.zoom = Math.max(0.5, Math.min(3, v.zoom * step));
    };
    c.addEventListener('wheel', onWheel, { passive: false });
    return () => c.removeEventListener('wheel', onWheel);
  }, []);

  const centreName = data.nodes.find((n) => n.index === centre)?.name ?? 'the selected entity';
  const hopsDrawn = layout?.shells.length ?? 1;

  return (
    <div ref={wrap} className="net3d">
      <canvas
        ref={canvas}
        tabIndex={0}
        role="application"
        aria-label={`Neighbourhood of ${centreName} in three dimensions, ${data.nodes.length} entities over ${hopsDrawn} ${hopsDrawn === 1 ? 'hop' : 'hops'}. Arrow keys turn it, plus and minus zoom, 0 resets.`}
        onFocus={() => { focusRef.current = true; }}
        onBlur={() => { focusRef.current = false; }}
        onKeyDown={(e) => {
          const v = view.current;
          const step = e.shiftKey ? 0.28 : 0.1;
          const keys = {
            ArrowLeft: () => { v.yaw -= step; },
            ArrowRight: () => { v.yaw += step; },
            ArrowUp: () => { v.pitch = Math.max(-1.2, v.pitch - step); },
            ArrowDown: () => { v.pitch = Math.min(1.2, v.pitch + step); },
            '+': () => { v.zoom = Math.min(3, v.zoom * 1.15); },
            '=': () => { v.zoom = Math.min(3, v.zoom * 1.15); },
            '-': () => { v.zoom = Math.max(0.5, v.zoom / 1.15); },
            '0': () => { v.zoom = 1; v.yaw = 0.5; v.pitch = -0.25; },
          };
          if (keys[e.key]) { e.preventDefault(); keys[e.key](); }
        }}
        onPointerDown={(e) => {
          canvas.current.setPointerCapture(e.pointerId);
          view.current.dragging = true;
          view.current.last = { x: e.clientX, y: e.clientY };
          view.current.moved = 0;
        }}
        onPointerMove={(e) => {
          const v = view.current;
          if (v.dragging) {
            const dx = e.clientX - v.last.x;
            const dy = e.clientY - v.last.y;
            v.moved += Math.abs(dx) + Math.abs(dy);
            v.yaw += dx * 0.009;
            v.pitch = Math.max(-1.2, Math.min(1.2, v.pitch + dy * 0.007));
            v.last = { x: e.clientX, y: e.clientY };
            return;
          }
          const i = atPointer(e);
          hoverRef.current = i;
          const pts = canvas.current.__points ?? [];
          setTip(i == null ? null : { x: pts[i].sx, y: pts[i].sy, node: pts[i].node, step: layout.step[i] });
        }}
        onPointerUp={(e) => {
          const v = view.current;
          v.dragging = false;
          if (v.moved < 4) {
            const i = atPointer(e);
            if (i != null && layout.nodes[i].index !== centre) onSelect?.(layout.nodes[i]);
          }
        }}
        onPointerLeave={() => { view.current.dragging = false; hoverRef.current = null; setTip(null); }}
      />
      {tip && (
        <div className="net3d-tip" style={{ left: tip.x, top: tip.y }}>
          <b>{tip.node.name}</b>
          <span>
            {tip.node.kind}, {tip.node.hop ? `${tip.node.hop} ${tip.node.hop === 1 ? 'hop' : 'hops'} out` : 'the centre'}
            {tip.node.via?.length ? `, through ${tip.node.via.join(' and ')}` : ''}
          </span>
          {tip.step && <span>{tip.step}</span>}
        </div>
      )}
      <div className="net3d-foot">
        <span className="row" style={{ gap: 14 }}>
          {/* The legend is markup, not canvas, so it takes the token directly. */}
          {[['Compound', 'var(--compound)'], ['Disease', 'var(--disease)'], ['Gene', 'var(--gene)']].map(([k, col]) => (
            <span key={k} className="row" style={{ gap: 5 }}>
              <svg width="9" height="9"><circle cx="4.5" cy="4.5" r="4.5" fill={col} /></svg>{k}
            </span>
          ))}
          {layout?.links.some((l) => l.indirect) && (
            <span className="row" style={{ gap: 5 }}>
              <svg width="20" height="6"><line x1="0" y1="3" x2="20" y2="3" stroke="var(--gene)" strokeDasharray="4 3" strokeWidth="1.4" /></svg>
              through hidden entities
            </span>
          )}
        </span>
        <span className="row" style={{ gap: 10 }}>
          <button className="btn small quiet" onClick={() => {
            const v = view.current;
            v.zoom = 1; v.yaw = 0.5; v.pitch = -0.25;
          }}>Reset the view</button>
          <span>Drag to turn, scroll to zoom, hover for the path home.</span>
        </span>
      </div>
    </div>
  );
}

/**
 * Force-directed layout in three dimensions, with each entity held near the
 * shell for its hop. Settled before the first frame.
 */
function build(data, centre) {
  if (!data?.nodes?.length) return null;
  const count = data.nodes.length;
  const at = new Map(data.nodes.map((n, i) => [n.index, i]));
  const hopOf = (n) => (n.index === centre ? 0 : (n.hop ?? 1));
  const maxHop = Math.max(1, ...data.nodes.map(hopOf));

  // Hop one starts evenly spread on a sphere; further hops start just outside
  // the entity they were reached through, so branches stay together.
  const nodes = data.nodes.map((n, i) => {
    const phi = Math.acos(1 - 2 * (i + 0.5) / count);
    const theta = Math.PI * (1 + Math.sqrt(5)) * i;
    return { ...n, fixed: n.index === centre, hop: hopOf(n), x: Math.sin(phi) * Math.cos(theta), y: Math.sin(phi) * Math.sin(theta), z: Math.cos(phi) };
  });
  for (let h = 2; h <= maxHop; h++) {
    for (const n of nodes) {
      if (n.hop !== h) continue;
      const p = nodes[at.get(n.parent)] ?? nodes.find((m) => m.hop === h - 1);
      if (!p) continue;
      const len = Math.hypot(p.x, p.y, p.z) || 1;
      const jitter = () => (Math.random() - 0.5) * 0.35;
      n.x = (p.x / len) * h + jitter(); n.y = (p.y / len) * h + jitter(); n.z = (p.z / len) * h + jitter();
    }
  }
  const c0 = nodes[at.get(centre)];
  if (c0) { c0.x = 0; c0.y = 0; c0.z = 0; }

  const links = data.edges
    .map((e) => ({ s: at.get(e.source), t: at.get(e.target), metaedge: e.metaedge, indirect: !!e.indirect, cross: !!e.cross, via: e.via }))
    .filter((l) => l.s !== undefined && l.t !== undefined && l.s !== l.t);

  // The link that brings each entity in, toward the centre: used to light the path home.
  const up = new Array(nodes.length).fill(null);
  const step = new Array(nodes.length).fill(null);
  for (const l of links) {
    if (l.cross) continue;
    const [inner, outer] = nodes[l.s].hop <= nodes[l.t].hop ? [l.s, l.t] : [l.t, l.s];
    if (up[outer] == null && nodes[inner].hop < nodes[outer].hop) {
      up[outer] = inner;
      step[outer] = l.indirect
        ? `Reached from ${nodes[inner].name}${l.via?.length ? ` through ${l.via.join(', ')}` : ''}`
        : `${metaedgeLabel(l.metaedge)}, from ${nodes[inner].name}`;
    }
  }
  const adj = nodes.map(() => new Set());
  for (const l of links) { adj[l.s].add(l.t); adj[l.t].add(l.s); }

  const k = Math.cbrt(maxHop ** 2 / nodes.length) * 1.5;
  let temp = 0.5;
  const dx = new Float64Array(nodes.length);
  const dy = new Float64Array(nodes.length);
  const dz = new Float64Array(nodes.length);
  const passes = nodes.length > 90 ? 200 : 260;

  for (let pass = 0; pass < passes; pass++) {
    dx.fill(0); dy.fill(0); dz.fill(0);
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        let x = nodes[i].x - nodes[j].x;
        let y = nodes[i].y - nodes[j].y;
        let z = nodes[i].z - nodes[j].z;
        let d2 = x * x + y * y + z * z;
        if (d2 < 1e-6) { x = Math.random() - 0.5; y = Math.random() - 0.5; z = Math.random() - 0.5; d2 = 1e-6; }
        const f = (k * k) / d2;
        dx[i] += x * f; dy[i] += y * f; dz[i] += z * f;
        dx[j] -= x * f; dy[j] -= y * f; dz[j] -= z * f;
      }
    }
    for (const l of links) {
      const x = nodes[l.s].x - nodes[l.t].x;
      const y = nodes[l.s].y - nodes[l.t].y;
      const z = nodes[l.s].z - nodes[l.t].z;
      const d = Math.hypot(x, y, z) || 1e-3;
      const f = (d / k) * (l.cross ? 0.35 : 1);
      dx[l.s] -= x * f; dy[l.s] -= y * f; dz[l.s] -= z * f;
      dx[l.t] += x * f; dy[l.t] += y * f; dz[l.t] += z * f;
    }
    // Hold each entity near its shell: distance from the centre is the hop count.
    if (maxHop > 1) {
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (n.fixed) continue;
        const r = Math.hypot(n.x, n.y, n.z) || 1e-3;
        const pull = (n.hop - r) * 2.2;
        dx[i] += (n.x / r) * pull; dy[i] += (n.y / r) * pull; dz[i] += (n.z / r) * pull;
      }
    }
    for (let i = 0; i < nodes.length; i++) {
      if (nodes[i].fixed) continue;
      const d = Math.hypot(dx[i], dy[i], dz[i]) || 1;
      const s = Math.min(d, temp) / d;
      nodes[i].x += dx[i] * s;
      nodes[i].y += dy[i] * s;
      nodes[i].z += dz[i] * s;
    }
    temp *= 0.985;
  }

  // Normalise: with shells, on the outer shell; without, on the bulk of the
  // layout, so a single stray node does not shrink everything into the middle.
  let norm;
  if (maxHop > 1) {
    // Settle every entity within a band around its own shell, so the rings can
    // be counted: forces leave some hop-two entities past hop three otherwise.
    for (const n of nodes) {
      if (n.fixed) continue;
      const r = Math.hypot(n.x, n.y, n.z) || 1e-3;
      const want = n.hop + Math.max(-0.22, Math.min(0.22, r - n.hop));
      n.x *= want / r; n.y *= want / r; n.z *= want / r;
    }
    norm = maxHop + 0.15;
  } else {
    const radii = nodes.map((n) => Math.hypot(n.x, n.y, n.z)).sort((a, b) => a - b);
    norm = radii[Math.floor(radii.length * 0.85)] || radii.at(-1) || 1e-6;
  }
  for (const n of nodes) { n.x /= norm; n.y /= norm; n.z /= norm; }

  const shells = maxHop > 1 ? [...new Set(nodes.map((n) => n.hop).filter((h) => h > 0))].sort() : [];
  const shellRadius = Object.fromEntries(shells.map((h) => [h, h / norm]));
  return { nodes, links, up, step, adj, shells, shellRadius };
}
