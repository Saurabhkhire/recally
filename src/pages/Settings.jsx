import { useEffect, useState } from 'react';
import { canAutoSave, needsTap } from '../backup.js';
import { MODELS, PROVIDERS, isReady, loadAi } from '../core/ask.js';
import { UserError } from '../core/fields.js';
import { niceTime, plural, useStore } from '../store.jsx';
import { useUi } from '../ui.jsx';

export default function Settings() {
  return <div className="page form"><h1>Settings</h1><Backup /><Ai /></div>;
}

function Backup() {
  const { change, setting, saveBackup, lastBackup, downloads, records, folder, chooseFolder, resumeFolder, forgetFolder } = useStore();
  const { ask, attempt, say } = useUi();
  const [replace, setReplace] = useState(false);

  const save = () => attempt(saveBackup, 'Backup sent to your Downloads');
  const choose = () => attempt(async () => { if (await chooseFolder()) say('Automatic backup is on'); });

  const open = async (e) => {
    const [file] = e.target.files;
    e.target.value = '';
    if (!file) return;
    if (replace && records.length && !await ask({ title: 'Replace everything here?', body: `The ${plural(records.length, 'entry', 'entries')} on this device will be erased and replaced by the backup. This can’t be undone.`, yes: 'Replace' })) return;
    attempt(async () => {
      const { added, updated } = await change((d) => d.importBackup(file, { replace }));
      say(added || updated ? `${added} added, ${updated} updated` : 'Nothing new in that backup');
    });
  };
  return (
    <section className="panel">
      <h2>Your data</h2>
      <p>Everything you save stays in this browser, on this device. Clearing this site’s data erases it, so keep a backup.</p>
      <p className="muted">{lastBackup ? `Last backup: ${niceTime(lastBackup)}` : 'No backup yet'}</p>
      <div className="actions"><button className="btn primary" onClick={save} disabled={!records.length}>Save a backup</button></div>
      <h2>Automatic backup</h2>
      {folder ? <>
          <p>{{ on: `On. Every change is copied to the “${folder.name}” folder within moments, while Recallly is open.`, paused: `Paused. The browser needs your permission for the “${folder.name}” folder again.`, failed: `The last backup to the “${folder.name}” folder didn’t work. It may have been moved or be full.` }[folder.status]}</p>
          <div className="actions">
            {folder.status !== 'on' && <button className="btn primary" onClick={() => attempt(resumeFolder)}>{folder.status === 'paused' ? 'Resume' : 'Try again'}</button>}
            <button className="btn" onClick={choose}>Change folder</button><button className="btn" onClick={() => attempt(forgetFolder, 'Backups now go to your Downloads')}>Use Downloads instead</button>
          </div></>
        : <>
          <p>{!downloads ? 'Off. Home reminds you every week to save a backup yourself.'
            : needsTap ? 'On days you change something, Home shows a button that saves a backup to your Downloads. iPhone and iPad don’t let a website save files by itself.'
              : 'On. Once a day, if something changed, a backup goes to your Downloads folder. If your browser asks, allow Recallly to download files. Old files stay until you delete them.'}</p>
          {canAutoSave && <p>Better: choose a folder. Then every change is saved within moments, and only the last 14 days you used it are kept. If OneDrive, Google Drive or iCloud syncs that folder, a lost computer won’t lose your data.</p>}
          <div className="actions">
            {canAutoSave && <button className="btn" onClick={choose}>Choose a folder</button>}
            <button className="btn" onClick={() => attempt(() => setting('downloads', !downloads), downloads ? 'Automatic backup is off' : 'Automatic backup is on')}>{downloads ? 'Turn off' : 'Turn on'}</button>
          </div></>}
      <h2>Open a backup</h2>
      <p>To use Recallly on another device, open your backup file there.</p>
      <div className="choices" role="radiogroup" aria-label="How to open a backup">
        <label><input type="radio" name="mode" checked={!replace} onChange={() => setReplace(false)} /><span><strong>Merge</strong><small>Adds what’s missing here. If an entry is on both sides, the latest edit wins. Deleted entries can come back.</small></span></label>
        <label><input type="radio" name="mode" checked={replace} onChange={() => setReplace(true)} /><span><strong>Replace</strong><small>Erases this device first, then copies the backup.</small></span></label>
      </div>
      <div className="actions"><label className="btn file">Choose file<input type="file" accept=".zip,.json,application/zip,application/json" onChange={open} /></label></div>
      <p className="hint">The file isn’t encrypted. Anyone who has it can read it.</p>
    </section>
  );
}

