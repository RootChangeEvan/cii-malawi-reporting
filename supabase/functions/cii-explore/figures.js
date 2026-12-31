// The sums behind Explore the Evidence. The assistant asks for figures through
// these functions and never does the arithmetic itself. The rules match
// cii-core.js (used by the Overview and Analysis pages); figures.test.mjs checks
// that both give the same numbers, so change them together.

export const INDICATORS = {
  avg_income: {label: 'Average monthly income', unit: 'money', kind: 'mean'},
  avg_savings: {label: 'Average monthly savings', unit: 'money', kind: 'mean'},
  pct_saving: {label: 'Families saving', unit: '%', kind: 'share', num: 'families_saving'},
  debt_burden: {label: "Debt burden: debt as % of a month's income", unit: '%', kind: 'burden'},
  pct_debt: {label: 'Families with debt', unit: '%', kind: 'share', num: 'families_with_debt'},
  pct_debt_over: {label: "Families owing more than a month's income", unit: '%', kind: 'share', num: 'families_debt_over_income', base: 'debt_over_base'},
  avg_debt: {label: 'Average debt (families with debt)', unit: 'money', kind: 'debtmean'},
  biz_people: {label: 'Business owners per 100 families', unit: 'per 100 families', kind: 'rate', nums: ['ppl_informal_bus', 'ppl_formal_bus']},
  income_satisfaction: {label: 'Income satisfaction', unit: 'out of 10', kind: 'mean'},
  sat_quality_time: {label: 'Family time satisfaction', unit: 'out of 10', kind: 'mean'},
  sat_health: {label: 'Family health', unit: 'out of 10', kind: 'mean'},
  sat_housing: {label: 'Housing satisfaction', unit: 'out of 10', kind: 'mean'},
  sat_school: {label: 'School satisfaction', unit: 'out of 10', kind: 'mean'},
  sat_grades: {label: "Children's grades", unit: 'out of 10', kind: 'mean'},
  inc_informal_bus: {label: 'Income: small business (families with it)', unit: 'money', kind: 'mean'},
  inc_informal_emp: {label: 'Income: casual work (families with it)', unit: 'money', kind: 'mean'},
  avg_household_size: {label: 'Household size', unit: 'people', kind: 'mean'},
};
const MIN_REPORTED = 0.75, MIN_FAMILIES = 5;
export const isMonth = m => /^\d{4}-(0[1-9]|1[0-2])$/.test(m ?? '');

/* history, prices: the JSON files in data/. live: rows from dashboard_rows. */
export function makeData(history, prices, live = []){
  const rows = history.rows.map(r => { const o = {source: 'reports'}; history.fields.forEach((f, i) => o[f] = r[i]); return o; });
  for (const x of live){
    const r = {...x, month: x.month.slice(0, 7)};
    if (r.families_debt_over_income != null) r.debt_over_base = r.families;
    if (!rows.some(o => o.source === 'reports' && o.group_name === r.group_name && o.month === r.month)) rows.push(r);   // published report figures stay
  }
  rows.forEach(r => { r.cohort = +r.cohort; });
  // a new month counts once every group in the cohort has most of its journals in
  const ready = r => r.source !== 'journals' || (r.families >= MIN_FAMILIES && r.avg_income != null && r.families >= MIN_REPORTED * (r.roster || 0));
  const full = rows.filter(r => r.cohort !== 20 && ready(r)), n = {}, groups = {};
  full.forEach(r => { const k = r.cohort + r.month; n[k] = (n[k] || 0) + 1; });
  rows.forEach(r => (groups[r.cohort] ??= new Set()).add(r.group_name));
  const settled = full.filter(r => r.source !== 'journals' || n[r.cohort + r.month] === groups[r.cohort].size)
    .sort((a, b) => a.month < b.month ? -1 : a.month > b.month ? 1 : a.group_name.localeCompare(b.group_name));
  const last = settled.at(-1)?.month, pm = Object.keys(prices.months).sort();
  return {rows: settled, prices: prices.months, priceMonths: pm, base: pm.filter(m => m <= last).at(-1)};
}
const priceFor = (d, m) => d.prices[m] ?? d.prices[m > d.priceMonths.at(-1) ? d.priceMonths.at(-1) : d.priceMonths[0]];
export function factor(d, m, money){
  if (money === 'actual') return 1;
  const p = priceFor(d, m);
  return money === 'usd' ? 1 / p.mwk_per_usd : priceFor(d, d.base).cpi / p.cpi;
}
export function combine(d, rows, key, money){
  const ind = INDICATORS[key]; let num = 0, den = 0;
  for (const r of rows){
    const f = ind.unit === 'money' || ind.kind === 'burden' ? factor(d, r.month, money) : 1;
    if (ind.kind === 'rate'){ if (ind.nums.every(n => r[n] == null) || !r.families) continue; num += ind.nums.reduce((t, n) => t + (r[n] || 0), 0); den += r.families; }
    else if (ind.kind === 'burden'){ if (r.avg_debt == null || r.avg_income == null || !r.families) continue; num += (r.families_with_debt || 0) * r.avg_debt * f; den += r.families * r.avg_income * f; }
    else if (ind.kind === 'share'){ const b = ind.base ? r[ind.base] : r.families; if (r[ind.num] == null || !b) continue; num += r[ind.num]; den += b; }
    else { const w = ind.kind === 'debtmean' ? r.families_with_debt : r.families; if (r[key] == null || !w) continue; num += r[key] * f * w; den += w; }
  }
  if (!den) return null;
  return ['share', 'rate', 'burden'].includes(ind.kind) ? 100 * num / den : num / den;
}

