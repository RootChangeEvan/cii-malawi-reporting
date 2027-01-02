/* Family journeys (journeys.html): one family's savings, income and debt, month by
   month, with the key moments from its journals. Single families are private: the
   journals come from the database function family_journeys (db/010), which answers
   only to a private link. Never put them in this public repository. Loaded after
   cii-core.js. */
{
const LINK_KEY = 'cii-explore-link';   // the same private link, kept on the device by explore.html
const label = mLabel;
const mk = v => 'MK\u00a0' + (v >= 10000 ? Math.round(v / 1000) * 1000 : Math.round(v / 100) * 100).toLocaleString('en');
const short = v => v >= 1000 ? Math.round(v / 1000) + 'K' : String(Math.round(v));
const nice = niceStep, sv = (t, a, s) => { const e = svgEl(t, a); if (s != null) e.textContent = s; return e; };
let MONTHS = [];
const paid = c => investmentMonths(c).map(v => v.m).filter(m => m <= MONTHS[MONTHS.length-1]);
const SHOW = [['inc', 'Income'], ['sav', 'Savings'], ['debt', 'Debt']];
const SAT = ['Income', 'Housing', 'Health', 'School', 'Family time'];
const CALM = matchMedia('(prefers-reduced-motion: reduce)');
let ALL = [], F = null, ms = [], at = 0, stops = [], AVG = {}, C = null, timer = 0;

const changeWords = f => f.pct == null ? 'too early to compare' : f.dir === 'same' ? 'about the same income' : `income ${f.dir} ${Math.abs(f.pct).toLocaleString('en')}%`;
function headline(f){
  if (f.pct == null) return 'Too early to compare with the first months';
  const to = mk(f.ch.inc[1]), r = f.ch.inc[1] / f.ch.inc[0];
  if (f.dir === 'same') return `Income is about where it started, at ${to} a month`;
  if (f.dir === 'down') return `Income fell ${-f.pct}%, to ${to} a month`;
  return `Income ${r >= 4 ? `grew to ${Math.floor(r)} times its starting level` : r >= 3 ? 'more than tripled' : r >= 2 ? 'more than doubled' : `rose ${f.pct}%`}, to ${to} a month`;
}

/* ------------------------------------------------ from journals to a story
   Money is in the prices of MONEY.base. The start is a round's first three months;
   the latest is the last three months in which three quarters of that round reported. */
let JOINED = {}, LATEST = {};
const tidy = s => s == null ? null : s.trim().replace(/\s{2,}(?=[A-Zbuf])/g, '; ').replace(/\s+/g, ' ').replace(/\s+([.,])/g, '$1').replace(/^[ .`;]+|[ .`;]+$/g, '') || null;
const low = s => s && !s.startsWith('I ') ? s[0].toLowerCase() + s.slice(1) : s, up = s => s && s[0].toUpperCase() + s.slice(1);
/* "Bought x  Paid y" was typed on separate lines: show it as a list. */
function uses(s){ const a = s.trim().split(/\s{2,}|(?<=[a-z]) (?=(?:Bought|Paid|Started|Boosted|Fixed|Added)\b)/).map(p => p.replace(/^[ `.,]+|[ `.,]+$/g, '')).filter(Boolean); return a.map((p, i) => i ? p[0].toLowerCase() + p.slice(1) : p).join('; '); }
const WORDS = ['Nobody', 'One person', 'Two people', 'Three people', 'Four people', 'Five people'], people = n => WORDS[n] ?? `${n} people`;
/* Each time a value changes and then holds for three journals: [index, old, new]. */
function shifts(list){ const out = []; let cur = list[0]; for (let i = 0; i + 3 <= list.length; i++) if (list[i] === list[i+1] && list[i] === list[i+2] && list[i] !== cur){ out.push([i, cur, list[i]]); cur = list[i]; } return out; }
function moments(f){
  const ev = [], js = f.js, a = js[0], add = (m, t, x = null) => ev.push({m, t, x: up(x)});
  add(a.m, 'Joined CII', a.what ? `Already had a business: ${low(a.what)}.` : a.biz ? 'Already had a business.' : 'No business yet.');
  const goals = js.filter(j => j.long || j.short), goal = j => j.long || j.short;
  if (goals.length) add(goals[0].m, 'First goal written down', goal(goals[0]));
  paid(f.c).forEach((m, i) => { const u = js.find(j => j.use && j.inv === i + 1); add(u ? u.m : m, `${i ? 'Second' : 'First'} $125 investment`, u ? `How they used it: ${low(u.use)}` : 'No note of how it was used.'); });
  shifts(js.map(j => !!j.biz)).forEach(([i, , b]) => b ? add(js[i].m, 'Started a business', js.slice(i, i + 3).find(j => j.what)?.what) : add(js[i].m, 'No business reported from here', 'At least three journals in a row without one.'));
  const ej = js.filter(j => j.earn != null); shifts(ej.map(j => j.earn)).forEach(([i, x, y]) => add(ej[i].m, `${y > x ? 'More' : 'Fewer'} people earning`, `${people(y)} earning, ${y > x ? 'up' : 'down'} from ${people(x).toLowerCase()}.`));
  shifts(js.map(j => j.debt > 0)).forEach(([i, , b]) => add(js[i].m, b ? 'Took on debt' : 'Free of debt', b ? `Owed ${mk(js[i].debt)}.` : 'No debt for at least three journals in a row.'));
  const most = (k, l = js) => l.reduce((x, j) => j[k] > (x?.[k] ?? -1) ? j : x, null), d = most('debt'), hi = most('inc'), pay = most('pay', js.filter(j => j.pay));
  if (d && d.debt > d.inc && d.inc > 0) add(d.m, 'Debt at its highest', `${mk(d.debt)}, ${(d.debt / d.inc).toFixed(1)} times that month's income.`);
  if (hi) add(hi.m, 'Best month for income', `${mk(hi.inc)} earned.`);
  if (pay) add(pay.m, 'Biggest savings group payout', `${mk(pay.pay)}.` + (pay.plan ? ` Plan: ${low(pay.plan)}.` : ''));
  const z = goals[goals.length-1]; if (z && z !== goals[0]) add(z.m, 'Latest goal written down', goal(z));
  return ev.sort((x, y) => x.m < y.m ? -1 : x.m > y.m ? 1 : 0);
}
function prepare(raw){
  MONEY.mode = 'real'; const all = raw.flatMap(f => f.js.map(j => j.m)).sort(); MONTHS = []; JOINED = {}; LATEST = {};
  for (let m = all[0]; m <= all[all.length-1]; m = mAdd(m, 1)) MONTHS.push(m);
  [...new Set(raw.map(f => f.c))].forEach(c => { const fs = raw.filter(f => f.c === c), n = {}; fs.forEach(f => f.js.forEach(j => n[j.m] = (n[j.m] || 0) + 1));
    JOINED[c] = Object.keys(n).sort()[0]; LATEST[c] = Object.keys(n).sort().filter(m => n[m] >= .75 * fs.length).slice(-3); });
  return raw.map(r => { const f = {...r, id:`${r.g.toLowerCase().replace(/\W+/g, '-')}-${r.n}`};
    f.js = r.js.map(j => { const k = moneyFactor(j.m), what = (j.what || []).map(tidy).filter(x => x && !/^\d+$/.test(x)).map(x => x.replace(/\btax\b/g, 'taxi'));
      return {...j, inc:j.inc == null ? null : j.inc * k, sav:j.sav == null ? null : j.sav * k, debt:j.debt == null ? null : j.debt * k, pay:j.pay ? j.pay * k : null, what:[...new Set(what)].join(' and ') || null,
        use:j.use ? uses(j.use) : null, plan:tidy(j.plan), why:tidy(j.why), short:tidy(j.short), long:tidy(j.long), sat:[j.s_income, j.s_housing, j.s_health, j.s_school, j.s_time]}; });
    f.by = Object.fromEntries(f.js.map(j => [j.m, j]));
    const start = [0, 1, 2].map(i => mAdd(JOINED[f.c], i)), mean = (k, ms) => { const v = ms.map(m => f.by[m]?.[k]).filter(v => v != null); return v.length ? v.reduce((a, b) => a + b) / v.length : null; };
    const ch = Object.fromEntries(SHOW.map(([k]) => [k, [mean(k, start), mean(k, LATEST[f.c])]])), early = mDiff(JOINED[f.c], LATEST[f.c][2] ?? JOINED[f.c]) < 5;   // rounds under six months old are too new to compare
    f.ch = early || Object.values(ch).flat().some(v => v == null) || !ch.inc[0] ? null : ch; f.pct = f.ch ? Math.round(100 * (ch.inc[1] / ch.inc[0] - 1)) : null;
    f.dir = f.pct > 10 ? 'up' : f.pct < -10 ? 'down' : 'same'; f.ev = moments(f); return f; });
}

/* ------------------------------------------------------------ dots */
function groups(){
  const tip = el('div', {class:'tip', 'aria-hidden':'true'});
  [...new Set(ALL.map(f => f.g))].forEach(g => {
    const fs = ALL.filter(f => f.g === g).sort((a, b) => b.pct - a.pct), d = el('div'), h = el('h3', {}, g), box = el('div', {class:'dots', role:'group', 'aria-label':`Families in ${g}`});
    h.append(el('small', {}, `Joined ${JOINED[fs[0].c].slice(0, 4)}. ${fs.filter(f => f.dir === 'up').length} of ${fs.length} earning more`));
    fs.forEach(f => { const b = el('button', {type:'button', class:f.dir, 'data-id':f.id, 'aria-pressed':'false', 'aria-label':`${g}, family ${f.n}: ${changeWords(f)}`}, f.n); if (f.dir !== 'down') b.style.background = `var(--${f.dir === 'up' ? 'bar' : 'pale'})`; box.append(b); });
    const show = e => { const b = e.target.closest('button'); if (!b) return; tip.textContent = `Family ${b.textContent}: ${b.getAttribute('aria-label').split(': ')[1]}`; box.append(tip); tip.style.display = 'block';
      tip.style.left = Math.max(0, Math.min(b.offsetLeft + (b.offsetWidth - tip.offsetWidth) / 2, box.clientWidth - tip.offsetWidth)) + 'px'; tip.style.top = (b.offsetTop - tip.offsetHeight - 6) + 'px'; };
    box.addEventListener('pointerover', e => e.pointerType === 'mouse' && show(e)); box.addEventListener('focusin', e => e.target.matches(':focus-visible') && show(e));
    const hide = () => tip.style.display = 'none'; box.addEventListener('pointerleave', hide); box.addEventListener('focusout', hide);
    box.addEventListener('click', e => { const b = e.target.closest('button'); if (b){ hide(); open(b.dataset.id); $('journey').scrollIntoView({behavior:CALM.matches ? 'auto' : 'smooth'}); } });
    d.append(h, box); $('groups').append(d); });
}

/* ------------------------------------------------------- one family */
function open(id){
  stop(); F = ALL.find(f => f.id === id) || ALL[0]; history.replaceState(null, '', '#' + F.id);
  document.querySelectorAll('.groups button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.id === F.id)));
  ms = MONTHS.slice(MONTHS.indexOf(JOINED[F.c]));
  const mates = ALL.filter(f => f.g === F.g);
  AVG = Object.fromEntries(SHOW.map(([k]) => [k, ms.map(m => { const v = mates.map(f => f.by[m]?.[k]).filter(v => v != null); return v.length ? v.reduce((a, b) => a + b) / v.length : null; })]));
  stops = [...new Set(F.ev.map(e => e.m))].map((m, i) => ({m, i:ms.indexOf(m), no:i + 1, ev:F.ev.filter(e => e.m === m)}));
  $('name').textContent = `${F.g}, family ${F.n}. Joined ${label(ms[0])}`; $('head').textContent = headline(F); $('avgname').textContent = `${F.g} average`;
  $('facts').replaceChildren(...(F.ch ? SHOW : []).map(([k, n]) => { const d = el('div', {}, n + ' a month'), [a, b] = F.ch[k]; if (k === 'debt') d.textContent = 'Debt owed'; d.append(el('b', {}, a < 50 && b < 50 ? 'None' : `${a < 50 ? 'None' : mk(a)} to ${b < 50 ? 'none' : mk(b)}`)); return d; }));
  $('story').replaceChildren(...stops.map(s => { const li = el('li'), b = el('button', {type:'button', 'data-i':s.i}); b.append(el('span', {class:'no'}, s.no), el('small', {}, `${label(s.m)}, month ${s.i + 1}`));
    s.ev.forEach(e => { const p = el('span', {class:'i'}); p.append(el('b', {}, e.t)); if (e.x) p.append(e.x); b.append(p); }); li.append(b); return li; }));
  const gone = ms.filter(m => !F.by[m]), nov = gone.includes('2023-11'), rest = gone.filter(m => m !== '2023-11'), n = [];
  if (nov) n.push("Nov 2023 is left out for every family that joined in 2023, because the records repeat October's answers.");
  if (rest.length) n.push(`No usable journal for ${rest.map(label).join(', ')}: missing, or typed under a family code that looks wrong.`);
  if (F.c === 1) n.push('The income questions changed in May 2024, so a jump that month may come from the new questions.');
  n.push('Dashed lines mark when $125 investments were paid, from the payments sheet; journals sometimes mention them a month early or late.'); $('note').textContent = n.join(' ');
  const t = el('table'), h = el('tr'); ['Month', 'Income', 'Savings', 'Debt', 'People earning', 'Household', 'Business'].forEach(x => h.append(el('th', {}, x))); t.append(h);
  ms.forEach(m => { const j = F.by[m], r = el('tr'); [label(m), ...(j ? [mk(j.inc), mk(j.sav), mk(j.debt), j.earn ?? '–', j.hh ?? '–', j.what ?? (j.biz ? 'Yes' : 'None')] : ['–', '–', '–', '–', '–', 'No journal'])].forEach(x => r.append(el('td', {}, x))); t.append(r); }); $('table').replaceChildren(t);
  $('slide').max = ms.length - 1; at = ms.length - 1; draw();
}

/* ----------------------------------------------------------- chart */
function draw(){
  const svg = $('chart'), W = svg.clientWidth; if (!W || !F) return;
  const small = W < 560, L = 42, R = 14, PH = small ? 92 : 104, GAP = 44, TOP = 52, H = TOP + 3 * PH + 3 * GAP + 44, n = ms.length - 1, X = i => L + i * (W - L - R) / n;
  svg.replaceChildren(); svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.style.height = H + 'px';
  const text = (x, y, s, a = 'start', c = '') => svg.append(sv('text', {x, y, 'text-anchor':a, class:c}, s));
  const bottom = H - 26, cut = sv('rect', {x:0, y:0, width:W, height:H}), clip = sv('clipPath', {id:'sofar'}); clip.append(cut); svg.append(clip);
  paid(F.c).forEach(m => svg.append(sv('line', {x1:X(ms.indexOf(m)), x2:X(ms.indexOf(m)), y1:36, y2:bottom, stroke:'var(--axis)', 'stroke-dasharray':'3 3'})));
  const cur = sv('line', {y1:36, y2:bottom, stroke:'var(--ink2)', 'stroke-width':1.5}); svg.append(cur);
  const g = sv('g', {'clip-path':'url(#sofar)'}), heads = [];
  const path = (v, Y) => { let d = '', on = false; v.forEach((y, i) => { if (y == null){ on = false; return; } d += `${on ? 'L' : 'M'}${X(i).toFixed(1)},${Y(y).toFixed(1)}`; on = true; }); return d; };
  SHOW.forEach(([k, name], p) => { const y0 = TOP + p * (PH + GAP) + 22, v = ms.map(m => F.by[m]?.[k] ?? null), hi = Math.max(1000, ...v, ...AVG[k]), step = nice(hi / 2), top = Math.ceil(hi / step) * step, Y = z => y0 + PH * (1 - z / top);
    text(0, y0 - 11, name, 'start', 'pt');
    for (let t = 0; t <= top + 1; t += step){ svg.append(sv('line', {x1:L, x2:W - R, y1:Y(t), y2:Y(t), stroke:t ? 'var(--grid)' : 'var(--axis)'})); text(L - 7, Y(t) + 4, short(t), 'end'); }
    g.append(sv('path', {d:path(AVG[k], Y), fill:'none', stroke:'var(--c2)', 'stroke-width':2, 'stroke-linejoin':'round'}), sv('path', {d:path(v, Y), fill:'none', stroke:'var(--bar)', 'stroke-width':3, 'stroke-linejoin':'round', 'stroke-linecap':'round'}));
    v.forEach((y, i) => { if (y != null && v[i-1] == null && v[i+1] == null) g.append(sv('circle', {cx:X(i), cy:Y(y), r:3, fill:'var(--bar)'})); });
    const head = sv('circle', {r:6, fill:'var(--bar)', stroke:'var(--card)', 'stroke-width':2}); heads.push([head, v, Y]); });
  const yb = TOP + 3 * (PH + GAP) + 10, half = (W - L - R) / n / 2; text(0, yb - 3, 'Had a business', 'start', 'pt');
  ms.forEach((m, i) => { const j = F.by[m], x = Math.max(L, X(i) - half), w = Math.min(W - R, X(i) + half) - x; g.append(sv('rect', {x:x + .5, y:yb + 5, width:w - 1, height:10, fill:!j ? 'none' : j.biz ? 'var(--bar)' : 'var(--grid)'})); });
  const every = small ? (n > 12 ? 6 : 3) : n > 12 ? 3 : 2; ms.forEach((m, i) => { if (i % every === 0 && (i === 0 || n - i > 0)) text(X(i), H - 6, MON[+m.slice(5) - 1] + ' ' + m.slice(2, 4), i ? i === n ? 'end' : 'middle' : 'start'); });
  svg.append(g); heads.forEach(h => svg.append(h[0]));
  // numbered stops along the top; a close neighbour goes on the second row
  let last = [-99, -99]; stops.forEach(s => { const x = X(s.i), row = x - last[0] >= 21 ? 0 : x - last[1] >= 21 ? 1 : last[0] <= last[1] ? 0 : 1; last[row] = x; const c = sv('g', {class:'mk', 'data-i':s.i}); c.append(sv('circle', {cx:x, cy:10 + row * 22, r:10, fill:'var(--sun)'}), sv('text', {x, y:14 + row * 22, 'text-anchor':'middle', class:'n'}, s.no)); svg.append(c); s.dot = c; });
  C = {W, L, R, n, X, cut, cur, heads}; show(at);
}

/* ------------------------------------------------------- one month */
function show(i){
  at = Math.max(0, Math.min(ms.length - 1, i)); const m = ms[at], j = F.by[m], x = C.X(at), here = stops.find(s => s.i === at);
  C.cur.setAttribute('x1', x); C.cur.setAttribute('x2', x); C.cut.setAttribute('width', timer ? x + 1 : C.W);
  C.heads.forEach(([c, v, Y]) => { c.style.display = v[at] == null ? 'none' : ''; if (v[at] != null){ c.setAttribute('cx', x); c.setAttribute('cy', Y(v[at])); } });
  stops.forEach(s => s.dot.setAttribute('opacity', timer && s.i > at ? .25 : 1));
  $('month').textContent = label(m); $('slide').value = at; $('slide').setAttribute('aria-valuetext', label(m));
  document.querySelectorAll('.story button').forEach(b => +b.dataset.i === at ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'));
  const out = [el('h3', {class:'m'}, label(m)), el('p', {class:'since'}, `Month ${at + 1} in CII`)];
  if (!j) out.push(el('p', {}, m === '2023-11' ? "No figures: the records for this month repeat October's answers." : 'No usable journal for this month.'));
  else {
    const row = (a, b, c) => { const d = el('div', {class:'f'}); d.append(el('span', {}, a), el('b', {}, b)); if (c) d.append(el('small', {}, c)); out.push(d); };
    SHOW.forEach(([k, n]) => row(n, j[k] ? mk(j[k]) : 'None', `${F.g} average: ${mk(AVG[k][at])}`));
    if (j.sav > 50000 && j.sav > 3 * j.inc) out.push(el('p', {class:'since'}, 'Savings are more than three times income this month. Worth checking against the paper journal.'));
    row('People earning', j.earn == null ? '–' : `${j.earn} of ${j.hh ?? '–'}`, j.earn == null ? 'Household answers for this month are wrong in the records' : null);
    row('Business', j.biz ? 'Yes' : 'None', j.what);
    (here?.ev || []).forEach(e => { const d = el('div', {class:'ev on'}, e.t); if (e.x) d.append(el('small', {}, e.x)); out.push(d); });
    if (j.pay && !here?.ev.some(e => e.t.startsWith('Biggest'))) out.push(el('h3', {}, 'Savings group payout'), el('p', {}, mk(j.pay) + (j.plan ? `. ${j.plan}.` : '')));
    if (j.why) out.push(el('h3', {}, `Is income enough? ${j.sat[0] == null ? '' : `Scored ${j.sat[0]} out of 10`}`), el('blockquote', {}, `“${j.why}.”`));
    const s = SAT.map((n, k) => [n, j.sat[k]]).slice(1).filter(x => x[1] != null); if (s.length) out.push(el('h3', {}, 'Other scores out of 10'), el('p', {}, s.map(([n, v]) => `${n} ${v}`).join(', ')));
  }
  $('box').replaceChildren(...out);
}
function stop(){ clearTimeout(timer); timer = 0; $('play').textContent = 'Play'; }
function play(){
  if (at >= ms.length - 1) at = 0;
  $('play').textContent = 'Pause';
  const go = () => { timer = setTimeout(() => { if (at >= ms.length - 1){ stop(); show(at); } else { show(at + 1); go(); } }, stops.some(s => s.i === at) ? 2600 : 800); };
  go(); show(at);
}
const jump = i => { stop(); show(i); };
$('play').addEventListener('click', () => { if (timer){ stop(); show(at); } else play(); });
$('slide').addEventListener('input', e => jump(+e.target.value));
$('story').addEventListener('click', e => { const b = e.target.closest('button'); if (b){ jump(+b.dataset.i); document.querySelector('.playrow').scrollIntoView({behavior:CALM.matches ? 'auto' : 'smooth'}); } });
const pick = e => { const mark = e.target.closest?.('.mk'); if (mark) return +mark.dataset.i; const r = $('chart').getBoundingClientRect(); return Math.round((e.clientX - r.left - C.L) / ((C.W - C.L - C.R) / C.n)); };
$('chart').addEventListener('click', e => jump(pick(e)));
$('chart').addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && !timer && !e.target.closest('.mk')) { const i = pick(e); if (i !== at) show(i); } });
const turn = d => { const a = [...document.querySelectorAll('.groups button')].map(b => b.dataset.id).filter(id => ALL.find(f => f.id === id).g === F.g); open(a[(a.indexOf(F.id) + d + a.length) % a.length]); };
$('prev').addEventListener('click', () => turn(-1)); $('next').addEventListener('click', () => turn(1));
/* ------------------------------------------------------- private link
   journeys.html#k=<token> or a link already kept by explore.html. */
