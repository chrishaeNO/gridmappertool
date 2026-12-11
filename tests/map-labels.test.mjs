import test from 'node:test';
import assert from 'node:assert/strict';
import { selectAxisLabels } from '../src/lib/map-labels.ts';

const cells = Array.from({ length: 30 }, (_, index) => ({ index, start: index * 5, end: (index + 1) * 5, center: index * 5 + 2.5 }));

test('dense row labels cannot collide even at high viewing or export zoom', () => {
  for (const scale of [.25, 1, 2, 8]) {
    const shown = selectAxisLabels(cells, 'row', 10, scale, index => String(index + 1));
    assert.ok(shown.length > 1);
    for (let i = 1; i < shown.length; i++) {
      assert.ok(shown[i].center - shown[i - 1].center >= Math.max(16.5, 14 / scale));
      assert.ok(shown[i].index > shown[i - 1].index);
    }
  }
});

test('wide column references and complete edge cells retain correct IDs without overlapping labels', () => {
  const shown = selectAxisLabels(cells, 'column', 16, 2, () => 'AAAA');
  for (let i = 1; i < shown.length; i++) assert.ok(shown[i].center - shown[i - 1].center >= 55.2);
  const partial = [{ index: 8, start: 0, end: 2, center: 1 }, { index: 9, start: 2, end: 7, center: 4.5 }, { index: 10, start: 7, end: 107, center: 57 }];
  assert.deepEqual(selectAxisLabels(partial, 'row', 16, 1, index => String(index + 1)).map(cell => cell.index), [8, 10]);
  assert.deepEqual(partial.map(cell => cell.index), [8, 9, 10], 'selection never renumbers or mutates cells');
});
