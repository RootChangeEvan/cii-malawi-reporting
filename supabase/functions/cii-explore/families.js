// Figures from single families' journals, for Explore the Evidence. Rows come from
// explore_family_rows (db/009). Only results for sets of MIN or more families leave
// this file, so neither Claude nor the page ever sees one family.
import {factor, moneyText, Bad, isMonth} from './figures.js';

const MIN = 5, ENDS = 3;   // a family's start and end are its first and latest 3 usable months
const avg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
const mid = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), i = (s.length - 1) / 2; return (s[Math.floor(i)] + s[Math.ceil(i)]) / 2; };
const at = (a, q) => { const s = [...a].sort((x, y) => x - y), i = (s.length - 1) * q, f = Math.floor(i); return s[f] + (s[Math.min(f + 1, s.length - 1)] - s[f]) * (i - f); };
const have = (js, k) => js.map(j => j[k]).filter(v => v != null);
const share = (js, f) => { const v = js.map(f).filter(x => x != null); return v.length ? v.filter(Boolean).length / v.length : null; };
const owes = t => j => j.debt == null ? null : j.debt > 0 && j.debt_types.includes(t);

export const METRICS = {
  income: {label: 'Monthly income', money: true}, savings: {label: 'Monthly savings', money: true}, debt: {label: 'Debt (no debt = 0)', money: true},
  income_per_person: {label: 'Monthly income per person', money: true, of: j => j.income != null && j.size ? j.income / j.size : null},
  income_per_earner: {label: 'Monthly income per earner', money: true, of: j => j.income != null && j.earners ? j.income / j.earners : null},
  business_income: {label: 'Income from own business', money: true, of: j => j.month < '2024-05' ? null : j.inc_business ?? 0},
  casual_income: {label: 'Income from casual work', money: true, of: j => j.month < '2024-05' ? null : j.inc_casual ?? 0},
  debt_burden: {label: "Debt as % of a month's income", unit: '%', of: j => j.debt != null && j.income ? 100 * j.debt / j.income : null},
  savings_rate: {label: "Savings as % of the month's income", unit: '%', of: j => j.income ? 100 * j.savings / j.income : null},
  women_share: {label: 'Share of income earned by women', unit: '%', of: j => j.inc_all ? 100 * (j.inc_women ?? 0) / j.inc_all : null},
  earners: {label: 'People earning', unit: 'people'}, household_size: {label: 'Household size', unit: 'people', of: j => j.size},
  income_satisfaction: {label: 'Income satisfaction', unit: 'out of 10'}, health: {label: 'Family health', unit: 'out of 10'}, housing: {label: 'Housing satisfaction', unit: 'out of 10'},
  school: {label: 'School satisfaction', unit: 'out of 10'}, family_time: {label: 'Family time satisfaction', unit: 'out of 10'},
};
/* Ways to sort families into sets. Each looks at all of a family's usable journals. */
const most = (s, yes, some, no) => s == null ? null : s >= 0.75 ? yes : s >= 0.25 ? some : no;
export const TRAITS = {
  cohort: {label: 'cohort', of: f => `Cohort ${f.cohort}`}, group: {label: 'group', of: f => f.group},
  business: {label: 'how often they had a business', of: f => most(share(f.js, j => j.has_business), 'Business in most months', 'Business in some months', 'Business rarely or never')},
  earner_change: {label: 'change in number of earners, start to end', of: f => { const a = mid(have(f.first, 'earners')), b = mid(have(f.last, 'earners')); return a == null || b == null ? null : b > a ? 'Gained an earner' : b < a ? 'Lost an earner' : 'Same number of earners'; }},
  earners_at_start: {label: 'earners at the start', of: f => { const a = mid(have(f.first, 'earners')); return a == null ? null : a < 1.5 ? 'One earner or none' : 'Two or more earners'; }},
  main_work: {label: 'main source of income since May 2024', of: f => { const s = k => f.js.filter(j => j.month >= '2024-05').reduce((t, j) => t + (j[k] || 0), 0), b = s('inc_business'), c = s('inc_casual'), t = b + c + s('inc_job'); return !t ? null : b / t >= 0.6 ? 'Mostly own business' : c / t >= 0.6 ? 'Mostly casual work' : 'A mix'; }},
  household_size: {label: 'household size', of: f => { const s = mid(have(f.js, 'size')); return s == null ? null : s < 4.5 ? 'Up to 4 people' : s < 6.5 ? '5 or 6 people' : '7 or more people'; }},
  dependants: {label: 'children and older people per working-age adult', of: f => { const v = avg(f.js.filter(j => j.working_age).map(j => j.dependants / j.working_age)); return v == null ? null : v <= 1 ? 'One or fewer per adult' : 'More than one per adult'; }},
  woman_headed: {label: 'who heads the household', of: f => { const s = share(f.js, j => j.woman_alone); return s == null ? null : s >= 0.5 ? 'Headed by a woman with no partner' : 'Other households'; }},
  schooling: {label: 'schooling in the household', of: f => { const s = share(f.js, j => j.secondary); return s == null ? null : s >= 0.5 ? 'Someone reached secondary school' : 'No one reached secondary school'; }},
  debt_at_start: {label: 'debt at the start', of: f => { const s = share(f.first, j => j.debt == null ? null : j.debt > 0); return s == null ? null : s >= 0.5 ? 'In debt at the start' : 'Little or no debt at the start'; }},
  debt_source: {label: 'who they mostly owed', of: f => { const js = f.js.filter(j => j.debt > 0); if (js.length < 0.25 * f.js.length) return 'Rarely in debt'; const v = share(js, owes('vsl')), k = share(js, owes('family_friends')); return v >= 0.5 && v > k ? 'Mostly a savings group' : k >= 0.5 && k > v ? 'Mostly family or friends' : 'Mixed or other lenders'; }},
  saving_place: {label: 'where they saved', of: f => { const g = share(f.js, j => j.saves_group), h = share(f.js, j => j.saves_home); return g >= 0.5 && h >= 0.5 ? 'Both' : g >= 0.5 ? 'Mostly a savings group' : h >= 0.5 ? 'Mostly at home' : 'No clear habit'; }},
  starting_income: {label: 'income at the start, within their cohort', of: f => ['Lowest third at the start', 'Middle third at the start', 'Highest third at the start'][f.third]},
};
/* Yes or no for one journal, for shares of families month by month. */
export const FLAGS = {
  has_business: {label: 'Families with a business', of: j => j.has_business}, saves_in_group: {label: 'Families saving in a savings group', of: j => j.saves_group}, saves_at_home: {label: 'Families saving at home', of: j => j.saves_home},
  owes_savings_group: {label: 'Families owing a savings group', of: owes('vsl')}, owes_family_friends: {label: 'Families owing family or friends', of: owes('family_friends')},
  owes_moneylender: {label: 'Families owing a moneylender', of: owes('moneylender')}, owes_school: {label: 'Families with school debt', of: owes('school')}, owes_microfinance: {label: 'Families owing a microfinance lender', of: owes('microfinance')},
  in_debt: {label: 'Families with debt', of: j => j.debt == null ? null : j.debt > 0}, two_or_more_earners: {label: 'Families with two or more earners', of: j => j.earners == null ? null : j.earners >= 2},
};