/* ------------------------------------------------------------- lookups */
export class Bad extends Error {}
const round = (v, ind) => v == null ? null : ind.unit === 'money' ? Math.round(v) : Math.round(v * 10) / 10;
const pct = (a, b) => a == null || b == null || !a ? null : Math.round(100 * (b - a) / Math.abs(a));
export const moneyText = (d, money) => money === 'usd' ? 'US dollars at the official rate of each month' : money === 'actual' ? 'kwacha, as reported' : `kwacha, in ${d.base} prices (adjusted for inflation)`;
function check(input){
  const ind = INDICATORS[input.indicator];
  if (!ind) throw new Bad(`Unknown indicator. Use one of: ${Object.keys(INDICATORS).join(', ')}`);
  const money = input.money ?? 'real';
  if (!['real', 'actual', 'usd'].includes(money)) throw new Bad('money must be real, actual or usd');
  return {ind, money};
}
const mDiff = (a, b) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5) - +a.slice(5));
function unitsOf(d, input){
  const by = input.by ?? 'cohort';
  if (!['all', 'cohort', 'group'].includes(by)) throw new Bad('by must be all, cohort or group');
  let rows = d.rows;
  if (input.cohorts?.length) rows = rows.filter(r => input.cohorts.map(Number).includes(r.cohort));
  if (input.groups?.length){
    const known = new Set(d.rows.map(r => r.group_name)), bad = input.groups.filter(g => !known.has(g));
    if (bad.length) throw new Bad(`Unknown group: ${bad.join(', ')}. Groups: ${[...known].sort().join(', ')}`);
    rows = rows.filter(r => input.groups.includes(r.group_name));
  }
  const m = new Map();
  rows.forEach(r => { const k = by === 'all' ? 'All families' : by === 'cohort' ? `Cohort ${r.cohort}` : r.group_name; if (!m.has(k)) m.set(k, []); m.get(k).push(r); });
  if (!m.size) throw new Bad('No data for that choice of cohorts and groups');
  return [...m].map(([name, rs]) => ({name, rows: rs})).sort((a, b) => by === 'group' ? a.rows[0].cohort - b.rows[0].cohort || a.name.localeCompare(b.name) : a.name.localeCompare(b.name));
}
const families = rows => { const last = rows.at(-1)?.month; return rows.filter(r => r.month === last).reduce((s, r) => s + (r.families || 0), 0); };
const span = rows => { const ms = [...new Set(rows.map(r => r.month))].sort(); return ms.length > 1 ? `${ms[0]} to ${ms.at(-1)}` : ms[0] ?? null; };

