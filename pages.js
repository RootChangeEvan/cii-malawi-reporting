/* The four pages: Savings, Income, Debt and Family life (dashboard.html).
   Lines, group comparisons and "Every number" are worked out from the group
   figures (cii-core.js), so new journals update them. Family-by-family counts
   come from data/family-findings.json, which ends in April 2025. The headlines
   use that file too, plus its group report averages to Aug 2025, and say which
   months they cover. They don't change by themselves: check them against new data. */
const q1 = (s, r = document) => r.querySelector(s), qa = (s, r = document) => [...r.querySelectorAll(s)];
const roundName = c => 'Joined ' + ROWS.find(r => r.cohort === +c).month.slice(0, 4);
const cVar = c => `var(--c${(c - 1) % 4 + 1})`;
const thousands = v => Math.round(v / 1000);
let F = null;   // family-findings.json

/* Charts are always adjusted for inflation. Only "Every number" follows the money switch. */
function inReal(fn){ const keep = MONEY.mode; MONEY.mode = 'real'; try { return fn(); } finally { MONEY.mode = keep; } }
const val = (rows, k) => combine(rows, indOf(k));
const savingsRate = rows => { const s = val(rows, 'avg_savings'), i = val(rows, 'avg_income'); return s == null || !i ? null : 100 * s / i; };

const PAGES = () => { const p = F.pooled, r = F.pooled_reports, k = v => v.toLocaleString('en-US'); return [   // head: the finding in one plain sentence. text: a short caution, if any. basis: amounts, who and when, in small type
  {id:'savings', name:'Savings', head:`Families now save twice as much each month, about a third of what they earn`,
   text:``,
   basis:`From MK\u00a0${k(r.savings[0])} to MK\u00a0${k(r.savings[1])} a month, after inflation. Families who joined in 2023 and 2024, first three months compared with May to Aug 2025.`, inds:['avg_savings','pct_saving']},
  {id:'income', name:'Income', head:`Average family income is up by half, to MK\u00a0${k(r.income[1])} a month`,
   text:`Not everyone gained: ${p.income_less} of 100 families were earning less.`,
   basis:`Up from MK\u00a0${k(r.income[0])}, after inflation. Families who joined in 2023 and 2024, first three months compared with May to Aug 2025. The ${p.income_less} is for Feb to Apr 2025. New questions in May 2024 may explain part of the rise.`, inds:['avg_income','inc_informal_bus','inc_informal_emp','biz_people']},
  {id:'debt', name:'Debt', head:`Debt is a lighter load, down to about half a month\u2019s income`,
   text:`But ${p.over_month[1]} of 100 families owed more than a month\u2019s income, up from ${p.over_month[0]}.`,
   basis:`From ${r.debt_burden[0]}% to ${r.debt_burden[1]}% of a month\u2019s income. Families who joined in 2023 and 2024, first three months compared with May to Aug 2025. The ${p.over_month[1]} is for Feb to Apr 2025.`, inds:['debt_burden','pct_debt','pct_debt_over','avg_debt']},
  {id:'life', name:'Family life', head:`Families rate every part of life better than when they joined`,
   text:`Money is still tight: only ${p.enough[1]}% of journals said income covers the family\u2019s needs.`,
   basis:`The ${p.enough[1]}% is up from ${p.enough[0]}%. Families who joined in 2023 and 2024, first three months compared with Feb to Apr 2025.`, inds:['income_satisfaction','sat_quality_time','sat_health','sat_housing','sat_school','sat_grades','avg_household_size']},
]; };
/* Old links: dashboard.html?ind=debt_burden opens the page that holds that measure. */
function pageNow(){
  const ps = PAGES(), h = location.hash.slice(1), ind = new URLSearchParams(location.search).get('ind');
  return ps.find(p => p.id === h) || ps.find(p => p.inds.includes(ind)) || ps[0];
}

