import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Plus, Search, X } from 'lucide-react';
import { fold, groupsOf, hasOptions, list, textOf, useStore } from '../store.jsx';
import { CardGrid } from '../ui.jsx';

export default function Browse() {
  const { typeId } = useParams();
  const { types } = useStore();
  const type = types.find((t) => t.id === typeId);
  if (!type) return <div className="page"><h1>That type is gone</h1><p><Link to="/customize">See your types</Link></p></div>;
  return <TypeList key={type.id} type={type} />;
}

function TypeList({ type }) {
  const { records } = useStore();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('new');
  const mine = useMemo(() => records.filter((r) => r.typeId === type.id).map((r) => ({ r, text: textOf(r, type) })), [records, type]);
  const fields = type.fields.filter(hasOptions);
  const favorites = params.has('fav');

  const words = fold(q).split(/\s+/).filter(Boolean);
  // Within a field, any chosen option matches; across fields, all must.
  const match = (skip) => mine.filter(({ r, text }) => words.every((w) => text.includes(w)) && (!favorites || r.favorite)
    && fields.every((f) => { const on = params.getAll(f.id); return f.id === skip || !on.length || list(r.data[f.id]).some((o) => on.includes(o)); })).map((x) => x.r);
  const shown = match();
  if (sort === 'name') shown.sort((a, b) => a.name.localeCompare(b.name));
  if (sort === 'old') shown.reverse();

  const toggle = (id, option) => {
    const next = new URLSearchParams(params);
    if (next.has(id, option)) next.delete(id, option); else next.append(id, option);
    setParams(next, { replace: true });
  };
  const active = [...params].length > 0;
  return (
    <div className="page">
      <header className="row">
        <h1>{type.plural}</h1>
        <Link className="btn primary" to={`/new/${type.id}`}><Plus size={18} aria-hidden />Add {fold(type.name)}</Link>
      </header>
      <div className="tools">
        <label className="ask-bar small"><Search size={18} aria-hidden />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Search ${type.plural}`} placeholder="Search everything you wrote" /></label>
        <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="new">Newest first</option><option value="old">Oldest first</option><option value="name">By name</option>
        </select>
      </div>
      <div className="filters">
        {fields.map((f) => {
          const pool = match(f.id);
          const groups = groupsOf(f, pool).filter((g) => g.members.length || params.has(f.id, g.option));
          return groups.length > 0 && (
            <div key={f.id} className="filter" role="group" aria-label={f.label}>
              <span>{f.label}</span>
              {groups.map((g) => (
                <button key={g.option} className={`chip toggle hue-${g.hue}`} aria-pressed={params.has(f.id, g.option)} onClick={() => toggle(f.id, g.option)}>
                  {g.option} <b>{g.members.length}</b></button>))}
            </div>
          );
        })}
        {(favorites || mine.some(({ r }) => r.favorite)) && (
          <div className="filter"><span>Favourites</span>
            <button className="chip toggle hue-0" aria-pressed={favorites} onClick={() => toggle('fav', '1')}>Only favourites</button></div>)}
      </div>
      <p className="muted count" aria-live="polite">{shown.length} of {mine.length}
        {active && <button className="link" onClick={() => setParams({}, { replace: true })}><X size={14} aria-hidden />Clear filters</button>}</p>
      {shown.length ? <CardGrid records={shown} /> : <p className="empty">{mine.length ? 'No one matches. Clear a filter or try fewer words.' : `No ${fold(type.plural)} yet.`}</p>}
    </div>
  );
}
