/* The mark set.
 *
 * Drawn in the notation of the subject rather than picked from an icon pack:
 * a compound is an aromatic ring, a disease is a lesion, a gene is a flattened
 * double helix. The same three marks identify a node everywhere it appears, so
 * a kind can be read without the label.
 */

const S = ({ size = 16, children, ...rest }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"
    aria-hidden="true" focusable="false" {...rest}>
    {children}
  </svg>
);

/* ---------- node kinds ---------- */

/** Compound: a benzene ring, the signature of a small molecule. */
export const Compound = (p) => (
  <S {...p}>
    <path d="M12 2.6 20.1 7.3v9.4L12 21.4 3.9 16.7V7.3Z" />
    <path d="M12 6.2 17 9.1v5.8L12 17.8 7 14.9V9.1Z" opacity=".45" />
  </S>
);

/** Disease: a lesion. A broken ring around a dense centre. */
export const Disease = (p) => (
  <S {...p}>
    <path d="M16.6 4.6a9 9 0 1 1-6.9-1.4" />
    <path d="M12 7.6a4.4 4.4 0 1 0 4.3 5.3" />
    <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
  </S>
);

/** Gene: a double helix, flattened to its rungs. */
export const Gene = (p) => (
  <S {...p}>
    <path d="M7.5 3c0 4.5 9 5.5 9 9s-9 4.5-9 9" />
    <path d="M16.5 3c0 4.5-9 5.5-9 9s9 4.5 9 9" />
    <path d="M8.8 7h6.4M7.6 12h8.8M8.8 17h6.4" opacity=".5" />
  </S>
);

export const KIND_MARK = { Compound, Disease, Gene };

/* ---------- places in the app ---------- */

/** Overview: the ranked readout, three measured bars. */
export const Readout = (p) => (
  <S {...p}>
    <path d="M3.2 4.4h2.2M3.2 12h2.2M3.2 19.6h2.2" opacity=".5" />
    <path d="M7.6 4.4h13M7.6 12h8.4M7.6 19.6h10.6" strokeWidth="2.6" />
  </S>
);

/** Repurposing: a sorted distribution with the threshold marked. */
export const Rank = (p) => (
  <S {...p}>
    <path d="M3 20.4h18" opacity=".5" />
    <path d="M5.4 20.4V9.6M10.2 20.4V4.2M15 20.4V12.4M19.8 20.4V15.8" strokeWidth="2.4" />
    <path d="M12.6 2.6v19" strokeDasharray="2 2.4" opacity=".6" />
  </S>
);

/** Explorer: a node joined into the lattice. */
export const Lattice = (p) => (
  <S {...p}>
    <path d="M12 7.6 16.6 10v4.8L12 17.2 7.4 14.8V10Z" />
    <path d="M16.6 10 21 7.6M16.6 14.8 21 17.2M7.4 10 3 7.6M7.4 14.8 3 17.2M12 7.6V3" opacity=".55" />
    <circle cx="12" cy="3" r="1.4" fill="currentColor" stroke="none" />
    <circle cx="21" cy="7.6" r="1.4" fill="currentColor" stroke="none" />
    <circle cx="3" cy="17.2" r="1.4" fill="currentColor" stroke="none" />
  </S>
);

/** Documents: a page with a corner turned. */
export const Page = (p) => (
  <S {...p}>
    <path d="M5.6 2.6h8L19 8v13.4H5.6Z" />
    <path d="M13.6 2.6V8H19" />
    <path d="M8.6 12.4h7.2M8.6 16.2h5" opacity=".55" />
  </S>
);

/** Ask: a question put to the evidence, drawn as a query bracket. */
export const Query = (p) => (
  <S {...p}>
    <path d="M8.4 3.4C5.6 3.4 5.6 8 5.6 8s0 4-2.4 4c2.4 0 2.4 4 2.4 4s0 4.6 2.8 4.6" />
    <path d="M15.6 3.4c2.8 0 2.8 4.6 2.8 4.6s0 4 2.4 4c-2.4 0-2.4 4-2.4 4s0 4.6-2.8 4.6" />
    <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
  </S>
);

/** Methods: the flask the numbers came out of. */
export const Flask = (p) => (
  <S {...p}>
    <path d="M9.4 2.8h5.2M10.4 2.8v6.4L4.9 18.4a2 2 0 0 0 1.7 3h10.8a2 2 0 0 0 1.7-3l-5.5-9.2V2.8" />
    <path d="M7.4 15.2h9.2" opacity=".55" />
    <circle cx="10.4" cy="17.8" r="1" fill="currentColor" stroke="none" opacity=".6" />
    <circle cx="13.8" cy="18.8" r=".8" fill="currentColor" stroke="none" opacity=".6" />
  </S>
);

/** Guide: a bench card with a tab. */
export const Guide = (p) => (
  <S {...p}>
    <path d="M3.2 6.2a2 2 0 0 1 2-2h4l1.6 2h8a2 2 0 0 1 2 2v11.6a2 2 0 0 1-2 2H5.2a2 2 0 0 1-2-2Z" />
    <path d="M7.4 12.4h9.2M7.4 16h6" opacity=".55" />
  </S>
);

/* ---------- small utilities ---------- */

export const Star = ({ filled = false, size = 16, ...p }) => (
  <S size={size} {...p}>
    <path d="M12 3.4 14.7 9l6.1.9-4.4 4.3 1 6.1L12 17.4 6.6 20.3l1-6.1L3.2 9.9 9.3 9Z"
      fill={filled ? 'currentColor' : 'none'} />
  </S>
);

export const Close = (p) => <S {...p}><path d="M5.6 5.6 18.4 18.4M18.4 5.6 5.6 18.4" /></S>;
export const Chevron = ({ open = false, style, ...p }) => (
  <S {...p} style={{ transition: 'transform .18s ease', transform: open ? 'rotate(90deg)' : undefined, ...style }}>
    <path d="M9 4.8 16.2 12 9 19.2" />
  </S>
);
export const Download = (p) => (
  <S {...p}><path d="M12 3.2v12M7.4 10.8 12 15.4l4.6-4.6M4 20.4h16" /></S>
);
export const Keys = (p) => (
  <S {...p}><rect x="2.8" y="5.6" width="18.4" height="12.8" rx="2.4" /><path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10" opacity=".6" /></S>
);

/** A node's kind mark, sized for inline use and coloured by its own variable. */
/** Intake: new material funnelled into the collection. */
export const Intake = (p) => (
  <S {...p}>
    <path d="M3.4 4.2h17.2l-6.5 7.6v7.4l-4.2 2.4v-9.8z" />
    <path d="M12 2v0" />
  </S>
);

export function KindMark({ kind, size = 14 }) {
  const Mark = KIND_MARK[kind];
  return Mark ? <Mark size={size} className={`k-${kind}`} style={{ flex: 'none' }} /> : null;
}

/** Daylight: the page in its printed, paper-white state. */
export const Sun = (p) => (
  <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.3" {...p}>
    <circle cx="8" cy="8" r="3.1" />
    <path d="M8 1.4v1.7M8 12.9v1.7M1.4 8h1.7M12.9 8h1.7M3.4 3.4l1.2 1.2M11.4 11.4l1.2 1.2M12.6 3.4l-1.2 1.2M4.6 11.4l-1.2 1.2" strokeLinecap="round" />
  </svg>
);

/** Night: the same instrument read in the dark. */
export const Moon = (p) => (
  <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.3" {...p}>
    <path d="M13 9.6A5.6 5.6 0 0 1 6.4 3a5.6 5.6 0 1 0 6.6 6.6Z" strokeLinejoin="round" />
  </svg>
);
