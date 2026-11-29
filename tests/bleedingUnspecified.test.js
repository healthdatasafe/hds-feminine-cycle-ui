import { test } from 'node:test';
import assert from 'node:assert/strict';
import { composeCellInput, registry, bleedingBandOf, BLEEDING_UNSPECIFIED_VALUE, BLEEDING_UNSPECIFIED_BAND } from '../js/index.js';

// data-model 4.58.0: body-vulva-bleeding option 0.5 "Bleeding (amount not stated)", marked unspecified: true.
const flow = (value) => ({ time: 0, streamIds: ['body-vulva-bleeding'], type: 'ratio/proportion', content: value });
const mucus = (key, sourceData) => ({ time: 0, streamIds: ['body-vulva-mucus-inspect'], type: 'vulva-mucus-inspect/9d-vector', content: { source: { key, sourceData } } });

test('[BLU1] exactly 0.5 is its own band; a value near it reads as the nearest grade', () => {
  assert.equal(BLEEDING_UNSPECIFIED_VALUE, 0.5);
  assert.equal(bleedingBandOf(0.5), BLEEDING_UNSPECIFIED_BAND);
  assert.equal(bleedingBandOf(0.5, true), BLEEDING_UNSPECIFIED_BAND);
  assert.equal(bleedingBandOf(0.49), 'medium');
  assert.equal(bleedingBandOf(0.51), 'medium');
  assert.equal(bleedingBandOf(0.44), 'light');
});

test('[BLU2] FEMM and Mira: the bleeding colour without the M / L intensity letter', () => {
  for (const id of ['femm', 'mira']) {
    const rep = registry.get(id);
    const graded = composeCellInput([flow(0.55)], rep);
    const out = composeCellInput([flow(0.5)], rep);
    assert.equal(graded.letter, 'M', id);
    assert.equal(out.fill, graded.fill, id);
    assert.equal(out.letter, undefined, id);
    assert.equal(out.empty, undefined, id);
    // a value near 0.5 is a grade
    assert.equal(composeCellInput([flow(0.49)], rep).letter, 'M', id);
  }
});

test('[BLU3] a stated grade the same day wins over the unstated amount', () => {
  const femm = registry.get('femm');
  assert.equal(composeCellInput([flow(0.5), flow(0.35)], femm).letter, 'L');
  assert.equal(composeCellInput([flow(0.35), flow(0.5)], femm).letter, 'L');
});

test('[BLU6] two bleeding records on one day: the strongest grade wins, whatever order the spec lists (B-2026-11-28-15)', () => {
  const legacy = (value) => ({ time: 0, streamIds: ['body-vagina-bleeding'], type: 'ratio/proportion', content: value });
  for (const id of ['femm', 'mira']) {
    const rep = registry.get(id);
    // heavy (M) and spotting (no letter): FEMM and Mira list spotting last, it used to win
    assert.equal(composeCellInput([flow(0.75), flow(0.08)], rep).letter, 'M', id);
    assert.equal(composeCellInput([flow(0.08), flow(0.75)], rep).letter, 'M', id);
    assert.equal(composeCellInput([flow(0.35), flow(0.08)], rep).letter, 'L', id);
  }
  // Creighton: brown (presence) and heavy on one day; brown is listed last
  const creighton = registry.get('creighton');
  const brownItem = creighton.spec.consumes.find((c) => c.role === 'bleeding' && c.presenceOption === 'brown');
  if (brownItem) {
    const brown = { time: 0, streamIds: [brownItem.itemKey], type: 'activity/plain', content: null };
    const heavyOnly = composeCellInput([flow(0.75)], creighton);
    assert.deepEqual(composeCellInput([flow(0.75), brown], creighton), heavyOnly);
  }
  // the same day through the legacy item
  const femm = registry.get('femm');
  if (femm.spec.consumes.some((c) => c.itemKey === 'body-vagina-bleeding')) {
    assert.equal(composeCellInput([flow(0.08), legacy(0.75)], femm).letter, 'M');
  }
});

test('[BLU4] stamp methods: the bleeding stamp, as any period bleeding', () => {
  for (const id of ['creighton', 'billings', 'chartneo']) {
    const rep = registry.get(id);
    assert.deepEqual(composeCellInput([flow(0.5)], rep), composeCellInput([flow(0.55)], rep), id);
  }
  // Creighton with a code: the red stamp with the code, no baby
  const creighton = registry.get('creighton');
  const out = composeCellInput([mucus('creighton', '6C'), flow(0.5)], creighton);
  assert.equal(out.fill, '#D32F2F');
  assert.equal(out.code, '6C');
  assert.equal(out.baby, undefined);
});

test('[BLU5] a spec rule for the band wins; without one the Moderate fragment loses its letter and code', () => {
  const spec = (bleeding) => ({
    spec: { consumes: [{ itemKey: 'body-vulva-bleeding', role: 'bleeding' }], mappingRules: { bleeding }, precedence: ['bleeding'] },
    resolveColor: (key) => key
  });
  const own = composeCellInput([flow(0.5)], spec({ unspecified: { fill: 'plain', letter: '?' }, medium: { fill: 'red', letter: 'M' } }));
  assert.deepEqual(own, { fill: 'plain', letter: '?' });
  const derived = composeCellInput([flow(0.5)], spec({ medium: { fill: 'red', letter: 'M', code: 'X' } }));
  assert.deepEqual(derived, { fill: 'red' });
  // no Moderate rule to derive from: nothing drawn for it
  assert.equal(composeCellInput([flow(0.5)], spec({ heavy: { fill: 'red' } })).empty, true);
});
