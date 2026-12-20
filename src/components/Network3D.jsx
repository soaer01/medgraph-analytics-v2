import { useEffect, useMemo, useRef, useState } from 'react';
import { metaedgeLabel } from '../lib/graph.js';
import { onTheme, token, tokenAlpha } from '../lib/theme.js';

/**
 * The neighbourhood in three dimensions.
 *
 * A 2D drawing of a dense neighbourhood puts unrelated entities on top of each
 * other, and there is no way to tell a crossing from a connection. Spreading the
 * layout through a third axis separates them; a slow drift and dragging supply
 * the parallax that makes the depth readable, because a still projection of 3D
 * is just a messier 2D picture.
 */

/**
 * A canvas cannot take var(--compound), so the palette is read off the document
 * at paint time instead of being written twice. Re-read on every frame batch is
 * wasteful, so it is cached and dropped whenever the theme changes.
 */
let palette = null;
const readPalette = () => (palette ??= {
  Compound: token('--compound', '#0B6E8C'),
  Disease: token('--disease', '#A83D14'),
  Gene: token('--gene', '#74909C'),
  surface: token('--surface', '#FFFFFF'),
  ink: token('--ink', '#10212B'),
  primary: token('--primary', '#0B5563'),
  lit: tokenAlpha('--primary', 0.95, '#0B5563'),
  edge: token('--gene', '#8CA4B0'),
});
onTheme(() => { palette = null; });
const CAMERA = 900;   // distance from the eye to the origin, in the same units as the layout

