import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { DEFAULT_AI, ask, isReady, readAi } from '../src/core/ask.js';
import { ollamaModels, testAi } from '../src/core/ai.js';
import { toolbox } from '../src/core/tools.js';
import { event, seed, tempStore } from './helpers.js';

/** A stand-in service. `reply(body, n, req)` returns {status, json}, or {sse: [...]} or {ndjson: [...]}. */
async function serve(t, reply) {
  const sent = [];
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    sent.push({ url: req.url, headers: req.headers, body: raw ? JSON.parse(raw) : null });
    const r = reply(sent.at(-1).body, sent.length, req);
    if (r.json) { res.writeHead(r.status ?? 200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(r.json)); }
    res.writeHead(200, { 'content-type': r.sse ? 'text/event-stream' : 'application/x-ndjson' });
    const whole = Buffer.from(r.sse ? r.sse.map((e) => `event: ${e.type ?? 'message'}\r\ndata: ${JSON.stringify(e)}\r\n\r\n`).join('') : r.ndjson.map((e) => `${JSON.stringify(e)}\n`).join(''));
    // Cut in the middle of a line and of a character.
    res.write(whole.subarray(0, whole.length - 30));
    setTimeout(() => res.end(whole.subarray(whole.length - 30)), 15);
    return undefined;
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  t.after(() => { server.close(); server.closeAllConnections(); });
  return { url: `http://127.0.0.1:${server.address().port}`, sent };
}
async function setup(t, { approve = true } = {}) {
  const store = await tempStore(t);
  await seed(store);
  const seen = [];
  const actions = { load: () => store.loadAll(), change: (fn) => fn(store), confirm: async (r) => { seen.push(r); return approve; } };
  const get = async (name) => (await store.loadAll()).records.find((r) => r.name === name);
  const run = async (cfg, question, rest) => {
    const out = { text: '', ids: [], ai: null };
    await ask({ question, ...await store.loadAll(), cfg: readAi(cfg), actions, ...rest }, (e) => { out.text += e.text ?? ''; out.ids = e.ids ?? out.ids; out.ai = e.ai ?? out.ai; out.note = e.note ?? out.note; });
    return out;
  };
  return { store, get, run, seen, tool: toolbox(actions) };
}

// The same two-step conversation in each service's own format: count founders, then answer.
const input = { type: 'Person', filters: [{ field: 'Tags', op: 'is', value: 'founder' }] };
const claudeMessage = (blocks, stop) => [
  { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } },
  ...blocks.flatMap((b, index) => {
    const delta = { text: [{ type: 'text_delta', text: b.text }], tool_use: [{ type: 'input_json_delta', partial_json: JSON.stringify(b.input) }], thinking: [{ type: 'signature_delta', signature: 'sig' }] }[b.type] ?? [];
    const start = { text: { type: 'text', text: '' }, tool_use: { ...b, input: {} }, thinking: { type: 'thinking', thinking: '', signature: '' } }[b.type] ?? b;
    return [{ type: 'content_block_start', index, content_block: start }, ...delta.map((d) => ({ type: 'content_block_delta', index, delta: d })), { type: 'content_block_stop', index }];
  }),
  { type: 'message_delta', delta: { stop_reason: stop }, usage: { output_tokens: 5 } }, { type: 'message_stop' }];

