/* Month-by-month timeline (timeline.html): savings, income and debt.
   Averages and group lines come from the group figures (cii-core.js), so new
   journals extend them. Lines for single families are drawn only if
   data/families.json is there. That file is private and must never be added to
   this public repository; without it the page shows a line for each group. */
const MEASURES = {
  savings: {name:'Savings', title:'Money saved each month', sub:'What each family saved in the month', get:r => r.avg_savings},
  income: {name:'Income', title:'Money earned each month', sub:'What each family earned in the month', get:r => r.avg_income},
  // spread over all families, those without debt count as zero, so it matches the family lines
  debt: {name:'Debt', title:'Money owed each month', sub:'Everything each family owed that month; families without debt count as zero',
    get:r => !r.families_with_debt ? (r.families_with_debt === 0 ? 0 : null) : r.avg_debt == null ? null : r.avg_debt * r.families_with_debt / r.families},
};
const STEP = 900, EVENT_STEP = 2800, FADE = 450;   // milliseconds a month stays up; longer when something happened
const CALM = matchMedia('(prefers-reduced-motion: reduce)');
const S = {measure:'savings', view:'groups', who:'all', money:'real', t:0, one:null, hover:null, after:'colour', playing:false};
/* Families whose investments have ended get a different line from that month on.
   Their last investment came in month 13 after joining (June 2024 for cohort 1). */
const ENDED = [1];
const endOf = c => { const v = ENDED.includes(c) ? investmentMonths(c).pop() : null, i = v ? MONTHS.indexOf(v.m) : -1; return i < 0 ? null : i; };
const LATER = 'var(--c4)';   // line colour after the last investment, in the colour version
let FAM = null, MONTHS = [], EV = [], ROW = [], G = null;   // G: what is on the chart now
const joined = c => 'Joined ' + ROW.find(r => r.cohort === c).month.slice(0, 4);
const colour = c => `var(--c${(c - 1) % 4 + 1})`;
const mk = v => 'MK ' + (Math.round(v / 100) * 100).toLocaleString('en');
const median = a => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (s[(n - 1) >> 1] + s[n >> 1]) / 2 : null; };
const inView = c => S.who === 'all' || +S.who === c;

/* Replace what is in 'box' with a cross-fade. Does nothing if 'key' is unchanged. */
function swap(box, key, ...nodes){
  if (box.dataset.key === key) return;
  const first = box.dataset.key == null; box.dataset.key = key; box.classList.add('fade');
  [...box.children].forEach(o => { if (o.classList.contains('out-old')) return o.remove(); o.classList.add('out-old'); o.setAttribute('aria-hidden', 'true'); setTimeout(() => o.remove(), FADE); });
  const s = el('span', first ? {} : {class:'in-new'}); s.append(...(nodes.length ? nodes : [key])); box.append(s);
  if (!first){ s.getBoundingClientRect(); s.classList.remove('in-new'); }
}

/* ------------------------------------------------------------- lines */
function lines(){
  const get = MEASURES[S.measure].get, at = m => MONTHS.indexOf(m);
  const pts = (pairs) => pairs.filter(p => p[1] != null && p[0] >= 0).map(([i, v]) => [i, v * moneyFactor(MONTHS[i])]);
  const cs = [...new Set(ROW.map(r => r.cohort))];
  const avg = cs.map(c => ({c, name:joined(c), pts:pts(MONTHS.map((m, i) => { let n = 0, d = 0;
    ROW.filter(r => r.cohort === c && r.month === m).forEach(r => { const v = get(r); if (v != null){ n += v * r.families; d += r.families; } }); return [i, d ? n / d : null]; }))}));
  const items = S.view === 'families'
    ? FAM.families.map(f => ({c:f.c, name:`Family ${f.n}, ${joined(f.c).toLowerCase()}`, pts:pts(FAM.months.map((m, i) => [at(m), f[S.measure][i]]))}))
    : [...new Set(ROW.map(r => r.group_name))].map(g => { const rs = ROW.filter(r => r.group_name === g); return {c:rs[0].cohort, name:g, pts:pts(rs.map(r => [at(r.month), get(r)]))}; });
  items.sort((a, b) => a.c - b.c); items.forEach((x, i) => x.i = i);
  return {avg, items};
}
/* Value at a point in time that may fall between two months. */
function valueAt(pts, t){
  if (!pts.length || t < pts[0][0] || t > pts[pts.length-1][0]) return null;
  const k = pts.findIndex(p => p[0] >= t), b = pts[k]; if (b[0] === t || !k) return b[1];
  const a = pts[k-1]; return a[1] + (b[1] - a[1]) * (t - a[0]) / (b[0] - a[0]);
}

