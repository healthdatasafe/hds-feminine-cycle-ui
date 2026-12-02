import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { registry, buildCycleChart, CycleChart } from '../js/index.js';

const rep = registry.get('creighton');
const at = (date) => Date.parse(`${date}T12:00:00Z`) / 1000;
const ev = (item, date, content) => ({ time: at(date), streamIds: [item], type: 'x', content });
const code = (date, value, frequency) => ev('body-vulva-mucus-inspect', date, { source: { key: 'creighton', sourceData: value, ...(frequency ? { annotations: { frequency } } : {}) } });
const dCode = (value, frequency) => ({ streamIds: ['body-vulva-mucus-inspect'], type: 'x', content: { source: { key: 'creighton', sourceData: value, ...(frequency ? { annotations: { frequency } } : {}) } } });
const dFlow = (value) => ({ streamIds: ['body-vulva-bleeding'], type: 'x', content: value });
const dayOf = (e) => new Date(e.time * 1000).toISOString().slice(0, 10);
const html = (model, props = {}) => renderToStaticMarkup(createElement(CycleChart, { model, ...props }));
const cells = (h) => [...h.matchAll(/<td([^>]*)>(.*?)<\/td>/gs)].map(m => ({ attrs: m[1], body: m[2] }));
const heard = (h) => cells(h).map(c => /<span class="hdsfc-sr"[^>]*>(.*?)<\/span>/s.exec(c.body)[1]);
const seen = (h) => cells(h).map(c => [...c.body.split('<span class="hdsfc-sr"')[0].matchAll(/<svg class="hdsfc-line[^>]*>(?:<text[^>]*>(.*?)<\/text>)?<\/svg>/g)].map(x => x[1] ?? '').filter(Boolean));
const notes = (h) => [...h.matchAll(/<p class="hdsfc-note">(.*?)<\/p>/g)].map(m => m[1]);
const plain = (h) => cells(h).map(c => /data-stamp="plain"/.test(c.attrs));

/** the row of every state (as tests/cycleChartDraft.test.js) */
const recorded = [code('2026-03-04', '10KL', 'X1'), code('2026-03-05', '8C', 'X1'), code('2026-03-06', '0', 'AD'), code('2026-03-08', '8C', 'X1')];
const row = {
  id: 'r',
  startDate: '2026-03-01',
  days: [
    { day: 1, events: [dCode('8C', 'X1')], state: 'draft' },
    { day: 2, events: [dCode('6C')], state: 'unread' },
    { day: 3, events: [dFlow(0.35), dCode('6C')], state: 'incomplete' },
    { day: 4, events: [dCode('10KL', 'X1')], state: 'edited' },
    { day: 5, events: [dCode('10KL', 'X1')], state: 'draft' },
    { day: 6, events: [], state: 'unread' },
    { day: 8, events: [dCode('8C', 'X1')], state: 'draft' }
  ]
};
const model = () => buildCycleChart(recorded, rep, { dayOf, today: '2026-03-31', draftRows: [row] });
/** she settled day 1 and day 3 */
const checking = { onActivateDay: () => {}, actionable: (day) => day.draft != null, toCheck: (day) => ![1, 3].includes(day.day) };

test('draftMarks default: every mark of a draft, the stamps hatched, the notes as before', () => {
  for (const h of [html(model()), html(model(), { draftMarks: 'default' })]) {
    assert.deepEqual(seen(h), [['8C', 'X1', '?'], ['??'], ['L', '6C', '?…'], ['10KL', 'X1', '✓✎'], ['8C', 'X1', '≠', '10KL', 'X1', '?'], ['0', 'AD', '??'], [], ['8C', 'X1', '✓']]);
    assert.deepEqual(notes(h), [
      'Dashed, ?: read from the chart, not saved.', '??: written on the chart, not read.', '…: part of it not read.', '✎: corrected by you.',
      '✓: already recorded, the same.', '≠: recorded otherwise; the draft is written under the record.'
    ]);
  }
  // a settled day keeps its hatching unless the host asks
  assert.deepEqual(plain(html(model(), checking)), Array(8).fill(false));
  assert.deepEqual(plain(html(model(), { ...checking, draftMarks: 'default' })), Array(8).fill(false));
});

test('draftMarks none: no "?" (nor the "…" after it), "??", "≠" and "✓✎" stay; heard the same', () => {
  const h = html(model(), { draftMarks: 'none' });
  assert.deepEqual(seen(h), [['8C', 'X1'], ['??'], ['L', '6C'], ['10KL', 'X1', '✓✎'], ['8C', 'X1', '≠', '10KL', 'X1'], ['0', 'AD', '??'], [], ['8C', 'X1', '✓']]);
  assert.doesNotMatch(h.replaceAll('??', ''), /<text[^>]*>\?/);
  assert.deepEqual(heard(h), heard(html(model())));
  // the dashed outline stays
  assert.deepEqual(cells(h).map(c => /data-draft="(\w+)"/.exec(c.attrs)?.[1]), ['draft', 'unread', 'incomplete', undefined, undefined, undefined, undefined, undefined]);
  assert.match(cells(h)[4].body, /hdsfc-draft-part/);
});

test('draftMarks none: the notes no longer explain "?" nor a "…" that is not drawn', () => {
  const h = html(model(), { draftMarks: 'none' });
  assert.deepEqual(notes(h), [
    'Dashed: read from the chart, not saved.', '??: written on the chart, not read.', '✎: corrected by you.',
    '✓: already recorded, the same.', '≠: recorded otherwise; the draft is written under the record.'
  ]);
  assert.equal(notes(html(model(), { draftMarks: 'none', lang: 'fr' }))[0], 'En pointillé : lu sur le tableau, non enregistré.');
});

test('draftMarks none: a draft alone she settled has its stamp plain; one still to check stays hatched', () => {
  const h = html(model(), { ...checking, draftMarks: 'none' });
  assert.deepEqual(plain(h), [true, false, true, false, false, false, false, false]);
  // nothing settled: every stamp hatched
  assert.deepEqual(plain(html(model(), { onActivateDay: () => {}, draftMarks: 'none' })), Array(8).fill(false));
  const css = readFileSync(new URL('../css/cycle-chart.css', import.meta.url), 'utf8');
  assert.match(css, /\.hdsfc-cell\[data-draft\] \.hdsfc-stamp::after \{[^}]*repeating-linear-gradient/);
  assert.match(css, /\.hdsfc-cell\[data-draft\]\[data-stamp="plain"\] \.hdsfc-stamp::after \{ display: none; \}/);
});
