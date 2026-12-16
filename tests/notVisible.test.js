import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { registry, buildCycleChart, CycleChart, daysToCheck, isDayToCheck } from '../js/index.js';

const rep = registry.get('creighton');
const at = (date) => Date.parse(`${date}T12:00:00Z`) / 1000;
const code = (date, value, frequency) => ({ time: at(date), streamIds: ['body-vulva-mucus-inspect'], type: 'x', content: { source: { key: 'creighton', sourceData: value, ...(frequency ? { annotations: { frequency } } : {}) } } });
const dCode = (value, frequency) => ({ streamIds: ['body-vulva-mucus-inspect'], type: 'x', content: { source: { key: 'creighton', sourceData: value, ...(frequency ? { annotations: { frequency } } : {}) } } });
const dPeak = () => ({ streamIds: ['fertility-cycles-peak-day'], type: 'x', content: null });
const dayOf = (e) => new Date(e.time * 1000).toISOString().slice(0, 10);
const build = (events, days) => buildCycleChart(events, rep, { dayOf, today: '2026-03-31', draftRows: [{ id: 'r', startDate: '2026-03-01', days }] });
const html = (model, props = {}) => renderToStaticMarkup(createElement(CycleChart, { model, ...props }));
const cells = (h) => [...h.matchAll(/<td([^>]*)>(.*?)<\/td>/gs)].map(m => ({ attrs: m[1], body: m[2] }));
const heard = (h) => cells(h).map(c => /<span class="hdsfc-sr"[^>]*>(.*?)<\/span>/s.exec(c.body)[1].replace(/^[^:]*?\s?:\s/, ''));
const seen = (h) => cells(h).map(c => [...c.body.split('<span class="hdsfc-sr"')[0].matchAll(/<svg class="hdsfc-line[^>]*>(?:<text[^>]*>(.*?)<\/text>)?<\/svg>/g)].map(x => x[1] ?? '').filter(Boolean));
const notes = (h) => [...h.matchAll(/<p class="hdsfc-note">(.*?)<\/p>/g)].map(m => m[1]);

/** day 1 peak, day 2 not on the photo (a value given anyway: never read), day 3 the count, day 4 not visible beside her record */
const days = [
  { day: 1, events: [dCode('10KL', 'X1'), dPeak()], state: 'draft' },
  { day: 2, events: [dCode('8C', 'X1')], state: 'not-visible' },
  { day: 3, events: [dCode('0', 'AD')], state: 'draft' },
  { day: 4, events: [], state: 'not-visible' }
];
const model = () => build([code('2026-03-04', '6C', 'X1')], days);

test('not-visible: no value, no relation, no peak, never in the count after the peak', () => {
  const [d1, d2, d3, d4] = model().cycles[0].days;
  assert.deepEqual([d2.draft.state, d2.draft.events, d2.draft.input, d2.draft.code, d2.draft.peak, d2.draft.count, d2.relation], ['not-visible', [], undefined, undefined, undefined, undefined, undefined]);
  assert.equal(d1.draft.peak, 'recorded');
  // the count goes on over the day not seen: day 3 is the second day after the peak, day 2 itself is not counted
  assert.equal(d3.draft.count, 2);
  assert.deepEqual([d4.draft.state, d4.relation, d4.code], ['not-visible', undefined, { code: '6C', frequency: 'X1' }]);
});

test('not-visible: never to check, never a button, not counted in "Next to check"', () => {
  const m = model();
  assert.equal(isDayToCheck({ draft: { state: 'not-visible' } }), false);
  assert.deepEqual(daysToCheck(m).map(t => t.day.day), [1, 3]);
  const h = html(m, { onActivateDay: () => {} });
  assert.deepEqual(cells(h).map(c => c.body.startsWith('<button')), [true, false, true, false]);
  assert.match(h, /Next to check \(2 left\)/);
  // a host that makes every draft a button: still not this one
  assert.deepEqual(cells(html(m, { onActivateDay: () => {}, actionable: (day) => day.draft != null })).map(c => c.body.startsWith('<button')), [true, false, true, false]);
});

test('not-visible: a hatched, empty cell with its label; beside a record, under it; never "not read"', () => {
  const h = html(model());
  const c = cells(h);
  assert.match(c[1].attrs, /class="hdsfc-cell hdsfc-not-visible"/);
  assert.match(c[1].attrs, /data-draft="not-visible"/);
  assert.match(c[1].body, /<span class="hdsfc-stamp"><\/span>/);
  assert.deepEqual(seen(h)[1], ['Not', 'visible', 'on the', 'photo']);
  assert.match(c[1].body, /hdsfc-not-visible-label/);
  // beside her record: her record drawn as it is, the label in a hatched box under it
  assert.match(c[3].attrs, /class="hdsfc-cell"/);
  assert.match(c[3].body, /<span class="hdsfc-stamp"><svg.*hdsfc-draft-part hdsfc-not-visible/s);
  assert.deepEqual(seen(h)[3], ['6C', 'X1', 'Not', 'visible', 'on the', 'photo']);
  assert.deepEqual(heard(h), ['draft 10KL X1, peak day, not saved', 'Not visible on the photo', 'draft 0 AD, day 2 after the peak, not saved', '6C X1; not visible on the photo']);
  assert.doesNotMatch(h, /\?\?|not read/);
  assert.deepEqual(notes(h), ['Dashed, ?: read from the chart, not saved.']);
  const css = readFileSync(new URL('../css/cycle-chart.css', import.meta.url), 'utf8');
  assert.match(css, /\.hdsfc-not-visible \{[^}]*repeating-linear-gradient/);
});

test('not-visible: said in every language', () => {
  const label = (lang) => heard(html(model(), { lang }))[1];
  assert.deepEqual(['en', 'fr', 'es', 'it', 'pt-BR'].map(label), ['Not visible on the photo', 'Non visible sur la photo', 'No visible en la foto', 'Non visibile nella foto', 'Não visível na foto']);
  assert.equal(heard(html(model(), { lang: 'fr' }))[3], '6C X1 ; non visible sur la photo');
});

test('a chart with no not-visible day is drawn as before', () => {
  const h = html(build([], [{ day: 1, events: [], state: 'unread' }]));
  assert.doesNotMatch(h, /not-visible|Not visible/);
});
