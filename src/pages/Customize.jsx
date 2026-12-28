import { useState } from 'react';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2, X } from 'lucide-react';
import { fold, hasOptions, list, plural, useStore } from '../store.jsx';
import { Dialog, ICONS, TypeIcon, useUi } from '../ui.jsx';

const KINDS = {
  text: 'Short text', longtext: 'Long text', multiselect: 'Pick many', select: 'Pick one', phone: 'Phone', email: 'Email',
  url: 'Link', number: 'Number', money: 'Money', date: 'Date', datetime: 'Date and time', images: 'Images', link: 'Connection to another entry', history: 'List of company and role',
};

export default function Customize() {
  const { types, records, change } = useStore();
  const { ask, attempt } = useUi();
  const [field, setField] = useState(null); // { type, field? }
  const [type, setType] = useState(null); // {} for new

  const removeField = async (t, f) => {
    const used = records.filter((r) => r.data[f.id] != null).length;
    const body = used ? `${plural(used, 'entry has', 'entries have')} something saved in it. That is erased too, and can’t be undone.` : 'Nothing is saved in it.';
    if (await ask({ title: `Delete the ${f.label} field?`, body, yes: 'Delete field' })) attempt(() => change((d) => d.deleteField(f.id)), 'Field deleted');
  };
  const removeType = async (t) => {
    const n = records.filter((r) => r.typeId === t.id).length;
    const body = n ? `This also erases ${plural(n, fold(t.name), fold(t.plural))} you saved. It can’t be undone.` : 'You have nothing saved under it.';
    if (await ask({ title: `Delete ${t.plural}?`, body, yes: n ? `Delete ${t.name} and ${plural(n, 'entry', 'entries')}` : 'Delete type' })) attempt(() => change((d) => d.deleteType(t.id)), 'Type deleted');
  };
  const move = (t, i, by) => {
    const ids = t.fields.map((f) => f.id);
    [ids[i], ids[i + by]] = [ids[i + by], ids[i]];
    attempt(() => change((d) => d.orderFields(t.id, ids)));
  };
  return (
    <div className="page">
      <header className="row"><h1>Customize</h1><button className="btn primary" onClick={() => setType({})}><Plus size={18} aria-hidden />New type</button></header>
      <p className="muted">Choose what you keep about each kind of thing. The name is always there; everything else is yours to change.</p>
      {types.map((t) => (
        <section key={t.id} className="panel">
          <header className="row">
            <h2><TypeIcon type={t} size={22} />{t.name}</h2>
            <div className="actions">
              <button className="btn icon" aria-label={`Edit ${t.name}`} onClick={() => setType(t)}><Pencil size={16} /></button>
              <button className="btn icon" aria-label={`Delete ${t.name}`} onClick={() => removeType(t)}><Trash2 size={16} /></button>
            </div>
          </header>
          <ul className="fields">
            <li><span className="grow"><strong>Name</strong><small>Always kept</small></span></li>
            {t.fields.map((f, i) => (
              <li key={f.id}>
                <span className="grow"><strong>{f.label}</strong><small>{describe(f, t, types)}</small></span>
                <button className="btn icon" aria-label={`Move ${f.label} up`} disabled={i === 0} onClick={() => move(t, i, -1)}><ArrowUp size={16} /></button>
                <button className="btn icon" aria-label={`Move ${f.label} down`} disabled={i === t.fields.length - 1} onClick={() => move(t, i, 1)}><ArrowDown size={16} /></button>
                <button className="btn icon" aria-label={`Edit ${f.label}`} onClick={() => setField({ type: t, field: f })}><Pencil size={16} /></button>
                <button className="btn icon" aria-label={`Delete ${f.label}`} onClick={() => removeField(t, f)}><Trash2 size={16} /></button>
              </li>))}
          </ul>
          <button className="btn" onClick={() => setField({ type: t })}><Plus size={18} aria-hidden />Add field</button>
        </section>))}
      {type && <TypeDialog type={type} onClose={() => setType(null)} />}
      {field && <FieldDialog {...field} onClose={() => setField(null)} />}
    </div>
  );
}

function describe(f, type, types) {
  const parts = [KINDS[f.kind]];
  if (hasOptions(f)) parts.push(f.options.join(', ') || 'no options yet');
  if (f.target) parts.push(`links to ${types.find((t) => t.id === f.target)?.plural ?? '?'}`);
  if (f.showIf) parts.push(`only when ${type.fields.find((x) => x.id === f.showIf.fieldId)?.label} is ${f.showIf.options.join(' or ')}`);
  if (f.onHome) parts.push('counted on Home');
  return parts.join(' · ');
}

