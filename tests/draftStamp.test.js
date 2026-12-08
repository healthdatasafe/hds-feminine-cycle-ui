import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { registry, buildCycleChart, CycleChart, daysToCheck, isDayToCheck } from '../js/index.js';

// data-model 4.78.0: a contact proposes the stamp it saw in a box of her paper chart (plan 128 D97)
const rep = registry.get('creighton');
const at = (date) => Date.parse(`${date}T12:00:00Z`) / 1000;
const dayOf = (e) => new Date(e.time * 1000).toISOString().slice(0, 10);
const code = (date, value, frequency) => ({ time: at(date), streamIds: ['body-vulva-mucus-inspect'], type: 'x', content: { source: { key: 'creighton', sourceData: value, ...(frequency ? { annotations: { frequency } } : {}) } } });
const stamp = (date, id) => ({ time: at(date), streamIds: ['fertility-cycles-chart-stamp'], type: 'fertility/chart-stamp-v1', content: { method: 'creighton', stamp: id } });
const dCode = (value, frequency) => ({ streamIds: ['body-vulva-mucus-inspect'], type: 'x', content: { source: { key: 'creighton', sourceData: value, ...(frequency ? { annotations: { frequency } } : {}) } } });
const dStamp = (id) => ({ streamIds: ['fertility-cycles-chart-stamp'], type: 'fertility/chart-stamp-v1', content: { method: 'creighton', stamp: id } });
const build = (recorded, draftEvents) => buildCycleChart(recorded, rep, { dayOf, today: '2026-03-31', draftRows: [{ id: 'r', startDate: '2026-03-01', days: [{ day: 1, events: draftEvents, state: 'draft' }] }] });
const day1 = (recorded, draftEvents) => build(recorded, draftEvents).cycles[0].days[0];
const html = (model, props = {}) => renderToStaticMarkup(createElement(CycleChart, { model, ...props }));

test('a proposed stamp alone never turns a day she already has into a differing one (sameLayer, 0.23.0)', () => {
  // her day with no stamp event, the draft the same code and a stamp: the same, and still to check
  const d = day1([code('2026-03-01', '8C', 'X1')], [dCode('8C', 'X1'), dStamp('white-baby')]);
  assert.equal(d.relation, 'same');
  assert.equal(d.newStamp, true);
  assert.equal(d.draft.stamp.id, 'white-baby');
  assert.equal(isDayToCheck(d), true);
  // a stamp she charted that the draft did not read: the same, nothing new, not to check
  const charted = day1([code('2026-03-01', '8C', 'X1'), stamp('2026-03-01', 'green')], [dCode('8C', 'X1')]);
  assert.deepEqual([charted.relation, charted.newStamp, isDayToCheck(charted)], ['same', undefined, false]);
  // both hold one: compared
  assert.equal(day1([code('2026-03-01', '8C', 'X1'), stamp('2026-03-01', 'green')], [dCode('8C', 'X1'), dStamp('green')]).relation, 'same');
  const other = day1([code('2026-03-01', '8C', 'X1'), stamp('2026-03-01', 'green')], [dCode('8C', 'X1'), dStamp('red')]);
  assert.deepEqual([other.relation, other.newStamp], ['differs', undefined]);
  // her stamp alone, the draft's stamp alone
  assert.equal(day1([stamp('2026-03-01', 'red')], [dStamp('red')]).relation, 'same');
  assert.equal(day1([stamp('2026-03-01', 'red')], [dStamp('green')]).relation, 'differs');
  // a code that differs still differs, the new stamp said too
  const code2 = day1([code('2026-03-01', '8C', 'X1')], [dCode('10KL', 'X1'), dStamp('white-baby')]);
  assert.deepEqual([code2.relation, code2.newStamp, isDayToCheck(code2)], ['differs', true, true]);
  // no record: no relation, as before
  assert.deepEqual([day1([], [dStamp('red')]).relation, day1([], [dStamp('red')]).newStamp], [undefined, undefined]);
  assert.deepEqual(daysToCheck(build([code('2026-03-01', '8C', 'X1')], [dCode('8C', 'X1'), dStamp('green')])).map(t => t.day.day), [1]);
});

test('the draft\'s stamp is seen as a swatch beside her record, and heard by its name (0.23.0)', () => {
  const same = html(build([code('2026-03-01', '8C', 'X1')], [dCode('8C', 'X1'), dStamp('white-baby')]));
  const cell = /<td[^>]*>(.*?)<\/td>/s.exec(same)[1];
  assert.match(cell, /✓.*hdsfc-draft-part.*<span class="hdsfc-draft-stamp" data-stamp-id="white-baby"><svg/s);
  assert.match(cell, /<span class="hdsfc-sr">Day 1, March 1, 2026: 8C X1, already recorded, same; draft stamp White with a baby, not saved<\/span>/);
  assert.match(same, /Dashed, \?: read from the chart, not saved\./);
  assert.match(same, /✓: already recorded, the same\./);
  const differs = html(build([code('2026-03-01', '8C', 'X1')], [dCode('10KL', 'X1'), dStamp('green')]));
  assert.match(/<td[^>]*>(.*?)<\/td>/s.exec(differs)[1], /≠.*<span class="hdsfc-draft-stamp" data-stamp-id="green"><svg/s);
  // no stamp in the draft: no swatch
  assert.doesNotMatch(html(build([code('2026-03-01', '8C', 'X1')], [dCode('10KL', 'X1')])), /hdsfc-draft-stamp/);
  // the same with no new stamp draws no draft part
  assert.doesNotMatch(html(build([code('2026-03-01', '8C', 'X1')], [dCode('8C', 'X1')])), /hdsfc-draft-part/);
  const css = readFileSync(new URL('../css/cycle-chart.css', import.meta.url), 'utf8');
  assert.match(css, /\.hdsfc-draft-stamp \{/);
});

test('draftMarks none: the swatch stays, the "?" goes', () => {
  const h = html(build([code('2026-03-01', '8C', 'X1')], [dCode('8C', 'X1'), dStamp('red')]), { draftMarks: 'none' });
  assert.match(h, /hdsfc-draft-stamp/);
  assert.doesNotMatch(/<td[^>]*>(.*?)<span class="hdsfc-sr"/s.exec(h)[1], />\?<\/text>/);
});
