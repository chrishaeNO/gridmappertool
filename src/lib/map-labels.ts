import type { GridAxisCell } from './map-geometry';

/** Choose readable axis labels without changing their global grid references. */
export function selectAxisLabels(
  cells: GridAxisCell[], axis: 'row' | 'column', fontSize: number, displayScale: number,
  textForCell: (index: number) => string,
): GridAxisCell[] {
  if (![fontSize, displayScale].every(value => Number.isFinite(value) && value > 0)) return [];
  const selected: GridAxisCell[] = [];
  let previousEnd = -Infinity;
  for (const cell of cells) {
    const text = textForCell(cell.index);
    const glyphWidth = [...text].reduce((width, character) => width + (/[MW]/.test(character) ? 1 : /[A-Z]/.test(character) ? .8 : .6), 0);
    // Both glyph bounds in map units and spacing on screen matter. Screen-only
    // strides can overlap large glyphs when a very dense grid is zoomed in.
    const extent = Math.max(axis === 'row' ? fontSize * 1.25 + 4 : glyphWidth * fontSize + 4, 14 / displayScale);
    const start = cell.center - extent / 2;
    if (start < previousEnd) continue;
    selected.push(cell);
    previousEnd = cell.center + extent / 2;
  }
  return selected;
}