/* rows: from explore_family_rows. d: from makeData, for prices. */
export function makeFamilies(rows, d){
  const by = new Map();
  for (const r of rows){ if (!by.has(r.fam)) by.set(r.fam, {cohort: +r.cohort, group: r.group, js: []}); by.get(r.fam).js.push(r); }
  const fams = [...by.values()].filter(f => f.js.length >= 2 * ENDS);
  for (const f of fams){ f.js.sort((a, b) => a.month < b.month ? -1 : 1); f.first = f.js.slice(0, ENDS); f.last = f.js.slice(-ENDS); f.start = avg(f.first.filter(j => j.income != null).map(j => j.income * factor(d, j.month, 'real'))); }
  for (const c of new Set(fams.map(f => f.cohort))){ const s = fams.filter(f => f.cohort === c).sort((a, b) => a.start - b.start); s.forEach((f, i) => f.third = Math.floor(3 * i / s.length)); }
  return {fams, d, all: [...by.values()]};
}
const value = (F, m, j, money) => { const v = m.of ? m.of(j) : j[m.key]; return v == null ? null : m.money ? v * factor(F.d, j.month, money) : v; };
const neat = (v, m, money) => v == null ? null : m.money ? (money === 'usd' ? Math.round(v) : Math.round(v / 100) * 100) : m.unit === '%' ? Math.round(v) : Math.round(v * 10) / 10;
function setup(F, input, needs = METRICS, key = 'metric'){
  if (!Object.hasOwn(needs, input[key])) throw new Bad(`Unknown ${key}. Use one of: ${Object.keys(needs).join(', ')}`);
  const money = input.money ?? 'real'; if (!['real', 'actual', 'usd'].includes(money)) throw new Bad('money must be real, actual or usd');
  const pick = list => { let fs = list; if (input.cohorts?.length) fs = fs.filter(f => input.cohorts.map(Number).includes(f.cohort)); if (input.groups?.length) fs = fs.filter(f => input.groups.includes(f.group)); if (fs.length < MIN) throw new Bad('No family journals for that choice. They cover Cohorts 1 and 2 to April 2025.'); return fs; };
  const m = {...needs[input[key]], key: input[key]};
  return {m, money, pick, head: {indicator: input[key], label: m.label, unit: m.money ? moneyText(F.d, money) : m.unit ?? '%', money: m.money ? money : null}};
}
const span = js => { const ms = js.map(j => j.month).sort(); return `${ms[0]} to ${ms.at(-1)}`; };
const nameBy = by => { if (!['all', 'cohort', 'group'].includes(by ?? 'cohort')) throw new Bad('by must be all, cohort or group'); return f => by === 'all' ? 'All families' : by === 'group' ? f.group : `Cohort ${f.cohort}`; };
const sets = (fs, name) => { const m = new Map(); fs.forEach(f => { const k = name(f); if (k == null) return; if (!m.has(k)) m.set(k, []); m.get(k).push(f); }); return [...m].sort((a, b) => a[0].localeCompare(b[0])); };

