// What a field can hold, and how its values are checked and shown as text.
export const KINDS = ['text', 'longtext', 'phone', 'email', 'url', 'number', 'money', 'date', 'datetime',
  'select', 'multiselect', 'images', 'link', 'history'];
export const hasOptions = (f) => f.kind === 'select' || f.kind === 'multiselect';
export const hasTarget = (f) => f.kind === 'link' || f.kind === 'history';
export const isId = (v) => typeof v === 'string' && /^\w{1,64}$/.test(v);

/** An error whose message is written for the person using the app. */
export class UserError extends Error {}

export const newId = (length = 10) => [...crypto.getRandomValues(new Uint8Array(length))].map((b) => (b % 36).toString(36)).join('');
export const text = (v, max = 100_000) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '');
/** For comparing: ignores case, accents and outer spaces. */
export const fold = (s) => String(s ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();
export const uniq = (list) => [...new Set(list)];
export const cleanOptions = (o) => uniq((Array.isArray(o) ? o : []).map((x) => text(x, 100)).filter(Boolean));

/** Coerces a value to its field kind. Returns undefined when empty. */
export function cleanValue(kind, v) {
  if (kind === 'multiselect' || kind === 'images') {
    const items = uniq((Array.isArray(v) ? v : []).map((x) => text(x, 200)).filter(kind === 'images' ? isId : Boolean));
    return items.length ? items : undefined;
  }
  if (kind === 'history') {
    const items = (Array.isArray(v) ? v : []).map((x) => ({ company: text(x?.company, 500), role: text(x?.role, 500) })).filter((x) => x.company || x.role);
    return items.length ? items : undefined;
  }
  return text(v) || undefined;
}

export function valueText(kind, v) {
  if (v == null || kind === 'images') return '';
  if (kind === 'multiselect') return v.join(', ');
  if (kind === 'history') return v.map((h) => [h.role, h.company].filter(Boolean).join(' at ')).join('; ');
  if (kind === 'datetime') return String(v).replace('T', ' ');
  return String(v);
}
export const imageIds = (record, type) => type.fields.filter((f) => f.kind === 'images').flatMap((f) => record.data[f.id] ?? []);