test('Claude looks things up and answers', async (t) => {
  const { get, run } = await setup(t);
  const { url, sent } = await serve(t, (_, n) => ({ sse: n === 1
    ? claudeMessage([{ type: 'thinking' }, { type: 'text', text: 'Checking.' }, { type: 'tool_use', id: 'dead', name: 'delete_entries', input: { ids: [] } },
      { type: 'fallback', from: { model: 'a' }, to: { model: 'b' } }, { type: 'thinking' }, { type: 'tool_use', id: 'u1', name: 'list_entries', input }], 'tool_use')
    : claudeMessage([{ type: 'text', text: 'Two founders.' }], 'end_turn') }));
  const history = [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }];
  const tom = await get('Tom Becker');
  const out = await run({ provider: 'claude', keys: { claude: 'sk-secret' }, urls: { claude: url } }, 'who invests at pre-seed?', { history, previousIds: [tom.id] });
  assert.equal(out.text, 'Checking.\n\nTwo founders.');
  assert.deepEqual(out.ids, [(await get('Priya Nair')).id, tom.id]);
  const [first, second] = sent;
  assert.equal(first.headers.authorization, 'Bearer sk-secret');
  assert.equal(first.body.model, 'claude-opus-5-6');
  assert.equal(first.body.messages.length, 3);
  assert.ok(first.body.messages[2].content.includes(`[[${(await get('Priya Nair')).id}]] Person: Priya Nair`));
  assert.ok(!JSON.stringify(first.body.messages).includes('Sara Lindqvist'));
  assert.deepEqual(second.body.messages.slice(0, 3), first.body.messages);
  assert.deepEqual(second.body.messages[3].content.map((b) => b.type), ['text', 'fallback', 'thinking', 'tool_use']);
  const [result, ...others] = second.body.messages[4].content;
  assert.equal(others.length, 0);
  assert.equal(result.tool_use_id, 'u1');
  assert.match(result.content, /^Total: 2\./);
});

test('OpenAI looks things up and answers', async (t) => {
  const { run } = await setup(t);
  const output = [{ type: 'reasoning', id: 'r', summary: [], encrypted_content: 'enc' }, { type: 'function_call', id: 'f', call_id: 'c1', name: 'list_entries', arguments: JSON.stringify(input) }];
  const { url, sent } = await serve(t, (_, n) => ({ sse: n === 1 ? [{ type: 'response.completed', response: { status: 'completed', output } }]
    : [{ type: 'response.output_text.delta', delta: 'Two ' }, { type: 'response.output_text.delta', delta: 'fòunders.' }, { type: 'response.completed', response: { status: 'completed', output: [{ type: 'message' }] } }] }));
  const out = await run({ provider: 'openai', keys: { openai: 'sk-o' }, urls: { openai: url } }, 'how many founders?');
  assert.equal(out.text, 'Two fòunders.');
  assert.equal(sent[0].url, '/v1/responses');
  assert.equal(sent[0].headers.authorization, 'Bearer sk-o');
  assert.equal(sent[0].body.store, false);
  assert.deepEqual(sent[1].body.input.slice(1, 3), output);
  assert.equal(sent[1].body.input[3].call_id, 'c1');
  assert.match(sent[1].body.input[3].output, /^Total: 2\./);
});

test('Gemini looks things up and answers', async (t) => {
  const { run } = await setup(t);
  const parts = [{ functionCall: { id: 'g1', name: 'list_entries', args: input }, thoughtSignature: 'sig' }, { functionCall: { id: 'g2', name: 'nope', args: {} } }];
  const chunk = (p, finishReason) => ({ candidates: [{ content: { role: 'model', parts: p }, ...(finishReason && { finishReason }) }] });
  const { url, sent } = await serve(t, (_, n) => ({ sse: n === 1 ? [chunk([parts[0]]), chunk([parts[1]], 'STOP')] : [chunk([{ text: 'hidden', thought: true }]), chunk([{ text: 'Two ' }]), chunk([{ text: 'founders.' }], 'STOP')] }));
  const out = await run({ provider: 'gemini', keys: { gemini: 'g-key' }, urls: { gemini: url } }, 'how many founders?', { history: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }] });
  assert.equal(out.text, 'Two founders.');
  assert.equal(sent[0].url, '/v1beta/models/gemini-3.8-flash:streamGenerateContent?alt=sse');
  assert.equal(sent[0].headers['x-goog-api-key'], 'g-key');
  assert.deepEqual(sent[0].body.contents.map((c) => c.role), ['user', 'model', 'user']);
  assert.deepEqual(sent[1].body.contents[3], { role: 'model', parts });
  const [a, b] = sent[1].body.contents[4].parts.map((p) => p.functionResponse);
  assert.equal(a.id, 'g1');
  assert.match(a.response.result, /^Total: 2\./);
  assert.match(b.response.result, /^Error: There is no tool/);
});