/* How often shuffling families between the sets, inside their own cohort, gives differences at least this big. */
function chance(items, tries = 1000){
  const ranked = [...items].sort((a, b) => a.change - b.change), rank = new Map();
  for (let i = 0; i < ranked.length;){ let k = i; while (k < ranked.length && ranked[k].change === ranked[i].change) k++; for (let n = i; n < k; n++) rank.set(ranked[n], (i + k - 1) / 2); i = k; }
  const score = names => { const t = new Map(); items.forEach((x, i) => { const o = t.get(names[i]) ?? [0, 0]; o[0] += rank.get(x); o[1]++; t.set(names[i], o); }); return [...t.values()].reduce((s, [a, n]) => s + a * a / n, 0); };
  const real = score(items.map(x => x.set)), pools = sets(items.map((x, i) => ({x, i})), o => String(o.x.cohort)).map(([, os]) => os.map(o => o.i));
  let seed = 7, hits = 0; const rnd = () => (seed = seed * 48271 % 2147483647) / 2147483647;
  for (let t = 0; t < tries; t++){
    const names = items.map(x => x.set);
    for (const p of pools) for (let i = p.length - 1; i > 0; i--){ const k = Math.floor(rnd() * (i + 1)); [names[p[i]], names[p[k]]] = [names[p[k]], names[p[i]]]; }
    if (score(names) >= real - 1e-9) hits++;
  }
  return Math.max(1, Math.round(100 * hits / tries));
}

