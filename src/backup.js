// Automatic backup: a dated file in a folder the owner picked, or in Downloads until they pick one.
import { dayOf } from './core/dates.js';

const KEEP = 14;
export const canAutoSave = typeof window.showDirectoryPicker === 'function';
// iPhone and iPad ask about every download, so there a tap starts it instead.
export const needsTap = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
export const isToday = (iso) => !!iso && dayOf(new Date(iso)) === dayOf(new Date());

/** Sends a backup to the device's Downloads folder. The browser doesn't tell us whether it arrived. */
export function download(blob) {
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement('a'), { href: url, download: `recallly-${dayOf(new Date())}.zip` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Returns null when the owner closes the folder window. */
export async function pickFolder() {
  try { return await window.showDirectoryPicker({ id: 'recallly', mode: 'readwrite' }); } catch (e) { if (e.name === 'AbortError') return null; throw e; }
}

/**
 * One file per device per day, so devices sharing a synced folder never overwrite
 * each other and a bad day can be undone. The browser swaps the file in only once
 * it is completely written. Removes this device's files beyond the newest 14.
 */
export async function writeToFolder(folder, device, blob) {
  const mine = `recallly-auto-${device}-`;
  const file = await folder.getFileHandle(`${mine}${dayOf(new Date())}.zip`, { create: true });
  const out = await file.createWritable();
  await out.write(blob);
  await out.close();
  const names = [];
  for await (const name of folder.keys()) if (name.startsWith(mine) && /\d{4}-\d\d-\d\d\.zip$/.test(name)) names.push(name);
  for (const old of names.sort().slice(0, -KEEP)) await folder.removeEntry(old);
}