function TypeDialog({ type, onClose }) {
  const { change } = useStore();
  const { attempt } = useUi();
  const [name, setName] = useState(type.name ?? '');
  const [many, setMany] = useState(type.plural ?? '');
  const [icon, setIcon] = useState(type.icon ?? 'star');
  const save = async (e) => {
    e.preventDefault();
    const body = { name, plural: many || `${name}s`, icon };
    if (await attempt(() => change((d) => (type.id ? d.updateType(type.id, body) : d.createType(body))), 'Saved')) onClose();
  };
  return (
    <Dialog title={type.id ? `Edit ${type.name}` : 'New type'} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <label className="field"><span>One is called</span><input required autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Place" /></label>
        <label className="field"><span>Several are called</span><input value={many} onChange={(e) => setMany(e.target.value)} placeholder={name ? `${name}s` : 'Places'} /></label>
        <fieldset className="field"><legend>Icon</legend><div className="chips">
          {Object.entries(ICONS).map(([k, I]) => <button type="button" key={k} className="btn icon" aria-label={k} aria-pressed={icon === k} onClick={() => setIcon(k)}><I size={18} /></button>)}</div></fieldset>
        <div className="actions end"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary">Save</button></div>
      </form>
    </Dialog>
  );
}

function FieldDialog({ type, field, onClose }) {
  const { types, change } = useStore();
  const { attempt } = useUi();
  const [label, setLabel] = useState(field?.label ?? '');
  const [kind, setKind] = useState(field?.kind ?? 'text');
  // Keep the original of each option so a rename can follow it into saved entries.
  const [options, setOptions] = useState(() => (field?.options ?? []).map((o) => ({ was: o, now: o })));
  const [draft, setDraft] = useState('');
  const [target, setTarget] = useState(field?.target ?? types.find((t) => t.id !== type.id)?.id ?? type.id);
  const [onHome, setOnHome] = useState(field?.onHome ?? false);
  const [showIf, setShowIf] = useState(field?.showIf ?? null);
  const choosy = hasOptions({ kind });
  const drivers = type.fields.filter((f) => hasOptions(f) && f.id !== field?.id && f.options.length);
  const driver = drivers.find((f) => f.id === showIf?.fieldId);

  const addDraft = () => { const v = draft.trim(); if (v && !options.some((o) => o.now === v)) setOptions([...options, { now: v }]); setDraft(''); };
  const save = async (e) => {
    e.preventDefault();
    const final = draft.trim() ? [...options, { now: draft.trim() }] : options;
    const body = {
      label, kind, target, onHome, showIf: showIf?.options.length ? showIf : null, options: final.map((o) => o.now),
      rename: Object.fromEntries(final.filter((o) => o.was && o.now.trim() && o.was !== o.now).map((o) => [o.was, o.now])),
    };
    if (await attempt(() => change((d) => (field ? d.updateField(field.id, body) : d.createField(type.id, body))), 'Saved')) onClose();
  };
  return (
    <Dialog title={field ? `Edit ${field.label}` : `Add a field to ${type.name}`} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <label className="field"><span>Label</span><input required autoFocus value={label} onChange={(e) => setLabel(e.target.value)} /></label>
        <label className="field"><span>Kind</span>
          <select value={kind} disabled={!!field} onChange={(e) => setKind(e.target.value)}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        {field && <p className="hint">The kind is fixed once a field exists. For a different kind, add a new field.</p>}
        {choosy && (
          <fieldset className="field"><legend>Options</legend>
            {options.map((o, i) => (
              <div key={i} className="extra one"><input aria-label={`Option ${i + 1}`} value={o.now} onChange={(e) => setOptions(options.map((x, j) => (j === i ? { ...x, now: e.target.value } : x)))} />
                <button type="button" className="btn icon" aria-label={`Remove ${o.now}`} onClick={() => setOptions(options.filter((_, j) => j !== i))}><X size={16} /></button></div>))}
            <div className="extra one"><input aria-label="New option" placeholder="New option" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addDraft(); } }} />
              <button type="button" className="btn icon" aria-label="Add option" onClick={addDraft}><Plus size={16} /></button></div>
            {field && <p className="hint">Renaming updates saved entries. Removing an option leaves it on entries that already have it.</p>}
          </fieldset>)}
        {choosy && <label className="check"><input type="checkbox" checked={onHome} onChange={(e) => setOnHome(e.target.checked)} />Count each option on Home</label>}
        {['link', 'history'].includes(kind) && <label className="field"><span>Links to</span><select value={target} onChange={(e) => setTarget(e.target.value)}>{types.map((t) => <option key={t.id} value={t.id}>{t.plural}</option>)}</select></label>}
        {drivers.length > 0 && (
          <label className="field"><span>Show it</span>
            <select value={showIf?.fieldId ?? ''} onChange={(e) => setShowIf(e.target.value ? { fieldId: e.target.value, options: [] } : null)}>
              <option value="">Always</option>{drivers.map((f) => <option key={f.id} value={f.id}>Only for some {f.label}</option>)}</select></label>)}
        {driver && <div className="chips" role="group" aria-label="Show when">{driver.options.map((o, i) => {
          const on = list(showIf.options).includes(o);
          return <button type="button" key={o} className={`chip toggle hue-${i % 8}`} aria-pressed={on} onClick={() => setShowIf({ ...showIf, options: on ? showIf.options.filter((x) => x !== o) : [...showIf.options, o] })}>{o}</button>;
        })}</div>}
        <div className="actions end"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary">Save</button></div>
      </form>
    </Dialog>
  );
}
