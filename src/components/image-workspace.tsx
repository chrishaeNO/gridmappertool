'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { Hand, Move, ZoomIn, ZoomOut, Maximize2, UploadCloud } from 'lucide-react';
import GridDisplayContainer from './grid-display-container';
import CompassOverlay from './compass-overlay';
import InteractiveRotationOverlay from './interactive-rotation-overlay';
import { Button } from './ui/button';
import { cn } from '@/lib/utils';
import { getCellSizePx, getMapLayout } from '@/lib/map-geometry';
import { useDragDrop } from '@/hooks/use-drag-drop';
export type ImageDimensions = {
  width: number;
  height: number;
};

type ImageWorkspaceProps = {
  imageSrc: string | null;
  imageRef: React.RefObject<HTMLImageElement | null>;
  imageDimensions: ImageDimensions | null;
  onImageLoad: (dimensions: ImageDimensions) => void;
  onImageUpload?: (file: File) => void;
  cellSize: number;
  unit: "px" | "mm";
  dpi: number;
  gridOffset: { x: number; y: number };
  onHover: (coords: { col: string; row: number } | null) => void;
  hoveredCoords: { col: string; row: number } | null;
  gridColor: string;
  labelColor: string;
  backgroundColor: string;
  gridThickness: number;
  splitCols: number;
  splitRows: number;
  showCenterCoords: boolean;
  showScaleBar: boolean;
  onGridCropChange: (isCropped: boolean) => void;
  sliceNames: string[];
  setSliceNames: Dispatch<SetStateAction<string[]>>;
  selectedSliceIndex: number | null;
  setSelectedSliceIndex: Dispatch<SetStateAction<number | null>>;
  isReadOnly?: boolean;
  imageZoom: number;
  setImageZoom: Dispatch<SetStateAction<number>>;
  panOffset: { x: number; y: number };
  setPanOffset: Dispatch<SetStateAction<{ x: number; y: number }>>;
  sliceImageSettings?: {
    [sliceIndex: number]: {
      zoom: number;
      panOffset: { x: number; y: number };
      rotation?: number;
    }
  };
  onSliceImageSettingsChange?: (sliceIndex: number, settings: { zoom?: number; panOffset?: { x: number; y: number }; rotation?: number }) => void;
  clickedCoords?: { col: string; row: number } | null;
  onCellClick?: (coords: { col: string; row: number } | null) => void;
  disablePanning?: boolean;
  showReferencePoints?: boolean;
  referenceColors?: {
    top: string;
    right: string;
    bottom: string;
    left: string;
  };
  setReferenceColors?: Dispatch<SetStateAction<{
    top: string;
    right: string;
    bottom: string;
    left: string;
  }>>;
  imageRotation?: number;
  northOffset?: number;
  visibleSliceIndex?: number | null;
  onRotateImage?: (direction: 'left' | 'right') => void;
  onSetNorthUp?: () => void;
  isRotationMode?: boolean;
  onToggleRotationMode?: () => void;
  onInteractiveRotation?: (angle: number) => void;
  // Compass letters props
  compassLetters?: {
    north: boolean;
    south: boolean;
    east: boolean;
    west: boolean;
  };
  onCompassLettersChange?: (letters: {
    north: boolean;
    south: boolean;
    east: boolean;
    west: boolean;
  }) => void;
};

