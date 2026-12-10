'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { getColumnLabel } from '@/utils/columnLabels';
import { canFitCellLabel, getCellAtPoint, getCellSizePx, getColumnIndex, getGridAxis, getImageTransform, getMapLayout, getNorthBandContent, getSliceRect, normalizeRotation } from '@/lib/map-geometry';
import NorthArrow from './north-arrow';
import { selectAxisLabels } from '@/lib/map-labels';

export type ImageDimensions = { width: number; height: number };
type Coords = { col: string; row: number };
type ImageSettings = { zoom?: number; panOffset?: { x: number; y: number }; rotation?: number };

type ImageGridDisplayProps = {
  imageSrc: string;
  imageDimensions: ImageDimensions;
  imageRef: React.RefObject<HTMLImageElement | null>;
  onImageLoad: (dimensions: ImageDimensions) => void;
  cellSize: number;
  unit: 'px' | 'mm';
  dpi: number;
  gridOffset: { x: number; y: number };
  onHover: (coords: Coords | null) => void;
  hoveredCoords: Coords | null;
  clickedCoords?: Coords | null;
  onCellClick?: (coords: Coords | null) => void;
  gridColor: string;
  labelColor: string;
  backgroundColor: string;
  gridThickness: number;
  containerRef: React.RefObject<HTMLDivElement | null>;
  gridIndex: { row: number; col: number };
  totalGrids: { rows: number; cols: number };
  showCenterCoords: boolean;
  onGridCropChange: (isCropped: boolean) => void;
  sliceName: string;
  onSliceNameChange: (newName: string) => void;
  isSelected: boolean;
  onClick: () => void;
  isEditing: boolean;
  onStartEditing: () => void;
  isReadOnly?: boolean;
  imageZoom: number;
  panOffset: { x: number; y: number };
  sliceImageZoom?: number;
  slicePanOffset?: { x: number; y: number };
  sliceRotation?: number;
  onSliceImageSettingsChange?: (settings: ImageSettings) => void;
  onImageSettingsChange?: (settings: ImageSettings) => void;
  canPositionImage?: boolean;
  displayScale?: number;
  showReferencePoints?: boolean;
  referenceColors?: { top: string; right: string; bottom: string; left: string };
  imageRotation?: number;
  northOffset?: number;
  isRotationMode?: boolean;
  compassLetters?: { north: boolean; south: boolean; east: boolean; west: boolean };
};

