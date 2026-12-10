import React from 'react';
import ImageGridDisplay from './image-grid-display';
import type { ImageDimensions } from './image-workspace';
import { getCellSizePx, getMapLayout } from '@/lib/map-geometry';

type ImageSettings = { zoom?: number; panOffset?: { x: number; y: number }; rotation?: number };
type GridDisplayContainerProps = {
  imageSrc: string | null;
  imageDimensions: ImageDimensions | null;
  imageRef: React.RefObject<HTMLImageElement | null>;
  onImageLoad: (dimensions: ImageDimensions) => void;
  cellSize: number;
  unit: 'px' | 'mm';
  dpi: number;
  gridOffset: { x: number; y: number };
  onHover: (coords: { col: string; row: number } | null) => void;
  hoveredCoords: { col: string; row: number } | null;
  clickedCoords?: { col: string; row: number } | null;
  onCellClick?: (coords: { col: string; row: number } | null) => void;
  gridColor: string;
  labelColor: string;
  backgroundColor: string;
  gridThickness: number;
  splitCols: number;
  splitRows: number;
  containerRef: React.RefObject<HTMLDivElement | null>;
  showCenterCoords: boolean;
  onGridCropChange: (isCropped: boolean) => void;
  sliceNames: string[];
  onSliceNameChange: (index: number, newName: string) => void;
  selectedSliceIndex: number | null;
  onSliceClick: (index: number) => void;
  editingSliceIndex: number | null;
  onStartEditing: (index: number) => void;
  isReadOnly?: boolean;
  imageZoom: number;
  panOffset: { x: number; y: number };
  sliceImageSettings?: { [sliceIndex: number]: { zoom: number; panOffset: { x: number; y: number }; rotation?: number } };
  onSliceImageSettingsChange?: (sliceIndex: number, settings: ImageSettings) => void;
  onImageSettingsChange?: (settings: ImageSettings) => void;
  canPositionImage?: boolean;
  displayScale?: number;
  visibleSliceIndex?: number | null;
  showReferencePoints?: boolean;
  referenceColors?: { top: string; right: string; bottom: string; left: string };
  imageRotation?: number;
  northOffset?: number;
  isRotationMode?: boolean;
  compassLetters?: { north: boolean; south: boolean; east: boolean; west: boolean };
};

export default function GridDisplayContainer({
  imageSrc, imageDimensions, splitCols, splitRows, cellSize, unit, dpi,
  sliceNames, onSliceNameChange, selectedSliceIndex, onSliceClick, editingSliceIndex, onStartEditing,
  sliceImageSettings, onSliceImageSettingsChange, visibleSliceIndex = null, ...shared
}: GridDisplayContainerProps) {
  if (!imageSrc || !imageDimensions) return null;
  const total = splitCols * splitRows;
  const focus = visibleSliceIndex !== null && Number.isInteger(visibleSliceIndex) && visibleSliceIndex >= 0 && visibleSliceIndex < total ? visibleSliceIndex : null;
  const layout = getMapLayout(imageDimensions, splitCols, splitRows, getCellSizePx(cellSize, unit, dpi), focus !== null, shared.gridOffset, focus ?? 0);
  const indices = focus !== null ? [focus] : Array.from({ length: total }, (_, index) => index);
  return (
    <div data-testid="map-sheets" className="relative grid" style={{ gridTemplateColumns: (focus === null ? layout.columnWidths : [layout.tileWidth]).map(width => `${width}px`).join(' '), gridTemplateRows: (focus === null ? layout.rowHeights : [layout.tileHeight]).map(height => `${height}px`).join(' '), gap: layout.gap, width: layout.width, height: layout.height }}>
      {indices.map((sliceIndex) => {
        const settings = sliceImageSettings?.[sliceIndex];
        return <ImageGridDisplay
          key={sliceIndex}
          {...shared}
          imageSrc={imageSrc}
          imageDimensions={imageDimensions}
          cellSize={cellSize}
          unit={unit}
          dpi={dpi}
          gridIndex={{ row: Math.floor(sliceIndex / splitCols), col: sliceIndex % splitCols }}
          totalGrids={{ rows: splitRows, cols: splitCols }}
          sliceName={sliceNames[sliceIndex] || `Kartdel ${sliceIndex + 1}`}
          onSliceNameChange={(name) => onSliceNameChange(sliceIndex, name)}
          isSelected={selectedSliceIndex === sliceIndex}
          onClick={() => onSliceClick(sliceIndex)}
          isEditing={editingSliceIndex === sliceIndex}
          onStartEditing={() => onStartEditing(sliceIndex)}
          sliceImageZoom={settings?.zoom}
          slicePanOffset={settings?.panOffset}
          sliceRotation={settings?.rotation}
          onSliceImageSettingsChange={onSliceImageSettingsChange ? (changes) => onSliceImageSettingsChange(sliceIndex, changes) : undefined}
        />;
      })}
    </div>
  );
}
