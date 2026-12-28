// Offline commands for the chat: "add Maya Chen, investor at Acme, met at Demo Day",
// "change Maya's email to m@x.co", "tag Maya as Founder", "delete Maya". Fixed wordings only.
import { fold, hasOptions } from './fields.js';
import { search } from './search.js';

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Returns {tool, input}, {say} when it is a command that can't be carried out, or null for a question. */
export function readCommand(question, types, records) {
  const q = question.trim().replace(/^(please|can you|could you)\s+/i, '').replace(/[.!?]+$/, '');
  let m;
  const one = (name) => {
    const exact = records.filter((r) => fold(r.name) === fold(name));
    const hits = exact.length ? exact : (({ results, loose }) => (loose ? [] : results))(search(name, types, records)).filter((r) => fold(r.name).includes(fold(name).split(/\s+/)[0]));
    if (hits.length === 1) return hits[0];
    return { say: hits.length ? `${hits.length} entries match “${name}”: ${hits.slice(0, 5).map((r) => r.name).join(', ')}. Use the full name, or open the right one.` : `You have no entry called “${name}”.` };
  };
  const set = (r, label, values) => (r.say ? r : { tool: 'save_entries', input: { entries: [{ id: r.id, fields: [{ label, values }] }] } });
  const typeOf = (r) => types.find((t) => t.id === r.typeId);

  if ((m = /^(?:delete|remove)\s+(.+)$/i.exec(q))) {
    const r = one(m[1]);
    return r.say ? r : { tool: 'delete_entries', input: { ids: [r.id] } };
  }
  if ((m = /^add (?:a )?note (?:to|for|about|on)\s+(.+?)\s*[:,-]\s+(.+)$/i.exec(q))) {
    const r = one(m[1]);
    if (r.say) return r;
    const f = typeOf(r).fields.find((x) => x.kind === 'longtext');
    return set(r, f?.label ?? 'Note', [f ? r.data[f.id] : '', m[2]].filter(Boolean));
  }
  if ((m = /^tag\s+(.+?)\s+(?:as|with)\s+(.+)$/i.exec(q))) {
    const r = one(m[1]);
    if (r.say) return r;
    const f = typeOf(r).fields.find((x) => x.kind === 'multiselect');
    return f ? set(r, f.label, [...(r.data[f.id] ?? []), ...m[2].split(/\s*(?:,|\band\b)\s*/).filter(Boolean)]) : { say: `${typeOf(r).plural} have no tags.` };
  }
  if ((m = /^(?:set|change|update)\s+(.+?)['’]s?\s+(.+?)\s+(?:to|as|=|:)\s+(.+)$/i.exec(q))) {
    const r = one(m[1]);
    if (r.say) return r;
    const f = labelled(typeOf(r), m[2]);
    return f ? set(r, f.label, f.kind === 'multiselect' ? m[3].split(/\s*,\s*/) : [m[3]]) : { say: `${typeOf(r).plural} have no field called “${m[2]}”.` };
  }
  if ((m = /^(?:add|create)\s+(?:(?:a|an|the|new)\s+)*(.+)$/is.exec(q))) return add(m[1], types);
  return null;
}

const NICK = { phone: ['phone', 'mobile', 'number'], email: ['email', 'mail'] };
const labelled = (type, name) => type.fields.find((f) => fold(f.label) === fold(name)) ?? type.fields.find((f) => NICK[f.kind]?.includes(fold(name)))
  ?? type.fields.find((f) => fold(f.label).split(/\s+/).includes(fold(name)));

function add(rest, types) {
  let type = null;
  const fields = new Map();
  const put = (f, v) => fields.set(f.label, [...(f.kind === 'multiselect' || f.kind === 'longtext' ? fields.get(f.label) ?? [] : []), v]);
  const optionIn = (t, word) => { for (const f of t.fields.filter(hasOptions)) { const o = f.options.find((x) => fold(x) === fold(word)); if (o) return [f, o]; } return null; };
  const person = types.find((t) => /^users?$/.test(t.icon)) ?? types[0];
  if (!person) return { say: 'Create a type in Customize first.' };

  // Leading words may name the type or a tag: "add investor Maya Chen".
  for (let m; (m = /^(\S+)\s+(.+)$/s.exec(rest));) {
    const t = types.find((x) => fold(x.name) === fold(m[1]));
    const o = !t && optionIn(type ?? person, m[1]);
    if (t && !type) type = t; else if (o) put(...o); else if (!/^(named|called)$/i.test(m[1])) break;
    rest = m[2];
  }
  type ??= person;
  // "Maya Chen from Acme met at Demo Day, …": what follows the name may come without a comma.
  const [first, ...later] = rest.split(/\s*[,;\n]\s*/);
  const [name, ...details] = [...first.split(/(?<!\b(?:met|works?))\s+(?=(?:who|works?|from|at|met|with|email|phone)\s)/i), ...later].map((x) => x.trim()).filter(Boolean);
  const pick = (test) => type.fields.find(test);
  const company = pick((f) => f.kind === 'link' && fold(f.label) !== 'where you met');
  const role = pick((f) => f.kind === 'text' && fold(f.label) === 'role');
  for (const raw of details) {
    const d = raw.replace(/^(?:who|and|with|is|a|an)\s+(?:is\s+)?(?:an?\s+)?/i, '');
    let m; let f;
    const byLabel = type.fields.flatMap((x) => [x.label, ...(NICK[x.kind] ?? [])].map((l) => [x, l])).sort((a, b) => b[1].length - a[1].length)
      .find(([, l]) => new RegExp(`^${escape(l)}(?:\\s*[:=]\\s*|\\s+(?:is\\s+)?)\\S`, 'i').test(d));
    if ((m = /^(?:(?:we|i)\s+)?met\s+(?:(?:him|her|them)\s+)?(?:at|in|on|during)\s+(.+)$/i.exec(d)) && (f = pick((x) => fold(x.label) === 'where you met'))) put(f, m[1]);
    else if (byLabel) put(byLabel[0], d.replace(new RegExp(`^${escape(byLabel[1])}\\s*(?:[:=]|is\\b)?\\s*`, 'i'), ''));
    else if (/^[^\s@]+@[^\s@]+\.\w+$/.test(d) && (f = pick((x) => x.kind === 'email'))) put(f, d);
    else if (/^\+?[\d\s().-]{7,}$/.test(d) && (f = pick((x) => x.kind === 'phone'))) put(f, d);
    else if (/^(https?:\/\/|www\.)\S+$|^\S+\.\w{2,}\/\S*$/i.test(d) && (f = pick((x) => x.kind === 'url' && (/linkedin/i.test(d) === /linkedin/i.test(x.label))))) put(f, d);
    else if (optionIn(type, d)) put(...optionIn(type, d));
    else if (/^\d{4}-\d\d-\d\d([ T]\d\d:\d\d)?$/.test(d) && (f = pick((x) => x.kind === 'datetime' || x.kind === 'date'))) put(f, d);
    else if (company && (m = /^(?:works?\s+)?(?:at|for|from)\s+(.+)$/i.exec(d))) put(company, m[1]);
    else if (company && (m = /^(.+?)\s+at\s+(.+)$/i.exec(d))) {
      const o = optionIn(type, m[1]);
      if (o) put(...o); else if (role) put(role, m[1]);
      put(company, m[2]);
    } else if ((f = pick((x) => x.kind === 'longtext'))) put(f, d);
  }
  if (!name) return { say: 'Say who to add, like “add Maya Chen, investor at Acme”.' };
  return { tool: 'save_entries', input: { entries: [{ type: type.name, name, fields: [...fields].map(([label, values]) => ({ label, values })) }] } };
}
