import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Pencil, Star, Trash2 } from 'lucide-react';
import { fold, hueOf, list, niceDate, niceTime, subtitle, useStore } from '../store.jsx';
import { Avatar, CardGrid, Chip, Dialog, Picture, useUi } from '../ui.jsx';

const href = (v) => (/^https?:\/\//i.test(v) ? v : `https://${v}`);

/** A saved company name turns into a link when an entry with that name exists. */
function NameLink({ name, target }) {
  const { records } = useStore();
  const hit = records.find((r) => r.typeId === target && fold(r.name) === fold(name));
  return hit ? <Link to={`/r/${hit.id}`}>{name}</Link> : name;
}

function Value({ field, value, onImage }) {
  switch (field.kind) {
    case 'phone': return <a href={`tel:${value.replace(/[^\d+]/g, '')}`}>{value}</a>;
    case 'email': return <a href={`mailto:${value}`}>{value}</a>;
    case 'url': return <a href={href(value)} target="_blank" rel="noreferrer">{value.replace(/^https?:\/\/(www\.)?/i, '')}</a>;
    case 'date': return niceDate(`${value}T12:00`);
    case 'datetime': return niceTime(value);
    case 'select': case 'multiselect': return <span className="chips">{list(value).map((o) => <Chip key={o} hue={hueOf(field, o)}>{o}</Chip>)}</span>;
    case 'link': return <NameLink name={value} target={field.target} />;
    case 'history': return <ul className="history">{value.map((h, i) => <li key={i}>{h.role}{h.role && h.company && ' at '}<NameLink name={h.company} target={field.target} /></li>)}</ul>;
    case 'images': return <span className="thumbs">{value.map((id) => <button key={id} onClick={() => onImage(id)} aria-label="View image"><Picture id={id} /></button>)}</span>;
    default: return <span className="prose">{value}</span>;
  }
}

export default function RecordView() {
  const { id } = useParams();
  const store = useStore();
  const { ask, attempt } = useUi();
  const navigate = useNavigate();
  const [image, setImage] = useState(null);
  const record = store.byId.get(id);
  if (!record) return <div className="page"><h1>That entry is gone</h1><p><Link to="/">Go home</Link></p></div>;
  const type = store.typeOf(record);
  const filled = type.fields.filter((f) => record.data[f.id] != null);

  // Who points here: current first, then people who used to.
  const pointsHere = (now) => store.records.filter((r) => r.id !== record.id && store.typeOf(r).fields.some((f) => f.target === type.id
    && (now ? f.kind === 'link' && fold(r.data[f.id]) === fold(record.name) : f.kind === 'history' && r.data[f.id]?.some((h) => fold(h.company) === fold(record.name)))));
  const now = pointsHere(true);
  const before = pointsHere(false).filter((r) => !now.includes(r));

  const remove = async () => {
    const yes = await ask({ title: `Delete ${record.name}?`, body: 'Everything you wrote here, including images, is erased from this device. This can’t be undone.', yes: 'Delete' });
    if (yes && await attempt(() => store.change((d) => d.deleteRecord(record.id)), `${record.name} deleted`)) navigate(`/t/${type.id}`, { replace: true });
  };
  return (
    <div className="page record">
      <header>
        <Avatar record={record} size={88} />
        <div className="grow"><Link className="muted" to={`/t/${type.id}`}>{type.name}</Link><h1>{record.name}</h1><p>{subtitle(record, type)}</p></div>
        <div className="actions">
          <button className="btn icon" aria-label="Favourite" aria-pressed={record.favorite} onClick={() => attempt(() => store.change((d) => d.setFavorite(record.id, !record.favorite)))}><Star size={18} /></button>
          <Link className="btn" to={`/r/${record.id}/edit`}><Pencil size={16} aria-hidden />Edit</Link>
          <button className="btn icon" aria-label="Delete" onClick={remove}><Trash2 size={18} /></button>
        </div>
      </header>
      {filled.length + record.extras.length === 0
        ? <p className="empty">Just a name so far. <Link to={`/r/${record.id}/edit`}>Add what you remember</Link>.</p>
        : <dl>
          {filled.map((f) => <div key={f.id} className={['longtext', 'images'].includes(f.kind) ? 'wide' : ''}><dt>{f.label}</dt><dd><Value field={f} value={record.data[f.id]} onImage={setImage} /></dd></div>)}
          {record.extras.map((e, i) => <div key={i}><dt>{e.label || 'Note'}</dt><dd className="prose">{e.value}</dd></div>)}
        </dl>}
      {now.length > 0 && <section><h2>At {record.name}</h2><CardGrid records={now} /></section>}
      {before.length > 0 && <section><h2>Previously at {record.name}</h2><CardGrid records={before} /></section>}
      <p className="muted">Added {niceDate(record.createdAt)}{record.updatedAt !== record.createdAt && `, last changed ${niceDate(record.updatedAt)}`}</p>
      {image && <Dialog title={record.name} onClose={() => setImage(null)}><Picture className="full" id={image} /><div className="actions end"><button className="btn" onClick={() => setImage(null)}>Close</button></div></Dialog>}
    </div>
  );
}