const sent = (who) => `Your question, recent chat and the entries it looks up go to ${who}. It can look up any entry, but not your images.`;
const ABOUT = {
  off: 'Answers are made on this device. Nothing leaves it.',
  claude: sent('Anthropic'),
  openai: sent('OpenAI'),
  gemini: `${sent('Google')} On Google’s free tier, Google may use it to improve its products.`,
  ollama: 'A model running on this computer. Nothing leaves it.',
};
const KEY_HELP = { claude: ['sk-ant-…', 'https://platform.claude.com/settings/keys'], openai: ['sk-…', 'https://platform.openai.com/api-keys'], gemini: ['AIza…', 'https://aistudio.google.com/apikey'] };

function Ai() {
  const { ai, setting } = useStore();
  const { attempt, say } = useUi();
  const [cfg, setCfg] = useState(ai);
  const [key, setKey] = useState('');
  const [installed, setInstalled] = useState([]);
  const id = cfg.provider;
  const cloud = !!MODELS[id];
  const [other, setOther] = useState(false);
  useEffect(() => { if (id === 'ollama') loadAi().then((m) => m.ollamaModels(ai)).then(setInstalled, () => setInstalled([])); }, [id, ai]);

  const save = (patch) => {
    const next = { ...cfg, ...patch };
    setCfg(next);
    return attempt(async () => {
      // The page's security policy only allows these addresses.
      if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(next.ollamaUrl)) throw new UserError('The Ollama address must be on this computer, like http://localhost:11434');
      await setting('ai', next);
    });
  };
  const setModel = (m) => setCfg({ ...cfg, models: { ...cfg.models, [id]: m } });
  const test = async (e) => {
    e.preventDefault();
    const next = { ...cfg, ollamaUrl: cfg.ollamaUrl.trim(), ollamaModel: cfg.ollamaModel.trim(),
      ...(cloud && { models: { ...cfg.models, [id]: cfg.models[id].trim() || Object.keys(MODELS[id])[0] }, keys: { ...cfg.keys, [id]: key.trim() || cfg.keys[id] } }) };
    if (!await save(next)) return;
    setKey('');
    attempt(async () => say(await (await loadAi()).testAi(next)));
  };
  const custom = cloud && (other || !MODELS[id][cfg.models[id]]);
  return (
    <form className="panel" onSubmit={test}>
      <h2>Answers in Ask</h2>
      <p>Add a key for any of these. You can switch between them in Ask. Without a key, Ask works offline.</p>
      <div className="choices" role="radiogroup" aria-label="Answers in Ask">
        {['off', 'claude', 'openai', 'gemini', 'ollama'].map((p) => (
          <label key={p}><input type="radio" name="provider" checked={id === p} onChange={() => { setKey(''); setOther(false); save({ provider: p }); }} /><span><strong>{PROVIDERS[p]}{MODELS[p] && isReady(cfg, p) && ' (key saved)'}</strong><small>{ABOUT[p]}</small></span></label>))}
      </div>
      {cloud && <>
        <label className="field"><span>API key</span><input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder={cfg.keys[id] ? 'Saved. Type to replace it' : KEY_HELP[id][0]} /></label>
        <p className="hint"><a href={KEY_HELP[id][1]} target="_blank" rel="noreferrer">Get a key</a>. {PROVIDERS[id]} bills you for use, so set a spending limit. The key is kept in this browser, unencrypted, and left out of backups. {cfg.keys[id] && <button type="button" className="link" onClick={() => save({ keys: { ...cfg.keys, [id]: '' } })}>Forget the key</button>}</p>
        <label className="field"><span>Model</span>
          <select value={custom ? '' : cfg.models[id]} onChange={(e) => { setOther(!e.target.value); setModel(e.target.value); }}>
            {Object.entries(MODELS[id]).map(([m, label]) => <option key={m} value={m}>{label}</option>)}<option value="">Another model</option></select></label>
        {custom && <label className="field"><span>Model ID</span><input required autoCapitalize="none" value={cfg.models[id]} onChange={(e) => setModel(e.target.value)} placeholder={Object.keys(MODELS[id])[0]} /></label>}
      </>}
      {id === 'ollama' && <>
        <label className="field"><span>Model</span><input list="ollama-models" value={cfg.ollamaModel} onChange={(e) => setCfg({ ...cfg, ollamaModel: e.target.value })} /></label>
        <datalist id="ollama-models">{installed.map((m) => <option key={m} value={m} />)}</datalist>
        {installed.length ? <p className="hint">Installed: {installed.join(', ')}</p>
          : <p className="hint">No models found. Ollama must be running and allow this site: set the environment variable <code>OLLAMA_ORIGINS={location.origin}</code> and restart Ollama. If the browser asks to connect to devices on your network, allow it.</p>}
        <label className="field"><span>Address</span><input value={cfg.ollamaUrl} onChange={(e) => setCfg({ ...cfg, ollamaUrl: e.target.value })} /></label>
      </>}
      {id !== 'off' && <div className="actions"><button className="btn primary">Save and test</button></div>}
    </form>
  );
}