/* ------------------------------------------------------------- chart */
function build(){
  const svg = $('chart'), W = svg.clientWidth; if (!W) return;
  const small = W < 560, H = small ? 330 : 430, L = 46, R = small ? 12 : 16, T = 34, B = 28, n = MONTHS.length - 1;
  const D = lines(), all = [...D.items, ...D.avg].flatMap(s => s.pts.map(p => p[1])).sort((a, b) => a - b);
  // a few very large amounts would flatten everything else, so the scale stops where 98 of 100 fit
  const high = S.view === 'families' ? all[Math.floor(all.length * .98)] : all[all.length-1];
  const step = niceStep(high / 4), top = Math.ceil(high / step) * step;
  const X = i => L + i * (W - L - R) / n, Y = v => T + (H - T - B) * (1 - Math.min(v, top) / top);
  svg.replaceChildren(); svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.style.height = H + 'px';
  const text = (x, y, s, a, cls) => { const t = svgEl('text', {x, y, 'text-anchor':a, ...(cls ? {class:cls} : {})}); t.textContent = s; svg.append(t); return t; };
  for (let v = 0; v <= top + 1e-9; v += step){ svg.append(svgEl('line', {x1:L, x2:W-R, y1:Y(v), y2:Y(v), stroke:v ? 'var(--grid)' : 'var(--axis)'})); text(L - 8, Y(v) + 4, compact(v, 'MWK'), 'end'); }
  MONTHS.forEach((m, i) => { if (i % (small ? 6 : 3)) return; text(X(i), H - 8, MON[+m.slice(5) - 1] + ' ' + m.slice(2, 4), i ? 'middle' : 'start'); });
  EV.filter(e => e.i > 0 && e.type !== 'data' && (e.cohort == null || inView(e.cohort))).forEach(e => {
    e.line = svgEl('line', {x1:X(e.i), x2:X(e.i), y1:T - 8, y2:H - B, stroke:'var(--axis)', 'stroke-dasharray':'3 3'});
    e.dot = svgEl('circle', {cx:X(e.i), cy:T - 14, r:5, fill:'var(--sun)', stroke:'var(--ink2)'}); svg.append(e.line, e.dot); });
  const clip = svgEl('clipPath', {id:'sofar'}), cut = svgEl('rect', {x:0, y:0, width:0, height:H}); clip.append(cut); svg.append(clip);
  const g = svgEl('g', {'clip-path':'url(#sofar)'}), heads = svgEl('g'); svg.append(g, heads);
  const path = pts => pts.map((p, k) => (k ? 'L' : 'M') + X(p[0]).toFixed(1) + ',' + Y(p[1]).toFixed(1)).join('');
  const fam = S.view === 'families', tint = S.after === 'colour';
  // the part of a line up to its last investment, and the part after it
  const split = s => { const e = endOf(s.c), v = e == null ? null : valueAt(s.pts, e); return v == null ? [s.pts, []] : [s.pts.filter(p => p[0] <= e), [[e, v], ...s.pts.filter(p => p[0] > e)]]; };
  D.items.forEach(s => { s.on = inView(s.c); if (!s.on) return;
    const [a, b] = tint ? split(s) : [s.pts, []], look = {fill:'none', 'stroke-width':fam ? 1.2 : 1.8, 'stroke-linejoin':'round'};
    s.path = svgEl('g'); s.path.append(svgEl('path', {...look, d:path(a), stroke:colour(s.c)})); if (b.length) s.path.append(svgEl('path', {...look, d:path(b), stroke:LATER}));
    s.head = svgEl('circle', {r:fam ? 3.2 : 4, fill:colour(s.c)}); g.append(s.path); heads.append(s.head); });
  // a line that changes is drawn last, so the change is never hidden under another average
  [...D.avg].sort((a, b) => (endOf(a.c) != null) - (endOf(b.c) != null)).forEach(s => { s.on = inView(s.c); if (!s.on) return;
    const [a, b] = split(s), d = path(tint ? s.pts : a), look = {fill:'none', 'stroke-width':5, 'stroke-linejoin':'round'};
    s.path = svgEl('g'); s.path.append(svgEl('path', {...look, d:path(a), stroke:colour(s.c), 'stroke-linecap':'round'}));
    if (b.length) s.path.append(svgEl('path', {...look, d:path(b), ...(tint ? {stroke:LATER, 'stroke-linecap':'round'} : {stroke:colour(s.c), 'stroke-dasharray':'9 6'})}));
    s.head = svgEl('circle', {r:8, fill:colour(s.c), stroke:'var(--card)', 'stroke-width':3});
    g.append(svgEl('path', {d, fill:'none', stroke:'var(--card)', 'stroke-width':9, 'stroke-linejoin':'round'}), s.path); heads.append(s.head); });
  const ends = D.avg.filter(s => s.on && endOf(s.c) != null).map(s => { const i = endOf(s.c), t = text(X(i) + 7, T + 13, small ? 'Last investment' : `${s.name}: last investment`, 'start', 'e'); return {i, t}; });
  const pickPath = svgEl('path', {fill:'none', stroke:'var(--ink)', 'stroke-width':3, 'stroke-linejoin':'round'}), pickHead = svgEl('circle', {r:6, fill:'var(--ink)', stroke:'var(--card)', 'stroke-width':2});
  g.append(pickPath); heads.append(pickHead);
  const over = D.items.filter(s => s.on).reduce((t, s) => t + s.pts.filter(p => p[1] > top).length, 0);
  G = {...D, ends, X, Y, W, L, R, n, top, cut, path, pickPath, pickHead, over};
  words(); frame();
}
/* Everything that moves. Called on each step of the animation. */
function frame(){
  const t = S.t, {X, Y, cut} = G; cut.setAttribute('width', X(t) + 1);
  const picked = S.hover ?? S.one, one = picked != null ? G.items[picked] : null;
  const put = (s, head) => { const v = valueAt(s.pts, t); head.style.display = v == null ? 'none' : ''; if (v != null){ head.setAttribute('cx', X(t)); head.setAttribute('cy', Y(v)); } };
  const fam = S.view === 'families';
  G.items.forEach(s => { if (!s.on) return; put(s, s.head); s.path.setAttribute('opacity', one ? .1 : fam ? .24 : .5); s.head.setAttribute('opacity', one ? .2 : fam ? .55 : .8); });
  G.avg.forEach(s => { if (s.on) put(s, s.head); });
  const shown = one && one.on ? 1 : 0; G.pickPath.setAttribute('opacity', shown); G.pickHead.setAttribute('opacity', shown);
  if (shown){ if (G.pickOf !== picked){ G.pickOf = picked; G.pickPath.setAttribute('d', G.path(one.pts)); } put(one, G.pickHead); }
  const i = Math.floor(t + 1e-6);
  G.ends.forEach(e => e.t.setAttribute('opacity', e.i <= t ? 1 : 0));
  if (S.after === 'colour') [...G.items, ...G.avg].forEach(s => { const e = endOf(s.c); if (s.on && e != null) s.head.setAttribute('fill', t > e ? LATER : colour(s.c)); });
  EV.forEach(e => { if (!e.dot) return; const seen = e.i <= t; e.dot.setAttribute('opacity', seen ? 1 : .25); e.line.setAttribute('opacity', seen ? 1 : .3); e.dot.setAttribute('r', e.i === i ? 8 : 5); });
  if (G.shown !== i || G.shownOne !== picked){ G.shown = i; G.shownOne = picked; box(i, one); }
}

