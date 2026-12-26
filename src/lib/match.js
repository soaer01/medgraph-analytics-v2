/*
 * Finding the entities a question names, kept free of the graph so it can be
 * tested on its own. graph.js builds the index and passes it in.
 *
 * The first version only found a name spelled exactly as Hetionet spells it,
 * left out every gene, and ignored entities added through the intake page, so
 * "docetaxcel", "TP53" and "type 2 diabetes" all came back empty and the
 * assistant reported that the graph knew nothing about them. Matching now runs
 * in four passes, cheapest first: exact names, gene symbols, a name the text
 * starts (type 2 diabetes for type 2 diabetes mellitus), and a near spelling.
 * Each hit says how it was found, so an answer can say how it read the question.
 */
// Words a question is made of but no entity is named after. Kept out of the
// fuzzy pass, which would otherwise read "relation" as a near miss for
// something and pull in an entity nobody asked about.
const STOP = new Set(('a an and any are as at be by can could do does drug drugs disease diseases gene genes for from has have how ' +
  'in into is it its link links me more most of on or other others related relationship relationships show tell than that the their them ' +
  'there these this those to treat treats treated treatment what which who why will with about carry carries feature features ' +
  'characteristic characteristics node nodes compound compounds explain describe give list find known new use used uses work works ' +
  'between connected connection connections associated target targets similar like does mean affect affects cause causes').split(' '));

/** Edit distance with adjacent swaps (optimal string alignment), stopping once it passes `max`. */
export function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2 = null, prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i]; let best = i;
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2] + 1);
      row.push(d); if (d < best) best = d;
    }
    if (best > max) return max + 1;
    prev2 = prev; prev = row;
  }
  return prev[b.length];
}

/** How many typing mistakes a word of this length may carry and still count as meant. */
const allowance = (len) => (len >= 9 ? 2 : len >= 5 ? 1 : 0);


/**
 * index: { exact: Map(name -> [i]), named: [{ i, name }], symbols: Map(symbol -> i) },
 * with every name already passed through `normalise`. Returns Map(i -> { how, matchedAs }).
 */
export function findMentions(text, { exact, named, symbols }, normalise) {
  const words = normalise(text).trim().split(' ').filter(Boolean);
  const raw = text.split(/[^A-Za-z0-9\-]+/).filter(Boolean);
  const found = new Map();
  const used = new Set();
  const free = (s, len) => { for (let k = 0; k < len; k++) if (used.has(s + k)) return false; return true; };
  const take = (i, how, from, to) => {
    if (!found.has(i)) found.set(i, { how, matchedAs: words.slice(from, to).join(' ') });
    for (let k = from; k < to; k++) used.add(k);
  };

  // 1. Exact names, longest first, so "breast cancer" wins over "cancer".
  for (let len = Math.min(6, words.length); len >= 1; len--) {
    for (let s = 0; s + len <= words.length; s++) {
      if (!free(s, len)) continue;
      const phrase = words.slice(s, s + len).join(' ');
      const singular = phrase.endsWith('s') ? phrase.slice(0, -1) : null;
      const hit = exact.get(phrase) ?? (singular && exact.get(singular));
      if (hit && (len > 1 || phrase.length >= 4)) hit.forEach((i) => take(i, 'name', s, s + len));
    }
  }

  // 2. Gene symbols, written in capitals or carrying a digit, so the English
  //    word "set" does not become the gene SET.
  for (const token of raw) {
    const key = token.toLowerCase();
    if (!symbols.has(key) || STOP.has(key)) continue;
    if (token.length >= 2 && (token === token.toUpperCase() || /\d/.test(token))) {
      const pos = Math.max(words.indexOf(key), 0);
      take(symbols.get(key), 'symbol', pos, pos + 1);
    }
  }

  // 3. A phrase a name starts with: "type 2 diabetes" -> "type 2 diabetes mellitus".
  for (let len = Math.min(5, words.length); len >= 1; len--) {
    for (let s = 0; s + len <= words.length; s++) {
      if (!free(s, len)) continue;
      const phrase = words.slice(s, s + len).join(' ');
      if (STOP.has(phrase) || (len === 1 && phrase.length < 7) || phrase.length < 6) continue;
      const hits = named.filter((n) => n.name.startsWith(phrase + ' '));
      if (hits.length && hits.length <= 3) hits.forEach((n) => take(n.i, 'start', s, s + len));
    }
  }

  // 4. Near spellings of one word or a two-word phrase, best match only.
  for (let len = 2; len >= 1; len--) {
    for (let s = 0; s + len <= words.length; s++) {
      if (!free(s, len)) continue;
      const phrase = words.slice(s, s + len).join(' ');
      if (STOP.has(phrase) || phrase.length < 5 || /^\d+$/.test(phrase)) continue;
      if (len === 2 && words.slice(s, s + 2).some((w) => STOP.has(w))) continue;
      const max = allowance(phrase.length);
      let best = max + 1, picks = [];
      for (const n of named) {
        const d = distance(phrase, n.name, max);
        if (d < best) { best = d; picks = [n.i]; } else if (d === best && d <= max) picks.push(n.i);
      }
      if (best <= max && picks.length <= 2) picks.forEach((i) => take(i, 'spelling', s, s + len));
    }
  }
  return found;
}