function lock(why){ $('families').hidden = true; $('locked').hidden = false; if (why) $('lockedText').textContent = why; }
(async () => {
  let token = ''; const k = /[#&]k=([\w-]+)/.exec(location.hash);
  try { token = localStorage.getItem(LINK_KEY) || ''; } catch(_){}
  if (k){ token = k[1]; history.replaceState(null, '', location.pathname); }
  if (!token) return lock();
  try {
    const [r] = await Promise.all([fetch(CONFIG.SUPABASE_URL + '/rest/v1/rpc/family_journeys', {method:'POST', headers:{'Content-Type':'application/json', apikey:CONFIG.SUPABASE_KEY}, body:JSON.stringify({p_token:token})}), load()]);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const raw = await r.json(); if (!raw) return lock("This link isn't active any more. Ask Evan for a new one.");
    if (k) try { localStorage.setItem(LINK_KEY, token); } catch(_){}
    if (!raw.length) return lock('There are no family journals to show yet.');
    ALL = prepare(raw); $('families').hidden = false; $('base').textContent = mLabel(MONEY.base);
    $('latest').textContent = [...new Set(Object.values(LATEST).filter(l => l.length).map(l => `${MON[+l[0].slice(5) - 1]} to ${mLabel(l[l.length-1])}`))].join(' or ');
    groups(); open(location.hash.slice(1));
    new ResizeObserver(() => { if (C && $('chart').clientWidth !== C.W) draw(); }).observe($('chart'));
    window.addEventListener('hashchange', () => open(location.hash.slice(1)));
  } catch(e){ console.error(e); lock('The journals could not be loaded. Check your connection and reload the page.'); }
})();
}
