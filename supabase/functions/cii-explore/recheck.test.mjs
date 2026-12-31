// Run: node --test supabase/functions/cii-explore/recheck.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {lookup, makeData} from './figures.js';
import {batches, cleanCheck, needsLook, snapshot, whatsNew} from './recheck.js';

const read = f => JSON.parse(fs.readFileSync(new URL('../../../data/' + f, import.meta.url)));
const history = read('history-2023-2025.json'), prices = read('prices.json');
const live = (families, income = 50000, groups = ['Chapola', 'Namahiya', 'Semani', 'Sonkho']) => groups.map(g => ({source: 'journals', cohort: 3, group_name: g, month: '2025-09-01', families, roster: 12, avg_income: income, avg_savings: 9000, families_with_debt: families / 2, avg_debt: 20000}));
const at = rows => makeData(history, prices, rows), start = snapshot(at([]));

test('nothing new when the figures are the same', () => assert.deepEqual(whatsNew(start, snapshot(at([]))), []));
test('a new month counts once most families in every group have reported', () => {
  assert.deepEqual(whatsNew(start, snapshot(at(live(4)))), []);
  assert.deepEqual(whatsNew(start, snapshot(at(live(12).slice(1)))), []);
  assert.deepEqual(whatsNew(start, snapshot(at(live(10)))), [{cohort: 3, month: '2025-09', why: 'new'}]);
});
test('late journals for a checked month matter only if the figures clearly move', () => {
  const seen = snapshot(at(live(10)));
  assert.deepEqual(whatsNew(seen, snapshot(at(live(12, 52000)))), []);
  assert.deepEqual(whatsNew(seen, snapshot(at(live(12, 60000)))), [{cohort: 3, month: '2025-09', why: 'changed'}]);
});
test('a verdict must rest on figures that reach the new months', () => {
  const d = at(live(12)), fresh = [{cohort: 3, month: '2025-09', why: 'new'}];
  const old = lookup(d, 'compare_over_time', {indicator: 'avg_income', before_from: '2025-06', after_from: '2025-08', cohorts: [3]});
  const now = lookup(d, 'compare_over_time', {indicator: 'avg_income', before_from: '2025-06', after_from: '2025-09', cohorts: [3]});
  const say = o => cleanCheck({no: 1, verdict: 'holds', why: 'Same.', ...o}, [1], [old, now], fresh);
  assert.match(say({based_on: []}).error, /Look up/);
  assert.match(say({based_on: [1]}).error, /reach the new months/);
  assert.equal(say({based_on: [2]}).verdict, 'holds');
  assert.equal(say({verdict: 'cant_tell', based_on: []}).verdict, 'cant_tell');
  assert.match(say({no: 9, based_on: [2]}).error, /not one of/);
  assert.equal(say({based_on: [2], suggested: {title: 'a', found: 'b', evidence: 'c'}}).suggested, null);
});
test('only an unsettled doubt needs a person', () => {
  assert.equal(needsLook({recheck: {verdict: 'fails'}}), true);
  assert.equal(needsLook({recheck: {verdict: 'fails', decided: '2026-01-01'}}), false);
  assert.equal(needsLook({recheck: {verdict: 'holds'}}), false);
  assert.equal(needsLook({recheck: null}), false);
});
test('batches', () => assert.deepEqual(batches([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]));
