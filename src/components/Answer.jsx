/*
 * An answer, rendered from the small Markdown subset the model is asked for.
 *
 * The first version split on blank lines and printed each block with
 * white-space: pre-wrap, so a list arrived as hyphens at the start of lines,
 * **bold** had its asterisks stripped but nothing bolded, and a heading showed
 * its hashes. This reads headings, bullet and numbered lists, bold, italics and
 * inline code, and turns every [G1] or [D2] marker into a chip that opens the
 * evidence it points at. It is written to cope with half an answer, because it
 * re-renders on every streamed chunk.
 */

const CITE = /\[((?:[DG]\d+)(?:\s*[,;]\s*[DG]\d+)*)\]/g;

/** Inline text: bold, italics, code and citation markers. */
function inline(text, onCite, key = 'i') {
  const out = [];
  let rest = text;
  let k = 0;
  // Tokens in the order they are matched; the earliest one in the string wins.
  const patterns = [
    ['cite', CITE],
    ['code', /`([^`]+)`/g],
    ['bold', /\*\*([^*]+)\*\*/g],
    ['italic', /(?<![*\w])[*_]([^*_\n]+)[*_](?![*\w])/g],
  ];
  while (rest) {
    let best = null;
    for (const [type, re] of patterns) {
      re.lastIndex = 0;
      const m = re.exec(rest);
      if (m && (!best || m.index < best.m.index)) best = { type, m };
    }
    if (!best) { out.push(rest); break; }
    const { type, m } = best;
    if (m.index) out.push(rest.slice(0, m.index));
    const id = `${key}-${k++}`;
    if (type === 'cite') {
      for (const marker of m[1].split(/\s*[,;]\s*/)) {
        out.push(
          <button key={`${id}-${marker}`} type="button" className={`cite cite-${marker[0]}`} onClick={() => onCite?.(marker)}
            title={marker[0] === 'G' ? 'A fact from the graph' : 'A passage from your documents'}>
            {marker}
          </button>,
        );
      }
    } else if (type === 'code') out.push(<code key={id}>{m[1]}</code>);
    else if (type === 'bold') out.push(<strong key={id}>{inline(m[1], onCite, id)}</strong>);
    else out.push(<em key={id}>{inline(m[1], onCite, id)}</em>);
    rest = rest.slice(m.index + m[0].length);
  }
  // A bold or italic opened but not yet closed while streaming: show the text, hide the asterisks.
  return out.map((p) => (typeof p === 'string' ? p.replace(/\*\*(?=\S)/g, '') : p));
}

/** Lines into blocks: headings, lists (nested one level by indent) and paragraphs. */
function blocks(text) {
  const lines = text.replace(/\r/g, '').split('\n');
  const out = [];
  let para = [];
  let list = null;
  const flushPara = () => { if (para.length) { out.push({ type: 'p', text: para.join(' ') }); para = []; } };
  const flushList = () => { if (list) { out.push(list); list = null; } };

  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) { flushPara(); flushList(); continue; }
    const heading = /^\s*(#{1,4})\s+(.*)$/.exec(line);
    const bullet = /^(\s*)(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line);
    if (heading) { flushPara(); flushList(); out.push({ type: 'h', level: heading[1].length, text: heading[2].replace(/#+$/, '').trim() }); continue; }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { flushPara(); flushList(); continue; }
    if (bullet) {
      flushPara();
      const ordered = /^\s*\d/.test(line);
      const depth = bullet[1].replace(/\t/g, '  ').length >= 2 ? 1 : 0;
      if (!list || (depth === 0 && list.ordered !== ordered)) { flushList(); list = { type: 'list', ordered, items: [] }; }
      if (depth === 1 && list.items.length) (list.items.at(-1).children ??= []).push(bullet[2]);
      else list.items.push({ text: bullet[2] });
      continue;
    }
    // A wrapped continuation of the last list item.
    if (list && /^\s{2,}\S/.test(raw)) { list.items.at(-1).text += ` ${line.trim()}`; continue; }
    flushList();
    para.push(line.trim());
  }
  flushPara(); flushList();
  return out;
}

export default function Answer({ text, onCite, live = false }) {
  if (!text) return null;
  return (
    <div className={`answer${live ? ' is-live' : ''}`}>
      {blocks(text).map((b, i) => {
        if (b.type === 'h') {
          const H = b.level <= 3 ? 'h3' : 'h4';
          return <H key={i}>{inline(b.text, onCite, `h${i}`)}</H>;
        }
        if (b.type === 'list') {
          const L = b.ordered ? 'ol' : 'ul';
          return (
            <L key={i}>
              {b.items.map((it, j) => (
                <li key={j}>
                  {inline(it.text, onCite, `l${i}-${j}`)}
                  {it.children && <ul>{it.children.map((c, n) => <li key={n}>{inline(c, onCite, `l${i}-${j}-${n}`)}</li>)}</ul>}
                </li>
              ))}
            </L>
          );
        }
        return <p key={i}>{inline(b.text, onCite, `p${i}`)}</p>;
      })}
    </div>
  );
}