export default function Network3D({ data, centre, height = 420, onSelect }) {
  const canvas = useRef(null);
  const wrap = useRef(null);
  const [hover, setHoverState] = useState(null);
  const hoverRef = useRef(null);
  const focusRef = useRef(false);
  const setHover = (i) => { hoverRef.current = i; setHoverState(i); };
  const view = useRef({ yaw: 0.5, pitch: -0.25, dragging: false, last: null, zoom: 1, born: 0 });

  const [tip, setTip] = useState(null);

  const layout = useMemo(() => build(data, centre), [data, centre]);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !layout) return;
    const ctx = c.getContext('2d');
    const colour = () => readPalette();
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf;
    let width = 0;
    const points = new Array(layout.nodes.length);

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

    view.current.born = performance.now();

    const draw = (now) => {
      const v = view.current;
      // The drift is there for parallax, so it stops whenever someone is
      // reading a label or turning the view themselves.
      const hover = hoverRef.current;
      if (!v.dragging && hover == null && !still) v.yaw += 0.0022;

      // One reveal on arrival: the layout opens out from the centre.
      const age = still ? 1 : Math.min(1, (now - v.born) / 620);
      const spread = 0.25 + 0.75 * (1 - (1 - age) ** 3);

      const cosY = Math.cos(v.yaw), sinY = Math.sin(v.yaw);
      const cosP = Math.cos(v.pitch), sinP = Math.sin(v.pitch);
      const cx = width / 2, cy = height / 2;
      const scale = (Math.min(width, height) / 2.05) * v.zoom * spread;

      for (let i = 0; i < layout.nodes.length; i++) {
        const n = layout.nodes[i];
        const x1 = n.x * cosY - n.z * sinY;
        const z1 = n.x * sinY + n.z * cosY;
        const y1 = n.y * cosP - z1 * sinP;
        const z2 = n.y * sinP + z1 * cosP;
        const depth = CAMERA / (CAMERA + z2 * scale);   // perspective: nearer is larger
        points[i] = { sx: cx + x1 * scale * depth, sy: cy + y1 * scale * depth, depth, z: z2, node: n };
      }

      ctx.clearRect(0, 0, width, height);

      // Far edges first, so nearer material covers them.
      const order = layout.links
        .map((l, i) => ({ l, mid: (points[l.s].z + points[l.t].z) / 2, i }))
        .sort((a, b) => b.mid - a.mid);
      for (const { l } of order) {
        const a = points[l.s], b = points[l.t];
        const lit = hover != null && (l.s === hover || l.t === hover);
        const fog = Math.max(0.05, Math.min(1, ((a.depth + b.depth) / 2 - 0.74) * 3));
        const line = colour();
        ctx.strokeStyle = lit ? line.lit : line.edge;
        ctx.globalAlpha = lit ? 1 : (hover == null ? 0.5 : 0.14) * fog;
        ctx.lineWidth = lit ? 1.8 : 1;
        ctx.beginPath();
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);
        ctx.stroke();
      }

      const back = points.map((p, i) => i).sort((a, b) => points[b].z - points[a].z);
      for (const i of back) {
        const p = points[i];
        const n = p.node;
        const isCentre = n.index === centre;
        const near = hover == null || hover === i
          || layout.links.some((l) => (l.s === hover && l.t === i) || (l.t === hover && l.s === i));
        const r = (isCentre ? 11 : n.kind === 'Gene' ? 4.6 : 7) * p.depth * 1.15;
        const fog = Math.max(0.2, Math.min(1, (p.depth - 0.72) * 3.1));

        ctx.globalAlpha = near ? fog : fog * 0.3;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
        const pal = colour();
        ctx.fillStyle = pal[n.kind] ?? pal.Gene;
        ctx.fill();
        ctx.lineWidth = isCentre ? 2.5 : 1.4;
        ctx.strokeStyle = pal.surface;
        ctx.stroke();

        if (n.added) {
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, r + 3.5, 0, Math.PI * 2);
          ctx.lineWidth = 1.4;
          ctx.setLineDash([2.5, 2.5]);
          ctx.strokeStyle = pal.primary;
          ctx.stroke();
          ctx.setLineDash([]);
        }

        if (isCentre || hover === i || (n.kind !== 'Gene' && p.depth > 0.92 && hover == null)) {
          ctx.globalAlpha = near ? Math.min(1, fog + 0.25) : 0.25;
          const label = n.name.length > 24 ? `${n.name.slice(0, 23)}…` : n.name;
          ctx.font = `${isCentre ? 600 : 400} ${(isCentre ? 13 : 11.5) * Math.max(0.8, p.depth)}px "IBM Plex Sans", sans-serif`;
          ctx.textAlign = 'center';
          ctx.lineWidth = 3.5;
          // The halo behind a label is the page colour, so the label reads
          // on a dark canvas as well as a light one.
          ctx.strokeStyle = pal.surface;
          ctx.strokeText(label, p.sx, p.sy - r - 5);
          ctx.fillStyle = pal.ink;
          ctx.fillText(label, p.sx, p.sy - r - 5);
        }
      }
      if (focusRef.current) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = colour().primary;
        ctx.lineWidth = 2;
        ctx.strokeRect(1, 1, width - 2, height - 2);
      }
      ctx.globalAlpha = 1;
      canvas.current.__points = points;
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, [layout, centre, height]);

  const atPointer = (e) => {
    const box = canvas.current.getBoundingClientRect();
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    const pts = canvas.current.__points ?? [];
    let best = null;
    let bestD = 16;
    for (let i = 0; i < pts.length; i++) {
      const d = Math.hypot(pts[i].sx - x, pts[i].sy - y);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  };

  // React attaches wheel at the root as a passive listener, where preventDefault
  // is ignored, so a wheel over the canvas zoomed the graph AND scrolled or
  // zoomed the page behind it. A non-passive listener on the canvas itself keeps
  // the gesture local. A trackpad pinch arrives as wheel with ctrlKey set, which
  // is browser zoom, so that is swallowed here too; the keyboard zoom shortcuts
  // and the rest of the page are untouched.
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const onWheel = (e) => {
      e.preventDefault();
      const v = view.current;
      // A pinch reports much larger deltas than a notched wheel; scale it down
      // so the two gestures move the zoom at a comparable rate.
      const step = e.ctrlKey ? Math.exp(-e.deltaY / 180) : (e.deltaY > 0 ? 0.92 : 1.08);
      v.zoom = Math.max(0.55, Math.min(2.6, v.zoom * step));
    };
    c.addEventListener('wheel', onWheel, { passive: false });
    return () => c.removeEventListener('wheel', onWheel);
  }, []);

  return (
    <div ref={wrap} className="net3d">
      <canvas
        ref={canvas}
        tabIndex={0}
        role="application"
        aria-label={`Neighbourhood of ${data.nodes.find((n) => n.index === centre)?.name ?? 'the selected entity'} in three dimensions, ${data.nodes.length} entities. Arrow keys turn it, plus and minus zoom.`}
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
            '+': () => { v.zoom = Math.min(2.6, v.zoom * 1.15); },
            '=': () => { v.zoom = Math.min(2.6, v.zoom * 1.15); },
            '-': () => { v.zoom = Math.max(0.55, v.zoom / 1.15); },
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
          setHover(i);
          const pts = canvas.current.__points ?? [];
          setTip(i == null ? null : { x: pts[i].sx, y: pts[i].sy, node: pts[i].node });
        }}
        onPointerUp={(e) => {
          const v = view.current;
          v.dragging = false;
          if (v.moved < 4) {
            const i = atPointer(e);
            if (i != null && layout.nodes[i].index !== centre) onSelect?.(layout.nodes[i]);
          }
        }}
        onPointerLeave={() => { view.current.dragging = false; setHover(null); setTip(null); }}
      />
      {tip && (
        <div className="net3d-tip" style={{ left: tip.x, top: tip.y }}>
          <b>{tip.node.name}</b>
          <span>{tip.node.kind} · {tip.node.degree.toLocaleString()} edges</span>
        </div>
      )}
      <div className="net3d-foot">
        <span className="row" style={{ gap: 14 }}>
          {/* The legend is markup, not canvas, so it can take the token directly
              and follows the theme without the palette cache. */}
          {[['Compound', 'var(--compound)'], ['Disease', 'var(--disease)'], ['Gene', 'var(--gene)']].map(([k, c]) => (
            <span key={k} className="row" style={{ gap: 5 }}>
              <svg width="9" height="9"><circle cx="4.5" cy="4.5" r="4.5" fill={c} /></svg>{k}
            </span>
          ))}
        </span>
        <span className="row" style={{ gap: 10 }}>
          <button className="btn small quiet" onClick={() => {
            const v = view.current;
            v.zoom = 1; v.yaw = 0.5; v.pitch = -0.25;
          }}>Reset the view</button>
          <span>Drag or use the arrow keys. Scroll to zoom.</span>
        </span>
      </div>
    </div>
  );
}

