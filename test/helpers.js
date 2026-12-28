import 'fake-indexeddb/auto';
import { openStore } from '../src/core/db.js';
import { search } from '../src/core/search.js';

let n = 0;
export async function tempStore(t) {
  const store = await openStore(`test-${n++}`);
  t.after(() => store.close());
  return store;
}
export const find = async (store, q) => { const { types, records } = await store.loadAll(); return search(q, types, records); };
export const field = async (store, id) => (await store.loadAll()).types.flatMap((t) => t.fields).find((f) => f.id === id);
const prefixed = (p, data) => Object.fromEntries(Object.entries(data).map(([k, v]) => [`${p}_${k}`, v]));
export const person = (store, name, data = {}, extras = []) => store.saveRecord(null, { typeId: 'person', name, extras, data: prefixed('person', data) });
export const company = (store, name, data = {}) => store.saveRecord(null, { typeId: 'company', name, data: prefixed('company', data) });
export const event = (store, name, data = {}) => store.saveRecord(null, { typeId: 'event', name, data: prefixed('event', data) });
export async function seed(store) {
  await person(store, 'Priya Nair', { tags: ['Investor'], invests: ['Pre-seed', 'Seed'], company: 'Lumen Capital', email: 'priya@lumen.example', notes: 'Loves fintech and climbing' });
  await person(store, 'Tom Becker', { tags: ['Investor', 'Founder'], invests: ['Series A'], phone: '+49 30 1234', raised: '$4M' });
  await person(store, 'Sara Lindqvist', { tags: ['Founder'], stage: 'Pre-seed', company: 'Acme', raised: '800k', notes: 'Met at a fintech dinner' }, [{ label: 'Dog', value: 'Biscuit' }]);
  await person(store, 'Zoë Müller', { tags: ['GTM'], history: [{ company: 'Stripe', role: 'Head of sales' }] });
  await company(store, 'Acme', { stage: 'Pre-seed', raised: '$1.2 million', website: 'acme.example' });
}
