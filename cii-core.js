/* CII Malawi: shared data, formatting and chart code for the four pages
   (dashboard.html, pages.js) and Explore the Evidence.

   CONFIG. The publishable key can only read group-level summaries. */
const CONFIG = {
  SUPABASE_URL: 'https://uocukefbdkutcgksanwz.supabase.co',
  SUPABASE_KEY: 'sb_publishable_vNXUhS20HtU0TAQTI0Mu_A_eVjZYfCN',
  HISTORY: 'data/history-2023-2025.json',
  PRICES: 'data/prices.json',
  EVENTS: 'data/events.json',
  PAYMENTS: 'data/payments.json',
};
const INCLUDE_TEST = new URLSearchParams(location.search).get('test') === '1';

/* Indicators. kind: how groups combine. 'mean' = weighted by families,
   'debtmean' = weighted by families with debt, 'share' = numerator / families
   (or / the 'base' field), 'burden' = all debt owed / all monthly income, so
   "44" means families owe MK 44 for every MK 100 they earn in a month. */
const IND = [
  {k:'avg_income', label:'Average monthly income', unit:'MWK', kind:'mean', good:'up'},
  {k:'avg_savings', label:'Average monthly savings', unit:'MWK', kind:'mean', good:'up'},
  {k:'pct_saving', label:'Families saving', unit:'%', kind:'share', num:'families_saving', good:'up'},
  {k:'debt_burden', label:"Debt burden: debt as % of a month's income", unit:'burden', kind:'burden', good:'down'},
  {k:'pct_debt', label:'Families with debt', unit:'%', kind:'share', num:'families_with_debt', good:'down'},
  {k:'pct_debt_over', label:"Families owing more than a month's income", unit:'%', kind:'share', num:'families_debt_over_income', base:'debt_over_base', good:'down'},
  {k:'avg_debt', label:'Average debt (families with debt)', unit:'MWK', kind:'debtmean', good:'down'},
  {k:'biz_people', label:'Business owners per 100 families', unit:'per100', kind:'rate', nums:['ppl_informal_bus','ppl_formal_bus'], good:'up'},
  {k:'income_satisfaction', label:'Income satisfaction', unit:'0-10', kind:'mean', good:'up'},
  {k:'sat_quality_time', label:'Family time satisfaction', unit:'0-10', kind:'mean', good:'up'},
  {k:'sat_health', label:'Family health', unit:'0-10', kind:'mean', good:'up'},
  {k:'sat_housing', label:'Housing satisfaction', unit:'0-10', kind:'mean', good:'up'},
  {k:'sat_school', label:'School satisfaction', unit:'0-10', kind:'mean', good:'up'},
  {k:'sat_grades', label:"Children's grades", unit:'0-10', kind:'mean', good:'up'},
  {k:'inc_informal_bus', label:'Income: small business (families with it)', unit:'MWK', kind:'mean', good:'up'},
  {k:'inc_informal_emp', label:'Income: casual work (families with it)', unit:'MWK', kind:'mean', good:'up'},
  {k:'avg_household_size', label:'Household size', unit:'people', kind:'mean', good:null},
];
const indOf = k => IND.find(i => i.k === k);
const COLORS = ['var(--series-1)','var(--series-2)','var(--series-3)','var(--series-4)'];

let ROWS = [];          // all group-month rows, both sources
let EVENTS = [];
let PRICES = {};        // month -> {cpi, mwk_per_usd, ...}
let PAYMENTS = {};      // cohort -> month -> {report, investment} in US dollars per family
let liveError = null;

/* Money display. 'real' = kwacha in the prices of PRICE_BASE (adjusted for
   price rises), 'nominal' = kwacha as reported, 'usd' = US dollars at the
   official rate of that month. */
const MONEY = {mode:'real', base:null};

