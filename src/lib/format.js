export const int = (n) => (n ?? 0).toLocaleString('en-US');
export const pct = (x, d = 1) => `${(x * 100).toFixed(d)}%`;
export const fixed = (x, d = 3) => (x == null ? '—' : Number(x).toFixed(d));
export const sci = (x) => {
  if (x == null) return '—';
  if (x === 0) return '0';
  const a = Math.abs(x);
  if (a >= 1000) return Math.round(x).toLocaleString('en-US');
  if (a >= 0.01) return x.toFixed(3);
  return x.toExponential(1);
};
export const bytes = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);
export const when = (ms) => new Date(ms).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });

/** Five steps of one hue, so a stronger score always reads as a darker bar. */
export const evidenceColour = (p) =>
  `var(--ev-${p >= 0.9 ? 5 : p >= 0.75 ? 4 : p >= 0.55 ? 3 : p >= 0.35 ? 2 : 1})`;