/* ---------------------------------------------------------- line charts */
const LINES = {
  rate:   {f:v => Math.round(v) + '%', min:80, rel:true, get:savingsRate},
  income: {f:v => 'MK ' + thousands(v) + 'K', ax:v => thousands(v) + 'K', min:100000, rel:true, get:rs => val(rs, 'avg_income')},
  burden: {f:v => Math.round(v) + '%', min:120, rel:true, get:rs => val(rs, 'debt_burden')},
  enough: {f:v => Math.round(v) + '%', min:80, fixed:() => F.income_enough},
};
let lineData = {};
function buildLines(){
  const rows = settledByCohort();
  lineData = inReal(() => Object.fromEntries(Object.entries(LINES).map(([k, o]) => [k, o.fixed ? Object.entries(o.fixed()) :
    cohorts().map(c => [c, [...new Set(rows.filter(r => r.cohort === c).map(r => r.month))].map(m => [m, o.get(rows.filter(r => r.cohort === c && r.month === m))]).filter(p => p[1] != null)]).filter(s => s[1].length)])));
}
function drawLine(svg){
  const key = svg.dataset.line, o = LINES[key], S = lineData[key], W = svg.clientWidth; if (!W || !S.length) return;
  const small = W < 560, H = small ? 250 : 320, L = 44, R = small ? 14 : 120, T = 34, B = 30, first = S.map(s => s[1][0][0]).sort()[0];
  const xi = (c, m) => mDiff(o.rel ? S.find(s => s[0] === c)[1][0][0] : first, m), n = Math.max(1, ...S.flatMap(([c, p]) => p.map(q => xi(c, q[0]))));
  const step = o.min / 4, top = Math.max(o.min, Math.ceil(Math.max(...S.flatMap(s => s[1].map(p => p[1]))) / step) * step);
  const X = i => L + i * (W - L - R) / n, Y = v => T + (H - T - B) * (1 - v / top);
  svg.replaceChildren(); svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.style.height = H + 'px';
  const text = (x, y, s, a, cls) => { const t = svgEl('text', {x, y, 'text-anchor':a, ...(cls ? {class:cls} : {})}); t.textContent = s; svg.append(t); };
  for (let v = 0; v <= top + 1e-9; v += step){ svg.append(svgEl('line', {x1:L, x2:W-R, y1:Y(v), y2:Y(v), stroke:v ? 'var(--grid)' : 'var(--axis)'})); text(L - 8, Y(v) + 4, (o.ax || o.f)(v), 'end'); }
  if (o.rel) [...new Map(S.flatMap(([c]) => investmentMonths(c)).map(v => [v.rel, v])).values()].filter(v => v.rel - 1 <= n).forEach(v => {
    svg.append(svgEl('line', {x1:X(v.rel-1), x2:X(v.rel-1), y1:T-8, y2:H-B, stroke:'var(--axis)', 'stroke-dasharray':'3 3'})); text(X(v.rel-1), T - 14, small ? '$' + v.usd : `$${v.usd} investment`, 'middle'); });
  const every = Math.ceil(n / (small ? 4 : 8) / 3) * 3;
  for (let i = 0; i <= n; i += every){ const m = mAdd(first, i); text(X(i), H - 8, o.rel ? (i ? String(i + 1) : 'Month 1') : MON[+m.slice(5) - 1] + ' ' + m.slice(2, 4), i ? 'middle' : 'start'); }
  const ends = [];
  S.forEach(([c, p]) => { const z = p[p.length - 1], ex = X(xi(c, z[0]));
    let d = '', prev = null; p.forEach(q => { const i = xi(c, q[0]); d += (prev != null && i === prev + 1 ? 'L' : 'M') + X(i).toFixed(1) + ',' + Y(q[1]).toFixed(1); prev = i; });
    svg.append(svgEl('path', {d, fill:'none', stroke:cVar(c), 'stroke-width':3, 'stroke-linejoin':'round', 'stroke-linecap':'round'}), svgEl('circle', {cx:ex, cy:Y(z[1]), r:5, fill:cVar(c), stroke:'var(--card)', 'stroke-width':2}));
    ends.push({c, x:ex, y:Y(z[1]) + 4}); });
  if (!small){ ends.sort((a, b) => a.y - b.y).forEach((e, i) => { const p = ends[i-1]; if (p && Math.abs(e.x - p.x) < 40 && e.y - p.y < 18) e.y = p.y + 18; text(e.x + 10, e.y, roundName(e.c), 'start', 'e'); }); }
  const mark = svgEl('line', {y1:T, y2:H-B, stroke:'var(--ink2)', visibility:'hidden'}); svg.append(mark);
  const read = svg.nextElementSibling; let cur = n;
  const show = i => { mark.setAttribute('x1', X(i)); mark.setAttribute('x2', X(i)); mark.setAttribute('visibility', 'visible');
    const got = S.map(([c, p]) => [c, p.find(q => xi(c, q[0]) === i)]).filter(g => g[1]); if (!got.length) return;
    read.replaceChildren(document.createTextNode(o.rel ? `Month ${i + 1}: ` : mLabel(got[0][1][0]) + ': '));
    got.forEach(([c, q], j) => read.append(document.createTextNode((j ? ' · ' : '') + roundName(c) + ' '), el('b', {}, o.f(q[1])), document.createTextNode(o.rel ? ` (${mLabel(q[0])})` : ''))); };
  svg.tabIndex = 0;
  svg.onpointermove = svg.onpointerdown = e => { const r = svg.getBoundingClientRect(); cur = Math.max(0, Math.min(n, Math.round((e.clientX - r.left - L) / ((W - L - R) / n)))); show(cur); };
  svg.onkeydown = e => { if (e.key === 'ArrowLeft') cur = Math.max(0, cur - 1); else if (e.key === 'ArrowRight') cur = Math.min(n, cur + 1); else return; e.preventDefault(); show(cur); };
  if (!read.textContent) read.textContent = 'Tap or hover on the chart to read a month.';
}

