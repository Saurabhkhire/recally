// All reads and writes. Data lives in this browser's IndexedDB and nowhere else.
import { openDB } from 'idb';
import { DEFAULT_TYPES, metFields } from './defaults.js';
import { KINDS, UserError, cleanOptions, cleanValue, fold, hasOptions, hasTarget, imageIds, isId, newId, text, uniq } from './fields.js';
import { makeZip, readZip } from './zip.js';

const STORES = ['types', 'records', 'images'];
const byPosition = (a, b) => a.position - b.position;
const newestFirst = (a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id < b.id ? 1 : -1);
const required = (v, what) => {
  const t = text(v, 200);
  if (!t) throw new UserError(`${what} can't be empty.`);
  return t;
};

/** Builds a complete, valid field from loose input. `siblings` are the type's other fields. */
function makeField(p, siblings) {
  if (!KINDS.includes(p.kind)) throw new UserError('Pick a kind of field.');
  const f = { id: isId(p.id) ? p.id : newId(), label: required(p.label, 'The label'), kind: p.kind, options: [], target: null, showIf: null, onHome: false };
  if (hasOptions(f)) { f.options = cleanOptions(p.options); f.onHome = !!p.onHome; }
  if (hasTarget(f)) f.target = isId(p.target) ? p.target : null;
  const driver = siblings.find((s) => s.id === p.showIf?.fieldId && s.id !== f.id && hasOptions(s));
  const when = cleanOptions(p.showIf?.options);
  if (driver && when.length) f.showIf = { fieldId: driver.id, options: when };
  return f;
}
function makeType(p, position) {
  const name = required(p.name, 'The name');
  const type = { id: isId(p.id) ? p.id : newId(), name, plural: text(p.plural, 200) || `${name}s`, icon: text(p.icon, 40) || 'star', position, fields: [] };
  const raw = Array.isArray(p.fields) ? p.fields : [];
  type.fields = raw.map((f) => makeField(f, raw));
  return type;
}
function makeRecord(p, type) {
  const name = text(p.name, 300);
  if (!name) throw new UserError('Give it a name. Everything else is optional.');
  const data = {};
  for (const f of type.fields) {
    const v = cleanValue(f.kind, p.data?.[f.id]);
    if (v !== undefined) data[f.id] = v;
  }
  const extras = (Array.isArray(p.extras) ? p.extras : [])
    .map((e) => ({ label: text(e?.label, 200), value: text(e?.value) })).filter((e) => e.label || e.value);
  const now = new Date().toISOString();
  const date = (v) => (Number.isNaN(Date.parse(v)) ? now : new Date(v).toISOString());
  return { id: isId(p.id) ? p.id : newId(), typeId: type.id, name, data, extras, favorite: !!p.favorite, createdAt: date(p.createdAt), updatedAt: date(p.updatedAt) };
}

/** Version 2 added events, and where you met a person or company. Returns the types with those added. */
function addEvents(types) {
  const standard = DEFAULT_TYPES.find((t) => t.id === 'event');
  // Someone may have made their own Event type already: complete it instead of adding a second one.
  const mine = types.find((t) => t.id === 'event') ?? types.find((t) => fold(t.name) === 'event');
  const complete = (type, extra) => {
    const fresh = extra.filter((f) => !type.fields.some((x) => x.id === f.id || fold(x.label) === fold(f.label)));
    const at = type.fields.findIndex((f) => f.kind === 'images' || f.kind === 'longtext');
    const fields = [...type.fields];
    fields.splice(at < 0 ? fields.length : at, 0, ...fresh);
    return makeType({ ...type, fields }, type.position);
  };
  const event = mine ? complete(mine, standard.fields) : makeType(standard, Math.max(-1, ...types.map((t) => t.position)) + 1);
  return [...types.filter((t) => t !== mine).map((t) => (t.id === 'person' || t.id === 'company' ? complete(t, metFields(t.id, event.id)) : t)), event];
}