/* ------------------------------------------------------------ helpers */
const $ = id => document.getElementById(id);
const el = (tag, attrs={}, text) => { const e = document.createElement(tag); for (const [k,v] of Object.entries(attrs)) e.setAttribute(k, v); if (text != null) e.textContent = text; return e; };
const svgEl = (tag, attrs={}) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k,v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const mLabel = m => MON[+m.slice(5,7)-1] + ' ' + m.slice(0,4);
const mAdd = (m, n) => { const d = new Date(+m.slice(0,4), +m.slice(5,7)-1+n, 1); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'); };
const mDiff = (a, b) => (+b.slice(0,4) - +a.slice(0,4))*12 + (+b.slice(5,7) - +a.slice(5,7));
function fmt(v, unit){
  if (v == null || isNaN(v)) return '–';
  if (unit === 'MWK') return MONEY.mode === 'usd' ? '$' + Math.round(v).toLocaleString('en') : 'MK ' + Math.round(v).toLocaleString('en');
  if (unit === '%' || unit === 'burden') return Math.round(v) + '%';
  if (unit === 'per100') return String(Math.round(v));
  if (unit === '0-10') return v.toFixed(1);
  return (Math.round(v*10)/10).toLocaleString('en');
}
function compact(v, unit){
  if (unit === 'MWK' && MONEY.mode === 'usd') return '$' + Math.round(v);
  if (unit === 'MWK') return v >= 1000 ? (v/1000).toLocaleString('en',{maximumFractionDigits:0}) + 'K' : String(Math.round(v));
  if (unit === '%' || unit === 'burden') return Math.round(v) + '%';
  return String(Math.round(v*10)/10);
}
function unitName(unit){
  if (unit !== 'MWK') return unit === 'burden' ? "MK owed for every MK 100 earned in a month" : unit === 'per100' ? 'people running a business, per 100 families' : unit === '%' ? 'share of families' : unit === '0-10' ? 'score out of 10' : unit;
  return MONEY.mode === 'usd' ? 'US dollars' : MONEY.mode === 'real' ? `kwacha, in ${mLabel(MONEY.base)} prices` : 'kwacha, as reported';
}
function niceStep(raw){ const p = Math.pow(10, Math.floor(Math.log10(raw || 1))); const n = raw / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; }

/* ------------------------------------------------------------- prices */
const priceMonths = () => Object.keys(PRICES).sort();
/* The price row for a month, or the nearest month we have (flagged). */
function priceFor(m){
  if (PRICES[m]) return PRICES[m];
  const ms = priceMonths(); if (!ms.length) return null;
  return m > ms[ms.length-1] ? PRICES[ms[ms.length-1]] : PRICES[ms[0]];
}
function moneyFactor(m){
  if (MONEY.mode === 'nominal') return 1;
  const p = priceFor(m); if (!p) return 1;
  if (MONEY.mode === 'usd') return 1 / p.mwk_per_usd;
  return priceFor(MONEY.base).cpi / p.cpi;
}
/* Months with data but no price index yet (shown in the notes). */
function monthsWithoutPrices(rows = ROWS){ return [...new Set(rows.map(r => r.month))].filter(m => !PRICES[m]).sort(); }

/* ------------------------------------------------- which months count
   A new month counts once most of a group's families have sent their journals.
   Before that, a few early journals would stand in for the whole group. */
const MIN_REPORTED = 0.75;
function isComplete(r){
  if (r.source !== 'journals') return true;
  return r.families >= 5 && r.avg_income != null && r.families >= MIN_REPORTED * (r.roster || 0);
}
/* Rows to compare over time. When several groups are compared together, a journal
   month also needs every one of those groups, so all of them end in the same month. */
function settledRows(rows){
  const gs = new Set(rows.map(r => r.group_name)), full = rows.filter(isComplete);
  const n = {}; full.forEach(r => n[r.month] = (n[r.month] || 0) + 1);
  return full.filter(r => r.source !== 'journals' || n[r.month] === gs.size);
}
/* The same, cohort by cohort. */
const settledByCohort = () => cohorts().flatMap(c => settledRows(ROWS.filter(r => r.cohort === c)));

/* ---------------------------------------------------------------- data */
async function load(){
  const [h, pr, ev, pay] = await Promise.all([
    fetch(CONFIG.HISTORY).then(r => r.json()),
    fetch(CONFIG.PRICES).then(r => r.json()).catch(() => ({months:{}})),
    fetch(CONFIG.EVENTS).then(r => r.json()).catch(() => ({events:[]})),
    fetch(CONFIG.PAYMENTS).then(r => r.json()).catch(() => ({cohorts:{}})),
  ]);
  PAYMENTS = pay.cohorts || {};
  PRICES = pr.months || {}; EVENTS = ev.events || [];
  ROWS = h.rows.map(r => { const o = {source:'reports'}; h.fields.forEach((f,i) => o[f] = r[i]); return o; });
  try {
    const r = await fetch(CONFIG.SUPABASE_URL + '/rest/v1/rpc/dashboard_rows', {method:'POST',
      headers:{'Content-Type':'application/json', apikey:CONFIG.SUPABASE_KEY, Authorization:'Bearer '+CONFIG.SUPABASE_KEY},
      body: JSON.stringify({p_include_test: INCLUDE_TEST})});
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const live = await r.json();
    live.forEach(x => {
      x.month = x.month.slice(0,7);
      if (x.families_debt_over_income != null) x.debt_over_base = x.families;
      if (!ROWS.some(o => o.source === 'reports' && o.group_name === x.group_name && o.month === x.month)) ROWS.push(x);   // published report figures stay
    });
  } catch(e){ liveError = e.message; }
  ROWS.forEach(r => { r.cohort = +r.cohort; });
  if (!INCLUDE_TEST) ROWS = ROWS.filter(r => r.cohort !== 20);
  ROWS.sort((a,b) => a.month < b.month ? -1 : a.month > b.month ? 1 : 0);
  // prices are shown in the latest data month that has an official price index
  const dataLast = settledByCohort().map(r => r.month).sort().pop() || null;
  const withPrice = priceMonths().filter(m => !dataLast || m <= dataLast);
  MONEY.base = withPrice.length ? withPrice[withPrice.length-1] : dataLast;
}

/* Combine group rows into one value for an indicator. Money is converted
   row by row, so rows from different months can be combined. */
function combine(rows, ind){
  let num = 0, den = 0;
  const f = r => ind.unit === 'MWK' ? moneyFactor(r.month) : 1;
  for (const r of rows){
    if (ind.kind === 'rate'){ if (ind.nums.every(n => r[n] == null) || !r.families) continue; num += ind.nums.reduce((t,n) => t + (r[n]||0), 0); den += r.families; continue; }
    if (ind.kind === 'burden'){ if (r.avg_debt == null || r.avg_income == null || !r.families) continue; num += (r.families_with_debt||0)*r.avg_debt*moneyFactor(r.month); den += r.families*r.avg_income*moneyFactor(r.month); continue; }
    if (ind.kind === 'share'){ const b = ind.base ? r[ind.base] : r.families; if (r[ind.num] == null || !b) continue; num += r[ind.num]; den += b; }
    else if (ind.kind === 'debtmean'){ const w = r.families_with_debt; if (r[ind.k] == null || !w) continue; num += r[ind.k]*f(r)*w; den += w; }
    else { const w = r.families; if (r[ind.k] == null || !w) continue; num += r[ind.k]*f(r)*w; den += w; }
  }
  if (!den) return null;
  return ind.kind === 'share' || ind.kind === 'rate' || ind.kind === 'burden' ? 100*num/den : num/den;
}
const cohortName = c => c === 20 ? 'Test group' : 'Cohort ' + c;
const cohorts = () => [...new Set(ROWS.map(r => r.cohort))].sort((a,b) => a-b);
const groupsOf = c => [...new Set(ROWS.filter(r => c == null || r.cohort === c).map(r => r.group_name))].sort();

/* Since joining: each group's first month in CII against its latest month
   (up to 'hi') that most families have reported for. Returns {then, now, firstMonths, lastMonths, families}. */
function sinceJoining(rowFilter, ind, hi){
  const rs = settledRows(ROWS.filter(rowFilter)).filter(r => !hi || r.month <= hi);
  const gs = [...new Set(rs.map(r => r.group_name))];
  const first = [], last = [];
  gs.forEach(g => { const gr = rs.filter(r => r.group_name === g); if (!gr.length) return;
    const fm = gr[0].month, lm = gr[gr.length-1].month;
    first.push(...gr.filter(r => r.month === fm)); last.push(...gr.filter(r => r.month === lm)); });
  // groups only count if they have a figure at both ends
  const okGroups = gs.filter(g => combine(first.filter(r => r.group_name === g), ind) != null && combine(last.filter(r => r.group_name === g), ind) != null);
  const F = first.filter(r => okGroups.includes(r.group_name)), L = last.filter(r => okGroups.includes(r.group_name));
  return {then: combine(F, ind), now: combine(L, ind), firstMonths:[...new Set(F.map(r => r.month))].sort(), lastMonths:[...new Set(L.map(r => r.month))].sort(),
          families: L.reduce((s,r) => s + (r.families||0), 0), groups: okGroups.length};
}
const monthsText = ms => !ms.length ? '' : ms.length === 1 ? mLabel(ms[0]) : `${mLabel(ms[0])} to ${mLabel(ms[ms.length-1])}`;

/* Plain-language change: {cls:'g'|'d'|'f', text}. */
function describeChange(ind, before, now, opts={}){
  if (before == null || now == null || before === 0) return {cls:'n', text: opts.none || 'No comparison'};
  const diff = now - before, pct = 100*diff/Math.abs(before);
  const flat = ind.unit === '%' || ind.unit === 'per100' || ind.unit === 'burden' ? Math.abs(diff) < 3 : ind.unit === '0-10' ? Math.abs(diff) < 0.3 : Math.abs(pct) <= (opts.flatPct ?? 5);
  const good = ind.good == null || flat ? 'f' : (diff > 0) === (ind.good === 'up') ? 'g' : 'd';
  const word = diff > 0 ? 'up' : 'down';
  let size;
  if (opts.fromTo) size = `${word} from ${fmt(before, ind.unit)}${ind.unit === '%' ? ' of families' : ''}`;
  else if (ind.unit === '%') size = `${word} from ${Math.round(before)}%`;
  else if (ind.unit === 'per100') size = `${word} from ${Math.round(before)}`;
  else if (ind.unit === 'burden') size = `${word} from ${Math.round(before)}%`;
  else if (ind.unit === '0-10') size = `${word} from ${before.toFixed(1)}`;
  else if (opts.times && now/before >= 1.95) size = `${(now/before).toFixed(1)} times as much`;
  else size = `${word} ${Math.abs(Math.round(pct))}%`;
  const text = flat ? `= About the same` : good === 'g' ? `✓ Better: ${size}` : good === 'd' ? `✗ Worse: ${size}` : size;
  return {cls: good, text};
}

/* ---------------------------------------------------------------- chart
   series: [{name, color, pts:[{x, m, v}]}]. opts: {xs, top, step, ind, H,
   named, width, rel (x = months in CII), events: [{i, i2?, n, type}]} */
function drawPlot(panel, series, o){
  const {xs, top, step, ind, H} = o;
  const W = o.width || panel.clientWidth || 800;
  const svg = svgEl('svg', {role:'img', width:'100%', viewBox:`0 0 ${W} ${H}`, height:H});
  svg.setAttribute('aria-label', `${ind.label} chart. Numbers are in the table.`);
  const tip = el('div', {class:'tip'});
  panel.append(svg, tip);
  const endText = s => (o.named ? s.name + ' · ' : '') + compact(s.pts[s.pts.length-1].v, ind.unit);
  const longest = Math.max(...series.map(s => endText(s).length));
  const m = {l:48, r: Math.min(W*0.3 + 14, 30 + longest*7.4), t:22, b:30};
  // where there is room, a marker says what it is instead of showing a number (see evKey)
  const wordy = W >= 560 && (o.events || []).length > 0 && o.events.every(e => e.text);
  const xi = new Map(xs.map((x,i) => [x,i]));
  const X = i => m.l + (xs.length === 1 ? (W-m.l-m.r)/2 : i*(W-m.l-m.r)/(xs.length-1));
  // event markers: a numbered circle each; markers that would touch go on a new row
  const marks = (o.events || []).map(e => ({e, cx: X(e.i)}));
  marks.forEach((k, j) => { let row = 0; while (marks.slice(0, j).some(q => q.row === row && Math.abs(q.cx - k.cx) < 18)) row++; k.row = row; });
  if (marks.length) m.t = 30 + 18*Math.max(...marks.map(k => k.row));
  const Y = v => m.t + (H-m.t-m.b)*(1 - v/top);
  // events: shaded spans first, then lines, so the data sits on top
  (o.events || []).forEach(e => {
    if (e.i2 != null){ svg.append(svgEl('rect', {x:X(e.i), y:m.t, width:Math.max(2, X(e.i2)-X(e.i)), height:H-m.t-m.b, fill:'var(--grid)', opacity:0.6})); }
    else if (e.type === 'investment') svg.append(svgEl('line', {x1:X(e.i), x2:X(e.i), y1:m.t, y2:H-m.b, stroke:'var(--brand)', 'stroke-width':1.5, opacity:0.7}));
    else svg.append(svgEl('line', {x1:X(e.i), x2:X(e.i), y1:m.t, y2:H-m.b, stroke:'var(--axis)', 'stroke-width':1, 'stroke-dasharray':'3 3'}));
    const k = marks.find(q => q.e === e), cx = k.cx, cy = 11 + 18*k.row;
    if (wordy){ const t = svgEl('text', {x:cx, y:16, 'text-anchor':'middle', class:'tick'}); t.textContent = e.text; svg.append(t); return; }
    svg.append(svgEl('circle', {cx, cy, r:8, fill: e.type === 'investment' ? 'var(--wash)' : 'var(--surface-1)', stroke: e.type === 'investment' ? 'var(--brand)' : 'var(--axis)', 'stroke-width':1}));
    const t = svgEl('text', {x:cx, y:cy+4, 'text-anchor':'middle', class:'tick'}); t.style.fontSize = '11px'; t.style.fill = 'var(--text-primary)'; t.textContent = e.n; svg.append(t);
  });
  for (let v = 0; v <= top + 1e-9; v += step){
    svg.append(svgEl('line', {x1:m.l, x2:W-m.r, y1:Y(v), y2:Y(v), stroke: v === 0 ? 'var(--axis)' : 'var(--grid)', 'stroke-width':1}));
    const t = svgEl('text', {x:m.l-8, y:Y(v)+4, 'text-anchor':'end', class:'tick'}); t.textContent = compact(v, ind.unit); svg.append(t);
  }
  const every = Math.max(1, Math.ceil(xs.length / Math.max(2, Math.floor((W-m.l-m.r)/90))));
  xs.forEach((x,i) => { if (i % every) return; const t = svgEl('text', {x:X(i), y:H-8, 'text-anchor':'middle', class:'tick'});
    t.textContent = o.rel ? (i === 0 ? 'Month ' + x : String(x)) : MON[+x.slice(5,7)-1] + (x.slice(5,7) === '01' || i === 0 ? ' ' + x.slice(2,4) : ''); svg.append(t); });
  const labels = [];
  series.forEach(s => {
    let d = '', prev = null;
    s.pts.forEach(p => { const i = xi.get(p.x); if (i == null) return; d += (prev != null && i === prev + 1 ? 'L' : 'M') + X(i).toFixed(1) + ',' + Y(p.v).toFixed(1); prev = i; });
    svg.append(svgEl('path', {d, fill:'none', stroke:s.color, 'stroke-width':3, 'stroke-linejoin':'round', 'stroke-linecap':'round'}));
    s.pts.forEach((p, k) => { const i = xi.get(p.x); const lone = !s.pts.some((q, j) => j !== k && Math.abs(xi.get(q.x) - i) === 1);
      if (lone) svg.append(svgEl('circle', {cx:X(i), cy:Y(p.v), r:4, fill:s.color, stroke:'var(--surface-1)', 'stroke-width':2})); });
    const lp = s.pts[s.pts.length-1]; const li = xi.get(lp.x);
    svg.append(svgEl('circle', {cx:X(li), cy:Y(lp.v), r:4, fill:s.color, stroke:'var(--surface-1)', 'stroke-width':2}));
    labels.push({y:Y(lp.v), color:s.color, text:endText(s)});
  });
  // end labels share one column right of the plot, each with its line's colour, so none sits on a line that runs longer
  labels.sort((a,b) => a.y - b.y);
  for (let i = 1; i < labels.length; i++) if (labels[i].y - labels[i-1].y < 16) labels[i].y = labels[i-1].y + 16;
  const over = labels.length ? labels[labels.length-1].y - (H - m.b - 4) : 0;
  if (over > 0) labels.forEach(l => l.y -= over);
  labels.forEach(l => { l.y = Math.max(m.t - 6, l.y); const x = W - m.r + 10, t = svgEl('text', {x:x + 14, y:l.y + 4, class:'endlab'}); t.textContent = l.text;
    svg.append(svgEl('line', {x1:x, x2:x + 9, y1:l.y, y2:l.y, stroke:l.color, 'stroke-width':4, 'stroke-linecap':'round'}), t); });
  // crosshair + tooltip
  const cross = svgEl('line', {y1:m.t, y2:H-m.b, stroke:'var(--axis)', 'stroke-width':1, visibility:'hidden'}); svg.append(cross);
  const hit = svgEl('rect', {x:m.l, y:0, width:W-m.l-m.r, height:H-m.b, fill:'transparent', tabindex:0}); svg.append(hit);
  const show = i => {
    const x = xs[i]; cross.setAttribute('x1', X(i)); cross.setAttribute('x2', X(i)); cross.setAttribute('visibility', 'visible');
    tip.replaceChildren(el('div', {class:'m'}, o.rel ? 'Month ' + x + ' in CII' : mLabel(x)));
    series.forEach(s => { const p = s.pts.find(q => q.x === x); const r = el('div', {class:'r'}); const k = el('span'); const ln = el('i'); ln.style.background = s.color;
      k.append(ln, document.createTextNode(' ' + s.name + (o.rel && p ? ' (' + mLabel(p.m) + ')' : ''))); r.append(el('b', {}, p ? fmt(p.v, ind.unit) : '–'), k); tip.append(r); });
    (o.events || []).filter(e => e.i === i || (e.i2 != null && i >= e.i && i <= e.i2)).forEach(e => tip.append(el('div', {class:'m ev'}, `${e.n}. ${e.label}`)));
    tip.style.display = 'block';
    const sx = X(i) / W * svg.clientWidth; tip.style.left = Math.max(0, Math.min(sx + 12, svg.clientWidth - tip.offsetWidth - 4)) + 'px'; tip.style.top = '24px';
  };
  const hide = () => { cross.setAttribute('visibility', 'hidden'); tip.style.display = 'none'; };
  let cur = xs.length - 1;
  hit.addEventListener('pointermove', e => { const r = svg.getBoundingClientRect(); const px = (e.clientX - r.left) * W / r.width;
    cur = Math.max(0, Math.min(xs.length-1, Math.round((px - m.l) / ((W-m.l-m.r)/Math.max(1, xs.length-1))))); show(cur); });
  hit.addEventListener('pointerleave', hide); hit.addEventListener('blur', hide);
  hit.addEventListener('focus', () => show(cur));
  hit.addEventListener('keydown', e => { if (e.key === 'ArrowLeft') cur = Math.max(0, cur-1); else if (e.key === 'ArrowRight') cur = Math.min(xs.length-1, cur+1); else return; e.preventDefault(); show(cur); });
}
/* y scale for a set of values */
function scaleFor(vals, ind){
  let vmax = Math.max(...vals, 0);
  if (ind.unit === '0-10') vmax = Math.max(vmax, 10);
  if (ind.unit === '%') vmax = Math.max(vmax, 100);
  const step = niceStep(vmax/4); return {step, top: Math.ceil(vmax/step - 1e-9)*step || 1};
}

/* Money switch, drawn inside 'box' on both pages. onChange re-renders. */
const MONEY_OPTS = [
  ['real', 'Adjusted for inflation'],
  ['nominal', 'Actual amounts'],
  ['usd', 'US dollars'],
];
function moneyNote(){
  return MONEY.mode === 'real' ? `All amounts are in ${mLabel(MONEY.base)} prices, so you can compare months fairly even though prices rose.`
    : MONEY.mode === 'nominal' ? 'Amounts are in kwacha exactly as families reported them. Prices rose a lot, so older amounts are not directly comparable.'
    : 'Amounts are in US dollars at the official rate of each month. The kwacha lost value against the dollar, especially in Nov 2023.';
}
function moneyBar(box, onChange){
  const bar = el('div', {class:'moneybar', role:'group', 'aria-label':'How to show money'});
  const draw = () => {
    const seg = el('span', {class:'seg'});
    MONEY_OPTS.forEach(([k, lab]) => { const b = el('button', {type:'button', 'data-mode':k, 'aria-pressed': String(MONEY.mode === k)}, lab); if (MONEY.mode === k) b.classList.add('on'); seg.append(b); });
    bar.replaceChildren(el('b', {}, 'Show money as'), seg, el('span', {class:'mnote'}, moneyNote()));
  };
  bar.addEventListener('click', e => { const b = e.target.closest('button[data-mode]'); if (!b) return; MONEY.mode = b.dataset.mode;
    try { localStorage.setItem('cii-money', MONEY.mode); } catch(_){}
    draw(); onChange(); });
  try { const s = localStorage.getItem('cii-money'); if (s && MONEY_OPTS.some(o => o[0] === s)) MONEY.mode = s; } catch(_){}
  draw();
  box.replaceWith(bar);
}

/* Payments received per family (US dollars) by a cohort from joining up to
   and including month 'to'. */
function paidBy(cohort, to){
  const p = PAYMENTS[String(cohort)] || {}; let report = 0, investment = 0, investments = 0;
  Object.entries(p).forEach(([m, v]) => { if (m > to) return; report += v.report || 0; if (v.investment){ investment += v.investment; investments++; } });
  return {report, investment, investments, total: report + investment};
}
/* Months (from 1 = joining) in which a cohort received an investment. */
function investmentMonths(cohort){
  const p = PAYMENTS[String(cohort)] || {}, ms = Object.keys(p).sort(); if (!ms.length) return [];
  return ms.filter(m => p[m].investment).map(m => ({m, rel: mDiff(ms[0], m) + 1, usd: p[m].investment}));
}
