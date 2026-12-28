// The chat pipeline. Local search always runs first. Then either the offline
// answer is written here, or a model gets the matches plus tools to look further.
import { localAnswer } from './answer.js';
import { readCommand } from './commands.js';
import { UserError } from './fields.js';
import { search } from './search.js';
import { toolbox, toolSpecs } from './tools.js';

export const PROVIDERS = { claude: 'Claude', openai: 'OpenAI', gemini: 'Gemini', ollama: 'Ollama', off: 'Offline' };
export const MODELS = {
  claude: { 'claude-opus-5-6': 'Claude Opus 5.6', 'claude-sonnet-5-6': 'Claude Sonnet 5.6', 'claude-haiku-5-5': 'Claude Haiku 5.5' },
  openai: { 'gpt-6.3-astra': 'GPT-6.3 Astra', 'gpt-6.2-sol': 'GPT-6.2 Sol', 'gpt-6.1-terra': 'GPT-6.1 Terra', 'gpt-6-luna': 'GPT-6 Luna' },
  gemini: { 'gemini-4-argon': 'Gemini 4 Argon', 'gemini-3.8-flash': 'Gemini 3.8 Flash', 'gemini-3.5-flash-lite': 'Gemini 3.5 Flash-Lite' },
};
export const DEFAULT_AI = {
  provider: 'off', keys: {}, ollamaUrl: 'http://localhost:11434', ollamaModel: '',
  models: { claude: 'claude-opus-5-6', openai: 'gpt-6.2-sol', gemini: 'gemini-3.8-flash' },
};
/** Fills in defaults and reads settings saved by version 2.0, which only knew one key. */
export function readAi({ apiKey, model, ...saved } = {}) {
  return { ...DEFAULT_AI, ...saved, keys: { ...(apiKey && { claude: apiKey }), ...saved.keys }, models: { ...DEFAULT_AI.models, ...(model && { claude: model }), ...saved.models } };
}
export const isReady = (cfg, id = cfg.provider) => id === 'off' || !!(id === 'ollama' ? cfg.ollamaModel : cfg.keys[id]);

/**
 * Emits patches for the chat: {ids, ai} first, then {text} pieces and {status} notes.
 * `actions` ({load, change, confirm}) lets it change entries; without it, it only reads.
 */
export async function ask({ question, history = [], previousIds = [], types, records, cfg, actions }, emit, signal) {
  const run = toolbox(actions ?? { load: async () => ({ types, records }) });
  const offline = async () => {
    const command = actions && readCommand(question, types, records);
    if (command) {
      const { text, ids = [] } = command.say ? { text: command.say } : await run(command.tool, command.input);
      emit({ ids, ai: false });
      emit({ text });
      return;
    }
    const found = search(question, types, records);
    emit({ ids: found.results.map((r) => r.id), ai: false });
    emit({ text: localAnswer(question, found, types) });
  };
  if (cfg.provider === 'off' || !isReady(cfg)) return offline();

  let started = false;
  try {
    const found = search(question, types, records);
    // Entries from the last answer come along so "what's her email?" works.
    const previous = previousIds.map((id) => records.find((r) => r.id === id)).filter(Boolean).slice(0, 10);
    const { systemPrompt, firstMessage, runModel } = await loadAi();
    const { shown, content } = firstMessage(question, found, previous, types);
    emit({ ids: shown.map((r) => r.id), ai: true });
    await runModel(cfg, {
      system: systemPrompt(types, !!actions), tools: toolSpecs(!!actions), messages: [...history.slice(-10), { role: 'user', content }],
      async call(name, input) {
        started = true;
        emit({ status: STATUS[name] ?? 'Working…' });
        try { return (await run(name, input)).text; } catch (e) { if (!(e instanceof UserError)) throw e; return `Error: ${e.message}`; }
      },
    }, (text) => { started = true; emit({ text }); }, signal);
  } catch (e) {
    // No connection, a bad key or a busy service shouldn't leave the question unanswered.
    if (started || signal?.aborted || !(e instanceof UserError)) throw e;
    emit({ note: `${e.message} This answer is from offline search.` });
    await offline();
  }
}
const STATUS = { search_entries: 'Searching…', list_entries: 'Going through your entries…', get_entries: 'Reading…', save_entries: 'Preparing changes…', delete_entries: 'Preparing changes…' };

/** The AI code is a separate download, fetched only by people who turn AI on. */
export const loadAi = () => import('./ai.js').catch(() => { throw new UserError('Could not load the AI part of the app.'); });
