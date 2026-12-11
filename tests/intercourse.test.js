import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { registry, buildCycleChart, CycleChart, daysToCheck, isDayToCheck, INTERCOURSE_ITEM, INTERCOURSE_LETTER } from '../js/index.js';

// plan 128 D118: the Creighton "I" (intercourse), proposed by the Reader as one more part of a box
const rep = registry.get('creighton');
const at = (date) => Date.parse(`${date}T12:00:00Z`) / 1000;
const dayOf = (e) => new Date(e.time * 1000).toISOString().slice(0, 10);
const mucus = (value, frequency) => ({ source: { key: 'creighton', sourceData: value, ...(frequency ? { annotations: { frequency } } : {}) } });
const code = (date, value, frequency) => ({ time: at(date), streamIds: ['body-vulva-mucus-inspect'], type: 'x', content: mucus(value, frequency) });
const sex = (date, content = 'unspecified') => ({ time: at(date), streamIds: [INTERCOURSE_ITEM], type: 'reproductive-sexuality/detailed', content });
const dCode = (value, frequency) => ({ streamIds: ['body-vulva-mucus-inspect'], type: 'x', content: mucus(value, frequency) });
const dSex = () => ({ streamIds: [INTERCOURSE_ITEM], type: 'reproductive-sexuality/detailed', content: 'unspecified' });
const dStamp = (id) => ({ streamIds: ['fertility-cycles-chart-stamp'], type: 'fertility/chart-stamp-v1', content: { method: 'creighton', stamp: id } });
const build = (recorded, draftEvents, state = 'draft') => buildCycleChart(recorded, rep, { dayOf, today: '2026-03-31', draftRows: [{ id: 'r', startDate: '2026-03-01', days: [{ day: 1, events: draftEvents, state }] }] });
const day1 = (recorded, draftEvents, state) => build(recorded, draftEvents, state).cycles[0].days[0];
const html = (model, props = {}) => renderToStaticMarkup(createElement(CycleChart, { model, ...props }));
const cell = (h) => /<td([^>]*)>(.*?)<\/td>/s.exec(h);
const seen = (h) => [...cell(h)[2].split('<span class="hdsfc-sr"')[0].matchAll(/<svg class="hdsfc-line[^>]*>(?:<text[^>]*>(.*?)<\/text>)?<\/svg>/g)].map(x => x[1] ?? '').filter(Boolean);
const heard = (h) => /<span class="hdsfc-sr">([^<]*)<\/span>/.exec(cell(h)[2])[1].replace(/^[^:]*?\s?:\s/, '');

test('her own intercourse is charted: the I after the codes, said, explained under the chart', () => {
  assert.equal(INTERCOURSE_LETTER, 'I');
  const m = buildCycleChart([code('2026-03-02', '8C', 'X1'), sex('2026-03-02', 'condom'), sex('2026-03-03')], rep, { dayOf, today: '2026-03-31', rows: [{ startDate: '2026-03-01' }] });
  const [d1, d2, d3] = m.cycles[0].days;
  assert.deepEqual([d1.intercourse, d2.intercourse, d3.intercourse], [undefined, true, true]);
  // the I alone draws no stamp
  assert.equal(d3.input, undefined);
  assert.equal(m.unplaced.length, 0);
  const h = html(m);
  const cells = [...h.matchAll(/<td[^>]*>(.*?)<\/td>/gs)].map(c => c[1]);
  assert.match(cells[1], /8C.*X1.*hdsfc-intercourse[^>]*>.*>I<\/text>/s);
  assert.match(cells[1], /<span class="hdsfc-sr">Day 2, March 2, 2026: 8C X1, intercourse<\/span>/);
  assert.match(cells[2], /<span class="hdsfc-sr">Day 3, March 3, 2026: intercourse<\/span>/);
  assert.match(h, /<p class="hdsfc-note">I: intercourse\.<\/p>/);
  assert.match(html(m, { lang: 'fr' }), /I : rapport sexuel\./);
  // an I outside the rows is counted as any record
  const out = buildCycleChart([sex('2026-02-01')], rep, { dayOf, today: '2026-03-31', rows: [{ startDate: '2026-03-01' }] });
  assert.deepEqual(out.unplaced.map(u => u.reason), ['outside-rows']);
});

test('a proposed I never makes a day she has differ: newIntercourse, still to check', () => {
  // the same code, the draft adds an I
  const d = day1([code('2026-03-01', '8C', 'X1')], [dCode('8C', 'X1'), dSex()]);
  assert.deepEqual([d.relation, d.newIntercourse, d.newStamp, d.draft.intercourse, isDayToCheck(d)], ['same', true, undefined, true, true]);
  assert.deepEqual(daysToCheck(build([code('2026-03-01', '8C', 'X1')], [dCode('8C', 'X1'), dSex()])).map(t => t.day.day), [1]);
  // she has the I too: the same, nothing new, not to check
  const both = day1([code('2026-03-01', '8C', 'X1'), sex('2026-03-01')], [dCode('8C', 'X1'), dSex()]);
  assert.deepEqual([both.relation, both.newIntercourse, isDayToCheck(both)], ['same', undefined, false]);
  // her I, none in the draft: the same (the I is not compared)
  const hers = day1([code('2026-03-01', '8C', 'X1'), sex('2026-03-01')], [dCode('8C', 'X1')]);
  assert.deepEqual([hers.relation, hers.newIntercourse, isDayToCheck(hers)], ['same', undefined, false]);
  // a code that differs: differs, the new I said too
  const other = day1([code('2026-03-01', '8C', 'X1')], [dCode('10KL', 'X1'), dSex()]);
  assert.deepEqual([other.relation, other.newIntercourse], ['differs', true]);
  // a stamp and an I added
  const stamped = day1([code('2026-03-01', '8C', 'X1')], [dCode('8C', 'X1'), dStamp('white-baby'), dSex()]);
  assert.deepEqual([stamped.relation, stamped.newStamp, stamped.newIntercourse], ['same', true, true]);
});

test('a day she recorded only an I on has no relation: the draft is drawn as on a day with nothing recorded', () => {
  const d = day1([sex('2026-03-01')], [dCode('8C', 'X1'), dSex()]);
  assert.deepEqual([d.relation, d.newIntercourse, d.intercourse, isDayToCheck(d)], [undefined, undefined, true, true]);
  const h = html(build([sex('2026-03-01')], [dCode('8C', 'X1'), dSex()]));
  assert.match(cell(h)[1], /data-draft="draft"/);
  assert.deepEqual(seen(h), ['8C', 'X1', 'I', '?']);
  assert.equal(heard(h), 'recorded intercourse, draft 8C X1, intercourse, not saved');
  // her I, none read: her I still drawn in the draft's cell
  const without = html(build([sex('2026-03-01')], [dCode('8C', 'X1')]));
  assert.deepEqual(seen(without), ['8C', 'X1', 'I', '?']);
  assert.equal(heard(without), 'recorded intercourse, draft 8C X1, not saved');
  // not read
  const unread = html(build([sex('2026-03-01')], [], 'unread'));
  assert.deepEqual(seen(unread), ['I', '??']);
  assert.equal(heard(unread), 'intercourse; on the chart, something written that was not read');
  // nothing recorded: the draft's I in its cell
  const alone = html(build([], [dCode('0', 'AD'), dSex()]));
  assert.deepEqual(seen(alone), ['0', 'AD', 'I', '?']);
  assert.equal(heard(alone), 'draft 0 AD, intercourse, not saved');
});

test('the draft\'s I is drawn as a draft part under "✓" on a newIntercourse day, and under "≠" with the draft', () => {
  const same = html(build([code('2026-03-01', '8C', 'X1')], [dCode('8C', 'X1'), dSex()]));
  assert.match(cell(same)[2], /✓.*hdsfc-draft-part.*hdsfc-intercourse[^>]*>.*>I<\/text>/s);
  assert.deepEqual(seen(same), ['8C', 'X1', '✓', 'I', '?']);
  assert.equal(heard(same), '8C X1, already recorded, same; draft intercourse, not saved');
  assert.match(same, /Dashed, \?: read from the chart, not saved\./);
  // with a new stamp too: one draft part
  const stamped = html(build([code('2026-03-01', '8C', 'X1')], [dCode('8C', 'X1'), dStamp('white-baby'), dSex()]));
  assert.equal((cell(stamped)[2].match(/hdsfc-draft-part/g) ?? []).length, 1);
  assert.match(cell(stamped)[2], /hdsfc-draft-stamp.*hdsfc-intercourse/s);
  assert.equal(heard(stamped), '8C X1, already recorded, same; draft stamp charted: White with a baby, intercourse, not saved');
  // the I she has: hers drawn, no draft part
  const both = html(build([code('2026-03-01', '8C', 'X1'), sex('2026-03-01')], [dCode('8C', 'X1'), dSex()]));
  assert.doesNotMatch(cell(both)[2], /hdsfc-draft-part/);
  assert.deepEqual(seen(both), ['8C', 'X1', 'I', '✓']);
  assert.equal(heard(both), '8C X1, intercourse, already recorded, same');
  // differs: the draft written with its I
  const differs = html(build([code('2026-03-01', '8C', 'X1')], [dCode('10KL', 'X1'), dSex()]));
  assert.deepEqual(seen(differs), ['8C', 'X1', '≠', '10KL', 'X1', 'I', '?']);
  assert.equal(heard(differs), 'recorded 8C X1, draft 10KL X1, intercourse, not saved');
  // draftMarks none: the I stays, the "?" goes
  assert.deepEqual(seen(html(build([code('2026-03-01', '8C', 'X1')], [dCode('8C', 'X1'), dSex()]), { draftMarks: 'none' })), ['8C', 'X1', '✓', 'I']);
});
