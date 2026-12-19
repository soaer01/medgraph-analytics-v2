import { useEffect, useRef, useState } from 'react';
import { evidenceColour } from '../lib/format.js';

/**
 * The score as a dial.
 *
 * A bar says "more" or "less"; a dial says where a reading sits on a scale that
 * has ends. That is the honest shape for this number, because the scale really
 * does run 0 to 1 and really does have a decision point partway along. The
 * needle sweeps when the reading changes, so stepping through candidates shows
 * the difference between them rather than just replacing a figure.
 */
export default function Dial({ value, size = 168, threshold = 0.5, label = 'Model score' }) {
  const r = size / 2 - 16;
  const cx = size / 2;
  const cy = size / 2 + 6;
  const SPAN = 250;                       // degrees of arc the scale occupies
  const START = 90 + (360 - SPAN) / 2;    // first tick, measured clockwise from east

  const point = (fraction, radius = r) => {
    const a = ((START + SPAN * fraction) * Math.PI) / 180;
    return [cx + radius * Math.cos(a), cy + radius * Math.sin(a)];
  };
  const arc = (from, to, radius = r) => {
    const [x1, y1] = point(from, radius);
    const [x2, y2] = point(to, radius);
    return `M${x1.toFixed(1)} ${y1.toFixed(1)}A${radius} ${radius} 0 ${SPAN * (to - from) > 180 ? 1 : 0} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  };

  const shown = useSweep(value);
  const colour = evidenceColour(value);
  const [tx, ty] = point(threshold, r + 9);
  const [ti, tiy] = point(threshold, r - 9);

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="dial"
      role="img" aria-label={`${label} ${value.toFixed(3)} out of 1`}>
      <path d={arc(0, 1)} fill="none" stroke="var(--sunk)" strokeWidth="11" strokeLinecap="round" />
      {/* Ten ticks, so the eye can read roughly where the needle sits without the number. */}
      {Array.from({ length: 11 }, (_, i) => {
        const [ax, ay] = point(i / 10, r - 10);
        const [bx, by] = point(i / 10, r - (i % 5 === 0 ? 16 : 13));
        return <line key={i} x1={ax} y1={ay} x2={bx} y2={by} stroke="var(--rule-strong)" strokeWidth={i % 5 === 0 ? 1.6 : 1} />;
      })}
      <path d={arc(0, Math.max(shown, 0.001))} fill="none" stroke={colour} strokeWidth="11" strokeLinecap="round" />
      <line x1={tx} y1={ty} x2={ti} y2={tiy} stroke="var(--ink)" strokeWidth="1.6" strokeDasharray="2 2" />
      <text x={cx} y={cy - 4} textAnchor="middle" className="dial-value" fill="var(--ink)">{shown.toFixed(3)}</text>
      <text x={cx} y={cy + 16} textAnchor="middle" className="dial-label" fill="var(--faint)">{label}</text>
      <text {...tickText(point(0, r + 18))} className="dial-end" fill="var(--faint)">0</text>
      <text {...tickText(point(1, r + 18))} className="dial-end" fill="var(--faint)">1</text>
    </svg>
  );
}

const tickText = ([x, y]) => ({ x: x.toFixed(0), y: (y + 4).toFixed(0), textAnchor: 'middle' });

/** Ease the needle to a new reading, or jump straight there if motion is turned down. */
function useSweep(target, ms = 520) {
  const [shown, setShown] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(target);
      from.current = target;
      return;
    }
    const start = performance.now();
    const origin = from.current;
    let raf;
    const step = (now) => {
      const t = Math.min(1, (now - start) / ms);
      const eased = 1 - (1 - t) ** 3;
      setShown(origin + (target - origin) * eased);
      if (t < 1) raf = requestAnimationFrame(step);
      else from.current = target;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return shown;
}
