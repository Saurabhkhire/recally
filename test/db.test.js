import test from 'node:test';
import assert from 'node:assert/strict';
import { openDB } from 'idb';
import { DEFAULT_TYPES } from '../src/core/defaults.js';
import { openStore } from '../src/core/db.js';
import { readZip, makeZip } from '../src/core/zip.js';
import { company, event, field, find, person, seed, tempStore } from './helpers.js';

const png = () => new Blob([new Uint8Array([1, 2, 250])], { type: 'image/png' });
const all = async (store) => (await store.loadAll()).records;
const copy = (store) => store.exportBackup();
const json = (x) => new Blob([JSON.stringify(x)]);
const EVENT_FIELDS = ['person_met', 'person_event_link', 'company_met', 'company_event_link'];
/** The types as version 1 had them. */
const v1Types = () => DEFAULT_TYPES.filter((t) => t.id !== 'event').map((t, position) => ({ ...t, position, fields: t.fields.filter((f) => !EVENT_FIELDS.includes(f.id)).map((f) => ({ options: [], target: null, showIf: null, onHome: false, ...f })) }));
const v1Record = { id: 'ann1', typeId: 'person', name: 'Ann', data: { person_notes: 'v1', person_images: ['pic1'] }, extras: [], favorite: false, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' };

test('only the name is required', async (t) => {
  const store = await tempStore(t);
  assert.equal((await person(store, 'Ann')).name, 'Ann');
  await assert.rejects(person(store, '  '), /name/);
  assert.equal((await all(store)).length, 1);
});

test('renaming an option updates records, conditions and search', async (t) => {
  const store = await tempStore(t);
  await seed(store);
  await store.updateField('person_tags', { options: ['Founder', 'Backer'], rename: { Investor: 'Backer' } });
  assert.deepEqual((await field(store, 'person_invests')).showIf.options, ['Backer']);
  assert.equal((await find(store, 'backers')).results.length, 2);
});

test('removing an option keeps it on records that already have it', async (t) => {
  const store = await tempStore(t);
  await person(store, 'Ann', { tags: ['GTM'] });
  await store.updateField('person_tags', { options: ['Founder'] });
  assert.deepEqual((await all(store))[0].data.person_tags, ['GTM']);
});

test('deleting a field removes its values, images and dependents', async (t) => {
  const store = await tempStore(t);
  const img = await store.addImage(png());
  await person(store, 'Ann', { tags: ['Investor'], images: [img], notes: 'secret' });
  for (const f of ['person_notes', 'person_images', 'person_tags']) await store.deleteField(f);
  assert.equal(await store.getImage(img), undefined);
  assert.equal((await field(store, 'person_invests')).showIf, null);
  assert.deepEqual((await all(store))[0].data, {});
});

test('images go when replaced, when the entry is deleted, or when never saved', async (t) => {
  const store = await tempStore(t);
  const [a, b, loose] = [await store.addImage(png()), await store.addImage(png()), await store.addImage(png())];
  const r = await person(store, 'Ann', { images: [a, b, 'not/an id'] });
  assert.deepEqual(r.data.person_images, [a, b]);
  await store.saveRecord(r.id, { name: 'Ann', data: { person_images: [b] } });
  assert.equal(await store.getImage(a), undefined);
  await store.sweepImages();
  assert.ok(await store.getImage(loose));
  await store.sweepImages(-1);
  assert.equal(await store.getImage(loose), undefined);
  assert.ok(await store.getImage(b));
  await store.deleteRecord(r.id);
  assert.equal(await store.getImage(b), undefined);
});

test('deleting a type deletes its entries and unlinks fields that pointed at it', async (t) => {
  const store = await tempStore(t);
  await seed(store);
  await store.deleteType('company');
  assert.equal((await all(store)).length, 4);
  assert.equal((await field(store, 'person_company')).target, null);
});

test('fields can be reordered', async (t) => {
  const store = await tempStore(t);
  await store.orderFields('company', ['company_notes', 'company_website', 'company_icp', 'company_stage', 'company_raised', 'company_images', 'company_met', 'company_event_link']);
  assert.equal((await store.loadAll()).types[1].fields[0].id, 'company_notes');
});

test('a backup restores everything on another device, without the API key', async (t) => {
  const [pc, phone] = [await tempStore(t), await tempStore(t)];
  await seed(pc);
  await pc.setSetting('ai', { apiKey: 'sk-secret' });
  const img = await pc.addImage(png());
  await person(pc, 'Ann', { images: [img] });
  const file = await copy(pc);
  assert.ok(!(await file.text()).includes('sk-secret'));
  await person(phone, 'Only here');
  await phone.importBackup(file, { replace: true });
  assert.deepEqual(await phone.loadAll(), await pc.loadAll());
  assert.deepEqual(new Uint8Array(await (await phone.getImage(img)).arrayBuffer()), new Uint8Array([1, 2, 250]));
});

test('merging adds what is missing and the newest edit wins', async (t) => {
  const [pc, phone] = [await tempStore(t), await tempStore(t)];
  const ann = await person(pc, 'Ann', { notes: 'v1' });
  const bob = await person(pc, 'Bob', { notes: 'v1' });
  await phone.importBackup(await copy(pc));
  await new Promise((r) => setTimeout(r, 5));
  await phone.saveRecord(ann.id, { name: 'Ann', data: { person_notes: 'phone' } });
  await company(phone, 'New Co');
  await phone.createField('person', { label: 'City', kind: 'text' });
  await phone.updateField('person_tags', { options: ['Founder', 'Angel'] });
  await new Promise((r) => setTimeout(r, 5));
  await pc.saveRecord(bob.id, { name: 'Bob', data: { person_notes: 'pc' } });
  assert.deepEqual(await pc.importBackup(await copy(phone)), { added: 1, updated: 1 });
  const notes = Object.fromEntries((await all(pc)).map((r) => [r.name, r.data.person_notes]));
  assert.deepEqual(notes, { 'Ann': 'phone', 'Bob': 'pc', 'New Co': undefined });
  const { types } = await pc.loadAll();
  assert.ok(types[0].fields.some((f) => f.label === 'City'));
  assert.ok(['Investor', 'Angel'].every((o) => types[0].fields[0].options.includes(o)));
});

test('a bad backup changes nothing', async (t) => {
  const store = await tempStore(t);
  await person(store, 'Ann');
  const img = await store.addImage(png());
  await person(store, 'Bea', { images: [img] });
  const good = await copy(store);
  const bytes = new Uint8Array(await good.arrayBuffer());
  const flipped = bytes.slice(); flipped[60] ^= 1;
  const { types, records } = await store.loadAll();
  const broken = { app: 'recallly', version: 1, types, records: [{ id: 'x', typeId: 'person', name: '' }] };
  const bad = [[json({ hello: 1 }), /not a Recallly/], [new Blob(['junk']), /not a Recallly/], [new Blob([]), /not a Recallly/], [new Blob([bytes.slice(0, 900)]), /damaged/],
    [new Blob([flipped]), /damaged/], [json(broken), /name/], [json({ ...broken, version: 9 }), /newer version/],
    [await makeZip([{ name: 'data.json', blob: json({ app: 'recallly', version: 2, types, records, images: [{ id: 'gone', type: 'image/png' }] }) }]), /image is missing/]];
  for (const [file, why] of bad) await assert.rejects(store.importBackup(file, { replace: true }), why);
  assert.equal((await all(store)).length, 2);
  assert.ok(await store.getImage(img));
});

test('a version 1 database keeps its entries and gains events', async () => {
  const old = await openDB('v1', 1, { upgrade(d) {
    const types = d.createObjectStore('types', { keyPath: 'id' });
    d.createObjectStore('records', { keyPath: 'id' }).createIndex('typeId', 'typeId');
    d.createObjectStore('images', { keyPath: 'id' }).add({ id: 'pic1', blob: png(), addedAt: 1 });
    d.createObjectStore('settings').add({ apiKey: 'k' }, 'ai');
    for (const t of v1Types()) types.add(t);
  } });
  await old.put('records', v1Record);
  await old.put('types', { ...v1Types()[1], fields: [{ id: 'mine', label: 'Where you met', kind: 'text', options: [], target: null, showIf: null, onHome: false }] });
  old.close();
  const store = await openStore('v1');
  const { types, records } = await store.loadAll();
  assert.deepEqual(records, [v1Record]);
  assert.ok(await store.getImage('pic1'));
  assert.deepEqual(await store.getSetting('ai'), { apiKey: 'k' });
  assert.deepEqual(types.map((t) => t.id), ['person', 'company', 'event']);
  assert.equal((await field(store, 'person_met')).target, 'event');
  // The owner's own field with the same label is left alone, not doubled.
  assert.deepEqual(types[1].fields.map((f) => f.id), ['mine', 'company_event_link']);
  store.close();
});

test('an Event type the owner had already made is completed, not doubled', async (t) => {
  const store = await tempStore(t);
  const types = [...v1Types(), { id: 'own', name: 'event', plural: 'Meetups', icon: 'star', position: 2, fields: [{ id: 'v', label: 'Venue', kind: 'text' }] }];
  await store.importBackup(json({ app: 'recallly', version: 1, types, records: [], images: [] }), { replace: true });
  const now = (await store.loadAll()).types;
  assert.deepEqual(now.map((x) => x.id), ['person', 'company', 'own']);
  assert.deepEqual(now[2].fields.map((f) => f.label).sort(), ['Description', 'Ends', 'Link', 'Starts', 'Venue']);
  assert.equal((await field(store, 'person_met')).target, 'own');
});

test('version 1 backups still open, with their images', async (t) => {
  const file = json({ app: 'recallly', version: 1, types: v1Types(), records: [v1Record], images: [{ id: 'pic1', type: 'image/png', base64: btoa('\x01\x02\xfa') }] });
  for (const replace of [true, false]) {
    const store = await tempStore(t);
    assert.deepEqual(await store.importBackup(file, { replace }), { added: 1, updated: 0 });
    assert.deepEqual(new Uint8Array(await (await store.getImage('pic1')).arrayBuffer()), new Uint8Array([1, 2, 250]));
    assert.equal((await store.loadAll()).types.length, 3);
  }
});

test('events, meeting places and dates survive a backup', async (t) => {
  const [pc, phone] = [await tempStore(t), await tempStore(t)];
  const e = await event(pc, 'Demo Day', { start: '2027-01-12T18:00', end: '2027-01-12T21:00', venue: 'Hall', link: 'x.example', description: 'Pitches' });
  await person(pc, 'Ann', { met: 'Demo Day', event_link: 'x.example' });
  await company(pc, 'Acme', { met: 'Demo Day' });
  await phone.importBackup(await copy(pc));
  assert.deepEqual((await phone.loadAll()).records, (await pc.loadAll()).records);
  assert.equal(e.data.event_start, '2027-01-12T18:00');
});

test('a choice can be added on the spot', async (t) => {
  const store = await tempStore(t);
  assert.equal(await store.addOption('person_tags', ' Mentor '), 'Mentor');
  assert.equal(await store.addOption('person_tags', 'mentor'), 'Mentor');
  assert.equal((await field(store, 'person_tags')).options.filter((o) => o === 'Mentor').length, 1);
  await assert.rejects(store.addOption('person_tags', '  '), /Type a name/);
});

test('zip files with names in any script', async () => {
  const files = await readZip(await makeZip([{ name: 'é日.txt', blob: new Blob(['héllo']) }, { name: 'empty', blob: new Blob([]) }]));
  assert.equal(new TextDecoder().decode(await files.get('é日.txt')()), 'héllo');
  assert.equal((await files.get('empty')()).length, 0);
});
