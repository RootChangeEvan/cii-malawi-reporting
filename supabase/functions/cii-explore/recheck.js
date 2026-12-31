// Deciding when the insights need another look, and what counts as a usable
// result. Plain sums only: index.ts talks to the database and to Claude.
import { combine } from './figures.js';

export const VERDICTS = ['holds', 'weaker', 'fails', 'cant_tell'];
const MOVED = 0.1;   // a month already checked counts as changed when a main figure moves by a tenth
const MAIN = {income: 'avg_income', savings: 'avg_savings', debt: 'debt_burden'};

/* The main figures for every cohort and month that counts, as reported. */
export function snapshot(d){
  const seen = {};
  for (const r of d.rows) (seen[`${r.cohort}|${r.month}`] ??= []).push(r);
  for (const k in seen){
    const rows = seen[k], o = {families: rows.reduce((s, r) => s + (r.families || 0), 0)};
    for (const m in MAIN){ const v = combine(d, rows, MAIN[m], 'actual'); o[m] = v == null ? null : Math.round(v * 10) / 10; }
    seen[k] = o;
  }
  return seen;
}
/* What is in `now` that was not there, or was clearly different, last time. */
export function whatsNew(before, now){
  const out = [];
  for (const k of Object.keys(now)){
    const [cohort, month] = k.split('|'), a = before[k], b = now[k];
    if (!a) out.push({cohort: +cohort, month, why: 'new'});
    else if (Object.keys(MAIN).some(m => (a[m] == null) !== (b[m] == null) || (a[m] != null && Math.abs(b[m] - a[m]) > MOVED * Math.abs(a[m])))) out.push({cohort: +cohort, month, why: 'changed'});
  }
  return out.sort((x, y) => x.cohort - y.cohort || (x.month < y.month ? -1 : 1));
}
export const batches = (xs, size) => Array.from({length: Math.ceil(xs.length / size)}, (_, i) => xs.slice(i * size, i * size + size));

/* Check one result from Claude. Returns the clean result, or {error} it can act on.
   A verdict has to rest on a lookup that reaches the new months. */
export function cleanCheck(input, wanted, figures, fresh){
  const no = Number(input?.no), text = (v, n) => String(v ?? '').trim().slice(0, n);
  if (!wanted.includes(no)) return {error: `Insight ${input?.no} is not one of the insights to check here.`};
  if (!VERDICTS.includes(input.verdict)) return {error: `verdict must be one of: ${VERDICTS.join(', ')}`};
  const why = text(input.why, 800); if (!why) return {error: 'Say why, in one or two sentences.'};
  const used = [...new Set(Array.isArray(input.based_on) ? input.based_on.map(Number) : [])].map(n => figures[n - 1]).filter(Boolean);
  if (input.verdict !== 'cant_tell'){
    const from = fresh.map(f => f.month).sort()[0];
    const reaches = f => (JSON.stringify({...f, unit: ''})   // the unit names the price base, which moves by itself
      .match(/\b\d{4}-\d{2}\b/g) ?? []).some(m => m >= from);
    if (!used.length) return {error: 'Look up the figures first and give their lookup numbers in based_on.'};
    if (!used.some(reaches)) return {error: `None of those lookups reach the new months (from ${from}). Look again, or use cant_tell.`};
  }
  const s = input.suggested, flagged = input.verdict === 'weaker' || input.verdict === 'fails';
  const suggested = flagged && s && text(s.title, 160) && text(s.found, 2000) && text(s.evidence, 2000) ? {title: text(s.title, 160), found: text(s.found, 2000), evidence: text(s.evidence, 2000)} : null;
  return {no, verdict: input.verdict, why, suggested, figures: used};
}
/* A doubt that still needs a person. */
export const needsLook = i => !!i.recheck && !i.recheck.decided && ['weaker', 'fails'].includes(i.recheck.verdict);