test('Ollama, with and without tool support', async (t) => {
  const { run } = await setup(t);
  const { url, sent } = await serve(t, (body, _, req) => {
    if (req.url === '/api/tags') return { json: { models: [{ name: 'llama' }] } };
    if (body.model === 'plain' && body.tools) return { status: 400, json: { error: 'plain does not support tools' } };
    if (body.messages.length === 2 && body.tools) return { ndjson: [{ message: { content: '', tool_calls: [{ function: { name: 'list_entries', arguments: input } }] } }, { done: true }] };
    return { ndjson: [{ message: { content: 'Hé' } }, { message: { content: 'llo' } }, { done: true }] };
  });
  const cfg = { provider: 'ollama', ollamaUrl: url, ollamaModel: 'llama' };
  assert.equal((await run(cfg, 'founders')).text, 'Héllo');
  assert.match(sent[1].body.messages[3].content, /^Total: 2\./);
  assert.equal((await run({ ...cfg, ollamaModel: 'plain' }, 'founders')).text, 'Héllo');
  assert.deepEqual(await ollamaModels(cfg), ['llama']);
  assert.match(await testAi(readAi(cfg)), /ready/);
});

test('a service that fails still leaves an offline answer', async (t) => {
  const { run } = await setup(t);
  const { url } = await serve(t, (_, __, req) => (req.url.includes('gemini') ? { status: 400, json: { error: { message: 'API key not valid. Please pass a valid API key.' } } } : { status: 401, json: { type: 'error', error: { type: 'authentication_error', message: 'no' } } }));
  for (const provider of ['claude', 'openai', 'gemini']) {
    const cfg = readAi({ provider, keys: { [provider]: 'bad' }, urls: { [provider]: url } });
    const out = await run(cfg, 'investors at seed');
    assert.match(out.note, /rejected the API key/, provider);
    assert.equal(out.text, 'Found 1 person matching Investor, Seed.');
    assert.equal(out.ai, false);
    await assert.rejects(testAi(cfg), /rejected the API key/);
  }
  assert.match((await run({ provider: 'openai', keys: { openai: 'x' }, urls: { openai: 'http://127.0.0.1:1' } }, 'founders')).note, /Could not reach OpenAI/);
});

test('without a key, answers are offline; settings from version 2.0 carry over', async (t) => {
  const { run } = await setup(t);
  assert.deepEqual(await run({ provider: 'openai' }, 'investors at seed'), { text: 'Found 1 person matching Investor, Seed.', ids: (await run({}, 'priya')).ids, ai: false, note: undefined });
  const old = readAi({ provider: 'claude', apiKey: 'k', model: 'claude-haiku-5-5', ollamaUrl: 'http://localhost:1' });
  assert.ok(isReady(old));
  assert.equal(old.models.claude, 'claude-haiku-5-5');
  assert.equal(old.models.openai, DEFAULT_AI.models.openai);
  assert.equal('apiKey' in old, false);
});

test('exact listing: filters, sorting, paging, links', async (t) => {
  const { store, tool, get } = await setup(t);
  await event(store, 'Demo Day', { start: '2027-01-12T18:00' });
  const total = async (filters, type) => Number(/^Total: (\d+)/.exec((await tool('list_entries', { type, filters })).text)[1]);
  assert.equal(await total([]), 6);
  assert.equal(await total([{ field: 'Money raised', op: 'at_least', value: '1M' }], 'people'), 1);
  assert.equal(await total([{ field: 'email', op: 'missing' }], 'Person'), 3);
  assert.equal(await total([{ field: 'Previous companies', op: 'contains', value: 'stripe' }]), 1);
  assert.equal(await total([{ field: 'Dog', op: 'is', value: 'biscuit' }]), 1);
  assert.equal(await total([{ field: 'Starts', op: 'at_most', value: '2027-01-12' }]), 1);
  assert.equal(await total([{ field: 'Starts', op: 'at_least', value: '2027-01-13' }]), 0);
  await assert.rejects(tool('list_entries', { filters: [{ field: 'Shoe size', op: 'is', value: '9' }] }), /no field/);
  const sorted = await tool('list_entries', { type: 'Person', sort_by: 'Money raised', descending: true });
  assert.deepEqual(sorted.ids.slice(0, 2), [(await get('Tom Becker')).id, (await get('Sara Lindqvist')).id]);
  assert.match((await tool('list_entries', { offset: 5 })).text, /Showing 6 to 6/);
  assert.match((await tool('get_entries', { ids: [(await get('Acme')).id] })).text, /Mentioned by: .*Sara Lindqvist/);
});