export const LOOKUPS = {
  figures_by_month(d, input){
    const {ind, money} = check(input);
    const from = isMonth(input.from) ? input.from : '0000-00', to = isMonth(input.to) ? input.to : '9999-99';
    const series = unitsOf(d, input).map(u => {
      const rs = u.rows.filter(r => r.month >= from && r.month <= to);
      return {name: u.name, points: [...new Set(rs.map(r => r.month))].map(m => ({month: m, value: round(combine(d, rs.filter(r => r.month === m), input.indicator, money), ind)})).filter(p => p.value != null)};
    }).filter(s => s.points.length);
    if (!series.length) throw new Bad('No figures for that indicator and those months');
    return {kind: 'series', indicator: input.indicator, label: ind.label, unit: ind.unit === 'money' ? moneyText(d, money) : ind.unit, money: ind.unit === 'money' ? money : null, series};
  },
  /* Each unit against itself: two sets of months, or its first n months in CII against its latest n. */
  compare_over_time(d, input){
    const {ind, money} = check(input), n = Number(input.first_and_latest_months) || 0;
    const [bf, bt, af, at] = [input.before_from, input.before_to ?? input.before_from, input.after_from, input.after_to ?? input.after_from];
    if (!n && ![bf, bt, af, at].every(isMonth)) throw new Bad('Give before_from, before_to, after_from and after_to as YYYY-MM, or first_and_latest_months');
    const rows = unitsOf(d, input).map(u => {
      // every group in the unit must have a figure in both periods, so the same families are compared
      const pick = [], gs = [...new Set(u.rows.map(r => r.group_name))];
      for (const g of gs){
        const gr = u.rows.filter(r => r.group_name === g && combine(d, [r], input.indicator, money) != null);
        const ms = gr.map(r => r.month);
        const b = n ? gr.filter(r => ms.indexOf(r.month) < n) : gr.filter(r => r.month >= bf && r.month <= bt);
        const a = n ? gr.filter(r => ms.indexOf(r.month) >= Math.max(n, ms.length - n)) : gr.filter(r => r.month >= af && r.month <= at);
        if (b.length && a.length) pick.push({b, a});
      }
      const byMonth = (x, y) => x.month < y.month ? -1 : 1;
      const B = pick.flatMap(p => p.b).sort(byMonth), A = pick.flatMap(p => p.a).sort(byMonth);
      const before = combine(d, B, input.indicator, money), after = combine(d, A, input.indicator, money);
      const o = {name: u.name, before: round(before, ind), after: round(after, ind), before_months: span(B), after_months: span(A), families: families(A), groups_compared: pick.length};
      if (ind.unit === 'money'){ o.change_percent = pct(before, after); o.times = before ? Math.round(100 * after / before) / 100 : null; } else o.difference = before == null || after == null ? null : round(after - before, ind);
      if (pick.length < gs.length) o.note = `${gs.length - pick.length} of ${gs.length} groups left out: no figure in both periods`;
      return o;
    });
    return {kind: 'change', indicator: input.indicator, label: ind.label, unit: ind.unit === 'money' ? moneyText(d, money) : ind.unit, money: ind.unit === 'money' ? money : null, rows};
  },
  /* Units against each other in the same months. */
  compare_groups(d, input){
    const {ind, money} = check(input);
    if (!isMonth(input.from) || !isMonth(input.to ?? input.from)) throw new Bad('Give from and to as YYYY-MM');
    const to = input.to ?? input.from, units = unitsOf(d, input);
    const seen = u => new Set(u.rows.filter(r => r.month >= input.from && r.month <= to && combine(d, [r], input.indicator, money) != null).map(r => r.month));
    const have = units.map(u => ({u, ms: seen(u)})).filter(x => x.ms.size);
    if (have.length < 2) throw new Bad('Fewer than two cohorts or groups have figures in those months');
    const shared = [...have[0].ms].filter(m => have.every(x => x.ms.has(m))).sort();   // only months that all of them have
    if (!shared.length) throw new Bad('Those cohorts or groups have no month in common in that period');
    const vals = have.map(({u}) => { const rs = u.rows.filter(r => shared.includes(r.month)); return {name: u.name, raw: combine(d, rs, input.indicator, money), families: families(rs), months_in_cii: mDiff(u.rows[0].month, shared[0]) + 1}; });
    const base = vals.find(v => v.name === input.compared_with) ?? vals.at(-1);
    return {kind: 'groups', indicator: input.indicator, label: ind.label, unit: ind.unit === 'money' ? moneyText(d, money) : ind.unit, money: ind.unit === 'money' ? money : null,
      months: shared, compared_with: base.name,
      rows: vals.map(v => ({name: v.name, value: round(v.raw, ind), families: v.families, months_in_cii_at_start: v.months_in_cii,
        ...(v === base ? {} : ind.unit === 'money' ? {percent_vs_compared: pct(base.raw, v.raw)} : {difference_vs_compared: round(v.raw - base.raw, ind)})}))};
  },
};
/* Run a lookup. A mistake in the request comes back as text the assistant can act on. */
export function lookup(d, name, input){
  try { return LOOKUPS[name](d, input ?? {}); }
  catch (e){ if (e instanceof Bad) return {error: e.message}; throw e; }
}
