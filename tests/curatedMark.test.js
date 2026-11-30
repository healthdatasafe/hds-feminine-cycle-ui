import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { registry, buildCycleChart, CycleChart, isCuratedDay, CURATED_MARK } from '../js/index.js';

// a day a contact corrected (data-model 4.59.0 clientData.hdsCuration), B-2026-11-30-4
const rep = registry.get('creighton');
const ev = (item, date, content, extra = {}) => ({ time: Date.parse(`${date}T12:00:00Z`) / 1000, streamIds: [item], type: 'x', content, ...extra });
const dayOf = (e) => new Date(e.time * 1000).toISOString().slice(0, 10);
const CURATION = { activity: 'correct', role: 'health-educator', appliedBy: 'curator' };
const events = [
  ev('fertility-cycles-start', '2026-03-01', null),
  ev('body-vulva-bleeding', '2026-03-02', 0.35, { clientData: { hdsCuration: CURATION } }),
  ev('body-vulva-bleeding', '2026-03-03', 0.35)
];
const model = buildCycleChart(events, rep, { dayOf, today: '2026-03-04' });
const html = (props = {}) => renderToStaticMarkup(createElement(CycleChart, { model, ...props }));

test('isCuratedDay: a day with a record a contact corrected', () => {
  const days = model.cycles[0].days;
  assert.equal(isCuratedDay(days.find(d => d.date === '2026-03-02')), true);
  assert.equal(isCuratedDay(days.find(d => d.date === '2026-03-03')), false);
});

test('a delegate\'s confirm (data-model 4.63.0) is not a correction; an unknown activity is one only when it changed a field', () => {
  const day = (hdsCuration) => ({ events: [{ clientData: { hdsCuration } }] });
  assert.equal(isCuratedDay(day({ activity: 'confirm', role: 'other', appliedBy: 'curator', changed: [] })), false);
  assert.equal(isCuratedDay(day({ activity: 'correct', changed: ['content'] })), true);
  assert.equal(isCuratedDay(day({ activity: 'amend', changed: ['content'] })), true);
  assert.equal(isCuratedDay(day({ activity: 'verify', changed: [] })), false);
  assert.equal(isCuratedDay(day('x')), false);
  const confirmed = buildCycleChart([...events.slice(0, 1), ev('body-vulva-bleeding', '2026-03-02', 0.35, { clientData: { hdsCuration: { activity: 'confirm', role: 'other', appliedBy: 'curator', changed: [] } } })], rep, { dayOf, today: '2026-03-04' });
  const h = renderToStaticMarkup(createElement(CycleChart, { model: confirmed, markCurated: true }));
  assert.ok(!h.includes(CURATED_MARK));
  assert.ok(!h.includes('corrected by your contact'));
});

test('off by default: no mark, nothing said, no note', () => {
  const h = html();
  assert.ok(!h.includes(CURATED_MARK));
  assert.ok(!h.includes('corrected by your contact'));
});

test('markCurated: the mark in the day, said with the day, a note under the chart', () => {
  const h = html({ markCurated: true });
  assert.equal([...h.matchAll(new RegExp(`>${CURATED_MARK}<`, 'g'))].length, 1, 'one day marked');
  assert.match(h, /Day 2, March 2, 2026[^<]*corrected by your contact/);
  assert.ok(!/Day 3, March 3, 2026[^<]*corrected by your contact/.test(h));
  assert.ok(h.includes(`${CURATED_MARK}: a record corrected by your contact.`));
  assert.ok(renderToStaticMarkup(createElement(CycleChart, { model, markCurated: true, lang: 'fr' })).includes('corrigé par votre contact'));
});