/* ------------------------------------------ first three months to latest */
const MIN_MONTHS = 6;   // newer groups are too early to compare
function groupChanges(get){
  return inReal(() => cohorts().flatMap(c => { const rs = settledRows(ROWS.filter(r => r.cohort === c)), ms = [...new Set(rs.map(r => r.month))].sort();
    if (ms.length < MIN_MONTHS) return [];
    return [{c, rows: groupsOf(c).map(g => { const pick = w => get(rs.filter(r => r.group_name === g && w.includes(r.month))); return [g, pick(ms.slice(0, 3)), pick(ms.slice(-3))]; })
      .filter(r => r[1] != null && r[2] != null).sort((a, b) => b[2] - a[2])}]; }));
}
const fromFile = o => Object.entries(o).map(([c, rows]) => ({c:+c, rows}));
const toBase = v => v * priceFor(MONEY.base).cpi / priceFor(F.money_month).cpi;
function dumbbell(box, sets, unit, latest = 'Latest'){
  const f = v => (unit === '' ? v.toFixed(1) : String(Math.round(v))) + unit;
  const max = unit === '' ? 10 : Math.max(...sets.flatMap(s => s.rows.flatMap(r => [r[1], r[2]]))) * 1.04, p = v => (100 * v / max).toFixed(1);
  const key = el('div', {class:'key', style:'margin:0'});
  [['h', 'First three months'], ['o', latest]].forEach(([k, t]) => { const s = el('span'); s.append(el('i', {class:k}), document.createTextNode(t)); key.append(s); });
  const all = el('div', {class:'sets'});
  sets.forEach(s => { const set = el('div', {class:'set'}); if (s.c) set.append(el('h3', {}, roundName(s.c)));
    s.rows.forEach(([name, a, b]) => { const r = el('div', {class:'r'}), t = el('span', {class:'t'}), v = el('span', {class:'v'}, f(a) + ' to ');
      t.append(el('s', {style:`left:${Math.min(p(a), p(b))}%;width:${Math.abs(p(b) - p(a))}%`}), el('i', {class:'a', style:`left:${p(a)}%`}), el('i', {style:`left:${p(b)}%`}));
      v.append(el('b', {}, f(b))); r.append(el('span', {}, name), t, v); set.append(r); });
    all.append(set); });
  box.replaceChildren(key, all);
}
function barList(box, sets, unit){
  const max = Math.max(...sets.flatMap(s => s.rows.map(r => r[1]))); box.replaceChildren();
  sets.forEach(s => { if (s.c) box.append(el('h3', {style:'font-size:14px;font-weight:600;color:var(--ink2)'}, roundName(s.c)));
    s.rows.forEach(([name, v]) => { const r = el('div', {class:'r'}); r.append(el('span', {}, name), el('i', {style:`width:${(100 * v / max).toFixed(1)}%`}), el('b', {}, Math.round(v) + unit)); box.append(r); }); });
}
/* One dot per family. Hover, tap or the arrow keys show that family's change. */
function familyDots(list, label){
  const box = el('div', {class:'dots', role:'group', 'aria-label':label}), tip = el('div', {class:'tip', 'aria-hidden':'true'});
  const all = list.map(([v, text], i) => el('button', {type:'button', style:`background:var(--${v})`, 'aria-label':text, tabindex:i ? -1 : 0}));
  const hide = () => { tip.style.display = 'none'; };
  const show = b => { tip.textContent = b.getAttribute('aria-label'); tip.style.display = 'block';
    tip.style.left = Math.max(0, Math.min(b.offsetLeft + (b.offsetWidth - tip.offsetWidth) / 2, box.clientWidth - tip.offsetWidth)) + 'px'; tip.style.top = (b.offsetTop - tip.offsetHeight - 6) + 'px'; };
  const on = e => { const b = e.target.closest('button'); if (b) show(b); };
  box.append(...all, tip);
  box.addEventListener('pointerover', on); box.addEventListener('focusin', on); box.addEventListener('click', on);
  box.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hide(); }); box.addEventListener('focusout', hide);
  box.addEventListener('keydown', e => { const i = all.indexOf(e.target), to = i + ({ArrowRight:1, ArrowLeft:-1, ArrowDown:10, ArrowUp:-10}[e.key] || 0);
    if (e.key === 'Escape') hide(); if (to === i || !all[to]) return; e.preventDefault(); all[i].tabIndex = -1; all[to].tabIndex = 0; all[to].focus(); });
  return box;
}
const NUM = ['No','One','Two','Three','Four','Five','Six','Seven','Eight','Nine','Ten','Eleven','Twelve'];
function buildCards(){
  const money = rows => rows.map(([n, ...v]) => [n, ...v.map(toBase)]);
  const sav = groupChanges(rs => val(rs, 'avg_savings') / 1000), inc = groupChanges(rs => val(rs, 'avg_income') / 1000), bur = groupChanges(rs => val(rs, 'debt_burden'));
  const db = {
    zero: [[{rows: Object.entries(F.nothing_saved).map(([c, v]) => [roundName(c), ...v])}], '%', 'Feb to Apr 2025'],
    where: [fromFile(F.where_saved), '%'], lender: [fromFile(F.who_owed), '%'], scores: [fromFile(F.scores), ''],
    gsav: [sav, 'K'], ginc: [inc, 'K'], gbur: [bur, '%'],
  };
  qa('[data-db]').forEach(e => dumbbell(e, ...db[e.dataset.db]));
  // name the newer groups the by-group cards leave out, until they have enough months
  const early = cohorts().filter(c => !sav.some(s => s.c === c)).map(c => roundName(c).replace('Joined ', ''));
  if (early.length) ['gsav', 'ginc', 'gbur'].forEach(k => q1(`[data-db=${k}]`).after(el('p', {class:'note'}, `${early.join(' and ')} groups: too few months to compare.`)));
  const bars = { payout:[[{rows:F.payout_use}], '%'], types:[[{rows:F.business_types}], '%'], goals:[[{rows:F.goals}], '%'], inv:[[{rows:F.first_investment}], '%'],
    biz:[fromFile(F.business_income).map(s => ({c:s.c, rows:money(s.rows)})), 'K'] };
  qa('[data-bars]').forEach(e => barList(e, ...bars[e.dataset.bars]));
  // The thin mark is what shuffled families would show. Starting income is a share of all the
  // differences and the rest are shares of what is left, so each part has its own heading.
  const top = Math.max(F.growth_start[1], ...F.growth_links.map(r => r[1])) * 1.04, at = v => (100 * v / top).toFixed(1) + '%', ARROW = {up:'▲', down:'▼', mixed:'◆'};
  const link = ([name, share, luck, clear, dir, note]) => {
    const r = el('div', {class:'r'}), n = el('span', {}, name), t = el('span', {class:'t', role:'img', 'aria-label':`${share}%` + (luck == null ? '' : `, against ${luck}% by luck`)});
    if (dir) { const d = el('span', {class:'dir'}); d.append(el('i', {class:dir, 'aria-hidden':'true'}, ARROW[dir]), document.createTextNode(note)); n.append(d); }
    t.append(el('i', {style:`width:${at(share)};background:var(--${clear ? 'bar' : 'pale'})`})); if (luck != null) t.append(el('s', {style:`left:${at(luck)}`}));
    r.append(n, t, el('b', {'aria-hidden':'true'}, share + '%')); return r; };
  $('growth').replaceChildren(el('h3', {}, 'Share of all the differences'), link(F.growth_start), el('h3', {}, "Share of what's left after starting income"), ...F.growth_links.map(link));
  // titles that depend on how many groups moved
  const count = sets => { const r = sets.flatMap(s => s.rows); return {n:r.length, up:r.filter(x => x[2] > x[1]).length, down:r.filter(x => Math.round(x[2]) < Math.round(x[1])).length}; };
  const title = (o, verb) => o.up === o.n ? `Every group ${verb} more than when it started` : `${NUM[o.up] ?? o.up} of ${(NUM[o.n] ?? String(o.n)).toLowerCase()} groups ${verb.replace(/s$/, '')} more than when they started`;
  q1('[data-t=sav]').textContent = title(count(sav), 'saves'); q1('[data-t=inc]').textContent = title(count(inc), 'earns');
  const b = count(bur); q1('[data-t=bur]').textContent = `Debt burden fell in ${(NUM[b.down] ?? String(b.down)).toLowerCase()} of ${(NUM[b.n] ?? String(b.n)).toLowerCase()} groups`;
  qa('[data-base]').forEach(e => e.textContent = mLabel(MONEY.base));
  const key = cs => cs.map(c => { const s = el('span'); s.append(el('i', {class:'l', style:`background:${cVar(c)}`}), document.createTextNode(roundName(c))); return s; });
  qa('[data-ck]').forEach(e => e.replaceChildren(...key(cohorts()))); qa('[data-ck2]').forEach(e => e.replaceChildren(...key(Object.keys(F.income_enough))));

  $('who').replaceChildren(...Object.entries(F.income_change).map(([c, n]) => { const d = el('div'), p = el('p'), pct = F.income_change_percent[c];
    const dots = familyDots([...pct.more.map(v => ['bar', `Up ${v.toLocaleString('en-US')}%`]), ...Array(n[1]).fill(['pale', 'About the same']), ...pct.less.map(v => ['down', `Down ${-v}%`])], `${roundName(c)}: change in each family's income`);
    [' earning more, ',' about the same, ',' earning less'].forEach((t, i) => p.append(el('b', {}, String(n[i])), document.createTextNode(t)));
    d.append(el('h3', {}, roundName(c)), dots, p); return d; }));
  const sizes = ['No debt','Up to half a month','Half to one month','One to two months','More than two months'];
  $('dk').replaceChildren(...sizes.map((t, i) => { const s = el('span'); s.append(el('i', {style:`background:var(--d${i})`}), document.createTextNode(t)); return s; }));
  $('ds').replaceChildren(...Object.entries(F.debt_size).map(([c, wins]) => { const d = el('div'); d.append(el('h3', {}, roundName(c)));
    wins.forEach((x, j) => { const m = el('div', {class:'mix', role:'img', 'aria-label':x.map((v, i) => `${sizes[i]}: ${v}`).join(', ')});
      x.forEach((v, i) => m.append(el('i', {style:`flex:${v};background:var(--d${i});color:${i === 0 ? 'var(--ink)' : i < 3 ? '#12261d' : '#fff'}`}, String(v))));
      d.append(el('p', {class:'p'}, `${j ? 'Feb to Apr 2025' : 'First three months'}: ${x[3] + x[4]} of ${x.reduce((a, b) => a + b, 0)} owe more than a month's income`), m); });
    return d; }));
}

