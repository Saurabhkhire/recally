import { valueText } from './fields.js';
import { parseAmount } from './search.js';

const short = (n) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 }).format(n);

/** Plain-language answer built from search results alone. No AI. */
export function localAnswer(query, found, types) {
  const { results, asked, filters, missing, amount, date, terms, corrected, loose, rank, recent, total, group } = found;
  const type = (r) => types.find((t) => t.id === r.typeId);
  const fix = corrected.length ? `Searched for ${corrected.map((c) => `“${c.to}”`).join(' and ')} instead. ` : '';

  if (!results.length) {
    if (!terms.length && !filters.length && !amount && !date && !missing.length && !found.types.length) {
      return 'Try a name, a tag or a detail you wrote down, like “investors at pre-seed” or “Priya’s email”.';
    }
    return 'Nothing you saved matches that. Try fewer words, or a different detail.';
  }

  const fieldsOf = (r, test) => type(r).fields.filter(test);
  const amounts = (r) => fieldsOf(r, (f) => (f.kind === 'money' || f.kind === 'number') && r.data[f.id] && parseAmount(r.data[f.id]) != null);
  const wanted = (r) => amounts(r).find((f) => asked.includes(f.id)) ?? amounts(r)[0];

  if (rank && !loose && wanted(results[0])) {
    return fix + results.map((r, i) => `${i + 1}. ${r.name}, ${wanted(r).label}: ${r.data[wanted(r).id]}`).join('\n');
  }
  if (total && !loose) {
    const have = results.filter((r) => amounts(r).some((f) => asked.includes(f.id)));
    if (have.length) {
      const values = have.map((r) => r.data[wanted(r).id]);
      const sum = values.reduce((n, v) => n + parseAmount(v), 0);
      const signs = new Set(values.map((v) => /[$€£₹¥]/.exec(v)?.[0]).filter(Boolean));
      const n = `${signs.size === 1 ? [...signs][0] : ''}${short(total === 'sum' ? sum : sum / have.length)}`;
      return `${fix}${total === 'sum' ? 'Total' : 'Average'} ${wanted(have[0]).label}: ${n}, from the ${have.length} of ${results.length} that have it saved.${signs.size > 1 ? ' Currencies are mixed and not converted.' : ''}`;
    }
  }
  if (group && !loose) {
    // The same label can exist on several types ("Stage"); count them together.
    const fields = types.flatMap((t) => t.fields).filter((f) => group.includes(f.id));
    const values = results.filter((r) => type(r).fields.some((f) => fields.includes(f))).map((r) => group.flatMap((id) => r.data[id] ?? []));
    const options = [...new Set([...fields.flatMap((f) => f.options), ...values.flat()])];
    const lines = options.map((o) => [o, values.filter((v) => v.includes(o)).length]).filter(([, n]) => n);
    const none = values.filter((v) => !v.length).length;
    if (lines.length) return `${fix}By ${fields[0].label}:\n${[...lines, ...(none ? [['Not set', none]] : [])].map(([o, n]) => `- ${o}: ${n}`).join('\n')}`;
  }
  if (asked.length && (terms.length || date?.one) && results.length <= 3) {
    const lines = results.flatMap((r) => {
      const fields = type(r).fields.filter((f) => asked.includes(f.id));
      const filled = fields.filter((f) => r.data[f.id] != null);
      return (filled.length ? filled : fields).map((f) => {
        const v = valueText(f.kind, r.data[f.id]);
        return v ? `${r.name}, ${f.label}: ${v}` : `${r.name} has no ${f.label} saved.`;
      });
    });
    if (lines.length) return fix + lines.join('\n');
  }

  const names = [...new Set(results.map((r) => type(r)))];
  const noun = names.length === 1 ? (results.length === 1 ? names[0].name : names[0].plural).toLowerCase() : 'entries';
  const label = (id) => types.flatMap((t) => t.fields).find((f) => f.id === id).label;
  const criteria = [...filters.map((f) => f.label), ...new Set(missing.map((id) => `no ${label(id)}`)), ...(date ? [date.label] : []), ...(amount ? [amount.label] : []), ...terms.map((t) => `“${t}”`)].join(', ');
  if (loose) return `${fix}No exact match for ${criteria}. Closest ${results.length === 1 ? 'is this one' : `are these ${results.length}`}:`;
  if (recent && !criteria) return `${fix}The latest ${results.length === 1 ? noun : `${results.length} ${noun}`} you added:`;
  const verb = /\bhow many\b|\bcount\b/i.test(query) ? 'You have' : 'Found';
  return `${fix}${verb} ${results.length} ${noun}${criteria ? ` matching ${criteria}` : ''}.`;
}
