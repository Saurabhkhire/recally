import { UserError } from './core/fields.js';

const MAX = 1600;
/** Phone photos are many megabytes; shrink them so storage and backups stay small. */
export async function prepareImage(file) {
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new UserError('This browser can’t read that image. Try a JPG or PNG.'); }
  const scale = Math.min(1, MAX / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size < 600_000 && /^image\/(jpeg|png|webp|gif)$/.test(file.type)) return file.slice(0, file.size, file.type);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new UserError('That image could not be saved.'))), 'image/jpeg', 0.85));
}