/* --------------------------------------------------------- every number */
const all = {who:'rounds', ind:{}};
function buildPickers(p){
  const saved = new URLSearchParams(location.search).get('ind');
  if (!all.ind[p.id]) all.ind[p.id] = p.inds.includes(saved) ? saved : p.inds[0];
  $('aInd').replaceChildren(...p.inds.map(k => el('option', {value:k}, indOf(k).label))); $('aInd').value = all.ind[p.id];
  $('aWho').replaceChildren(el('option', {value:'rounds'}, 'Each round of families'), ...cohorts().map(c => el('option', {value:c}, `Groups that ${roundName(c).toLowerCase()}`))); $('aWho').value = all.who;
}
function openAll(open){
  $('all').hidden = !open; $('allBtn').setAttribute('aria-expanded', String(open)); $('allBtn').textContent = open ? 'Hide the numbers' : 'See all the numbers';
  if (open) renderAll();
}
function renderAll(){
  if ($('all').hidden) return;   // a chart needs its width, so draw it once it shows
  const p = pageNow(), ind = indOf(all.ind[p.id]), rows = settledByCohort();
  const sets = all.who === 'rounds' ? cohorts().map(c => ({name:roundName(c), color:cVar(c), rows:rows.filter(r => r.cohort === c)})) : groupsOf(+all.who).map((g, i) => ({name:g, color:COLORS[i % 4], rows:rows.filter(r => r.group_name === g)}));
  q1('.all .moneybar').hidden = ind.unit !== 'MWK';
  const series = sets.map(s => ({...s, pts:[...new Set(s.rows.map(r => r.month))].map(m => ({x:m, m, v:combine(s.rows.filter(r => r.month === m), ind)})).filter(q => q.v != null)})).filter(s => s.pts.length);
  const box = $('aChart'), panel = el('div', {class:'panel'}); box.replaceChildren(panel); $('aTable').replaceChildren(); $('aKey').replaceChildren();
  if (!series.length){ panel.append(el('p', {class:'note'}, 'These families have no figures for this measure yet.')); return; }
  const ms = series.flatMap(s => s.pts.map(q => q.x)).sort(), xs = []; for (let m = ms[0]; m <= ms[ms.length-1]; m = mAdd(m, 1)) xs.push(m);
  $('aKey').replaceChildren(...series.map(s => { const sp = el('span'); sp.append(el('i', {style:`background:${s.color}`}), document.createTextNode(s.name)); return sp; }));
  drawPlot(panel, series, {...scaleFor(series.flatMap(s => s.pts.map(q => q.v)), ind), xs, ind, H:280});
  const t = el('table'), h = el('tr'); h.append(el('th', {}, 'Month'), ...series.map(s => el('th', {}, s.name))); t.append(h);
  xs.forEach(m => { const tr = el('tr'); tr.append(el('td', {}, mLabel(m)), ...series.map(s => el('td', {}, fmt(s.pts.find(q => q.x === m)?.v, ind.unit)))); t.append(tr); });
  $('aTable').replaceChildren(t);
}
function downloadCsv(){
  const money = IND.filter(i => i.unit === 'MWK').map(i => i.k), base = priceFor(MONEY.base);
  const fields = ['cohort','group_name','month','source','families','families_saving','families_with_debt', ...IND.filter(i => i.kind !== 'share' && i.kind !== 'rate').map(i => i.k), 'families_debt_over_income', 'ppl_informal_bus', 'ppl_formal_bus'];
  const esc = v => v == null ? '' : /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);
  const lines = [[...fields, 'cpi_dec2021_100', 'mwk_per_usd', ...money.map(k => `${k}_in_${MONEY.base}_prices`)].join(',')];
  ROWS.forEach(r => { const p = priceFor(r.month) || {};
    lines.push([...fields.map(f => f === 'debt_burden' ? inReal(() => val([r], f))?.toFixed(1) : r[f]), PRICES[r.month]?.cpi, PRICES[r.month]?.mwk_per_usd, ...money.map(k => r[k] == null || !p.cpi ? '' : Math.round(r[k] * base.cpi / p.cpi))].map(esc).join(',')); });
  const a = el('a', {href:URL.createObjectURL(new Blob([lines.join('\n')], {type:'text/csv'})), download:'cii-malawi.csv'}); document.body.append(a); a.click(); a.remove();
}