/* --------------------------------------------------- words and figures */
function words(){
  const M = MEASURES[S.measure], fam = S.view === 'families', cs = G.avg.filter(s => s.on);
  $('title').textContent = M.title;
  $('sub').textContent = `${fam ? M.sub : 'On average, ' + M.sub[0].toLowerCase() + M.sub.slice(1)}. ${S.money === 'real' ? `In ${mLabel(MONEY.base)} prices, so months compare fairly.` : 'Kwacha as reported, not adjusted for rising prices.'}`;
  const entry = (attrs, t) => { const e = el('span'); e.append(el('i', attrs), document.createTextNode(t)); return e; };
  $('key').replaceChildren(...cs.flatMap(s => [entry({class:'l', style:`background:${colour(s.c)}`}, s.name),
    ...(endOf(s.c) == null ? [] : [S.after === 'colour' ? entry({class:'l', style:`background:${LATER}`}, `${s.name}, after the last investment`) : entry({class:'l dash', style:`--dash:${colour(s.c)}`}, `${s.name}, average after the last investment`)])]), el('span', {}, `Thick line: average. Thin lines: each ${fam ? 'family' : 'group'}.`));
  // one row for each year of joining; box() fades the amounts in and out
  $('now').replaceChildren(...cs.map(s => { const d = el('div', {class:'f'}), a = el('span'); s.mark = el('i', {style:`background:${colour(s.c)}`}); a.append(s.mark, document.createTextNode(s.name));
    s.amount = el('b'); s.under = el('small'); d.append(a, s.amount, s.under); return d; }));
  $('oneLab').textContent = fam ? 'Follow one family' : 'Follow one group';
  $('one').replaceChildren(el('option', {value:''}, 'None'), ...G.items.filter(s => s.on).map(s => el('option', {value:s.i}, s.name))); $('one').value = S.one ?? '';
  const n = [];
  if (fam){ n.push(`Family journals end in ${mLabel(FAM.months[FAM.months.length-1])}; after that only averages are available. Family numbers are random and are not CII codes.`);
    if (G.over) n.push(`${G.over} amounts above ${mk(G.top)} are drawn at the top edge.`);
    n.push('Where a journal is missing, the line joins the months on either side.'); }
  if (fam && S.who !== 'all' && !G.items.some(s => s.on)) n.push('These families have no single-family journals here yet, so only their average is shown.');
  if (S.measure === 'debt' && inView(3)) n.push('Namahiya has no usable debt figures, so it is left out.');
  $('note').textContent = n.join(' ');
}
function box(i, one){
  const m = MONTHS[i]; $('month').textContent = mLabel(m); $('slide').value = i; $('slide').setAttribute('aria-valuetext', mLabel(m));
  const fam = S.view === 'families';
  G.avg.filter(s => s.on).forEach(s => { const v = valueAt(s.pts, i), e = endOf(s.c), late = e != null && i > e;
    s.mark.className = late && S.after === 'dash' ? 'dash' : ''; s.mark.style.setProperty('--dash', colour(s.c)); s.mark.style.background = late && S.after === 'colour' ? LATER : colour(s.c); swap(s.amount, v == null ? '–' : mk(v));
    const rest = G.items.filter(x => x.c === s.c).map(x => valueAt(x.pts, i)).filter(x => x != null);
    swap(s.under, i < s.pts[0]?.[0] ? 'Not in CII yet' : v == null ? 'No figures this month' : fam && rest.length ? `Average. Middle family: ${mk(median(rest))}` : 'Average per family'); });
  const here = EV.filter(e => i >= e.i && i <= (e.i2 ?? e.i) && (e.cohort == null || inView(e.cohort))), last = EV.filter(e => e.i < i && e.type !== 'data' && (e.cohort == null || inView(e.cohort))).pop();
  const card = (e, cls, extra) => { const d = el('div', {class:'ev ' + cls}, e.label); if (extra) d.append(el('small', {}, extra)); return d; };
  const main = here.filter(e => e.type !== 'data').map(e => card(e, 'on'));
  if (!main.length) main.push(el('div', {class:'ev quiet'}, last ? `Nothing recorded this month. Last: ${last.label}, ${mLabel(last.m)}.` : 'Nothing recorded this month.'));
  main.push(...here.filter(e => e.type === 'data').map(e => card(e, '', 'About the figures')));
  swap($('events'), main.map(x => x.textContent).join('|'), ...main);
  // on a phone the box sits below the chart, so the event is also shown just above it
  const live = here.filter(e => e.type !== 'data'); $('cap').className = 'cap' + (live.length ? ' on' : ''); swap($('cap'), live.length ? live.map(e => e.label).join('; ') : 'No key event this month');
  const p = PRICES[m]?.cpi, q = i ? PRICES[MONTHS[i-1]]?.cpi : null, f = PRICES[MONTHS[0]]?.cpi, pc = (a, b) => { const x = 100 * (a / b - 1); return `${x < 0 ? 'Down' : 'Up'} about ${Math.abs(x).toFixed(Math.abs(x) < 10 ? 1 : 0)}%`; };
  swap($('prices'), !p ? 'No price figure for this month yet.' : !q ? `The starting point: later months are compared with ${mLabel(MONTHS[0])}.` : `${pc(p, q)} this month. ${pc(p, f)} since ${mLabel(MONTHS[0])}.`);
  const v = one && valueAt(one.pts, i); swap($('oneVal'), !one ? 'Or tap a line on the chart.' : `${S.hover != null && S.hover !== S.one ? one.name + ': ' : ''}${v == null ? 'no figure this month' : mk(v)}`);
  [...$('evlist').children].forEach(b => +b.dataset.i === i ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'));
}

/* ----------------------------------------------------------- playing */
let raf = 0, from = 0, held = 0;
function stop(){ S.playing = false; cancelAnimationFrame(raf); S.t = Math.round(S.t); $('play').textContent = S.t >= G.n ? 'Play again' : 'Play'; frame(); }
function play(){
  if (S.t >= G.n) S.t = 0;
  S.playing = true; $('play').textContent = 'Pause'; from = S.t; held = performance.now(); frame();
  const tick = now => { if (!S.playing) return;
    const stay = EV.some(e => e.i === from && e.type !== 'data' && (e.cohort == null || inView(e.cohort))) ? EVENT_STEP - STEP : STEP * .25, gone = now - held - stay;
    if (gone > 0){ const k = Math.min(1, gone / (STEP * .75));
      if (k >= 1){ from++; S.t = from; held = now; } else if (!CALM.matches) S.t = from + k;
      frame(); }
    if (from >= G.n) return stop();
    raf = requestAnimationFrame(tick); };
  raf = requestAnimationFrame(tick);
}
function jump(i){ S.t = Math.max(0, Math.min(G.n, i)); if (S.playing) stop(); else { $('play').textContent = S.t >= G.n ? 'Play again' : 'Play'; frame(); } }

/* ---------------------------------------------------------- controls */
function segs(){
  const cs = [...new Set(ROW.map(r => r.cohort))];
  const sets = [['measure', 'Measure', Object.entries(MEASURES).map(([k, m]) => [k, m.name])],
    ...(FAM ? [['view', 'Lines', [['families', 'Each family'], ['groups', 'Each group']]]] : []),
    ['who', 'Families', [['all', 'Everyone'], ...cs.map(c => [String(c), joined(c)])]],
    ['money', 'Money', [['real', 'Adjusted for inflation'], ['nominal', 'As reported']]]];
  $('pick').replaceChildren(...sets.map(([k, name, opts]) => { const s = el('div', {class:'seg' + (k === 'measure' ? ' big' : ''), role:'group', 'aria-label':name});
    opts.forEach(([v, t]) => s.append(el('button', {type:'button', 'data-k':k, 'data-v':v, 'aria-pressed':String(S[k] === v), ...(S[k] === v ? {class:'on'} : {})}, t))); return s; }));
}
$('pick').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const {k, v} = b.dataset; S[k] = v;
  if (k === 'view' || k === 'who') S.one = null; S.hover = null; MONEY.mode = S.money;
  segs(); build(); document.querySelector(`[data-k=${k}][data-v="${v}"]`).focus(); });
