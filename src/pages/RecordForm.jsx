import { useEffect, useId, useRef, useState } from 'react';
import { Link, useBlocker, useNavigate, useParams } from 'react-router-dom';
import { Camera as CameraIcon, ImagePlus, Plus, X } from 'lucide-react';
import Camera from '../Camera.jsx';
import { prepareImage } from '../image.js';
import { fold, hueOf, list, useStore } from '../store.jsx';
import { Picture, useUi } from '../ui.jsx';

export default function RecordForm() {
  const { id, typeId } = useParams();
  const { types, byId } = useStore();
  const record = id ? byId.get(id) : null;
  const type = types.find((t) => t.id === (record?.typeId ?? typeId));
  if (!type || (id && !record)) return <div className="page"><h1>That entry is gone</h1><p><Link to="/">Go home</Link></p></div>;
  return <Form key={id ?? typeId} record={record} type={type} />;
}

function Form({ record, type }) {
  const { records, saveRecord } = useStore();
  const { ask, say, attempt } = useUi();
  const navigate = useNavigate();
  const [name, setName] = useState(record?.name ?? '');
  const [data, setData] = useState(record?.data ?? {});
  const [extras, setExtras] = useState(record?.extras ?? []);
  const [busy, setBusy] = useState(false);
  const dirty = useRef(false);
  const touch = (fn) => (v) => { dirty.current = true; fn(v); };
  const set = (fid) => touch((v) => setData((d) => ({ ...d, [fid]: typeof v === 'function' ? v(d[fid]) : v })));

  const blocker = useBlocker(() => dirty.current);
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    ask({ title: 'Leave without saving?', body: 'What you typed here will be lost.', yes: 'Leave', no: 'Keep editing' }).then((y) => (y ? blocker.proceed() : blocker.reset()));
  }, [blocker, ask]);
  useEffect(() => {
    const warn = (e) => { if (dirty.current) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const twin = name.trim() && records.find((r) => r.id !== record?.id && r.typeId === type.id && fold(r.name) === fold(name));
  const visible = type.fields.filter((f) => !f.showIf || data[f.id] != null || list(data[f.showIf.fieldId]).some((o) => f.showIf.options.includes(o)));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const ok = await attempt(async () => {
      const saved = await saveRecord(record?.id, { typeId: type.id, name, data, extras });
      dirty.current = false;
      say('Saved');
      navigate(`/r/${saved.id}`, { replace: true });
    });
    if (!ok) setBusy(false);
  };
  const editExtra = (i, k, v) => touch(setExtras)(extras.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  return (
    <form className="page form" onSubmit={submit}>
      <h1>{record ? `Edit ${record.name}` : `Add a ${fold(type.name)}`}</h1>
      <label className="field"><span>Name</span>
        <input required maxLength={300} autoFocus={!record} value={name} onChange={(e) => touch(setName)(e.target.value)} autoComplete="off" /></label>
      {twin && <p className="hint">You already have <Link to={`/r/${twin.id}`}>{twin.name}</Link>.</p>}
      {visible.map((f) => <FieldInput key={f.id} field={f} value={data[f.id]} onChange={set(f.id)} />)}

      {extras.map((x, i) => (
        <div key={i} className="extra">
          <input aria-label="What is it" placeholder="What is it" value={x.label} onChange={(e) => editExtra(i, 'label', e.target.value)} />
          <textarea aria-label="Details" placeholder="Details" rows={1} value={x.value} onChange={(e) => editExtra(i, 'value', e.target.value)} />
          <button type="button" className="btn icon" aria-label="Remove" onClick={() => touch(setExtras)(extras.filter((_, j) => j !== i))}><X size={18} /></button>
        </div>))}
      <div>
        <button type="button" className="btn" onClick={() => setExtras([...extras, { label: '', value: '' }])}><Plus size={18} aria-hidden />Add more information</button>
        <p className="hint">Only for this entry. To get a field on every {fold(type.name)}, use <Link to="/customize">Customize</Link>.</p>
      </div>
      <div className="actions sticky">
        <button className="btn primary" disabled={busy}>Save</button>
        <button type="button" className="btn" onClick={() => navigate(-1)}>Cancel</button>
      </div>
    </form>
  );
}

const INPUT = { phone: 'tel', email: 'text', url: 'text', date: 'date', datetime: 'datetime-local' };
const MODE = { email: 'email', url: 'url', number: 'decimal' };
const HINT = { money: '$2M' };

/** Adds a choice to the field itself, for every entry, and picks it here. */
function NewOption({ field, onAdd }) {
  const { change } = useStore();
  const { attempt } = useUi();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const add = async () => {
    if (!text.trim()) return setOpen(false);
    if (await attempt(async () => onAdd(await change((d) => d.addOption(field.id, text))))) { setText(''); setOpen(false); }
    return undefined;
  };
  if (!open) return <button type="button" className="chip toggle plus" aria-label={`Add a choice to ${field.label}`} onClick={() => setOpen(true)}><Plus size={15} aria-hidden />Add</button>;
  return (
    <span className="new-option">
      <input autoFocus aria-label={`New choice for ${field.label}`} placeholder="New choice" maxLength={100} value={text} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } if (e.key === 'Escape') setOpen(false); }} />
      <button type="button" className="btn" onClick={add}>Add</button>
    </span>
  );
}

