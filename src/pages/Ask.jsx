import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowUp, Square } from 'lucide-react';
import { PROVIDERS, ask, isReady } from '../core/ask.js';
import { UserError } from '../core/fields.js';
import { useStore } from '../store.jsx';
import { CardGrid } from '../ui.jsx';

const KEY = 'recallly-chat';
const EXAMPLES = ['How many investors do I know?', 'Who did I meet this month?', 'Upcoming events', 'Add Maya Chen, investor at Acme'];

/** The model cites entries as [[k3x9a2]]; show those as links. */
function Answer({ text }) {
  const { byId } = useStore();
  const tidy = text.replace(/\[\[?\w*\]?$/, '').replace(/\*\*(.+?)\*\*/g, '$1');
  return <p className="prose">{tidy.split(/(\[\[\w+\]\])/).map((part, i) => {
    const id = /^\[\[(\w+)\]\]$/.exec(part)?.[1];
    if (!id) return part;
    const r = byId.get(id);
    return r ? <Link key={i} to={`/r/${r.id}`}>{r.name}</Link> : null;
  })}</p>;
}

/** What the assistant wants to change. Nothing happens until the owner agrees. */
function Approve({ title, items, danger, onAnswer }) {
  return (
    <div className={`approve ${danger ? 'danger' : ''}`} role="group" aria-label={title}>
      <strong>{title}</strong>
      {items.map((p, i) => (
        <div key={i}>{p.title}
          {p.lines.length > 0 && <ul>{p.lines.map((l, j) => <li key={j}><span className="muted">{l.label}: </span>{l.from && <><del>{l.from}</del> → </>}{l.to || 'empty'}</li>)}</ul>}
        </div>))}
      <div className="actions"><button className={`btn ${danger ? 'danger' : 'primary'}`} onClick={() => onAnswer(true)}>{danger ? 'Delete' : 'Save'}</button><button className="btn" onClick={() => onAnswer(false)}>Don’t {danger ? 'delete' : 'save'}</button></div>
    </div>
  );
}

export default function Ask() {
  const { byId, types, records, ai, db, change, setting } = useStore();
  const provider = isReady(ai) ? ai.provider : 'off';
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);
  const abort = useRef(null);
  const location = useLocation();
  const navigate = useNavigate();
  const [turns, setTurns] = useState(() => { try { return JSON.parse(sessionStorage.getItem(KEY)) ?? []; } catch { return []; } });
  useEffect(() => () => abort.current?.abort(), []); // leaving the page stops the answer
  const [q, setQ] = useState('');
  const end = useRef(null);

  useEffect(() => { sessionStorage.setItem(KEY, JSON.stringify(turns)); }, [turns]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [turns, busy, pending]);

  const submit = useCallback(async (question) => {
    if (!question.trim() || abort.current) return;
    setQ(''); setBusy(true);
    const controller = abort.current = new AbortController();
    const confirm = (request) => new Promise((resolve) => {
      const answer = (yes) => { setPending(null); resolve(yes); };
      controller.signal.addEventListener('abort', () => answer(false), { once: true });
      if (controller.signal.aborted) answer(false); else setPending({ ...request, answer });
    });
    const last = turns.at(-1);
    const history = turns.filter((t) => t.text && !t.error).flatMap((t) => [{ role: 'user', content: t.question }, { role: 'assistant', content: t.text }]);
    const patch = (fn) => setTurns((ts) => [...ts.slice(0, -1), fn(ts.at(-1))]);
    setTurns((ts) => [...ts, { question, text: '', ids: [] }]);
    try {
      await ask({ question, types, records, cfg: ai, history, previousIds: last ? citedIds(last) : [], actions: { load: () => db.loadAll(), change, confirm } }, (e) => patch((t) => ({
        ...t, status: e.status, ...(e.note && { note: e.note }), ...(e.ids && { ids: e.ids, ai: e.ai }), ...(e.text && { text: t.text + e.text }) })), controller.signal);
    } catch (e) {
      if (!controller.signal.aborted) { if (!(e instanceof UserError)) console.error(e); patch((t) => ({ ...t, error: e instanceof UserError ? e.message : 'The answer failed. Try again.' })); }
    }
    abort.current = null;
    setBusy(false);
  }, [turns, types, records, ai, db, change]);

  // A question typed on the home screen arrives as navigation state.
  const incoming = location.state?.question;
  useEffect(() => {
    if (!incoming) return;
    navigate('/ask', { replace: true, state: null });
    submit(incoming);
  }, [incoming]); // eslint-disable-line

  return (
    <div className="page ask">
      <header className="row"><h1>Ask</h1>
        <div className="with">
          {turns.length > 0 && !busy && <button className="link" onClick={() => setTurns([])}>Clear chat</button>}
          <select aria-label="Answers from" value={provider} disabled={busy} onChange={(e) => setting('ai', { ...ai, provider: e.target.value })}>
            {Object.entries(PROVIDERS).filter(([id]) => isReady(ai, id)).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </div></header>
      {provider === 'off' && <p className="muted">Answers are made on this device, without AI. <Link to="/settings">Add Claude, OpenAI or Gemini</Link> to ask in any wording.</p>}
      {!turns.length && <div className="chips">{EXAMPLES.map((e) => <button key={e} className="btn" onClick={() => submit(e)}>{e}</button>)}</div>}
      <div className="turns">
        {turns.map((t, i) => {
          const current = busy && i === turns.length - 1;
          const cards = (t.ai ? citedIds(t, true) : t.ids).map((id) => byId.get(id)).filter(Boolean);
          return (
            <article key={i}>
              <p className="question">{t.question}</p>
              {t.note && <p className="hint">{t.note}</p>}
              {t.text && <Answer text={t.text} />}
              {current && pending ? <Approve {...pending} onAnswer={pending.answer} />
                : current && (t.status || !t.text) && <p className="muted" role="status">{t.status ?? (t.ai ? 'Thinking…' : 'Looking…')}</p>}
              {t.error && <p className="error" role="alert">{t.error}</p>}
              {cards.length > 0 && (!busy || i < turns.length - 1) && <CardGrid records={cards} page={12} />}
            </article>
          );
        })}
      </div>
      <form className="ask-bar sticky" onSubmit={(e) => { e.preventDefault(); submit(q); }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Your question" placeholder="Ask about anyone you saved" enterKeyHint="send" />
        {busy
          ? <button type="button" className="btn" aria-label="Stop" onClick={() => abort.current?.abort()}><Square size={16} /></button>
          : <button className="btn primary" aria-label="Send" disabled={!q.trim()}><ArrowUp size={18} /></button>}
      </form>
      <div ref={end} className="end" />
    </div>
  );
}

/** Entries an AI answer actually named; if it failed or named none, optionally what it was given. */
function citedIds(t, onError = false) {
  const cited = [...new Set([...t.text.matchAll(/\[\[(\w+)\]\]/g)].map((m) => m[1]))];
  if (cited.length) return cited;
  return onError ? (t.error ? t.ids : []) : t.ids.slice(0, 10);
}
