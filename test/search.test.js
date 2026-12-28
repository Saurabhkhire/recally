import test from 'node:test';
import assert from 'node:assert/strict';
import { search, parseAmount } from '../src/core/search.js';
import { localAnswer } from '../src/core/answer.js';
import { company, event, find, tempStore, seed, person } from './helpers.js';
import { dayOf, readDate } from '../src/core/dates.js';

test('questions find the right entries without AI', async (t) => {
  const store = await tempStore(t);
  await seed(store);
  const { types, records } = await store.loadAll();
  const names = (q) => search(q, types, records).results.map((r) => r.name).sort();
  const cases = {
    'investors': ['Priya Nair', 'Tom Becker'],
    'show me all VCs': ['Priya Nair', 'Tom Becker'],
    'who invests at pre-seed?': ['Priya Nair'],
    'investors at preseed': ['Priya Nair'],
    'series a investors': ['Tom Becker'],
    'fintech': ['Priya Nair', 'Sara Lindqvist'],
    'fintech founders': ['Sara Lindqvist'],
    'what company does Sara work at': ['Sara Lindqvist'],
    'companies': ['Acme'],
    'how many contacts do I have': ['Acme', 'Priya Nair', 'Sara Lindqvist', 'Tom Becker', 'Zoë Müller'],
    'founders who raised more than $2m': ['Tom Becker'],
    'raised under 1 million': ['Sara Lindqvist'],
    'companies raised over 1m': ['Acme'],
    'zoe muller': ['Zoë Müller'],
    'who worked at stripe': ['Zoë Müller'],
    'biscuit': ['Sara Lindqvist'],
    'prya': ['Priya Nair'],
    'xylophone': [],
    '"); DROP TABLE records; --': [],
  };
  for (const [q, want] of Object.entries(cases)) assert.deepEqual(names(q), want, q);
});

test('names outrank mentions', async (t) => {
  const store = await tempStore(t);
  await person(store, 'Someone Else', { notes: 'friend of Maya' });
  await person(store, 'Maya Chen');
  assert.equal((await find(store, 'maya')).results[0].name, 'Maya Chen');
});

test('new types and options are searchable straight away', async (t) => {
  const store = await tempStore(t);
  const id = await store.createType({ name: 'Place', plural: 'Places' });
  await store.createField(id, { label: 'Vibe', kind: 'select', options: ['Great'] });
  const [f] = (await store.loadAll()).types.find((x) => x.id === id).fields;
  await store.saveRecord(null, { typeId: id, name: 'Demo day', data: { [f.id]: 'Great' } });
  assert.equal((await find(store, 'great places')).results[0].name, 'Demo day');
});

test('local answers', async (t) => {
  const store = await tempStore(t);
  await seed(store);
  const { types, records } = await store.loadAll();
  const ask = (q) => localAnswer(q, search(q, types, records), types);
  assert.equal(ask("what's Priya's email?"), 'Priya Nair, Email: priya@lumen.example');
  assert.equal(ask('sara phone number'), 'Sara Lindqvist has no Phone number saved.');
  assert.equal(ask('how many investors'), 'You have 2 people matching Investor.');
  assert.match(ask('investors who love opera'), /^No exact match/);
  assert.match(ask('xylophone'), /^Nothing you saved/);
});

test('amounts', () => {
  for (const [s, n] of [['$1.5M', 1.5e6], ['800k', 8e5], ['1,200,000', 1.2e6], ['₹2 crore', 2e7], ['3 billion', 3e9], ['n/a', null]]) {
    assert.equal(parseAmount(s), n, s);
  }
});

test('dates, places met, exclusions, rankings and totals without AI', async (t) => {
  const store = await tempStore(t);
  await seed(store);
  const day = (n) => dayOf(new Date(Date.now() + n * 86_400_000));
  await event(store, 'Demo Day', { start: `${day(1)}T18:00`, venue: 'Harbour Hall' });
  await event(store, 'Old Summit', { start: '2020-03-04T10:00' });
  await new Promise((r) => setTimeout(r, 5));
  await person(store, 'Maya Chen', { met: 'Demo Day', tags: ['Developer'], email: 'm@x.example' });
  await company(store, 'Tideway', { met: 'Demo Day', raised: '$9M', stage: 'Seed' });
  const { types, records } = await store.loadAll();
  const get = (q) => { const f = search(q, types, records); return { names: f.results.map((r) => r.name), text: localAnswer(q, f, types) }; };
  const cases = {
    'who did I meet at Demo Day': ['Maya Chen'], 'companies from demo day': ['Tideway'],
    'events tomorrow': ['Demo Day'], 'upcoming events': ['Demo Day'], 'next event': ['Demo Day'], 'past events': ['Old Summit'], 'events in march 2020': ['Old Summit'],
    'founders or developers': ['Maya Chen', 'Sara Lindqvist', 'Tom Becker'], 'founders not investors': ['Sara Lindqvist'],
    'people without email': ['Sara Lindqvist', 'Tom Becker', 'Zoë Müller'], 'investors without a phone number': ['Priya Nair'],
    'people named may': ['Maya Chen'],
  };
  for (const [q, want] of Object.entries(cases)) assert.deepEqual(get(q).names.sort(), want, q);
  assert.equal(get('who added today').names.length, 5);
  assert.equal(get('where did I meet Maya').text, 'Maya Chen, Where you met: Demo Day');
  assert.equal(get('when is demo day').text, `Demo Day, Starts: ${day(1)} 18:00`);
  assert.equal(get('top 2 companies by money raised').text, '1. Tideway, Money raised: $9M\n2. Acme, Money raised: $1.2 million');
  assert.equal(get('total raised by founders').text, 'Total Money raised: $4.8M, from the 2 of 2 that have it saved.');
  assert.equal(get('companies by stage').text, 'By Stage:\n- Pre-seed: 1\n- Seed: 1');
  assert.equal(get('latest person').names[0], 'Maya Chen');
});

test('date words', () => {
  const now = new Date(2026, 11, 30); // a Wednesday
  const cases = [['this week', '2026-12-28', true], ['this week', '2027-01-04', false], ['next week', '2027-01-04', true], ['next month', '2027-01-31', true], ['last month', '2026-11-01', true],
    ['this weekend', '2027-01-02', true], ['this weekend', '2026-12-31', false], ['yesterday', '2026-12-29', true], ['last 3 days', '2026-12-27', true], ['next year', '2027-06-01', true],
    ['in may', '2025-05-09', true], ['12 january 2027', '2027-01-12', true], ['jan 12', '2027-01-12', true], ['jan 1', '2027-01-12', false], ['2027-01-12', '2027-01-12', true], ['in 2025', '2025-02-02', true]];
  for (const [q, day, want] of cases) assert.equal(readDate(q, now).test(day), want, `${q} / ${day}`);
  for (const q of ['may i ask', 'jan smith', 'mark', 'series a']) assert.equal(readDate(q, now), null, q);
});
