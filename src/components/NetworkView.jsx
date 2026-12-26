import { useEffect, useMemo, useRef, useState } from 'react';
import { metaedgeLabel } from '../lib/graph.js';

const COLOUR = { Compound: 'var(--compound)', Disease: 'var(--disease)', Gene: 'var(--gene)' };

/**
 * A neighbourhood drawn with a small force simulation.
 * The layout settles before the first paint, so the picture does not crawl
 * across the screen while it is being read; dragging re-runs it on demand.
 */
export default function NetworkView({ data, centre, height = 420, onSelect }) {
  const [hover, setHover] = useState(null);
  const [drag, setDrag] = useState(null);
  const ref = useRef(null);
  const W = 760;
  const H = height;

  const layout = useMemo(() => {
    if (!data?.nodes?.length) return null;
    const maxHop = Math.max(1, ...data.nodes.map((n) => n.hop ?? 1));
    const ring = Math.min(W, H) / 2 / (maxHop + 0.35);
    // The canvas is wide, so the rings are drawn as ellipses that use it.
    const stretch = W / H > 1.4 ? 1.35 : 1;
    const nodes = data.nodes.map((n, i) => {
      const angle = (i / data.nodes.length) * Math.PI * 2;
      const isCentre = n.index === centre;
      const r = isCentre ? 0 : maxHop > 1 ? ring * (n.hop ?? 1) : 120 + (i % 5) * 26;
      return { ...n, x: W / 2 + Math.cos(angle) * r, y: H / 2 + Math.sin(angle) * r, fixed: isCentre };
    });
    const at = new Map(nodes.map((n, i) => [n.index, i]));
    const links = data.edges
      .map((e) => ({ s: at.get(e.source), t: at.get(e.target), metaedge: e.metaedge, indirect: !!e.indirect, cross: !!e.cross, via: e.via }))
      .filter((l) => l.s !== undefined && l.t !== undefined);

    if (maxHop > 1) {
      // Several hops read best as a radial tree: each ring spread evenly round
      // its circle, ordered by the entity it was reached through, so a branch
      // stays together instead of being pulled across the picture by forces.
      const up = new Map();
      for (const l of links) {
        if (l.cross) continue;
        const [inner, outer] = (nodes[l.s].hop ?? 1) <= (nodes[l.t].hop ?? 1) ? [l.s, l.t] : [l.t, l.s];
        if (nodes[inner].fixed || (nodes[inner].hop ?? 1) < (nodes[outer].hop ?? 1)) if (!up.has(outer)) up.set(outer, inner);
      }
      const angle = new Map();
      for (let h = 1; h <= maxHop; h++) {
        const ring_ = nodes.map((n, i) => i).filter((i) => !nodes[i].fixed && (nodes[i].hop ?? 1) === h);
        ring_.sort((a, b) => (angle.get(up.get(a)) ?? 0) - (angle.get(up.get(b)) ?? 0) || a - b);
        ring_.forEach((i, k) => {
          const a = -Math.PI / 2 + (k / ring_.length) * Math.PI * 2;
          angle.set(i, a);
          // Alternate a little in and out so neighbouring labels do not collide.
          const r = ring * h + (ring_.length > 18 ? (k % 2 ? 9 : -9) : 0);
          nodes[i].x = W / 2 + Math.cos(a) * r * stretch;
          nodes[i].y = H / 2 + Math.sin(a) * r;
        });
      }
    } else {
      // Fruchterman–Reingold, cooled over a fixed number of passes.
      const area = W * H;
      const k = Math.sqrt(area / nodes.length) * 0.62;
      let temp = W / 7;
      for (let pass = 0; pass < 230; pass++) {
        const dx = new Float64Array(nodes.length);
        const dy = new Float64Array(nodes.length);
        for (let i = 0; i < nodes.length; i++) {
          for (let j = i + 1; j < nodes.length; j++) {
            let x = nodes[i].x - nodes[j].x;
            let y = nodes[i].y - nodes[j].y;
            let d2 = x * x + y * y;
            if (d2 < 0.01) { x = Math.random() - 0.5; y = Math.random() - 0.5; d2 = 0.01; }
            const f = (k * k) / d2;
            dx[i] += x * f; dy[i] += y * f;
            dx[j] -= x * f; dy[j] -= y * f;
          }
        }
        for (const l of links) {
          const x = nodes[l.s].x - nodes[l.t].x;
          const y = nodes[l.s].y - nodes[l.t].y;
          const d = Math.hypot(x, y) || 0.01;
          const f = (d * d) / k / d;
          dx[l.s] -= x * f; dy[l.s] -= y * f;
          dx[l.t] += x * f; dy[l.t] += y * f;
        }
        for (let i = 0; i < nodes.length; i++) {
          if (nodes[i].fixed) continue;
          const d = Math.hypot(dx[i], dy[i]) || 1;
          nodes[i].x += (dx[i] / d) * Math.min(d, temp);
          nodes[i].y += (dy[i] / d) * Math.min(d, temp);
          nodes[i].x = Math.max(26, Math.min(W - 26, nodes[i].x));
          nodes[i].y = Math.max(22, Math.min(H - 22, nodes[i].y));
        }
        temp *= 0.975;
      }
    }
    return { nodes, links, rings: maxHop > 1 ? Array.from({ length: maxHop }, (_, h) => ring * (h + 1)) : [], stretch };
  }, [data, centre, H]);

  useEffect(() => {
    if (!drag) return;
    const move = (e) => {
      const box = ref.current.getBoundingClientRect();
      const p = e.touches?.[0] ?? e;
      const n = layout.nodes[drag];
      n.x = Math.max(26, Math.min(W - 26, ((p.clientX - box.left) / box.width) * W));
      n.y = Math.max(22, Math.min(H - 22, ((p.clientY - box.top) / box.height) * H));
      setHover((h) => h); // repaint
      ref.current.dispatchEvent(new Event('repaint'));
    };
    const up = () => setDrag(null);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  }, [drag, layout, H]);

  if (!layout) return <div className="empty">Nothing to draw.</div>;
  const radius = (n) => (n.index === centre ? 11 : n.kind === 'Gene' ? 4.5 : 7);

  return (
    <div>
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', background: 'var(--surface)', touchAction: 'none' }}
        role="img" aria-label={`Neighbourhood of ${data.nodes.find((n) => n.index === centre)?.name ?? 'the selected node'}, ${data.nodes.length} nodes`}>
        <g fill="none" stroke="var(--rule-strong)" strokeDasharray="2 5" opacity="0.8">
          {layout.rings.map((r, h) => (
            <g key={h}>
              <ellipse cx={W / 2} cy={H / 2} rx={r * layout.stretch} ry={r} />
              <text x={W / 2 + r * layout.stretch * 0.71 + 4} y={H / 2 - r * 0.71 - 2} stroke="none" fill="var(--muted)" style={{ font: '11px var(--sans)' }}>
                {h === 0 ? '1 hop' : `${h + 1} hops`}
              </text>
            </g>
          ))}
        </g>
        <g stroke="var(--rule-strong)">
          {layout.links.map((l, i) => {
            const a = layout.nodes[l.s];
            const b = layout.nodes[l.t];
            const lit = hover != null && (l.s === hover || l.t === hover);
            return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y}
              stroke={lit ? 'var(--primary)' : undefined} strokeWidth={lit ? 1.6 : 1}
              strokeDasharray={l.indirect ? '4 4' : undefined}
              opacity={hover == null ? (l.cross ? 0.4 : 0.85) : lit ? 0.9 : 0.15}>
              <title>{l.indirect ? `Reached through ${l.via?.join(', ') || 'entities not shown'}` : metaedgeLabel(l.metaedge)}</title>
            </line>;
          })}
        </g>
        {layout.nodes.map((n, i) => {
          const dim = hover != null && hover !== i && !layout.links.some((l) => (l.s === hover && l.t === i) || (l.t === hover && l.s === i));
          return (
            <g key={n.index} opacity={dim ? 0.3 : 1}
              onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}
              onPointerDown={() => setDrag(i)} onClick={() => onSelect?.(n)}
              style={{ cursor: 'pointer' }}>
              <circle cx={n.x} cy={n.y} r={radius(n)} fill={COLOUR[n.kind]}
                stroke="var(--surface)" strokeWidth={n.index === centre ? 3 : 1.5} />
              {(n.index === centre || n.kind !== 'Gene' || hover === i) && (
                <text x={n.x} y={n.y - radius(n) - 5} textAnchor="middle"
                  style={{ font: `${n.index === centre ? 600 : 400} ${n.index === centre ? 13 : 11}px var(--sans)`, fill: 'var(--ink)', paintOrder: 'stroke', stroke: 'var(--surface)', strokeWidth: 3 }}>
                  {n.name.length > 26 ? `${n.name.slice(0, 25)}…` : n.name}
                </text>
              )}
              <title>{`${n.name} — ${n.kind}, ${n.degree.toLocaleString()} edges`}</title>
            </g>
          );
        })}
      </svg>
      <div className="row" style={{ justifyContent: 'space-between', fontSize: 12.5, color: 'var(--muted)', marginTop: 6 }}>
        <span className="row" style={{ gap: 14 }}>
          {Object.keys(COLOUR).map((k) => (
            <span key={k} className="row" style={{ gap: 5 }}>
              <svg width="9" height="9"><circle cx="4.5" cy="4.5" r="4.5" fill={COLOUR[k]} /></svg>{k}
            </span>
          ))}
        </span>
        <span>Drag a node to move it. Select one to open it.</span>
      </div>
    </div>
  );
}