export const FAMILY_LOOKUPS = {
  /* Sets of families against each other: where they started, where they ended, how many went up or down. */
  compare_families(F, input){
    const {m, money, pick, head} = setup(F, input), traits = [].concat(input.split_by ?? []).slice(0, 2);
    if (!traits.length || traits.some(t => !Object.hasOwn(TRAITS, t))) throw new Bad(`split_by needs one or two of: ${Object.keys(TRAITS).join(', ')}`);
    const items = []; let unclear = 0;
    for (const f of pick(F.fams)){
      const names = traits.map(t => TRAITS[t].of(f)), v = js => js.map(j => value(F, m, j, money)).filter(x => x != null);
      const usable = f.js.filter(j => value(F, m, j, money) != null), a = avg(v(usable.slice(0, ENDS))), b = avg(v(usable.slice(-ENDS)));
      if (names.includes(null) || names.includes(undefined) || usable.length < 2 * ENDS){ unclear++; continue; }
      items.push({set: names.join(', '), cohort: f.cohort, a, b, change: m.money ? (a > 0 ? 100 * (b - a) / a : null) : b - a, months: usable});
    }
    const small = [], rows = [];
    for (const [name, xs] of sets(items, x => x.set)){
      if (xs.length < MIN){ small.push(name); continue; }
      const ch = xs.filter(x => x.change != null).map(x => x.change), edge = m.money ? 10 : m.unit === '%' ? 5 : 0.5;
      rows.push({name, families: xs.length, before: neat(mid(xs.map(x => x.a)), m, money), after: neat(mid(xs.map(x => x.b)), m, money),
        ...(ch.length >= MIN ? {typical_change: Math.round(mid(ch) * (m.money || m.unit === '%' ? 1 : 10)) / (m.money || m.unit === '%' ? 1 : 10), went_up: ch.filter(c => c >= edge).length, went_down: ch.filter(c => c <= -edge).length, families_with_change: ch.length} : {})});
    }
    if (!rows.length) throw new Bad('Every set has fewer than 5 families, so nothing can be shown. Use a broader split.');
    const testable = items.filter(x => x.change != null && !small.includes(x.set));
    return {kind: 'families', ...head, split_by: traits.map(t => TRAITS[t].label).join(' and '), change_unit: m.money ? '%' : head.unit, rows,
      note: "Start and latest are the middle family in each set, using each family's average over its first and latest 3 usable months. Typical change is the middle family's own change." + (small.length ? ` Not shown, because they have fewer than ${MIN} families: ${small.join('; ')}.` : '') + (unclear ? ' Some families were left out because they had too few answers.' : ''),
      ...(rows.length > 1 && !traits.includes('cohort') && testable.length >= 20 ? {by_chance_percent: chance(testable)} : {})};
  },
  /* How different families are from each other in one period. */
  spread_of_families(F, input){
    const {m, money, pick, head} = setup(F, input), from = input.from, to = input.to ?? input.from;
    if (!isMonth(from) || !isMonth(to)) throw new Bad('Give from and to as YYYY-MM');
    const vs = []; for (const f of pick(F.all)){ const v = f.js.filter(j => j.month >= from && j.month <= to).map(j => value(F, m, j, money)).filter(x => x != null); if (v.length) vs.push({...f, v: avg(v)}); }
    const rows = sets(vs, nameBy(input.by)).filter(([, xs]) => xs.length >= 10).map(([name, xs]) => { const v = xs.map(x => x.v); return {name, families: v.length, lower_quarter: neat(at(v, .25), m, money), middle: neat(at(v, .5), m, money), upper_quarter: neat(at(v, .75), m, money), average: neat(avg(v), m, money)}; });
    if (!rows.length) throw new Bad('Fewer than 10 families have an answer for those months. The family journals run from June 2023 to April 2025.');
    return {kind: 'spread', ...head, months: [from, to], rows, note: 'A quarter of families are below the lower figure and a quarter are above the upper one.'};
  },
  /* The share of families that do something, month by month. */
  share_of_families(F, input){
    const {m, pick, head} = setup(F, input, FLAGS, 'what'), from = isMonth(input.from) ? input.from : '0000-00', to = isMonth(input.to) ? input.to : '9999-99';
    const series = sets(pick(F.all), nameBy(input.by)).map(([name, fs]) => {
      const t = new Map(); fs.forEach(f => f.js.forEach(j => { const v = m.of(j); if (v == null || j.month < from || j.month > to) return; const o = t.get(j.month) ?? [0, 0]; o[0] += v ? 1 : 0; o[1]++; t.set(j.month, o); }));
      return {name, points: [...t].filter(([, o]) => o[1] >= MIN).sort((a, b) => a[0] < b[0] ? -1 : 1).map(([month, o]) => ({month, value: Math.round(100 * o[0] / o[1])}))};
    }).filter(s => s.points.length);
    if (!series.length) throw new Bad('No family journals for those months. They run from June 2023 to April 2025.');
    return {kind: 'series', ...head, series};
  },
};
export function familyLookup(F, name, input){
  try { return FAMILY_LOOKUPS[name](F, input ?? {}); }
  catch (e){ if (e instanceof Bad) return {error: e.message}; throw e; }
}

export const FIELDS = {businesses: 'What the family business is', goals: 'Family goals', actions: 'What families did toward their goals', investment_use: 'How families used a CII investment', support: 'Help received or given', payout_use: 'What the savings group payout was for',
  why_income: 'Why they scored their income as they did', why_health: 'Why they scored their health as they did', why_housing: 'Why they scored their housing as they did', why_school: 'Why they scored schooling as they did', why_family_time: 'Why they scored family time as they did'};
/* counts: from explore_answer_counts. Numbers under 5 are not passed on. */
export function answerCounts(field, words, counts, by = 'cohort'){
  if (counts.common_words) return {kind: 'words', label: FIELDS[field], unit: 'families', families_answering: counts.families_answering, common_words: counts.common_words};
  const t = new Map(); for (const g of counts.groups){ const k = by === 'group' ? g.group : by === 'all' ? 'All families' : `Cohort ${g.cohort}`, o = t.get(k) ?? {name: k, families_answering: 0, families_mentioning: 0}; o.families_answering += g.families_answering; o.families_mentioning += g.families_mentioning; t.set(k, o); }
  const rows = [...t.values()].filter(r => r.families_answering >= MIN).map(r => ({...r, families_mentioning: r.families_mentioning > 0 && r.families_mentioning < MIN ? 'fewer than 5' : r.families_mentioning}));
  return {kind: 'mentions', label: `${FIELDS[field]}: ${words.join(', ')}`, unit: 'families', rows};
}
