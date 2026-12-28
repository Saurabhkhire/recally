// Reads "next week", "in March" or "12 May 2026" out of a question. Days are "YYYY-MM-DD" in local time.
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const M = `(${MONTHS.map((m) => `${m}|${m.slice(0, 3)}`).join('|')}|sept)`;
const pad = (n) => String(n).padStart(2, '0');
export const dayOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const between = (from, to) => (day) => day >= from && day <= to;

/** Returns {test(day), label, order, text}: `text` is the part of the question it used. Null when there is no date. */
export function readDate(q, now = new Date()) {
  const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()];
  const day = (n) => dayOf(new Date(y, m, d + n));
  const today = day(0);
  let hit;
  const found = (test, order = 0) => ({ test, order, label: hit[0].trim(), text: hit[0] });

  if ((hit = /\b(today|tonight|yesterday|tomorrow)\b/.exec(q))) {
    const on = day({ yesterday: -1, tomorrow: 1 }[hit[1]] ?? 0);
    return found((x) => x === on);
  }
  if ((hit = /\b(this|next|last|past) (weekend|week|month|year)\b/.exec(q))) {
    const n = { this: 0, next: 1 }[hit[1]] ?? -1;
    if (hit[2] === 'year') return found(between(`${y + n}-01-01`, `${y + n}-12-31`));
    if (hit[2] === 'month') return found(between(dayOf(new Date(y, m + n, 1)), dayOf(new Date(y, m + n + 1, 0))));
    const monday = n * 7 - ((now.getDay() + 6) % 7);
    return found(between(day(monday + (hit[2] === 'weekend' ? 5 : 0)), day(monday + 6)));
  }
  if ((hit = /\b(last|past|next) (\d{1,3}) (day|week|month)s?\b/.exec(q))) {
    const n = Number(hit[2]) * { day: 1, week: 7, month: 30 }[hit[3]];
    return found(hit[1] === 'next' ? between(today, day(n)) : between(day(-n), today));
  }
  if ((hit = /\b(upcoming|coming up|future)\b/.exec(q))) return found((x) => x >= today, 1);
  if ((hit = /\bpast\b(?= [a-z])/.exec(q))) return found((x) => x < today);
  if ((hit = /\b(20\d\d)-(\d\d)-(\d\d)\b/.exec(q))) { const on = hit[0]; return found((x) => x === on); }

  const month = (s) => MONTHS.findIndex((x) => x.startsWith(s.slice(0, 3)));
  // "May" and "Jan" are also words and names, so a month alone needs "in", "on" or its full, unambiguous name.
  hit = new RegExp(`\\b(?:(?:in|on|during|from|of|since) )?(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${M}\\b,?(?: (20\\d\\d)\\b)?`).exec(q);
  let parts = hit && { d: hit[1], m: hit[2], y: hit[3] };
  if (!hit && (hit = new RegExp(`\\b(?:(?:in|on|during|from|of|since) )?${M} (\\d{1,2})(?:st|nd|rd|th)?\\b,?(?: (20\\d\\d)\\b)?`).exec(q))) parts = { d: hit[2], m: hit[1], y: hit[3] };
  if (!hit && (hit = new RegExp(`\\b(?:in|during|from|of) ${M}\\b(?: (20\\d\\d)\\b)?`).exec(q) ?? new RegExp(`\\b${M} (20\\d\\d)\\b`).exec(q)
    ?? new RegExp(`\\b(${MONTHS.filter((x) => !['may', 'march', 'april', 'june', 'august'].includes(x)).join('|')})\\b`).exec(q))) parts = { m: hit[1], y: hit[2] };
  if (hit) {
    // Without a year, any year matches: "events in January" may mean the last one or the next.
    const tail = `-${pad(month(parts.m) + 1)}-${parts.d ? pad(parts.d) : ''}`;
    return found((x) => (parts.y ? x.startsWith(parts.y + tail) : x.slice(4).startsWith(tail)));
  }
  if ((hit = /\b(?:in|during|from) (20\d\d)\b/.exec(q))) { const at = hit[1]; return found((x) => x.startsWith(at)); }
  return null;
}
