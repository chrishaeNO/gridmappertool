import { canFitCellLabel, getCellSizePx, getGridAxis, getImageTransform, getMapLayout, getNorthBandContent, getSliceRect, normalizeRotation } from './map-geometry';
import { getEffectiveSettings, type MapDocument } from './map-document';
import { getColumnLabel } from '../utils/columnLabels';
import { loadMapboxLogo, MAPBOX_LOGO_HEIGHT, MAPBOX_LOGO_WIDTH } from './mapbox-logo';
import { selectAxisLabels } from './map-labels';

export function loadMapImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Kartbildet kunne ikke lastes. Prøv å laste det opp på nytt.'));
    image.src = src;
  });
}

export function safeExportName(name: string): string {
  return name.normalize('NFC').replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 90) || 'gridkart';
}

function drawNorthArrow(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, rotation: number) {
  ctx.save();
  ctx.translate(x + size / 2, y + size / 2);
  ctx.scale(size / 80, size / 80);
  ctx.fillStyle = 'rgba(255,255,255,.96)';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(0, 0, 37, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  const angle = normalizeRotation(rotation) * Math.PI / 180;
  ctx.rotate(angle);
  ctx.beginPath(); ctx.moveTo(0, -21); ctx.lineTo(9, 16); ctx.lineTo(0, 9); ctx.lineTo(-9, 16); ctx.closePath();
  ctx.fillStyle = '#0f172a'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -21); ctx.lineTo(0, 9); ctx.lineTo(-9, 16); ctx.closePath(); ctx.fillStyle = '#e11d48'; ctx.fill();
  ctx.translate(0, -29); ctx.rotate(-angle);
  ctx.fillStyle = '#0f172a'; ctx.font = '800 12px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('N', 0, 0);
  ctx.restore();
}

