import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { canAutoSave, download, isToday, needsTap, pickFolder, writeToFolder } from './backup.js';
import { readAi } from './core/ask.js';
import { openStore } from './core/db.js';
import { fold, hasOptions, imageIds, newId } from './core/fields.js';

export { fold, hasOptions };
const Ctx = createContext(null);
export const useStore = () => useContext(Ctx);

/** Opens the browser database and keeps every type and record in memory for the screens. */
export function StoreProvider({ children }) {
  const [state, setState] = useState({ status: 'loading' });
  const db = useRef(null);
  const tabs = useRef(null);
  const auto = useRef({ wait: 5000 });
  const failed = useRef(false);
  const [sent, setSent] = useState(0); // when this tab last sent a backup to Downloads by itself

  const reload = useCallback(async () => {
    try {
      if (!db.current) { db.current = await openStore(); db.current.sweepImages().catch(console.error); }
      const d = db.current;
      const [all, ai, lastBackup, changedAt, downloads, folder] = await Promise.all([d.loadAll(), d.getSetting('ai', {}), d.getSetting('lastBackup'), d.getSetting('changedAt'), d.getSetting('downloads', true), canAutoSave ? d.getSetting('backupFolder') : null]);
      const allowed = folder && await folder.queryPermission({ mode: 'readwrite' }) === 'granted';
      // folder.status: on, paused (the browser wants permission again) or failed
      setState({ status: 'ready', ...all, ai: readAi(ai), lastBackup, changedAt, downloads, folder: folder && { handle: folder, name: folder.name, status: !allowed ? 'paused' : failed.current ? 'failed' : 'on' } });
      return { all, lastBackup, changedAt, folder: allowed ? folder : null, useDownloads: downloads && !folder };
    } catch (e) {
      console.error(e);
      setState({ status: 'error' });
      return null;
    }
  }, []);

  /**
   * Backs up if something changed since the last backup: to the chosen folder after every
   * change, or to Downloads once a day, because files there can't be replaced or tidied up.
   */
  const autoSave = useCallback(async () => {
    const now = await reload(); // opens the database on the first run
    const d = db.current;
    if (!now?.all.records.length || (now.lastBackup && !(now.changedAt > now.lastBackup))) return;
    if (!now.folder && (!now.useDownloads || needsTap || isToday(now.lastBackup))) return;
    const began = Date.now();
    try {
      await navigator.locks.request('recallly-backup', async () => {
        if (!now.folder) {
          if (isToday(await d.getSetting('lastBackup'))) return; // another tab was first
          download(await d.exportBackup());
          await d.setSetting('lastBackup', new Date(began).toISOString());
          setSent(began);
          return;
        }
        let device = await d.getSetting('device');
        if (!device) await d.setSetting('device', device = newId(4));
        await writeToFolder(now.folder, device, await d.exportBackup());
        // The start time, so a change made while writing still counts as not backed up.
        await d.setSetting('lastBackup', new Date(began).toISOString());
      });
      failed.current = false;
    } catch (e) { console.error(e); failed.current = true; }
    // Large collections take longer to write, so write them less often.
    auto.current.wait = Math.max(5000, (Date.now() - began) * 20);
    await reload();
  }, [reload]);

  useEffect(() => {
    autoSave();
    // Keep other open tabs of the app in step.
    tabs.current = new BroadcastChannel('recallly');
    tabs.current.onmessage = reload;
    return () => { clearTimeout(auto.current.timer); tabs.current.close(); };
  }, [reload, autoSave]);

  const value = useMemo(() => {
    const typeById = new Map(state.types?.map((t) => [t.id, t]));
    /** Runs a database change, then refreshes this tab and the others. */
    const change = async (fn) => {
      const result = await fn(db.current);
      await db.current.setSetting('changedAt', new Date().toISOString());
      await reload();
      tabs.current.postMessage('changed');
      clearTimeout(auto.current.timer);
      auto.current.timer = setTimeout(autoSave, auto.current.wait);
      return result;
    };
    const setting = async (key, v) => { await db.current.setSetting(key, v); await reload(); tabs.current.postMessage('changed'); };
    return {
      ...state, sent, reload, change, setting, db: db.current,
      saveBackup: async () => {
        const began = new Date().toISOString();
        download(await db.current.exportBackup());
        await setting('lastBackup', began);
      },
      /** These three open a browser prompt, so call them straight from a click. */
      chooseFolder: async () => {
        const folder = await pickFolder();
        if (!folder) return false;
        await db.current.setSetting('lastBackup', null);
        await setting('backupFolder', folder);
        await autoSave();
        return !failed.current;
      },
      resumeFolder: async () => { if (await state.folder.handle.requestPermission({ mode: 'readwrite' }) === 'granted') await autoSave(); else await reload(); },
      forgetFolder: () => setting('backupFolder', null),
      byId: new Map(state.records?.map((r) => [r.id, r])),
      typeOf: (r) => typeById.get(r.typeId),
      saveRecord: async (id, body) => {
        const r = await change((d) => d.saveRecord(id, body));
        navigator.storage?.persist?.(); // ask the browser not to clear this under storage pressure
        return r;
      },
    };
  }, [state, sent, reload, autoSave]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// ---- helpers over records
export const list = (v) => (v == null ? [] : [].concat(v));

export function textOf(record, type) {
  const parts = [record.name];
  for (const f of type.fields) {
    const v = record.data[f.id];
    if (v == null || f.kind === 'images') continue;
    parts.push(f.kind === 'history' ? v.map((h) => `${h.role} ${h.company}`).join(' ') : list(v).join(' '));
  }
  for (const e of record.extras) parts.push(e.label, e.value);
  return fold(parts.join(' '));
}
export const imagesOf = imageIds;

/** Options in the field plus any retired ones still saved on records, with who has them. */
export function groupsOf(field, records) {
  const map = new Map(field.options.map((o) => [o, []]));
  for (const r of records) for (const o of list(r.data[field.id])) { if (!map.has(o)) map.set(o, []); map.get(o).push(r); }
  return [...map].map(([option, members]) => ({ option, members, hue: hueOf(field, option) }));
}
export const hueOf = (field, option) => { const i = field.options.indexOf(option); return i < 0 ? 7 : i % 8; };

/** One line that says who this is: "Partner at Lumen Capital". */
export function subtitle(record, type) {
  const when = type.fields.find((f) => f.kind === 'datetime' && record.data[f.id]);
  if (when) {
    const where = type.fields.find((f) => f.kind === 'text' && record.data[f.id]);
    return [niceTime(record.data[when.id]), where && record.data[where.id]].filter(Boolean).join(' · ');
  }
  // Only the type's first link is who they are; later ones, like where you met, are not.
  const link = [type.fields.find((f) => f.kind === 'link')].find((f) => f && fold(f.label) !== 'where you met' && record.data[f.id]);
  const role = type.fields.find((f) => f.kind === 'text' && fold(f.label) === 'role' && record.data[f.id]);
  if (link || role) return [role && record.data[role.id], link && record.data[link.id]].filter(Boolean).join(' at ');
  const f = type.fields.find((x) => ['text', 'url', 'longtext'].includes(x.kind) && record.data[x.id]);
  return f ? String(record.data[f.id]).replace(/^https?:\/\/(www\.)?/, '') : '';
}
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const niceTime = (local) => new Date(local).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
export const niceDate = (iso) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
