import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bookmark, Briefcase, Building2, CalendarDays, Heart, Lightbulb, MapPin, Package, Star, User, Users } from 'lucide-react';
import { UserError } from './core/fields.js';
import { hasOptions, hueOf, imagesOf, list, subtitle, useStore } from './store.jsx';

export const ICONS = { user: User, users: Users, building: Building2, calendar: CalendarDays, briefcase: Briefcase, pin: MapPin, package: Package, idea: Lightbulb, bookmark: Bookmark, heart: Heart, star: Star };
export const TypeIcon = ({ type, size = 18 }) => { const I = ICONS[type.icon] ?? Star; return <I size={size} aria-hidden />; };

const hash = (s) => [...s].reduce((h, c) => (h * 31 + c.codePointAt(0)) >>> 0, 7);
const initials = (name) => { const w = name.trim().split(/\s+/); return ([...w[0]][0] + (w.length > 1 ? [...w.at(-1)][0] : '')).toUpperCase(); };

// Image id -> address of the stored picture, made once per visit.
const urls = new Map();
export function Picture({ id, ...props }) {
  const { db } = useStore();
  const [src, setSrc] = useState(() => (typeof urls.get(id) === 'string' ? urls.get(id) : null));
  useEffect(() => {
    let live = true;
    if (!urls.has(id)) urls.set(id, db.getImage(id).then((blob) => { const u = blob ? URL.createObjectURL(blob) : ''; urls.set(id, u); return u; }, () => { urls.delete(id); return ''; }));
    Promise.resolve(urls.get(id)).then((u) => live && setSrc(u));
    return () => { live = false; };
  }, [id, db]);
  return src ? <img src={src} alt="" {...props} /> : <span {...props} />;
}

export function Avatar({ record, size = 44 }) {
  const { typeOf } = useStore();
  const [img] = imagesOf(record, typeOf(record));
  const style = { width: size, height: size, fontSize: size * 0.38 };
  return img
    ? <Picture id={img} className="avatar" style={style} />
    : <span className={`avatar hue-${hash(record.name) % 8}`} style={style} aria-hidden>{initials(record.name)}</span>;
}

export const Chip = ({ hue, children }) => <span className={`chip hue-${hue}`}>{children}</span>;

export function RecordCard({ record }) {
  const { typeOf } = useStore();
  const type = typeOf(record);
  const f = type.fields.find((x) => hasOptions(x) && x.onHome) ?? type.fields.find(hasOptions);
  const sub = subtitle(record, type);
  return (
    <Link className="card" to={`/r/${record.id}`}>
      <Avatar record={record} />
      <span className="card-body">
        <span className="card-name">{record.name}{record.favorite && <Star size={14} className="fav" aria-label="Favourite" />}</span>
        {sub && <span className="card-sub">{sub}</span>}
        {f && list(record.data[f.id]).length > 0 && (
          <span className="chips">{list(record.data[f.id]).map((o) => <Chip key={o} hue={hueOf(f, o)}>{o}</Chip>)}</span>)}
      </span>
    </Link>
  );
}

/** Cards in pages, so thousands of entries stay quick to open on a phone. */
export function CardGrid({ records, page = 60 }) {
  const [n, setN] = useState(page);
  return (
    <>
      <div className="cards">{records.slice(0, n).map((r) => <RecordCard key={r.id} record={r} />)}</div>
      {records.length > n && <button className="btn" onClick={() => setN(n + page)}>Show {Math.min(page, records.length - n)} more</button>}
    </>
  );
}

export function Dialog({ title, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => { ref.current.showModal(); }, []);
  return (
    <dialog ref={ref} onCancel={(e) => { if (e.target !== ref.current) return; e.preventDefault(); onClose(); }} onMouseDown={(e) => e.target === ref.current && onClose()}>
      <div className="dialog-body"><h2>{title}</h2>{children}</div>
    </dialog>
  );
}

// ---- confirm() and toast messages
const UiCtx = createContext(null);
export const useUi = () => useContext(UiCtx);
export function UiProvider({ children }) {
  const [confirm, setConfirm] = useState(null);
  const [toast, setToast] = useState(null);
  const timer = useRef();
  const say = useCallback((text, bad = false) => {
    clearTimeout(timer.current);
    setToast({ text, bad });
    timer.current = setTimeout(() => setToast(null), bad ? 7000 : 3000);
  }, []);
  const ask = useCallback((o) => new Promise((resolve) => setConfirm({ ...o, resolve })), []);
  /** Runs an action and shows its error, returning whether it worked. */
  const attempt = useCallback(async (fn, done) => {
    try { await fn(); if (done) say(done); return true; } catch (e) { if (!(e instanceof UserError)) console.error(e); say(e instanceof UserError ? e.message : 'Something went wrong. Reload the page and try again.', true); return false; }
  }, [say]);
  const close = (v) => { confirm.resolve(v); setConfirm(null); };
  return (
    <UiCtx.Provider value={{ ask, say, attempt }}>
      {children}
      {confirm && (
        <Dialog title={confirm.title} onClose={() => close(false)}>
          <p>{confirm.body}</p>
          <div className="actions end">
            <button className="btn" autoFocus onClick={() => close(false)}>{confirm.no ?? 'Cancel'}</button>
            <button className="btn danger" onClick={() => close(true)}>{confirm.yes}</button>
          </div>
        </Dialog>
      )}
      <div className="toast-area" role="status">{toast && <div className={`toast ${toast.bad ? 'bad' : ''}`}>{toast.text}</div>}</div>
    </UiCtx.Provider>
  );
}