/* While the two versions are being compared (private preview only). */
function compare(){
  if (!FAM) return; const seg = el('div', {class:'seg', role:'group', 'aria-label':'After the last investment'});
  [['colour', 'Color change'], ['dash', 'Dashed line']].forEach(([v, t]) => seg.append(el('button', {type:'button', 'data-v':v, 'aria-pressed':String(S.after === v), ...(S.after === v ? {class:'on'} : {})}, t)));
  $('after').replaceChildren(el('span', {}, 'After the last investment:'), seg);
}
$('after').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S.after = b.dataset.v; compare(); build(); $('after').querySelector('.on').focus(); });
$('play').addEventListener('click', () => { if (S.playing) return stop(); if (innerWidth <= 860) document.querySelector('.playrow').scrollIntoView({behavior:CALM.matches ? 'auto' : 'smooth', block:'start'}); play(); });
$('slide').addEventListener('input', e => jump(+e.target.value));
$('one').addEventListener('change', e => { S.one = e.target.value === '' ? null : +e.target.value; frame(); });
$('evlist').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; jump(+b.dataset.i); document.querySelector('.playrow').scrollIntoView({behavior:CALM.matches ? 'auto' : 'smooth', block:'start'}); });
/* The line nearest the pointer, among what has been drawn so far. */
function nearest(e){
  const r = $('chart').getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
  const t = Math.max(0, Math.min(S.t, (px - G.L) / ((G.W - G.L - G.R) / G.n))); let best = null, gap = 26;
  G.items.forEach(s => { if (!s.on) return; const v = valueAt(s.pts, t); if (v == null) return; const d = Math.hypot(G.X(t) - px, G.Y(v) - py); if (d < gap){ gap = d; best = s.i; } });
  return best;
}
$('chart').addEventListener('pointermove', e => { if (e.pointerType !== 'mouse') return; const h = nearest(e); if (h !== S.hover){ S.hover = h; frame(); } });
$('chart').addEventListener('pointerleave', () => { S.hover = null; if (G) frame(); });
$('chart').addEventListener('click', e => { const h = nearest(e); S.one = h === S.one ? null : h; S.hover = null; $('one').value = S.one ?? ''; frame(); });

