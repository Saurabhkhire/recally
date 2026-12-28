// What the assistant can do with the notebook. The AI models and the offline
// commands both go through here, and nothing is changed before `confirm` says yes.
import { UserError, fold, hasOptions, text, uniq, valueText } from './fields.js';
import { dayOf } from './dates.js';
import { parseAmount, search } from './search.js';

const PAGE = 50;
const strings = { type: 'array', items: { type: 'string' } };
const OPS = ['is', 'contains', 'missing', 'present', 'at_least', 'at_most'];
const READ = [
  { name: 'search_entries', description: 'Keyword search over everything saved, tolerant of typos. It matches words, not meaning, so try other wordings if it finds too little. Best matches first.',
    parameters: { type: 'object', properties: { query: { type: 'string', description: 'A few keywords, a name or a short question' } }, required: ['query'] } },
  { name: 'list_entries', description: `Exact filtering, counting and sorting over all entries. Use it for "how many", "which", "all", "most" and "without" questions. Returns the exact total and up to ${PAGE} entries; raise offset for more.`,
    parameters: { type: 'object', properties: {
      type: { type: 'string', description: 'Name of an entry type, like Person. Leave out for all types' },
      filters: { type: 'array', description: 'All must hold', items: { type: 'object', properties: {
        field: { type: 'string', description: 'A field label, or Name, or Added (the day it was saved)' },
        op: { type: 'string', enum: OPS, description: 'at_least and at_most compare numbers, money and dates' },
        value: { type: 'string', description: 'Dates as YYYY-MM-DD. Leave out for missing and present' } }, required: ['field', 'op'] } },
      sort_by: { type: 'string', description: 'A field label, Name or Added' },
      descending: { type: 'boolean' },
      offset: { type: 'integer' } } } },
  { name: 'get_entries', description: 'Everything saved about these entries, including which other entries mention them.',
    parameters: { type: 'object', properties: { ids: strings }, required: ['ids'] } },
];
const WRITE = [
  { name: 'save_entries', description: 'Adds entries or changes existing ones. The owner sees the changes and must approve them, so call it directly instead of asking first. Put related changes in one call.',
    parameters: { type: 'object', properties: { entries: { type: 'array', items: { type: 'object', properties: {
      id: { type: 'string', description: 'Only to change an existing entry' },
      type: { type: 'string', description: 'Type name. Needed for a new entry' },
      name: { type: 'string', description: 'Needed for a new entry' },
      fields: { type: 'array', description: 'Only the fields to set. Each replaces what was there, so to add a tag or a note, include the old values too. An empty list of values clears the field.', items: { type: 'object', properties: {
        label: { type: 'string', description: 'A field label. Any other label is kept as an extra detail on that entry' },
        values: { ...strings, description: 'One value, or several for pick-many fields. Dates: YYYY-MM-DD, with THH:MM for times. Previous companies: "Role at Company"' } }, required: ['label', 'values'] } } } } } }, required: ['entries'] } },
  { name: 'delete_entries', description: 'Deletes entries for good, after the owner approves. Only when the owner asked for it.',
    parameters: { type: 'object', properties: { ids: strings }, required: ['ids'] } },
];
export const toolSpecs = (canWrite) => (canWrite ? [...READ, ...WRITE] : READ);

const typeOf = (r, types) => types.find((t) => t.id === r.typeId);
export function describeRecord(r, types) {
  const t = typeOf(r, types);
  const lines = [`[[${r.id}]] ${t.name}: ${r.name}`];
  for (const f of t.fields) {
    const v = valueText(f.kind, r.data[f.id]);
    if (v) lines.push(`${f.label}: ${v}`);
    else if (f.kind === 'images' && r.data[f.id]) lines.push(`${f.label}: ${r.data[f.id].length} saved`);
  }
  for (const e of r.extras) lines.push(`${e.label || 'Note'}: ${e.value}`);
  lines.push(`Added: ${dayOf(new Date(r.createdAt))}`);
  return lines.join('\n');
}

const findType = (types, name) => types.find((t) => [t.id, t.name, t.plural].some((x) => fold(x) === fold(name)));
const findField = (type, label) => type.fields.find((f) => fold(f.label) === fold(label)) ?? type.fields.find((f) => f.id === label);
const list = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);