export async function openStore(name = 'recallly') {
  const db = await openDB(name, 2, {
    async upgrade(d, from, _, tx) {
      if (from === 1) {
        const types = tx.objectStore('types');
        for (const t of addEvents(await types.getAll())) await types.put(t);
        return;
      }
      const types = d.createObjectStore('types', { keyPath: 'id' }); // each type holds its fields
      d.createObjectStore('records', { keyPath: 'id' }).createIndex('typeId', 'typeId');
      d.createObjectStore('images', { keyPath: 'id' }); // {id, blob, addedAt}
      d.createObjectStore('settings'); // key -> value
      DEFAULT_TYPES.forEach((t, i) => types.add(makeType(t, i)));
    },
    blocking: (_, __, e) => e.target.close(), // lets a newer version in another tab upgrade
  });

  /** One all-or-nothing change. `fn` may only await database calls. */
  async function write(fn) {
    const tx = db.transaction(STORES, 'readwrite');
    const s = Object.fromEntries(STORES.map((n) => [n, tx.objectStore(n)]));
    try {
      const result = await fn(s);
      await tx.done;
      return result;
    } catch (e) {
      tx.done.catch(() => {});
      try { tx.abort(); } catch { /* already finished */ }
      if (e.name === 'QuotaExceededError') throw new UserError('This browser is out of storage space. Remove some images and try again.');
      throw e;
    }
  }
  const getType = async (s, id) => (await s.types.get(id)) ?? Promise.reject(new UserError('That type no longer exists.'));
  const getRecord = async (s, id) => (await s.records.get(id)) ?? Promise.reject(new UserError('That entry no longer exists.'));
  const change = (s, fieldId) => s.types.getAll().then((all) => {
    const type = all.find((t) => t.fields.some((f) => f.id === fieldId));
    if (!type) throw new UserError('That field no longer exists.');
    return { type, field: type.fields.find((f) => f.id === fieldId) };
  });

  const store = {
    async loadAll() {
      const tx = db.transaction(['types', 'records']);
      const [types, records] = await Promise.all([tx.objectStore('types').getAll(), tx.objectStore('records').getAll()]);
      return { types: types.sort(byPosition), records: records.sort(newestFirst) };
    },
    getSetting: async (key, fallback = null) => (await db.get('settings', key)) ?? fallback,
    setSetting: (key, value) => db.put('settings', value, key),
    close: () => db.close(),

    // ---- types
    createType: (p) => write(async (s) => {
      const positions = (await s.types.getAll()).map((t) => t.position);
      const type = makeType({ ...p, id: undefined, fields: [] }, Math.max(-1, ...positions) + 1);
      await s.types.add(type);
      return type.id;
    }),
    updateType: (id, p) => write(async (s) => {
      const t = await getType(s, id);
      await s.types.put({ ...t, name: required(p.name ?? t.name, 'The name'), plural: required(p.plural ?? t.plural, 'The plural name'), icon: text(p.icon, 40) || t.icon });
    }),
    deleteType: (id) => write(async (s) => {
      const type = await getType(s, id);
      for (const r of await s.records.index('typeId').getAll(id)) {
        for (const img of imageIds(r, type)) await s.images.delete(img);
        await s.records.delete(r.id);
      }
      await s.types.delete(id);
      for (const t of await s.types.getAll()) {
        if (!t.fields.some((f) => f.target === id)) continue;
        await s.types.put({ ...t, fields: t.fields.map((f) => (f.target === id ? { ...f, target: null } : f)) });
      }
    }),

    // ---- fields
    createField: (typeId, p) => write(async (s) => {
      const type = await getType(s, typeId);
      const field = makeField({ ...p, id: undefined }, type.fields);
      await s.types.put({ ...type, fields: [...type.fields, field] });
      return field.id;
    }),
    /** `rename` maps old option -> new option and is applied to every saved record. The kind never changes. */
    updateField: (id, p) => write(async (s) => {
      const { type, field } = await change(s, id);
      const next = makeField({ ...field, ...p, id, kind: field.kind }, type.fields);
      const rename = new Map(Object.entries(p.rename ?? {}).map(([a, b]) => [a, text(b, 100)]).filter(([a, b]) => b && a !== b));
      const swap = (o) => rename.get(o) ?? o;
      await s.types.put({ ...type, fields: type.fields.map((f) => (f.id === id ? next
        : f.showIf?.fieldId === id ? { ...f, showIf: { fieldId: id, options: uniq(f.showIf.options.map(swap)) } } : f)) });
      if (!rename.size) return;
      for (const r of await s.records.index('typeId').getAll(type.id)) {
        const v = r.data[id];
        if (v == null) continue;
        await s.records.put({ ...r, data: { ...r.data, [id]: Array.isArray(v) ? uniq(v.map(swap)) : swap(v) } });
      }
    }),
    /** Deletes the field and what every record stored in it. */
    deleteField: (id) => write(async (s) => {
      const { type, field } = await change(s, id);
      await s.types.put({ ...type, fields: type.fields.filter((f) => f.id !== id).map((f) => (f.showIf?.fieldId === id ? { ...f, showIf: null } : f)) });
      for (const r of await s.records.index('typeId').getAll(type.id)) {
        if (!(id in r.data)) continue;
        const { [id]: gone, ...data } = r.data;
        if (field.kind === 'images') for (const img of gone) await s.images.delete(img);
        await s.records.put({ ...r, data });
      }
    }),
    /** Adds one choice from a form. Returns it as saved, reusing a choice that differs only in case. */
    addOption: (id, option) => write(async (s) => {
      const { type, field } = await change(s, id);
      const o = text(option, 100);
      if (!o || !hasOptions(field)) throw new UserError('Type a name for the new choice.');
      const same = field.options.find((x) => fold(x) === fold(o));
      if (same) return same;
      await s.types.put({ ...type, fields: type.fields.map((f) => (f.id === id ? { ...f, options: [...f.options, o] } : f)) });
      return o;
    }),
    orderFields: (typeId, ids) => write(async (s) => {
      const type = await getType(s, typeId);
      const at = (f) => { const i = ids.indexOf(f.id); return i < 0 ? ids.length : i; };
      await s.types.put({ ...type, fields: [...type.fields].sort((a, b) => at(a) - at(b)) });
    }),

    // ---- records
    saveRecord: (id, p) => write(async (s) => {
      const old = id ? await getRecord(s, id) : null;
      const type = await getType(s, old?.typeId ?? p.typeId);
      const r = makeRecord({ ...p, id: old?.id, favorite: p.favorite ?? old?.favorite, createdAt: old?.createdAt, updatedAt: undefined }, type);
      if (!old) r.updatedAt = r.createdAt;
      await s.records.put(r);
      if (old) { const keep = new Set(imageIds(r, type)); for (const img of imageIds(old, type)) if (!keep.has(img)) await s.images.delete(img); }
      return r;
    }),
    setFavorite: (id, on) => write(async (s) => {
      const r = { ...(await getRecord(s, id)), favorite: !!on, updatedAt: new Date().toISOString() };
      await s.records.put(r);
      return r;
    }),
    deleteRecord: (id) => write(async (s) => {
      const r = await getRecord(s, id);
      for (const img of imageIds(r, await getType(s, r.typeId))) await s.images.delete(img);
      await s.records.delete(id);
    }),

    // ---- images
    addImage: (blob) => write(async (s) => { const id = newId(16); await s.images.add({ id, blob, addedAt: Date.now() }); return id; }),
    getImage: async (id) => (await db.get('images', id))?.blob,
    /** Removes images added on a form that was never saved. */
    sweepImages: (olderThanMs = 24 * 3600_000) => write(async (s) => {
      const types = new Map((await s.types.getAll()).map((t) => [t.id, t]));
      const used = new Set((await s.records.getAll()).flatMap((r) => (types.has(r.typeId) ? imageIds(r, types.get(r.typeId)) : [])));
      for (const img of await s.images.getAll()) if (!used.has(img.id) && Date.now() - img.addedAt > olderThanMs) await s.images.delete(img.id);
    }),

    // ---- backup files. Settings stay out, so a backup never contains an API key.
    /** A ZIP with data.json and an images folder. */
    async exportBackup() {
      const { types, records } = await store.loadAll();
      const images = await db.getAll('images');
      const data = { app: 'recallly', version: 2, exportedAt: new Date().toISOString(), types, records, images: images.map((i) => ({ id: i.id, type: i.blob.type })) };
      return makeZip([
        { name: 'data.json', blob: new Blob([JSON.stringify(data, null, 1)]) },
        ...images.map((i) => ({ name: imagePath(i.id, i.blob.type), blob: i.blob })),
      ]);
    },
    /**
     * replace: true makes this device match the file. Otherwise the two are merged:
     * new types, fields, options and entries are added, and for an entry on both
     * sides the most recently edited one wins. Merging never deletes anything.
     * Everything is read and checked before the first write.
     */
    async importBackup(blob, { replace = false } = {}) {
      const { file, images } = await readBackup(blob);
      let incoming = file.types.map((t, i) => makeType(t, i));
      if (replace && file.version === 1) incoming = addEvents(incoming);
      return write(async (s) => {
        if (replace) for (const n of STORES) await s[n].clear();
        const types = new Map((await s.types.getAll()).map((t) => [t.id, t]));
        for (const t of incoming) {
          const mine = types.get(t.id);
          const merged = mine ? mergeType(mine, t) : { ...t, position: types.size };
          types.set(t.id, merged);
          await s.types.put(merged);
        }
        const count = { added: 0, updated: 0 };
        for (const raw of file.records) {
          const type = types.get(raw?.typeId);
          if (!type || !isId(raw.id)) continue;
          const r = makeRecord(raw, type);
          const mine = await s.records.get(r.id);
          if (mine && mine.updatedAt >= r.updatedAt) continue;
          await s.records.put(r);
          count[mine ? 'updated' : 'added']++;
          for (const id of imageIds(r, type)) if (images.has(id)) await s.images.put({ id, blob: images.get(id), addedAt: Date.now() });
        }
        return count;
      });
    },
  };
  return store;
}