/* -------------------------------------------------------------- start */
(async () => {
  try {
    const [, fam] = await Promise.all([load(), fetch('data/families.json').then(r => r.ok ? r.json() : null).catch(() => null)]);
    FAM = fam; ROW = settledByCohort(); if (FAM) S.view = 'families';
    const ms = ROW.map(r => r.month).sort(); for (let m = ms[0]; m <= ms[ms.length-1]; m = mAdd(m, 1)) MONTHS.push(m);
    // the page names families by the year they joined, not by cohort number
    const plain = s => s.replace(/^Cohort (\d) joins$/, (_, c) => `Families of ${joined(+c).slice(-4)} join`).replace(/^Cohort (\d)(:|'s) /, (_, c, x) => `${joined(+c)}: `);
    EV = EVENTS.map(e => ({...e, label:plain(e.label), m:e.month, i:MONTHS.indexOf(e.month), i2:e.to ? MONTHS.indexOf(e.to) : undefined})).filter(e => e.i >= 0).sort((a, b) => a.i - b.i);
    $('slide').max = MONTHS.length - 1;
    $('evlist').replaceChildren(...EV.filter(e => e.type !== 'data').map(e => { const b = el('button', {type:'button', 'data-i':e.i}, e.label); b.prepend(el('small', {}, mLabel(e.m))); return b; }));
    $('foot').textContent = 'Families were not chosen at random, so a change after an event is not proof that the event caused it. Prices are the national consumer price index; some months are estimated. ' + (liveError ? 'New journals could not be loaded just now, so this shows the group reports only.' : '');
    S.t = MONTHS.length - 1; segs(); compare(); build(); $('play').textContent = 'Play';
    new ResizeObserver(() => { if (G && $('chart').clientWidth !== G.W) build(); }).observe($('chart'));
  } catch (e){ $('title').textContent = 'The figures could not be loaded. Please reload the page.'; console.error(e); }
})();
