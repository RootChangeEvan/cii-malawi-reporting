// Run: node --test supabase/functions/cii-explore/figures.test.mjs
// Checks that the lookups give the same numbers as the pages (cii-core.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {INDICATORS, combine, lookup, makeData} from './figures.js';

const root = new URL('../../../', import.meta.url);
const read = f => JSON.parse(fs.readFileSync(new URL(f, root)));
const history = read('data/history-2023-2025.json'), prices = read('data/prices.json');
const d = makeData(history, prices);

// cii-core.js as a page would run it, with the database call switched off
const ctx = vm.createContext({location: {search: ''}, URLSearchParams, console,
  fetch: async f => { if (String(f).startsWith('http')) throw new Error('offline'); return {json: async () => read(f)}; }});
vm.runInContext(fs.readFileSync(new URL('cii-core.js', root), 'utf8') + '\nglobalThis.core = {load, combine, IND, MONEY, rows: () => ROWS};', ctx);
await ctx.core.load();

test('same indicators and price base as the pages', () => {
  assert.deepEqual(Object.keys(INDICATORS), [...ctx.core.IND].map(i => i.k));
  for (const i of ctx.core.IND) assert.equal(INDICATORS[i.k].label, i.label);
  assert.equal(d.base, ctx.core.MONEY.base);
});
test('same value for every indicator, cohort, month and money view', () => {
  let n = 0;
  for (const [mine, theirs] of [['real', 'real'], ['actual', 'nominal'], ['usd', 'usd']]){
    ctx.core.MONEY.mode = theirs;
    for (const ind of ctx.core.IND) for (const c of [1, 2, 3]) for (const m of new Set(d.rows.map(r => r.month))){
      const pick = r => r.cohort === c && r.month === m;
      const a = combine(d, d.rows.filter(pick), ind.k, mine), b = ctx.core.combine(ctx.core.rows().filter(pick), ind);
      if (b == null) assert.equal(a, null); else { assert.ok(Math.abs(a - b) < 1e-6, `${ind.k} cohort ${c} ${m} ${mine}: ${a} vs ${b}`); n++; }
    }
  }
  assert.ok(n > 1000);
});
test('the Overview headline: Cohort 2 against Cohort 3, June to August 2025', () => {
  const r = lookup(d, 'compare_groups', {indicator: 'avg_income', cohorts: [2, 3], from: '2025-06', to: '2025-08', money: 'actual', compared_with: 'Cohort 3'});
  assert.equal(r.rows[0].percent_vs_compared, 50);
});
test('first against latest months, by group', () => {
  const r = lookup(d, 'compare_over_time', {indicator: 'debt_burden', by: 'group', groups: ['Tizidalire'], first_and_latest_months: 3});
  assert.deepEqual([Math.round(r.rows[0].before), Math.round(r.rows[0].after)], [146, 61]);
});
test('Namahiya, with no debt amount, is left out and said so', () => {
  const r = lookup(d, 'compare_over_time', {indicator: 'debt_burden', cohorts: [3], before_from: '2025-06', after_from: '2025-08'});
  assert.match(r.rows[0].note, /1 of 4 groups left out/);
});
test('a month with too few journals does not count', () => {
  const live = (families, extra = {}) => ['Chapola', 'Namahiya', 'Semani', 'Sonkho'].map(g => ({source: 'journals', cohort: 3, group_name: g, month: '2025-09-01', families, roster: 12, avg_income: 50000, ...extra}));
  assert.equal(makeData(history, prices, live(4)).rows.some(r => r.month === '2025-09'), false);
  assert.equal(makeData(history, prices, live(12).slice(1)).rows.some(r => r.month === '2025-09'), false);
  assert.equal(makeData(history, prices, live(12)).rows.filter(r => r.month === '2025-09').length, 4);
});
test('mistakes come back as text', () => {
  assert.match(lookup(d, 'figures_by_month', {indicator: 'nope'}).error, /Unknown indicator/);
  assert.match(lookup(d, 'figures_by_month', {indicator: 'avg_income', groups: ['Nowhere']}).error, /Unknown group/);
});