/** Every value of a field as strings, so filters treat all kinds alike. */
function valuesOf(r, type, label) {
  if (fold(label) === 'name') return { kind: 'text', values: [r.name] };
  if (fold(label) === 'added') return { kind: 'date', values: [dayOf(new Date(r.createdAt))] };
  const f = findField(type, label);
  if (f) {
    const v = r.data[f.id];
    if (v == null) return { kind: f.kind, values: [] };
    return { kind: f.kind, values: f.kind === 'history' ? v.flatMap((h) => [h.company, h.role].filter(Boolean)) : list(v).map(String) };
  }
  return { kind: 'text', values: r.extras.filter((e) => fold(e.label) === fold(label)).map((e) => e.value) };
}
function holds(r, type, { field, op, value }) {
  const { kind, values } = valuesOf(r, type, field);
  if (op === 'missing') return !values.length;
  if (op === 'present') return values.length > 0;
  if (op === 'is') return values.some((v) => fold(v) === fold(value));
  if (op === 'contains') return values.some((v) => fold(v).includes(fold(value)));
  const compare = (a, b) => (op === 'at_least' ? a >= b : a <= b);
  // Dates compare as text; cutting to the same length makes "at most the 5th" include that whole day.
  if (kind === 'date' || kind === 'datetime') return values.some((v) => compare(v.slice(0, String(value).length), String(value)));
  const limit = parseAmount(value ?? '');
  return limit != null && values.some((v) => { const n = parseAmount(v); return n != null && compare(n, limit); });
}

/** Turns what a model or a command wrote into a stored value. */
function parseValue(f, raw) {
  const values = list(raw).map((v) => text(v)).filter(Boolean);
  if (!values.length) return undefined;
  if (f.kind === 'images') throw new UserError('Images can only be added in the entry’s form.');
  if (hasOptions(f)) {
    const canonical = uniq(values.map((v) => f.options.find((o) => fold(o) === fold(v)) ?? v));
    return f.kind === 'select' ? canonical[0] : canonical;
  }
  if (f.kind === 'history') return values.map((v) => { const at = v.toLowerCase().lastIndexOf(' at '); return at < 0 ? { role: '', company: v } : { role: v.slice(0, at), company: v.slice(at + 4) }; });
  const one = values.join(f.kind === 'longtext' ? '\n' : ', ');
  if (f.kind === 'date' || f.kind === 'datetime') {
    const m = /^(\d{4}-\d\d-\d\d)(?:[T ](\d\d:\d\d))?/.exec(one);
    if (!m || Number.isNaN(Date.parse(m[1]))) throw new UserError(`${f.label} needs a date like 2027-01-31${f.kind === 'datetime' ? 'T18:30' : ''}, not “${one}”.`);
    return f.kind === 'date' ? m[1] : `${m[1]}T${m[2] ?? '00:00'}`;
  }
  return one;
}

/**
 * load() -> {types, records} as they are now. change(fn) runs a database change.
 * confirm({title, items: [{title, lines: [{label, from, to}]}], danger}) -> whether the owner agreed.
 * run() returns {text, ids, done}; `text` is written for a model, or shown as is offline.
 */