function ImageGridDisplay({
  imageSrc, imageDimensions, cellSize, unit, dpi, gridOffset, onHover, hoveredCoords, clickedCoords, onCellClick,
  gridColor, labelColor, backgroundColor, gridThickness, gridIndex, totalGrids, showCenterCoords,
  onGridCropChange, sliceName, onSliceNameChange, isSelected, onClick, isEditing, onStartEditing,
  isReadOnly = false, imageZoom, panOffset, sliceImageZoom, slicePanOffset, sliceRotation,
  onSliceImageSettingsChange, onImageSettingsChange, canPositionImage = false, displayScale = 1,
  showReferencePoints = false, referenceColors = { top: '#ffffff', right: '#ff0000', bottom: '#000000', left: '#01b050' },
  imageRotation = 0, northOffset = 0, isRotationMode = false,
  compassLetters = { north: false, south: false, east: false, west: false },
}: ImageGridDisplayProps) {
  const uniqueId = useId().replace(/:/g, '');
  const inputRef = useRef<HTMLInputElement>(null);
  const drag = useRef<{ pointerId: number; x: number; y: number; pan: { x: number; y: number }; inverse: { a: number; b: number; c: number; d: number }; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  const [isDragging, setIsDragging] = useState(false);
  const sliceIndex = gridIndex.row * totalGrids.cols + gridIndex.col;
  const isSplit = totalGrids.cols * totalGrids.rows > 1;
  const cellPx = getCellSizePx(cellSize, unit, dpi);
  const slice = getSliceRect(imageDimensions, totalGrids.cols, totalGrids.rows, sliceIndex, cellPx, gridOffset);
  const layout = getMapLayout(imageDimensions, totalGrids.cols, totalGrids.rows, cellPx, false, gridOffset, sliceIndex);
  const { labelSize, headerHeight, mapOffsetX, mapOffsetY } = layout;
  const columns = useMemo(() => getGridAxis(slice.x, slice.width, cellPx, gridOffset.x), [slice.x, slice.width, cellPx, gridOffset.x]);
  const rows = useMemo(() => getGridAxis(slice.y, slice.height, cellPx, gridOffset.y), [slice.y, slice.height, cellPx, gridOffset.y]);
  const effectiveZoom = sliceImageZoom ?? imageZoom;
  const effectivePan = slicePanOffset ?? panOffset;
  const effectiveRotation = sliceRotation ?? imageRotation;
  const northAngle = normalizeRotation(northOffset + effectiveRotation);
  const northContent = getNorthBandContent(layout, northAngle, compassLetters);
  const matrix = getImageTransform(imageDimensions, effectiveZoom, effectivePan, effectiveRotation, slice);
  const labelFontSize = Math.max(10, Math.min(16, cellPx * 0.3));
  const centerFontSize = Math.min(16, cellPx * 0.25);
  const shownCols = selectAxisLabels(columns.cells, 'column', labelFontSize, displayScale, getColumnLabel);
  const shownRows = selectAxisLabels(rows.cells, 'row', labelFontSize, displayScale, index => String(index + 1));
  const selectedCoords = clickedCoords || hoveredCoords;
  const selectedCol = selectedCoords ? columns.cells.find((cell) => cell.index === getColumnIndex(selectedCoords.col)) : undefined;
  const selectedRow = selectedCoords ? rows.cells.find((cell) => cell.index === selectedCoords.row - 1) : undefined;
  const changeSettings = isSplit ? onSliceImageSettingsChange : onImageSettingsChange;

  useEffect(() => { if (isEditing) { inputRef.current?.focus(); inputRef.current?.select(); } }, [isEditing]);
  useEffect(() => { if (!isReadOnly) onGridCropChange(false); }, [onGridCropChange, isReadOnly]);

  function coordinatesAt(event: React.MouseEvent<SVGSVGElement> | React.PointerEvent<SVGSVGElement>) {
    // A nested SVG's bounding box includes transformed children outside its clipped
    // viewport. Its screen matrix identifies the actual map coordinate system.
    const screen = event.currentTarget.getScreenCTM();
    if (!screen) return null;
    const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(screen.inverse());
    if (x < 0 || y < 0 || x >= slice.width || y >= slice.height) return null;
    const cell = getCellAtPoint({ x: slice.x + x, y: slice.y + y }, cellPx, gridOffset);
    return cell ? { col: getColumnLabel(cell.colIndex), row: cell.rowIndex + 1 } : null;
  }

  function finishDrag(event: React.PointerEvent<SVGSVGElement>) {
    if (drag.current?.pointerId !== event.pointerId) return;
    suppressClick.current = drag.current.moved;
    drag.current = null;
    setIsDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    event.stopPropagation();
  }

  return (
    <section
      data-sheet-index={sliceIndex}
      aria-label={sliceName || `Kartdel ${sliceIndex + 1}`}
      className={cn('relative overflow-hidden rounded-md bg-slate-900 shadow-sm', isSelected && !isReadOnly ? 'ring-2 ring-primary ring-offset-2 ring-offset-background' : 'ring-1 ring-border/70')}
      style={{ width: layout.tileWidth, height: layout.tileHeight }}
    >
      {isSplit && (
        <div className="flex items-center gap-2 border-b border-slate-700 bg-slate-800 px-3 text-white" style={{ height: headerHeight, fontSize: 14 }}>
          <span className="text-slate-400">{String(sliceIndex + 1).padStart(2, '0')}</span>
          {isEditing && !isReadOnly ? (
            <input ref={inputRef} defaultValue={sliceName} maxLength={100} aria-label="Navn på kartdel" className="min-w-0 flex-1 rounded border bg-white px-2 text-slate-900" onBlur={() => onSliceNameChange(inputRef.current?.value.trim() || sliceName)} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); if (event.key === 'Escape') { event.currentTarget.value = sliceName; event.currentTarget.blur(); } }} />
          ) : (
            <button type="button" onClick={(event) => { event.stopPropagation(); onClick(); }} onDoubleClick={() => !isReadOnly && onStartEditing()} className="min-w-0 flex-1 truncate text-left font-semibold" title={!isReadOnly ? 'Dobbeltklikk for å endre navn' : sliceName}>{sliceName || `Kartdel ${sliceIndex + 1}`}</button>
          )}
        </div>
      )}
      <svg width={layout.tileWidth} height={layout.mapPanelHeight} viewBox={`0 0 ${layout.tileWidth} ${layout.mapPanelHeight}`} className="block" aria-label="Kart med gridreferanser">
        <rect width="100%" height="100%" fill={backgroundColor} />
        <g fontFamily="Arial, sans-serif" fontSize={labelFontSize} fontWeight="700" fill={labelColor} textAnchor="middle" dominantBaseline="middle" pointerEvents="none">
          {shownCols.map((cell) => <g key={cell.index}><text data-grid-axis="column" data-grid-side="top" data-grid-index={cell.index} x={mapOffsetX + cell.center} y={mapOffsetY - labelSize / 2}>{getColumnLabel(cell.index)}</text><text data-grid-axis="column" data-grid-side="bottom" data-grid-index={cell.index} x={mapOffsetX + cell.center} y={mapOffsetY + slice.height + labelSize / 2}>{getColumnLabel(cell.index)}</text></g>)}
          {shownRows.map((cell) => <g key={cell.index}><text data-grid-axis="row" data-grid-side="left" data-grid-index={cell.index} x={mapOffsetX - labelSize / 2} y={mapOffsetY + cell.center}>{cell.index + 1}</text><text data-grid-axis="row" data-grid-side="right" data-grid-index={cell.index} x={mapOffsetX + slice.width + labelSize / 2} y={mapOffsetY + cell.center}>{cell.index + 1}</text></g>)}
        </g>
        <svg
          x={mapOffsetX} y={mapOffsetY} width={slice.width} height={slice.height} viewBox={`0 0 ${slice.width} ${slice.height}`} overflow="hidden"
          data-map-x={slice.x} data-map-y={slice.y} data-map-width={slice.width} data-map-height={slice.height}
          data-testid={`sheet-map-${sliceIndex}`} style={{ touchAction: 'none', cursor: isDragging ? 'grabbing' : canPositionImage && !isReadOnly ? 'move' : 'grab' }}
          onPointerDown={(event) => {
            if (event.button !== 0 || isReadOnly || isRotationMode || (!canPositionImage && !event.altKey) || !changeSettings || drag.current) return;
            event.stopPropagation(); event.preventDefault();
            onClick();
            const screen = event.currentTarget.getScreenCTM();
            if (!screen) return;
            const inverse = screen.inverse();
            drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, pan: { ...effectivePan }, inverse, moved: false };
            suppressClick.current = false;
            event.currentTarget.setPointerCapture(event.pointerId);
            setIsDragging(true);
          }}
          onPointerMove={(event) => {
            if (drag.current?.pointerId === event.pointerId && changeSettings) {
              event.stopPropagation(); event.preventDefault();
              const dx = event.clientX - drag.current.x;
              const dy = event.clientY - drag.current.y;
              if (Math.hypot(dx, dy) > 3) drag.current.moved = true;
              if (drag.current.moved) {
                const { inverse, pan } = drag.current;
                changeSettings({ panOffset: { x: pan.x + inverse.a * dx + inverse.c * dy, y: pan.y + inverse.b * dx + inverse.d * dy } });
              }
            } else onHover(coordinatesAt(event));
          }}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          onLostPointerCapture={() => { drag.current = null; setIsDragging(false); }}
          onPointerLeave={() => onHover(null)}
          onClick={(event) => {
            event.stopPropagation();
            if (suppressClick.current) { suppressClick.current = false; return; }
            onClick(); onCellClick?.(coordinatesAt(event));
          }}
        >
          <defs>
            <pattern id={`${uniqueId}-grid`} width={cellPx} height={cellPx} x={gridOffset.x - slice.x} y={gridOffset.y - slice.y} patternUnits="userSpaceOnUse">
              <path d={`M ${cellPx} 0 L 0 0 0 ${cellPx}`} fill="none" stroke={gridColor} strokeWidth={gridThickness} />
            </pattern>
          </defs>
          <rect width={slice.width} height={slice.height} fill={backgroundColor} />
          <image href={imageSrc} width={imageDimensions.width} height={imageDimensions.height} transform={`matrix(${matrix.a} ${matrix.b} ${matrix.c} ${matrix.d} ${matrix.e} ${matrix.f})`} preserveAspectRatio="none" pointerEvents="none" />
          <rect x={Math.max(0, gridOffset.x - slice.x)} y={Math.max(0, gridOffset.y - slice.y)} width={Math.max(0, slice.width - Math.max(0, gridOffset.x - slice.x))} height={Math.max(0, slice.height - Math.max(0, gridOffset.y - slice.y))} fill={`url(#${uniqueId}-grid)`} pointerEvents="none" />
          <rect width={slice.width} height={slice.height} fill="none" stroke={gridColor} strokeWidth={gridThickness} pointerEvents="none" />
          {showCenterCoords && cellPx * displayScale >= 28 && shownCols.length * shownRows.length <= 2500 && <g fill={labelColor} stroke={backgroundColor} strokeWidth="2" paintOrder="stroke" textAnchor="middle" dominantBaseline="middle" fontFamily="Arial, sans-serif" fontSize={centerFontSize} fontWeight="700" pointerEvents="none">{shownCols.flatMap((col) => shownRows.map((row) => {
            const label = `${getColumnLabel(col.index)}${row.index + 1}`;
            return canFitCellLabel(label, col.end - col.start, row.end - row.start, centerFontSize)
              ? <text key={`${col.index}-${row.index}`} x={col.center} y={row.center}>{label}</text> : null;
          }))}</g>}
          {selectedCol && selectedRow && <rect x={selectedCol.start} y={selectedRow.start} width={selectedCol.end - selectedCol.start} height={selectedRow.end - selectedRow.start} fill="#0ea5e9" fillOpacity="0.24" stroke="#38bdf8" strokeWidth="2" pointerEvents="none" />}
        </svg>
        {showReferencePoints && <g data-testid={`sheet-reference-edges-${sliceIndex}`} pointerEvents="none" stroke="#64748b" strokeWidth="1">{layout.referenceBands.map((band) => <rect key={band.side} data-reference-side={band.side} x={band.x} y={band.y} width={band.width} height={band.height} fill={referenceColors[band.side]} />)}</g>}
      </svg>
      <div data-testid={`sheet-north-band-${sliceIndex}`} className="pointer-events-none relative" style={{ height: layout.northBand.height }}>
        <svg width={layout.tileWidth} height={layout.northBand.height} className="block" aria-label="Retningsfelt">
          <rect width="100%" height="100%" fill="#f8fafc" /><path d={`M 0 .5 H ${layout.tileWidth}`} stroke="#cbd5e1" />
          <g fontFamily="Arial, sans-serif" textAnchor="end" dominantBaseline="middle" fill="#0f172a">
            <text x={northContent.caption.x} y={northContent.caption.y - layout.northBand.y} fontSize="12" fontWeight="700">{northContent.caption.text}</text>
            {northContent.directions.map((direction) => <text key={direction.direction} x={direction.x} y={direction.y - layout.northBand.y} fontSize="10" fontWeight="600">{direction.text}</text>)}
          </g>
        </svg>
        <div className="absolute" style={{ left: layout.northArrow.x, top: layout.northArrow.y - layout.northBand.y }}><NorthArrow rotation={northAngle} size={layout.northArrow.size} /></div>
      </div>
    </section>
  );
}

export default React.memo(ImageGridDisplay);
