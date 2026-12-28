// Local retrieval. Turns a plain question into structured filters (types, options,
// amounts) plus full-text terms, with no AI involved. The AI chat uses the same
// function to decide which records the model gets to see.

import { dayOf, readDate } from './dates.js';
import { hasOptions, valueText } from './fields.js';

const plain = (s) => String(s).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const squash = (s) => plain(s).replace(/[^\p{L}\p{N}]/gu, '');
const singular = (w) => {
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
};
const key = (s) => singular(squash(s));

const STOP = new Set(`a an the and or of in on at to for from by with without about as is are was were be been am do does did
has have had i me my mine we us our you your he him his she her it its they them their this that these those there here who whom whose what
which when where why how many much count number total any some every each please show list find search get give tell see look need want know
knew knows met meet add added sum average avg mean combined happening happen work works working worked can could should would will s t d ll re ve m not no yes also just like into than then so if someone
somebody anyone something remember recall saved save called named name details detail info information contact work`.split(/\s+/));

const SYNONYMS = {
  vc: 'investor', vcs: 'investor', angel: 'investor', invest: 'investor', investing: 'investor', invested: 'investor',
  dev: 'developer', engineer: 'developer', programmer: 'developer', cofounder: 'founder', gotomarket: 'gtm',
};
const ALL = new Set(['contact', 'everyone', 'everybody', 'everything', 'entry', 'record']);
const KIND_WORDS = {
  phone: ['phone', 'mobile', 'cell', 'phonenumber', 'telephone'],
  email: ['email', 'mail', 'emailaddress'],
};

const SCALE = { k: 1e3, thousand: 1e3, l: 1e5, lakh: 1e5, m: 1e6, mn: 1e6, mm: 1e6, million: 1e6, cr: 1e7, crore: 1e7, b: 1e9, bn: 1e9, billion: 1e9 };
const UNIT = '(k|thousand|lakhs?|l|mn|mm|m|millions?|crores?|cr|bn|b|billions?)?';
const scaleOf = (u) => SCALE[u] ?? SCALE[u?.replace(/s$/, '')] ?? 1;

/** "$1.5M" -> 1500000. Returns null when there is no number in it. */
export function parseAmount(s) {
  const m = new RegExp(`(\\d[\\d,]*(?:\\.\\d+)?)\\s*${UNIT}(?![a-z])`).exec(plain(s));
  if (!m) return null;
  return Number(m[1].replaceAll(',', '')) * scaleOf(m[2]);
}
const AMOUNT = new RegExp(`(more than|greater than|over|above|at least|>=?|less than|under|below|at most|up to|<=?)\\s*[^\\p{L}\\p{N}\\s]?\\s*(\\d[\\d,]*(?:\\.\\d+)?\\s*${UNIT})(?![a-z])`, 'u');

const NOT = new Set(['without', 'no', 'not', 'missing', 'lack', 'lacking', 'lacks', 'except', 'excluding']);
const isNumber = (f) => f.kind === 'money' || f.kind === 'number';
const isDate = (f) => f.kind === 'date' || f.kind === 'datetime';