test('changes need approval, keep other details, and add new choices', async (t) => {
  const { store, tool, get, seen } = await setup(t);
  const sara = await get('Sara Lindqvist');
  const out = await tool('save_entries', { entries: [
    { id: sara.id, fields: [{ label: 'tags', values: ['founder', 'Mentor'] }, { label: 'Stage', values: [] }, { label: 'Dog', values: ['Rex'] }] },
    { type: 'event', name: 'Demo Day', fields: [{ label: 'Starts', values: ['2027-01-12 18:00'] }] }] });
  assert.ok(out.done);
  const now = await get('Sara Lindqvist');
  assert.deepEqual(now.data.person_tags, ['Founder', 'Mentor']);
  assert.equal('person_stage' in now.data, false);
  assert.equal(now.data.person_notes, sara.data.person_notes);
  assert.deepEqual(now.extras, [{ label: 'Dog', value: 'Rex' }]);
  assert.equal((await get('Demo Day')).data.event_start, '2027-01-12T18:00');
  assert.ok((await store.loadAll()).types[0].fields[0].options.includes('Mentor'));
  assert.deepEqual(seen[0].items[0].lines[0], { label: 'Tags', from: 'Founder', to: 'Founder, Mentor' });
  for (const [bad, why] of [[{ type: 'Person' }, /needs a name/], [{ type: 'Dragon', name: 'x' }, /no type/], [{ id: 'zzz' }, /no entry/], [{ type: 'Event', name: 'x', fields: [{ label: 'Starts', values: ['soon'] }] }, /needs a date/]]) {
    await assert.rejects(tool('save_entries', { entries: [bad] }), why);
  }
  assert.equal(seen.length, 1);
});

test('nothing changes when the owner says no', async (t) => {
  const { store, tool, get, run } = await setup(t, { approve: false });
  const before = await store.loadAll();
  assert.match((await tool('save_entries', { entries: [{ type: 'Person', name: 'New', fields: [{ label: 'Tags', values: ['Odd'] }] }] })).text, /declined/);
  assert.match((await tool('delete_entries', { ids: [(await get('Acme')).id] })).text, /declined/);
  assert.match((await run({}, 'delete Acme')).text, /declined/);
  assert.deepEqual(await store.loadAll(), before);
});

test('offline commands', async (t) => {
  const { get, run, seen } = await setup(t);
  await run({}, 'Add investor Maya Chen, partner at Tideway, met at Demo Day, maya@x.example, +49 30 555 1234, linkedin.com/in/maya, collects synths');
  const { data } = await get('Maya Chen');
  assert.deepEqual(data, { person_tags: ['Investor'], person_role: 'partner', person_company: 'Tideway', person_met: 'Demo Day', person_email: 'maya@x.example', person_phone: '+49 30 555 1234', person_linkedin: 'linkedin.com/in/maya', person_notes: 'collects synths' });
  await run({}, "change Maya's email to new@x.example");
  await run({}, 'tag Maya Chen as Founder and Mentor');
  await run({}, 'add a note to Maya Chen: owes me a coffee');
  const now = (await get('Maya Chen')).data;
  assert.equal(now.person_email, 'new@x.example');
  assert.deepEqual(now.person_tags, ['Investor', 'Founder', 'Mentor']);
  assert.equal(now.person_notes, 'collects synths\nowes me a coffee');
  await run({}, 'add event Demo Day, 2027-01-12 18:00, venue: Harbour Hall');
  assert.deepEqual((await get('Demo Day')).data, { event_start: '2027-01-12T18:00', event_venue: 'Harbour Hall' });
  await run({}, 'add company Northwind, stage: Seed');
  assert.deepEqual((await get('Northwind')).data, { company_stage: 'Seed' });
  await run({}, 'add Bo Lin from Acme met at Demo Day');
  assert.deepEqual((await get('Bo Lin')).data, { person_company: 'Acme', person_met: 'Demo Day' });
  await run({}, 'delete Maya Chen');
  assert.equal(await get('Maya Chen'), undefined);
  const asked = seen.length;
  assert.match((await run({}, 'delete Nobody Known')).text, /no entry called/);
  assert.match((await run({}, 'who did I add today')).text, /Found/);
  assert.equal(seen.length, asked);
});
