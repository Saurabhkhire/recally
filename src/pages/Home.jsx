import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Search } from 'lucide-react';
import { isToday, needsTap } from '../backup.js';
import { fold, groupsOf, hasOptions, imagesOf, niceDate, plural, subtitle, useStore } from '../store.jsx';
import { Avatar, CardGrid, useUi } from '../ui.jsx';

export default function Home() {
  const { types, records, lastBackup, changedAt, folder, resumeFolder, downloads, saveBackup } = useStore();
  const { attempt } = useUi();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const go = (e) => { e.preventDefault(); if (q.trim()) navigate('/ask', { state: { question: q.trim() } }); };

  // Browser storage can be cleared, so speak up once there is enough to lose.
  const changed = records.length > 0 && (!lastBackup || changedAt > lastBackup);
  const tapToSave = needsTap && downloads && changed && !isToday(lastBackup);
  const stale = !folder && !downloads && records.length >= 10 && (!lastBackup || (Date.now() - Date.parse(lastBackup) > 7 * 86_400_000 && changedAt > lastBackup));
  const counts = types.map((t) => ({ type: t, members: records.filter((r) => r.typeId === t.id) })).filter((c) => c.members.length);
  return (
    <div className="page home">
      <header>
        <h1>{counts.length
          ? <>You remember {counts.map((c, i) => (
            <span key={c.type.id}>{i > 0 && (i === counts.length - 1 ? ' and ' : ', ')}
              <Link to={`/t/${c.type.id}`}>{plural(c.members.length, fold(c.type.name), fold(c.type.plural))}</Link></span>))}.</>
          : 'Who did you meet today?'}</h1>
        <form className="ask-bar" onSubmit={go} role="search">
          <Search size={20} aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find or ask" placeholder="Investors at pre-seed…" enterKeyHint="search" />
          <button className="btn primary" aria-label="Ask"><ArrowRight size={18} aria-hidden /></button>
        </form>
      </header>

      {folder?.status === 'paused' && <div className="empty row"><p>Automatic backup is paused until you allow the “{folder.name}” folder again.</p><button className="btn primary" onClick={() => attempt(resumeFolder)}>Resume backup</button></div>}
      {folder?.status === 'failed' && <p className="empty">The last automatic backup didn’t work. <Link to="/settings">Check the folder</Link></p>}
      {tapToSave && <div className="empty row"><p>You have changes that aren’t backed up yet.</p><button className="btn primary" onClick={() => attempt(saveBackup, 'Backup sent to your Downloads')}>Save today’s backup</button></div>}
      {stale && <p className="empty">{lastBackup ? `Your last backup was on ${niceDate(lastBackup)}.` : 'You have no backup yet.'} Everything is stored in this browser only. <Link to="/settings">Save a backup</Link></p>}

      {!records.length && (
        <section className="empty">
          <p>Write down the first person or company you want to remember. Only a name is needed; add the rest whenever it comes back to you.</p>
          <div className="actions">{types.map((t) => <Link key={t.id} className="btn primary" to={`/new/${t.id}`}>Add a {fold(t.name)}</Link>)}</div>
        </section>
      )}

      {counts.map(({ type, members }) => type.fields.filter((f) => hasOptions(f) && f.onHome).map((f) => {
        const groups = groupsOf(f, members).filter((g) => g.members.length);
        return groups.length > 0 && (
          <section key={f.id}>
            <h2>{type.plural} by {fold(f.label)}</h2>
            <div className="wall">{groups.map((g) => <Tile key={g.option} type={type} field={f} {...g} />)}</div>
          </section>
        );
      }))}

      {records.length >= 5 && <Remember />}

      {records.length > 0 && <section><h2>Recently added</h2><CardGrid records={records.slice(0, 6)} /></section>}
    </div>
  );
}

const FACES = 27;
/** A group drawn as its members: bigger groups take more of the wall. */
function Tile({ type, field, option, members, hue }) {
  const to = `/t/${type.id}?${new URLSearchParams({ [field.id]: option })}`;
  const shown = members.length > FACES + 1 ? members.slice(0, FACES) : members;
  return (
    <Link to={to} className={`tile hue-${hue}`} style={{ flexGrow: Math.max(1, members.length) }}>
      <span className="tile-count">{members.length}</span>
      <span className="tile-label">{option}</span>
      <span className="faces" aria-hidden>
        {shown.map((r) => <span key={r.id} title={r.name}><Avatar record={r} size={30} /></span>)}
        {members.length > shown.length && <span className="more">+{members.length - shown.length}</span>}
      </span>
    </Link>
  );
}

/** One entry a day with its name hidden: a nudge to recall it before revealing. */
function Remember() {
  const { records, typeOf } = useStore();
  const [open, setOpen] = useState(false);
  const pick = useMemo(() => {
    const pool = records.map((r) => ({ r, clues: cluesFor(r, typeOf(r)) })).filter((x) => x.clues.length).sort((a, b) => (a.r.createdAt < b.r.createdAt ? -1 : 1));
    return pool.length ? pool[(Math.floor(Date.now() / 86_400_000) * 7) % pool.length] : null;
  }, [records, typeOf]);
  if (!pick) return null;
  const { r, clues } = pick;
  return (
    <section>
      <h2>Do you remember?</h2>
      <div className="remember">
        <div>
          {clues.map((c) => <p key={c}>{c}</p>)}
          <p className="muted">Added {niceDate(r.createdAt)}</p>
        </div>
        {open
          ? <Link className="revealed" to={`/r/${r.id}`}><Avatar record={r} size={56} /><strong>{r.name}</strong></Link>
          : <button className="btn" onClick={() => setOpen(true)}>Reveal</button>}
      </div>
    </section>
  );
}
function cluesFor(r, type) {
  const note = type.fields.find((f) => f.kind === 'longtext' && r.data[f.id]);
  const out = [subtitle(r, type), note && r.data[note.id].slice(0, 220)].filter(Boolean);
  if (!out.length && !imagesOf(r, type).length) return [];
  // Don't give the answer away inside the clue.
  const names = r.name.split(/\s+/).filter((w) => w.length > 2).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return [...new Set(out)].map((c) => (names.length ? c.replace(new RegExp(names.join('|'), 'gi'), '•••') : c));
}