/** Force-directed layout in three dimensions, settled before the first frame. */
function build(data, centre) {
  if (!data?.nodes?.length) return null;
  const nodes = data.nodes.map((n, i) => {
    // Start on a sphere rather than at random, so the layout settles evenly.
    const phi = Math.acos(1 - 2 * (i + 0.5) / data.nodes.length);
    const theta = Math.PI * (1 + Math.sqrt(5)) * i;
    const r = n.index === centre ? 0 : 1;
    return {
      ...n, fixed: n.index === centre,
      x: r * Math.sin(phi) * Math.cos(theta),
      y: r * Math.sin(phi) * Math.sin(theta),
      z: r * Math.cos(phi),
    };
  });
  const at = new Map(nodes.map((n, i) => [n.index, i]));
  const links = data.edges
    .map((e) => ({ s: at.get(e.source), t: at.get(e.target), metaedge: e.metaedge }))
    .filter((l) => l.s !== undefined && l.t !== undefined && l.s !== l.t);

  const k = Math.cbrt(1 / nodes.length) * 1.9;
  let temp = 0.5;
  const dx = new Float64Array(nodes.length);
  const dy = new Float64Array(nodes.length);
  const dz = new Float64Array(nodes.length);

  for (let pass = 0; pass < 260; pass++) {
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
      const f = d / k;
      dx[l.s] -= x * f; dy[l.s] -= y * f; dz[l.s] -= z * f;
      dx[l.t] += x * f; dy[l.t] += y * f; dz[l.t] += z * f;
    }
    for (let i = 0; i < nodes.length; i++) {
      if (nodes[i].fixed) continue;
      const d = Math.hypot(dx[i], dy[i], dz[i]) || 1;
      const step = Math.min(d, temp) / d;
      nodes[i].x += dx[i] * step;
      nodes[i].y += dy[i] * step;
      nodes[i].z += dz[i] * step;
    }
    temp *= 0.985;
  }

  // Normalise on the bulk of the layout rather than its furthest stray, so a
  // single distant node does not shrink everything else into the middle.
  const radii = nodes.map((n) => Math.hypot(n.x, n.y, n.z)).sort((a, b) => a - b);
  const bulk = radii[Math.floor(radii.length * 0.85)] || radii.at(-1) || 1e-6;
  for (const n of nodes) { n.x /= bulk; n.y /= bulk; n.z /= bulk; }
  return { nodes, links };
}