export function analyse(query, types) {
  // missing: field ids that must be empty. group: count per option of these fields.
  // rank: {dir, n} orders by a number field. recent: how many of the newest. total: 'sum' or 'average'.
  const out = { types: [], filters: [], missing: [], amount: null, date: null, asked: [], terms: [], all: false, rank: null, recent: 0, total: null, group: null };
  let q = plain(query);
  const take = (re) => { const m = re.exec(q); if (m) q = q.replace(m[0], ' '); return m; };
  const am = AMOUNT.exec(q);
  if (am) {
    out.amount = { below: /less|under|below|most|up to|</.test(am[1]), value: parseAmount(am[2]), label: am[0].trim() };
    q = q.replace(am[0], ' ');
  }
  out.date = readDate(q);
  if (out.date) q = q.replace(out.date.text, ' ');
  const fields = types.flatMap((t) => t.fields);
  let m;
  if ((m = take(/\b(latest|newest|most recent|recently|recent|last)(?: (\d+))?\b(?! name)/))) out.recent = Number(m[2]) || (m[1] === 'last' ? 1 : 5);
  else if ((m = take(/\b(most|highest|biggest|largest|top|least|lowest|smallest)(?: (\d+))?\b/))) out.rank = { dir: /least|lowest|smallest/.test(m[1]) ? 1 : -1, n: Number(m[2]) || 5 };
  if ((m = /\b(total|sum|combined|average|avg|mean)\b/.exec(q))) out.total = /av|mean/.test(m[1]) ? 'average' : 'sum';
  if (/\bwhere\b.*\b(met|meet)\b/.test(q)) out.asked.push(...fields.filter((f) => f.kind === 'link' && squash(f.label) === 'whereyoumet').map((f) => f.id));
  else if (/\bwhere\b/.test(q)) out.asked.push(...fields.filter((f) => ['venue', 'location', 'address', 'city'].includes(squash(f.label))).map((f) => f.id));
  if (/\bwhen\b/.test(q)) out.asked.push(...fields.filter(isDate).map((f) => f.id));
  if (!out.date && /\bnext\b/.test(q) && fields.some(isDate)) {
    q = q.replace(/\bnext\b/, ' ');
    const today = dayOf(new Date());
    out.date = { test: (x) => x >= today, order: 1, one: true, label: 'coming up' };
  }
  const words = q.replace(/['’]s\b/g, ' ').match(/[\p{L}\p{N}]+/gu) ?? [];

  const options = new Map(); const typeWords = new Map(); const labels = new Map();
  const push = (m, k, v) => { if (k) m.set(k, [...(m.get(k) ?? []), v]); };
  for (const t of types) {
    for (const w of new Set([key(t.name), key(t.plural)])) push(typeWords, w, t.id);
    for (const f of t.fields) {
      for (const w of new Set([key(f.label), ...(KIND_WORDS[f.kind] ?? [])])) push(labels, w, f.id);
      // "raised" should name the field "Money raised".
      if (isNumber(f)) for (const w of new Set(tokens(f.label).map(singular))) if (w !== key(f.label)) push(labels, w, f.id);
      for (const o of f.options) push(options, key(o), { fieldId: f.id, option: o });
    }
  }

  let not = false; let or = false; let by = false;
  for (let i = 0; i < words.length;) {
    let used = 0;
    for (let n = Math.min(4, words.length - i); n >= 1 && !used; n--) {
      const raw = singular(words.slice(i, i + n).join(''));
      const k = options.has(raw) ? raw : SYNONYMS[raw] ?? raw;
      if (by && labels.has(k)) {
        const ids = fields.filter((x) => labels.get(k).includes(x.id) && hasOptions(x)).map((x) => x.id);
        if (ids.length) { out.group = ids; used = n; break; }
      }
      if (options.has(k)) {
        const last = out.filters.at(-1);
        if (or && last && !not && !last.not) { last.any = [...last.any, ...options.get(k)]; last.label += ` or ${options.get(k)[0].option}`; }
        else if (!out.filters.some((f) => f.key === k)) out.filters.push({ key: k, not, label: `${not ? 'not ' : ''}${options.get(k)[0].option}`, any: options.get(k) });
        used = n;
      }
      // A word can name both a type and a field ("company"): keep both readings.
      if (typeWords.has(k) && !not) { out.types.push(...typeWords.get(k)); used = n; }
      if (labels.has(k)) { (not ? out.missing : out.asked).push(...labels.get(k)); used = n; }
      if (used) { not = false; or = false; by = false; }
    }
    if (!used) {
      const w = words[i];
      if (NOT.has(w)) not = true;
      else if (w === 'or') or = true;
      else if (w === 'by' || w === 'per' || w === 'each') by = true;
      else if (ALL.has(singular(w))) out.all = true;
      else if (!STOP.has(w)) { out.terms.push(w); not = false; or = false; by = false; }
      used = 1;
    }
    i += used;
  }
  // "invests at seed" names the field, so don't also match people whose own stage is seed.
  for (const f of out.filters) {
    const named = f.any.filter((x) => out.asked.includes(x.fieldId));
    if (named.length) f.any = named;
  }
  return out;
}

function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}

const tokens = (s) => plain(s).match(/[\p{L}\p{N}]+/gu) ?? [];
// Words of each record, kept until the record or its type is replaced.
const cache = new WeakMap();
function wordsOf(r, type) {
  const hit = cache.get(r);
  if (hit?.type === type) return hit;
  // Labels of configured fields stay out: otherwise searching "email" would
  // match everyone who has one.
  const body = [...type.fields.map((f) => valueText(f.kind, r.data[f.id])), ...r.extras.map((e) => `${e.label} ${e.value}`)];
  const entry = { type, name: tokens(r.name), body: tokens(body.join('\n')) };
  cache.set(r, entry);
  return entry;
}

/** Days a record belongs to: its own dates if its type has any, otherwise the day it was added. */
function daysOf(r, type, added) {
  const own = type.fields.filter(isDate);
  return own.length && !added ? own.map((f) => r.data[f.id]?.slice(0, 10)).filter(Boolean) : [dayOf(new Date(r.createdAt))];
}

export function search(query, types, allRecords) {
  const a = analyse(query, types);
  const typeById = new Map(types.map((t) => [t.id, t]));
  const records = allRecords.filter((r) => typeById.has(r.typeId));
  const kinds = new Map(types.flatMap((t) => t.fields.map((f) => [f.id, f.kind])));
  const docs = records.map((r) => ({ r, ...wordsOf(r, typeById.get(r.typeId)) }));

  /** Record -> score for one word. Matches word beginnings; rare words and names count for more. */
  function hits(w) {
    const forms = [w, singular(w)];
    const starts = (t) => forms.some((f) => t.startsWith(f));
    const out = new Map();
    for (const d of docs) {
      const n = d.body.filter(starts).length;
      const score = (d.name.some(starts) ? 8 : 0) + n / (n + 1);
      if (score) out.set(d.r, score);
    }
    const rarity = Math.log(1 + docs.length / (out.size || 1));
    for (const [r, score] of out) out.set(r, score * rarity);
    return out;
  }
  let vocabulary;
  const corrected = [];
  const found = [];
  const terms = a.terms.map((w) => {
    let h = hits(w);
    if (!h.size && w.length >= 4) {
      const max = w.length > 6 ? 2 : 1;
      let best = null;
      for (const term of vocabulary ??= new Set(docs.flatMap((d) => [...d.name, ...d.body]))) {
        const d = distance(w, term, max);
        if (d <= max && (!best || d < best.d)) best = { term, d };
      }
      if (best) { corrected.push({ from: w, to: best.term }); h = hits(best.term); w = best.term; }
    }
    found.push(h);
    return w;
  });
  const match = (all) => records
    .map((r) => ({ r, n: found.filter((h) => h.has(r)).length, score: found.reduce((sum, h) => sum + (h.get(r) ?? 0), 0) }))
    .filter((x) => (all ? x.n === found.length : x.n > 0))
    .sort((x, y) => y.score - x.score).map((x) => x.r);

  const added = /\b(add|added|saved?|met|meet)\b/i.test(query);
  const missable = (r) => typeById.get(r.typeId).fields.map((f) => f.id).filter((id) => a.missing.includes(id));
  const passes = (r, useTypes) => (!useTypes || !a.types.length || a.types.includes(r.typeId))
    && a.filters.every((f) => f.any.some(({ fieldId, option }) => [].concat(r.data[fieldId] ?? []).includes(option)) !== f.not)
    && (!a.missing.length || (missable(r).length > 0 && missable(r).every((id) => r.data[id] == null)))
    && (!a.date || daysOf(r, typeById.get(r.typeId), added).some(a.date.test))
    && (!a.amount || Object.entries(r.data).some(([id, v]) => {
      if (!['money', 'number'].includes(kinds.get(id))) return false;
      const n = parseAmount(v);
      return n != null && (a.amount.below ? n <= a.amount.value : n >= a.amount.value);
    }));
  const run = (joiner, useTypes, useFilters) => {
    const pool = joiner ? match(joiner === 'AND') : records;
    return useFilters ? pool.filter((r) => passes(r, useTypes)) : pool;
  };

  /** Ordering that the question asked for, applied to whatever matched. */
  function finish(list) {
    // "Who…" wants people, even when a company or event matches the same words.
    if (/^\s*(who|whom|whose)\b/i.test(query) && !a.types.length) {
      const people = list.filter((r) => /^users?$/.test(typeById.get(r.typeId).icon));
      if (people.length) list = people;
    }
    const numeric = types.flatMap((t) => t.fields).filter((f) => isNumber(f) && (a.asked.includes(f.id) || !a.asked.some((id) => /money|number/.test(kinds.get(id)))));
    const amountOf = (r) => { for (const f of numeric) { const n = parseAmount(r.data[f.id] ?? ''); if (n != null) return n; } return null; };
    if (a.total && !a.asked.some((id) => numeric.some((f) => f.id === id))) a.total = null;
    if (a.rank && numeric.length) list = list.filter((r) => amountOf(r) != null).sort((x, y) => a.rank.dir * (amountOf(x) - amountOf(y))).slice(0, a.rank.n);
    if (a.date?.order) {
      const first = (r) => daysOf(r, typeById.get(r.typeId), added).filter(a.date.test).sort()[0] ?? '';
      list = [...list].sort((x, y) => (first(x) < first(y) ? -1 : 1));
      if (a.date.one) list = list.slice(0, 1);
    }
    if (a.recent) list = [...list].sort((x, y) => (x.createdAt < y.createdAt ? 1 : -1)).slice(0, a.recent);
    return list;
  }

  const filtered = a.filters.length > 0 || a.missing.length > 0 || !!a.amount || !!a.date;
  const narrowed = filtered || a.types.length > 0;
  const steps = terms.length
    ? [['AND', true, true], ['AND', false, true], ['AND', false, false], ['OR', false, true, true], ['OR', false, false, true],
      ...(narrowed ? [[null, true, true, true]] : [])]
    : narrowed || a.all || a.rank || a.recent || a.group || a.total ? [[null, true, true], ...(filtered ? [[null, false, true]] : [])] : [];
  for (const [joiner, useTypes, useFilters, loose] of steps) {
    const results = finish(run(joiner, useTypes, useFilters));
    // The third step ignores filters, so it is only exact when there were none.
    if (results.length) return { ...a, terms, corrected, results, loose: !!loose || (!useFilters && filtered) };
  }
  return { ...a, terms, corrected, results: [], loose: false };
}