function FieldInput({ field: f, value, onChange }) {
  const { records, db } = useStore();
  const { attempt } = useUi();
  const uid = useId();
  const [uploading, setUploading] = useState(false);
  const [camera, setCamera] = useState(false);
  const names = f.target ? <datalist id={uid}>{records.filter((r) => r.typeId === f.target).map((r) => <option key={r.id} value={r.name} />)}</datalist> : null;

  if (f.kind === 'select' || f.kind === 'multiselect') {
    const many = f.kind === 'multiselect';
    const on = list(value);
    const options = [...new Set([...f.options, ...on])];
    const toggle = (o) => (many ? onChange(on.includes(o) ? on.filter((x) => x !== o) : [...on, o]) : onChange(on.includes(o) ? undefined : o));
    return (
      <fieldset className="field"><legend>{f.label}</legend>
        <div className="chips">{options.map((o) => <button type="button" key={o} className={`chip toggle hue-${hueOf(f, o)}`} aria-pressed={on.includes(o)} onClick={() => toggle(o)}>{o}</button>)}
          <NewOption field={f} onAdd={(o) => (many ? onChange((v) => [...list(v).filter((x) => x !== o), o]) : onChange(o))} /></div>
      </fieldset>
    );
  }
  if (f.kind === 'images') {
    const save = async (files) => {
      setUploading(true);
      for (const file of files) {
        await attempt(async () => { const id = await db.addImage(await prepareImage(file)); onChange((v) => [...list(v), id]); });
      }
      setUploading(false);
    };
    const upload = (e) => { const files = [...e.target.files]; e.target.value = ''; save(files); };
    return (
      <div className="field"><span>{f.label}</span>
        <div className="thumbs">
          {list(value).map((id) => <span key={id} className="thumb"><Picture id={id} /><button type="button" aria-label="Remove image" onClick={() => onChange((v) => list(v).filter((x) => x !== id))}><X size={14} /></button></span>)}
          <label className="upload"><ImagePlus size={20} aria-hidden />{uploading ? 'Adding…' : 'Gallery'}<input type="file" multiple accept="image/*" onChange={upload} /></label>
          <button type="button" className="upload" onClick={() => setCamera(true)}><CameraIcon size={20} aria-hidden />Camera</button>
        </div>
        {camera && <Camera onPhoto={(blob) => save([blob])} onClose={() => setCamera(false)} />}
      </div>
    );
  }
  if (f.kind === 'history') {
    const rows = list(value);
    const edit = (i, k, v) => onChange(rows.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
    return (
      <fieldset className="field"><legend>{f.label}</legend>{names}
        {rows.map((h, i) => (
          <div key={i} className="extra even">
            <input aria-label="Company" placeholder="Company" list={uid} value={h.company} onChange={(e) => edit(i, 'company', e.target.value)} />
            <input aria-label="Role" placeholder="Role" value={h.role} onChange={(e) => edit(i, 'role', e.target.value)} />
            <button type="button" className="btn icon" aria-label="Remove" onClick={() => onChange(rows.filter((_, j) => j !== i))}><X size={18} /></button>
          </div>))}
        <button type="button" className="btn" onClick={() => onChange([...rows, { company: '', role: '' }])}><Plus size={18} aria-hidden />Add one</button>
      </fieldset>
    );
  }
  return (
    <label className="field"><span>{f.label}</span>{names}
      {f.kind === 'longtext'
        ? <textarea rows={5} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
        : <input type={INPUT[f.kind] ?? 'text'} inputMode={MODE[f.kind]} autoCapitalize={['email', 'url'].includes(f.kind) ? 'none' : undefined}
          placeholder={HINT[f.kind]} list={names ? uid : undefined} autoComplete="off" value={value ?? ''} onChange={(e) => onChange(e.target.value)} />}
    </label>
  );
}