/* ---------------------------------------------------------------- page */
function go(){
  const p = pageNow();
  $('nav').replaceChildren(...[...PAGES(), {id:'journeys', name:'Family journeys', href:'journeys.html'}].map(x => { const a = el('a', {href:x.href || '#' + x.id}); if (x.id === p.id) a.setAttribute('aria-current', 'page'); a.textContent = x.name; return a; }));
  qa('main > section[id]').forEach(s => { if (s.id !== 'all') s.hidden = s.id !== p.id; });
  $('h').textContent = p.head; $('l').textContent = p.text; $('l').hidden = !p.text; $('basis').textContent = p.basis;
  buildPickers(p); draw();
}
function draw(){ qa('main > section:not([hidden]) svg[data-line]').forEach(drawLine); renderAll(); }
function notes(){
  const rep = ROWS.filter(r => r.source === 'reports').map(r => r.month).sort().pop(), noPrice = monthsWithoutPrices(settledByCohort());
  const w = []; if (liveError) w.push(`New journals could not be loaded just now, so this shows the group reports to ${mLabel(rep)}.`);
  if (noPrice.length) w.push(`Prices for ${monthsText(noPrice)} are not loaded yet, so amounts for those months use the latest prices we have.`);
  $('warn').hidden = !w.length; $('warn').textContent = w.join(' ');
  const first = cohorts().map(c => ROWS.find(r => r.cohort === c).month);
  $('foot').textContent = `Families in ${groupsOf().length} groups joined in ${first.slice(0, -1).map(mLabel).join(', ')} and ${mLabel(first[first.length-1])}. Group averages to ${mLabel(rep)} come from the CII group reports (Nov 2023 repeats Oct 2023 in the original records). Later months come from new journals, and count once three quarters of families in every group have reported. ` +
    'Where a page says Feb to Apr 2025, it uses individual family journals, which end there. Money is adjusted with the national consumer price index; a few months are estimated. These are totals for groups of families, without names. Families were not chosen at random, so changes are not proof that CII caused them.';
}
document.addEventListener('change', e => { if (e.target.id === 'aInd') all.ind[pageNow().id] = e.target.value; else if (e.target.id === 'aWho') all.who = e.target.value; else return; renderAll(); });
document.addEventListener('click', e => { if (e.target.id === 'csv') downloadCsv(); else if (e.target.id === 'allBtn') openAll($('all').hidden); else if (e.target.id === 'aToggle'){ const t = $('aTable'); t.hidden = !t.hidden; e.target.setAttribute('aria-expanded', String(!t.hidden)); e.target.textContent = t.hidden ? 'Show the numbers as a table' : 'Hide the table'; } });
window.addEventListener('hashchange', () => { openAll(false); go(); scrollTo(0, 0); });
let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(draw, 150); });
Promise.all([load(), fetch('data/family-findings.json?v=6').then(r => r.json()).then(d => F = d)]).then(() => { moneyBar($('money'), renderAll); buildLines(); buildCards(); notes(); go();
  if (IND.some(i => i.k === new URLSearchParams(location.search).get('ind'))) openAll(true); });   // old links ask for one measure