/** The same matrix and grid-axis geometry is used by ImageGridDisplay. */
export async function renderMapSheet(map: MapDocument, sliceIndex: number, loadedImage?: HTMLImageElement): Promise<Blob> {
  if (!map.imageSrc || !map.imageDimensions) throw new Error('Velg et kart før du eksporterer.');
  const cell = getCellSizePx(map.cellSize, map.unit, map.dpi);
  const slice = getSliceRect(map.imageDimensions, map.splitCols, map.splitRows, sliceIndex, cell, map.gridOffset);
  const layout = getMapLayout(map.imageDimensions, map.splitCols, map.splitRows, cell, false, map.gridOffset, sliceIndex);
  const image = loadedImage ?? await loadMapImage(map.imageSrc);
  const mapboxLogo = map.mapSource?.provider === 'mapbox' ? await loadMapboxLogo() : null;
  const settings = getEffectiveSettings(map, sliceIndex);
  const columns = getGridAxis(slice.x, slice.width, cell, map.gridOffset.x);
  const rows = getGridAxis(slice.y, slice.height, cell, map.gridOffset.y);
  const margin = layout.labelSize;
  const firstColumnLine = Math.max(0, Math.ceil((slice.x - map.gridOffset.x) / cell));
  const lastColumnLine = Math.floor((slice.x + slice.width - map.gridOffset.x) / cell + 1e-10);
  const firstRowLine = Math.max(0, Math.ceil((slice.y - map.gridOffset.y) / cell));
  const lastRowLine = Math.floor((slice.y + slice.height - map.gridOffset.y) / cell + 1e-10);
  if (![firstColumnLine, lastColumnLine, firstRowLine, lastRowLine].every(Number.isSafeInteger) ||
      lastColumnLine - firstColumnLine + lastRowLine - firstRowLine > 100_000) {
    throw new Error('Rutenettet er for tett for eksport. Øk rutestørrelsen eller del kartet i flere utsnitt.');
  }
  const heading = 48;
  const footer = mapboxLogo ? 76 : map.mapSource?.attribution ? 48 : 30;
  const width = layout.tileWidth;
  const height = layout.mapPanelHeight + layout.northBand.height + heading + footer;
  // Bound the working canvas, especially on phones and when exporting an unsplit large map.
  const scale = Math.min(2, 8192 / width, 8192 / height, Math.sqrt(24_000_000 / (width * height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(width * scale));
  canvas.height = Math.max(1, Math.ceil(height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Nettleseren kunne ikke opprette eksportbildet.');
  ctx.scale(scale, scale);
  ctx.fillStyle = map.backgroundColor; ctx.fillRect(0, 0, width, height);
  // High-contrast operational title and attribution never depend on the selected grid color.
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, heading); ctx.fillRect(0, height - footer, width, footer);
  ctx.fillStyle = '#0f172a'; ctx.font = '600 18px Arial'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  const title = map.splitCols * map.splitRows > 1 ? `${map.name} · ${map.sliceNames[sliceIndex] || `Del ${sliceIndex + 1}`}` : map.name;
  ctx.fillText(title, 18, heading / 2, Math.max(1, width - 100));
  ctx.font = '12px Arial'; ctx.textAlign = 'right';
  ctx.fillText(`${sliceIndex + 1}/${map.splitCols * map.splitRows}`, width - 18, heading / 2);
  ctx.save();
  ctx.translate(layout.mapOffsetX, heading + layout.mapOffsetY);
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, slice.width, slice.height); ctx.clip();
  const matrix = getImageTransform(map.imageDimensions, settings.zoom, settings.panOffset, settings.rotation ?? 0, slice);
  ctx.transform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, map.imageDimensions.width, map.imageDimensions.height);
  ctx.restore();
  ctx.strokeStyle = map.gridColor; ctx.lineWidth = map.gridThickness;
  ctx.beginPath();
  const gridStartX = Math.max(0, map.gridOffset.x - slice.x);
  const gridStartY = Math.max(0, map.gridOffset.y - slice.y);
  // Unlike the bounded label arrays, draw every grid boundary. A dense map must not silently lose lines.
  for (let index = firstColumnLine; index <= lastColumnLine; index++) {
    const x = map.gridOffset.x + index * cell - slice.x;
    if (gridStartY < slice.height) { ctx.moveTo(x, gridStartY); ctx.lineTo(x, slice.height); }
  }
  for (let index = firstRowLine; index <= lastRowLine; index++) {
    const y = map.gridOffset.y + index * cell - slice.y;
    if (gridStartX < slice.width) { ctx.moveTo(gridStartX, y); ctx.lineTo(slice.width, y); }
  }
  ctx.rect(0, 0, slice.width, slice.height); ctx.stroke();
  const fontSize = Math.max(10, Math.min(16, cell * .3));
  const shownColumns = selectAxisLabels(columns.cells, 'column', fontSize, scale, getColumnLabel);
  const shownRows = selectAxisLabels(rows.cells, 'row', fontSize, scale, index => String(index + 1));
  ctx.font = `700 ${fontSize}px Arial`; ctx.fillStyle = map.labelColor;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const col of shownColumns) {
    ctx.fillText(getColumnLabel(col.index), col.center, -margin / 2);
    ctx.fillText(getColumnLabel(col.index), col.center, slice.height + margin / 2);
  }
  for (const row of shownRows) {
    ctx.fillText(String(row.index + 1), -margin / 2, row.center);
    ctx.fillText(String(row.index + 1), slice.width + margin / 2, row.center);
  }
  if (map.showCenterCoords && cell * scale >= 28 && shownColumns.length * shownRows.length <= 2500) {
    const centerFontSize = Math.min(16, cell * .25);
    ctx.font = `700 ${centerFontSize}px Arial`;
    for (const row of shownRows) for (const col of shownColumns) {
      const label = `${getColumnLabel(col.index)}${row.index + 1}`;
      if (!canFitCellLabel(label, col.end - col.start, row.end - row.start, centerFontSize)) continue;
      ctx.strokeStyle = map.backgroundColor;
      ctx.lineWidth = 2;
      ctx.strokeText(label, col.center, row.center);
      ctx.fillText(label, col.center, row.center);
    }
  }
  ctx.restore();
  if (map.showReferencePoints) {
    ctx.lineWidth = 1; ctx.strokeStyle = '#64748b';
    for (const band of layout.referenceBands) {
      ctx.fillStyle = map.referenceColors[band.side];
      ctx.fillRect(band.x, heading + band.y, band.width, band.height);
      ctx.strokeRect(band.x, heading + band.y, band.width, band.height);
    }
  }
  const north = normalizeRotation(map.northOffset + (settings.rotation ?? 0));
  const northContent = getNorthBandContent(layout, north, map.compassLetters);
  ctx.fillStyle = '#f8fafc'; ctx.fillRect(0, heading + layout.northBand.y, width, layout.northBand.height);
  ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(0, heading + layout.northBand.y + .5); ctx.lineTo(width, heading + layout.northBand.y + .5); ctx.stroke();
  ctx.fillStyle = '#0f172a'; ctx.font = '700 12px Arial'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  ctx.fillText(northContent.caption.text, northContent.caption.x, heading + northContent.caption.y);
  ctx.font = '600 10px Arial';
  for (const direction of northContent.directions) ctx.fillText(direction.text, direction.x, heading + direction.y);
  drawNorthArrow(ctx, layout.northArrow.x, heading + layout.northArrow.y, layout.northArrow.size, north);
  ctx.fillStyle = '#334155'; ctx.font = '11px Arial'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  const gridInfo = map.showScaleBar ? ` · Rutestørrelse ${Number(map.cellSize.toFixed(2))} ${map.unit} i kartbildet` : '';
  ctx.fillText(`GridMapper · ${new Date().toLocaleDateString('nb-NO')}${gridInfo}`, 18, height - footer + 16, Math.max(1, width - 36));
  if (mapboxLogo) {
    // Outside the map transform: every cropped/rotated sheet keeps the full logo.
    const logoWidth = Math.min(MAPBOX_LOGO_WIDTH, Math.max(1, width - 36));
    ctx.drawImage(mapboxLogo, 18, height - 48, logoWidth, logoWidth * MAPBOX_LOGO_HEIGHT / MAPBOX_LOGO_WIDTH);
  }
  if (map.mapSource?.attribution) ctx.fillText(map.mapSource.attribution, 18, height - 13, Math.max(1, width - 36));
  return new Promise<Blob>((resolve, reject) => {
    try {
      canvas.toBlob(blob => {
        canvas.width = 0; canvas.height = 0;
        if (blob) resolve(blob); else reject(new Error('Eksporten ble for stor. Del kartet i flere utsnitt og prøv igjen.'));
      }, 'image/png');
    } catch {
      canvas.width = 0; canvas.height = 0;
      reject(new Error('Kartbildet tillater ikke eksport. Last opp kartet som en bildefil og prøv igjen.'));
    }
  });
}