export function toolbox({ load, change, confirm }) {
  async function save({ entries }) {
    const { types, records } = await load();
    if (!list(entries).length) throw new UserError('No entries were given.');
    const newOptions = [];
    const plan = entries.map((e) => {
      const old = e.id ? records.find((r) => r.id === e.id) : null;
      if (e.id && !old) throw new UserError(`There is no entry with the id ${e.id}.`);
      const type = old ? typeOf(old, types) : findType(types, e.type);
      if (!type) throw new UserError(`There is no type called “${e.type}”. Use one of: ${types.map((t) => t.name).join(', ')}.`);
      const name = text(e.name) || old?.name;
      if (!name) throw new UserError('A new entry needs a name.');
      const data = { ...old?.data };
      let extras = [...(old?.extras ?? [])];
      const lines = [];
      if (old && name !== old.name) lines.push({ label: 'Name', from: old.name, to: name });
      for (const { label, values } of list(e.fields)) {
        const f = findField(type, label);
        if (!f) {
          const value = list(values).map((v) => text(v)).filter(Boolean).join(', ');
          const was = extras.find((x) => fold(x.label) === fold(label));
          extras = extras.filter((x) => x !== was);
          if (value) extras.push({ label: text(label, 200), value });
          if (value !== (was?.value ?? '')) lines.push({ label, from: was?.value ?? '', to: value });
          continue;
        }
        const next = parseValue(f, values);
        const [from, to] = [valueText(f.kind, data[f.id]), valueText(f.kind, next)];
        if (next === undefined) delete data[f.id]; else data[f.id] = next;
        if (hasOptions(f)) for (const o of list(next)) if (!f.options.includes(o) && !list(old?.data[f.id]).includes(o)) newOptions.push([f.id, o]);
        if (from !== to) lines.push({ label: f.label, from, to });
      }
      const twin = !old && records.find((r) => r.typeId === type.id && fold(r.name) === fold(name));
      if (twin) lines.push({ label: 'Note', from: '', to: `You already have an entry called ${twin.name}.` });
      return { id: old?.id, changed: !old || lines.length > 0, body: { typeId: type.id, name, data, extras }, title: old ? `Change ${old.name}` : `Add ${type.name.toLowerCase()}: ${name}`, lines };
    }).filter((p) => p.changed);
    if (!plan.length) return { text: 'Nothing to change: those details are already saved.', ids: entries.map((e) => e.id).filter(Boolean) };
    if (!await confirm({ title: plan.length === 1 ? 'Save this?' : `Save these ${plan.length}?`, items: plan })) return { text: 'Not saved. The owner declined.', ids: [] };
    const ids = await change(async (d) => {
      for (const [fieldId, option] of newOptions) await d.addOption(fieldId, option);
      const saved = [];
      for (const p of plan) saved.push((await d.saveRecord(p.id ?? null, p.body)).id);
      return saved;
    });
    return { text: `Saved ${plan.map((p, i) => `[[${ids[i]}]]`).join(', ')}.`, ids, done: true };
  }

  async function remove({ ids }) {
    const { records } = await load();
    const gone = uniq(list(ids)).map((id) => records.find((r) => r.id === id) ?? (() => { throw new UserError(`There is no entry with the id ${id}.`); })());
    if (!gone.length) throw new UserError('No entries were given.');
    const ok = await confirm({ title: gone.length === 1 ? 'Delete this for good?' : `Delete these ${gone.length} for good?`, danger: true, items: gone.map((r) => ({ title: r.name, lines: [] })) });
    if (!ok) return { text: 'Not deleted. The owner declined.', ids: [] };
    await change(async (d) => { for (const r of gone) await d.deleteRecord(r.id); });
    return { text: `Deleted ${gone.map((r) => r.name).join(', ')}.`, ids: [], done: true };
  }

  const TOOLS = {
    save_entries: save,
    delete_entries: remove,
    async search_entries({ query }) {
      const { types, records } = await load();
      const { results, loose } = search(text(query), types, records);
      const shown = results.slice(0, 25);
      return { ids: shown.map((r) => r.id), text: shown.length ? `${results.length} found${loose ? ', loose matches only' : ''}${results.length > 25 ? '; the best 25 are shown' : ''}.\n\n${shown.map((r) => describeRecord(r, types)).join('\n\n')}` : 'Nothing found.' };
    },
    async list_entries({ type: name, filters, sort_by: sort, descending, offset }) {
      const { types, records } = await load();
      const type = name ? findType(types, name) : null;
      if (name && !type) throw new UserError(`There is no type called “${name}”. Use one of: ${types.map((t) => t.name).join(', ')}.`);
      const pool = records.filter((r) => !type || r.typeId === type.id);
      for (const f of list(filters)) {
        const known = ['name', 'added'].includes(fold(f.field)) || (type ? [type] : types).some((t) => findField(t, f.field)) || pool.some((r) => r.extras.some((e) => fold(e.label) === fold(f.field)));
        if (!known) throw new UserError(`There is no field called “${f.field}”.`);
        if (!OPS.includes(f.op)) throw new UserError(`op must be one of ${OPS.join(', ')}.`);
      }
      const hits = pool.filter((r) => list(filters).every((f) => holds(r, typeOf(r, types), f)));
      if (sort) {
        const keyOf = (r) => { const { kind, values: [v] } = valuesOf(r, typeOf(r, types), sort); return v == null ? null : kind === 'money' || kind === 'number' ? parseAmount(v) : fold(v); };
        const keys = new Map(hits.map((r) => [r, keyOf(r)]));
        hits.sort((a, b) => { const [x, y] = [keys.get(a), keys.get(b)]; return x == null || y == null ? (x == null) - (y == null) : (x < y ? -1 : x > y ? 1 : 0) * (descending ? -1 : 1); });
      }
      const from = Math.max(0, Number(offset) || 0);
      const shown = hits.slice(from, from + PAGE);
      return { ids: shown.map((r) => r.id), text: `Total: ${hits.length}.${shown.length < hits.length ? ` Showing ${from + 1} to ${from + shown.length}.` : ''}\n\n${shown.map((r) => describeRecord(r, types)).join('\n\n')}` };
    },
    async get_entries({ ids }) {
      const { types, records } = await load();
      const hits = list(ids).map((id) => records.find((r) => r.id === id)).filter(Boolean).slice(0, PAGE);
      if (!hits.length) throw new UserError('No entries have those ids.');
      return { ids: hits.map((r) => r.id), text: hits.map((r) => {
        const by = records.filter((x) => x.id !== r.id && typeOf(x, types).fields.some((f) => f.target === r.typeId && list(x.data[f.id]).some((v) => fold(v.company ?? v) === fold(r.name))));
        return describeRecord(r, types) + (by.length ? `\nMentioned by: ${by.map((x) => `[[${x.id}]] ${x.name}`).join(', ')}` : '');
      }).join('\n\n') };
    },
  };
  return async (name, input) => {
    if (!Object.hasOwn(TOOLS, name)) throw new UserError(`There is no tool called ${name}.`);
    return TOOLS[name](input && typeof input === 'object' ? input : {});
  };
}