export default function ImageWorkspace({
  imageSrc, imageRef, imageDimensions, onImageLoad, onImageUpload, cellSize, unit, dpi, gridOffset,
  onHover, hoveredCoords, gridColor, labelColor, backgroundColor, gridThickness,
  splitCols, splitRows, showCenterCoords, showScaleBar, onGridCropChange,
  sliceNames, setSliceNames, selectedSliceIndex, setSelectedSliceIndex, isReadOnly = false,
  imageZoom, setImageZoom, panOffset, setPanOffset, sliceImageSettings, onSliceImageSettingsChange,
  clickedCoords, onCellClick, disablePanning = false, showReferencePoints = false, referenceColors,
  imageRotation = 0, northOffset = 0, visibleSliceIndex = null, onSetNorthUp,
  isRotationMode = false, onToggleRotationMode, onInteractiveRotation, compassLetters,
}: ImageWorkspaceProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [viewport, setViewport] = useState({ width: 800, height: 600 });
  const [viewZoom, setViewZoom] = useState(1);
  const [positionImage, setPositionImage] = useState(false);
  const [isNavigating, setIsNavigating] = useState(false);
  const [editingSliceIndex, setEditingSliceIndex] = useState<number | null>(null);
  const gesture = useRef<{ pointers: Map<number, { x: number; y: number }>; x: number; y: number; scrollLeft: number; scrollTop: number; moved: boolean; distance: number; zoom: number }>({ pointers: new Map(), x: 0, y: 0, scrollLeft: 0, scrollTop: 0, moved: false, distance: 0, zoom: 1 });
  const { dragProps, isDragOver } = useDragDrop({ onFileUpload: onImageUpload || (() => {}), acceptedTypes: ['image/*', 'application/pdf'] });
  const cellPx = getCellSizePx(cellSize, unit, dpi);
  const focus = visibleSliceIndex !== null && visibleSliceIndex >= 0 && visibleSliceIndex < splitCols * splitRows ? visibleSliceIndex : null;
  const { layout, layoutError } = useMemo(() => {
    if (!imageDimensions) return { layout: null, layoutError: null };
    try {
      return { layout: getMapLayout(imageDimensions, splitCols, splitRows, cellPx, focus !== null, gridOffset, focus ?? 0), layoutError: null };
    } catch (error) {
      return { layout: null, layoutError: error instanceof Error ? error.message : 'Kartet har for få gridruter for denne oppdelingen.' };
    }
  }, [imageDimensions, splitCols, splitRows, cellPx, focus, gridOffset]);
  const fitScale = layout ? Math.max(0.001, Math.min((viewport.width - 48) / layout.width, (viewport.height - 48) / layout.height, 1.5)) : 1;
  const scale = fitScale * viewZoom;
  const contentWidth = layout ? layout.width * scale : 0;
  const contentHeight = layout ? layout.height * scale : 0;
  const contentLeft = Math.max(24, (viewport.width - contentWidth) / 2);
  const contentTop = Math.max(24, (viewport.height - contentHeight) / 2);
  const activeIndex = focus ?? selectedSliceIndex;
  const activeSettings = activeIndex !== null ? sliceImageSettings?.[activeIndex] : undefined;
  const effectiveRotation = activeSettings?.rotation ?? imageRotation;

  useEffect(() => {
    const node = containerRef.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setViewport({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Viewing a different sheet starts with a useful overview; saved image transforms stay intact.
  useEffect(() => {
    setViewZoom(1);
    setEditingSliceIndex(null);
    containerRef.current?.scrollTo({ left: 0, top: 0 });
  }, [imageSrc, splitCols, splitRows, focus]);

  const setViewZoomAt = useCallback((requestedZoom: number, point?: { x: number; y: number }) => {
    const node = containerRef.current;
    if (!node || !layout) return;
    const zoom = Math.max(0.25, Math.min(128, requestedZoom));
    const nextScale = fitScale * zoom;
    const anchor = point || { x: viewport.width / 2, y: viewport.height / 2 };
    const x = (node.scrollLeft + anchor.x - contentLeft) / scale;
    const y = (node.scrollTop + anchor.y - contentTop) / scale;
    const nextLeft = Math.max(24, (viewport.width - layout.width * nextScale) / 2);
    const nextTop = Math.max(24, (viewport.height - layout.height * nextScale) / 2);
    setViewZoom(zoom);
    requestAnimationFrame(() => node.scrollTo({ left: nextLeft + x * nextScale - anchor.x, top: nextTop + y * nextScale - anchor.y }));
  }, [layout, fitScale, scale, viewport, contentLeft, contentTop]);

  // React's wheel listener may be passive. An explicit non-passive listener makes trackpad zoom reliable.
  useEffect(() => {
    const node = containerRef.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const rect = node.getBoundingClientRect();
      setViewZoomAt(viewZoom * Math.exp(-event.deltaY * 0.003), { x: event.clientX - rect.left, y: event.clientY - rect.top });
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, [setViewZoomAt, viewZoom]);

  function fitView() {
    setViewZoom(1);
    containerRef.current?.scrollTo({ left: 0, top: 0 });
  }

  function finishNavigation(event: React.PointerEvent<HTMLDivElement>) {
    const current = gesture.current;
    current.pointers.delete(event.pointerId);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (current.pointers.size === 0) setIsNavigating(false);
    else {
      const point = [...current.pointers.values()][0];
      current.x = point.x; current.y = point.y;
      current.scrollLeft = event.currentTarget.scrollLeft; current.scrollTop = event.currentTarget.scrollTop;
      current.distance = 0;
    }
  }

  return (
    <div className="relative flex h-full min-h-0 w-full flex-col bg-slate-100/70 dark:bg-slate-950/30">
      {imageSrc && <div className="z-20 flex min-h-12 flex-wrap items-center justify-between gap-2 border-b bg-background/95 px-3 py-2" data-testid="map-workspace-toolbar" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-center gap-1">
          <span className="mr-1 text-xs font-medium text-muted-foreground">Visning</span>
          <Button type="button" variant="ghost" size="icon" className="h-8 w-8" title="Zoom ut i visningen" aria-label="Zoom ut i visningen" onClick={() => setViewZoomAt(viewZoom / 1.25)}><ZoomOut className="h-4 w-4" /></Button>
          <button type="button" className="min-w-12 rounded px-1 py-2 text-xs tabular-nums hover:bg-muted" title="Vis i 100 prosent" onClick={() => setViewZoomAt(1 / fitScale)}>{Math.round(scale * 100)} %</button>
          <Button type="button" variant="ghost" size="icon" className="h-8 w-8" title="Zoom inn i visningen" aria-label="Zoom inn i visningen" onClick={() => setViewZoomAt(viewZoom * 1.25)}><ZoomIn className="h-4 w-4" /></Button>
          <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5" onClick={fitView}><Maximize2 className="h-3.5 w-3.5" />Tilpass visning</Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
        {!isReadOnly && <div className="flex rounded-lg border p-0.5" role="group" aria-label="Kartverktøy">
          <Button type="button" variant={!positionImage ? 'secondary' : 'ghost'} size="sm" className="h-8 gap-1.5" aria-pressed={!positionImage} onClick={() => setPositionImage(false)}><Hand className="h-3.5 w-3.5" />Se kart</Button>
          <Button type="button" variant={positionImage ? 'default' : 'ghost'} size="sm" className="h-8 gap-1.5" aria-pressed={positionImage} onClick={() => setPositionImage(true)}><Move className="h-3.5 w-3.5" />Flytt kart</Button>
        </div>}
        <CompassOverlay rotation={effectiveRotation} northOffset={northOffset} onSetNorthUp={!isReadOnly ? onSetNorthUp : undefined} />
        </div>
      </div>}
      <div className="relative min-h-0 flex-1">
        <div
          ref={containerRef}
          className={cn('absolute inset-0 overflow-auto overscroll-contain outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring', isNavigating && 'cursor-grabbing')}
          tabIndex={imageSrc ? 0 : undefined}
          role="region"
          aria-label="Kartarbeidsflate. Dra for å navigere. Bruk pluss og minus for visningszoom."
          style={{ touchAction: imageSrc ? 'none' : 'auto' }}
          {...(!imageSrc && onImageUpload ? dragProps : {})}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) return;
            if (event.key === '+' || event.key === '=') { event.preventDefault(); setViewZoomAt(viewZoom * 1.25); }
            if (event.key === '-') { event.preventDefault(); setViewZoomAt(viewZoom / 1.25); }
            if (event.key === 'Home') { event.preventDefault(); fitView(); }
            if (event.key === 'Escape') { setPositionImage(false); setSelectedSliceIndex(null); }
          }}
          onPointerDown={(event) => {
            if (!imageSrc || event.button !== 0 || isRotationMode || disablePanning || (event.target as Element).closest('button,input')) return;
            const current = gesture.current;
            current.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
            if (current.pointers.size === 1) {
              current.x = event.clientX; current.y = event.clientY;
              current.scrollLeft = event.currentTarget.scrollLeft; current.scrollTop = event.currentTarget.scrollTop;
              current.moved = false;
            } else if (current.pointers.size === 2) {
              const points = [...current.pointers.values()];
              current.distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
              current.zoom = viewZoom;
            }
          }}
          onPointerMove={(event) => {
            const current = gesture.current;
            if (!current.pointers.has(event.pointerId)) return;
            current.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
            if (current.pointers.size >= 2 && current.distance > 0) {
              event.preventDefault(); current.moved = true;
              const points = [...current.pointers.values()];
              const distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
              const rect = event.currentTarget.getBoundingClientRect();
              setViewZoomAt(current.zoom * distance / current.distance, { x: (points[0].x + points[1].x) / 2 - rect.left, y: (points[0].y + points[1].y) / 2 - rect.top });
              return;
            }
            const dx = event.clientX - current.x;
            const dy = event.clientY - current.y;
            if (Math.hypot(dx, dy) > 3) { current.moved = true; setIsNavigating(true); event.currentTarget.setPointerCapture(event.pointerId); }
            if (current.moved) {
              event.preventDefault();
              event.currentTarget.scrollLeft = current.scrollLeft - dx;
              event.currentTarget.scrollTop = current.scrollTop - dy;
            }
          }}
          onPointerUp={finishNavigation}
          onPointerCancel={finishNavigation}
          onClickCapture={(event) => { if (gesture.current.moved) { event.stopPropagation(); gesture.current.moved = false; } }}
        >
          {imageSrc && layout && imageDimensions ? (
            <div className="relative" style={{ width: Math.max(viewport.width, contentWidth + 48), height: Math.max(viewport.height, contentHeight + 48) }}>
              <div style={{ position: 'absolute', left: contentLeft, top: contentTop, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
                <GridDisplayContainer
                  imageSrc={imageSrc} imageDimensions={imageDimensions} imageRef={imageRef} onImageLoad={onImageLoad}
                  cellSize={cellSize} unit={unit} dpi={dpi} gridOffset={gridOffset} onHover={onHover} hoveredCoords={hoveredCoords}
                  clickedCoords={clickedCoords} onCellClick={onCellClick} gridColor={gridColor} labelColor={labelColor}
                  backgroundColor={backgroundColor} gridThickness={gridThickness} containerRef={containerRef}
                  splitCols={splitCols} splitRows={splitRows} showCenterCoords={showCenterCoords} onGridCropChange={onGridCropChange}
                  sliceNames={sliceNames} onSliceNameChange={(index, name) => { if (!isReadOnly) { setSliceNames((names) => names.map((old, i) => i === index ? name : old)); setEditingSliceIndex(null); } }}
                  selectedSliceIndex={selectedSliceIndex} onSliceClick={(index) => { if (splitCols * splitRows > 1) setSelectedSliceIndex(index); setEditingSliceIndex(null); }}
                  editingSliceIndex={editingSliceIndex} onStartEditing={(index) => !isReadOnly && setEditingSliceIndex(index)}
                  isReadOnly={isReadOnly} imageZoom={imageZoom} panOffset={panOffset} sliceImageSettings={sliceImageSettings}
                  onSliceImageSettingsChange={onSliceImageSettingsChange}
                  onImageSettingsChange={(settings) => { if (isReadOnly) return; if (settings.panOffset) setPanOffset(settings.panOffset); if (settings.zoom !== undefined) setImageZoom(settings.zoom); }}
                  canPositionImage={positionImage && !disablePanning} displayScale={scale} visibleSliceIndex={focus}
                  showReferencePoints={showReferencePoints} referenceColors={referenceColors} imageRotation={imageRotation} northOffset={northOffset}
                  isRotationMode={isRotationMode} compassLetters={compassLetters}
                />
              </div>
            </div>
          ) : imageSrc && layoutError ? (
            <div className="grid h-full place-content-center gap-3 p-6 text-center" role="alert">
              <h2 className="text-lg font-semibold">Tilpass oppdelingen til rutenettet</h2>
              <p className="max-w-md text-sm text-muted-foreground">{layoutError}</p>
              <p className="max-w-md text-sm text-muted-foreground">{isReadOnly ? 'Karteieren må velge færre kartdeler eller mindre gridruter og lagre kartet på nytt.' : 'Velg færre kartdeler eller mindre gridruter i innstillingene. Hver gridrute må tilhøre én kartdel.'}</p>
            </div>
          ) : imageSrc ? (
            <div className="flex min-h-64 items-center justify-center text-sm text-muted-foreground">
              Leser kartet …
              {/* Use natural dimensions, not the element's layout width, when opening an image. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img ref={imageRef} src={imageSrc} alt="" className="hidden" onLoad={(event) => onImageLoad({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })} />
            </div>
          ) : <div className="flex min-h-full items-center justify-center p-6">
            <div className={cn('max-w-lg rounded-2xl border-2 border-dashed bg-background p-10 text-center', isDragOver ? 'border-primary bg-primary/5' : 'border-border')}>
              <UploadCloud className="mx-auto mb-4 h-10 w-10 text-primary" />
              <h2 className="text-xl font-semibold">Start med kartgrunnlaget</h2>
              <p className="mb-6 mt-2 text-sm text-muted-foreground">Dra inn et kart eller en plantegning. Du kan bruke PNG, JPG, WebP eller PDF.</p>
              {onImageUpload && <><input ref={fileInputRef} type="file" accept="image/*,application/pdf" className="hidden" onChange={(event) => { if (event.currentTarget.files?.[0]) onImageUpload(event.currentTarget.files[0]); event.currentTarget.value = ''; }} /><Button onClick={() => fileInputRef.current?.click()}>Velg kartfil</Button></>}
            </div>
          </div>}
        </div>
        {imageSrc && <InteractiveRotationOverlay isActive={isRotationMode && !isReadOnly} currentRotation={effectiveRotation} onRotationChange={onInteractiveRotation || (() => {})} containerRef={containerRef} onClose={onToggleRotationMode} />}
      </div>
      {imageSrc && <div className="flex min-h-9 flex-wrap items-center justify-between gap-2 border-t bg-background px-3 py-2 text-xs text-muted-foreground" aria-live="polite">
        <span>{positionImage && !isReadOnly ? 'Dra kartgrunnlaget på kartdelen du vil justere.' : 'Dra for å navigere · Ctrl/⌘ + rullehjul for visningszoom'}</span>
        <span className="flex items-center gap-3">{showScaleBar && <span>1 rute = {Number(cellPx.toFixed(1))} bildepiksler</span>}{clickedCoords && <strong className="text-foreground">Rute {clickedCoords.col}{clickedCoords.row}</strong>}{activeIndex !== null && <span>{sliceNames[activeIndex] || `Kartdel ${activeIndex + 1}`}</span>}</span>
      </div>}
    </div>
  );
}