function mergeType(mine, theirs) {
  const fields = mine.fields.map((f) => {
    const other = theirs.fields.find((x) => x.id === f.id && x.kind === f.kind);
    return other && hasOptions(f) ? { ...f, options: uniq([...f.options, ...other.options]) } : f;
  });
  return { ...mine, fields: [...fields, ...theirs.fields.filter((x) => !mine.fields.some((f) => f.id === x.id))] };
}
const IMAGE = /^image\/(jpeg|png|webp|gif|avif)$/;
const imagePath = (id, type) => `images/${id}.${type === 'image/jpeg' ? 'jpg' : type.split('/')[1]}`;

/** Reads a version 2 ZIP or a version 1 JSON file, which held its images as base64. */
async function readBackup(blob) {
  const notOurs = () => new UserError('That is not a Recallly backup file.');
  const zipped = (await blob.slice(0, 2).text()) === 'PK';
  const files = zipped ? await readZip(blob) : null;
  if (zipped && !files.has('data.json')) throw notOurs();
  let file;
  try { file = JSON.parse(zipped ? new TextDecoder().decode(await files.get('data.json')()) : await blob.text()); } catch (e) { throw e instanceof UserError ? e : notOurs(); }
  if (file?.app !== 'recallly' || !Array.isArray(file.types) || !Array.isArray(file.records)) throw notOurs();
  if (file.version !== 1 && file.version !== 2) throw new UserError('That backup comes from a newer version of Recallly. Reload the page to update, then try again.');
  const images = new Map();
  for (const i of Array.isArray(file.images) ? file.images : []) {
    if (!isId(i?.id) || !IMAGE.test(i.type)) continue;
    const bytes = zipped ? await files.get(imagePath(i.id, i.type))?.() : fromBase64(i.base64);
    if (!bytes) throw new UserError('That backup file is incomplete: an image is missing from it.');
    images.set(i.id, new Blob([bytes], { type: i.type }));
  }
  return { file, images };
}
function fromBase64(s) {
  try { return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); } catch { throw new UserError('That backup file is damaged: an image in it can’t be read.'); }
}
