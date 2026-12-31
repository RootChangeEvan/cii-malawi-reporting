// Run: node --test supabase/functions/cii-explore/families.test.mjs   (made-up families only)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {makeData} from './figures.js';
import {answerCounts, familyLookup, makeFamilies, METRICS, TRAITS} from './families.js';

const read = f => JSON.parse(fs.readFileSync(new URL('../../../data/' + f, import.meta.url)));
const d = makeData(read('history-2023-2025.json'), read('prices.json'));
const MONTHS = ['2023-06', '2023-07', '2023-08', '2023-09', '2023-10', '2023-12', '2024-06', '2024-07'];
// 12 families with a business whose income doubles, 9 without whose income stays, 3 on and off
const rows = Array.from({length: 24}, (_, i) => MONTHS.map((month, k) => ({fam: i + 1, cohort: 1, group: i % 2 ? 'Tadala' : 'Matiti', month, income: 1000 * (i < 12 && k >= 5 ? 20 : 10) + i,
  savings: 100, debt: i % 2 ? 500 : 0, debt_types: i % 2 ? ['vsl'] : [], saves_group: true, saves_home: false, has_business: i < 12 || (i >= 21 && k % 2 === 0), earners: 1, size: 4, dependants: 2, working_age: 2, secondary: false, woman_alone: false, inc_business: 5, inc_casual: 1}))).flat();
const F = makeFamilies(rows, d);

test('counts who went up and measures the typical change', () => {
  const r = familyLookup(F, 'compare_families', {metric: 'income', split_by: ['business'], money: 'actual'});
  const biz = r.rows.find(x => x.name === 'Business in most months');
  assert.deepEqual([biz.families, biz.typical_change, biz.went_up, biz.went_down], [12, 100, 12, 0]);
  assert.equal(r.rows.find(x => x.name === 'Business rarely or never').went_up, 0);
  assert.ok(r.by_chance_percent <= 1);
});
test('a set of fewer than 5 families is never shown', () => {
  const r = familyLookup(F, 'compare_families', {metric: 'income', split_by: ['business']});
  assert.ok(!r.rows.some(x => x.name === 'Business in some months'));
  assert.match(r.note, /Not shown.*Business in some months/);
  const small = makeFamilies(rows.filter(x => x.fam <= 4), d);
  for (const [n, i] of [['compare_families', {metric: 'income', split_by: ['cohort']}], ['spread_of_families', {metric: 'income', from: '2023-06'}], ['share_of_families', {what: 'has_business'}]]) assert.ok(familyLookup(small, n, i).error);
  assert.equal(answerCounts('goals', ['house'], {groups: [{cohort: 1, group: 'Tadala', families_answering: 12, families_mentioning: 3}]}).rows[0].families_mentioning, 'fewer than 5');
});
test('every metric and trait runs, and nothing returned identifies a family', () => {
  for (const metric of Object.keys(METRICS)) for (const t of Object.keys(TRAITS)){ const r = familyLookup(F, 'compare_families', {metric, split_by: [t]}); (r.rows ?? []).forEach(x => assert.ok(x.families >= 5)); assert.ok(!('fam' in r)); }
});
test('a difference made by chance is reported as chance', () => {
  const r = familyLookup(F, 'compare_families', {metric: 'income', split_by: ['group'], money: 'actual'});
  assert.ok(r.by_chance_percent > 20);
});
test('mistakes come back as text', () => {
  assert.match(familyLookup(F, 'compare_families', {metric: 'x', split_by: ['group']}).error, /Unknown metric/);
  assert.match(familyLookup(F, 'compare_families', {metric: 'income', split_by: ['constructor']}).error, /split_by/);
  assert.match(familyLookup(F, 'spread_of_families', {metric: 'income'}).error, /from and to/);
});
