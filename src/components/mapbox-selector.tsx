'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownToLine, Check, Hand, Loader2, MapPin, Maximize2, Search, SquareDashed, ZoomIn, ZoomOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import {
  MAX_MAP_ZOOM, MIN_MAP_ZOOM, TILE_SIZE, clampWorldRectangle, expandedSelectionRectangle,
  parseAddressResults, parsePlaceResults, projectLocation, selectionRectangle, tilesInWorldRectangle,
  unprojectPoint, viewportRectangleToWorld, visibleMapTiles, worldRectangleBounds,
  type LocationResult, type MapImageSelect, type MapLocation, type MapPoint, type MapRectangle,
} from '@/lib/map-source';

type MapboxSelectorProps = { onImageSelect: MapImageSelect; onClose: () => void };
type MapProvider = 'openstreetmap' | 'mapbox';
type TileEntry = { image: HTMLImageElement; promise: Promise<HTMLImageElement>; loaded: boolean };
type DragState = { pointer: number; start: MapPoint; center: MapPoint; mode: 'pan' | 'select' };
const MIN_CROP_SIZE = 128;
const INITIAL_CENTER = { longitude: 10.7522, latitude: 59.9139 };

/** Uses browser-cached tiles. Export fetches only the extra tiles needed for the chosen adjustment margin. */
export default function MapboxSelector({ onImageSelect, onClose }: MapboxSelectorProps) {
  const [center, setCenter] = useState<MapLocation>(INITIAL_CENTER);
  const [zoom, setZoom] = useState(14);
  const [provider, setProvider] = useState<MapProvider>('openstreetmap');
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [mode, setMode] = useState<'pan' | 'select'>('pan');
  const [selection, setSelection] = useState<MapRectangle | null>(null);
  const [dragging, setDragging] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<LocationResult[]>([]);
  const [searchStatus, setSearchStatus] = useState('');
  const [searching, setSearching] = useState(false);
  const [locationName, setLocationName] = useState<string>();
  const [marker, setMarker] = useState<MapLocation | null>(null);
  const [renderedKey, setRenderedKey] = useState('');
  const [tileError, setTileError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const viewportRef = useRef<HTMLDivElement>(null);
  const [viewportElement, setViewportElement] = useState<HTMLDivElement | null>(null);
  const attachViewport = useCallback((element: HTMLDivElement | null) => { viewportRef.current = element; setViewportElement(element); }, []);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tileCache = useRef(new Map<string, TileEntry>());
  const drag = useRef<DragState | null>(null);
  const searchAbort = useRef<AbortController | null>(null);
  const alive = useRef(true);
  const mapboxToken = process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN;
  const attribution = provider === 'mapbox' ? '© Mapbox © OpenStreetMap © Maxar' : '© OpenStreetMap contributors';
  const snapshotKey = `${provider}/${zoom}/${center.longitude}/${center.latitude}/${viewport.width}/${viewport.height}/${retry}`;
  const tiles = useMemo(() => visibleMapTiles(viewport, center, zoom), [viewport, center, zoom]);
  const ready = viewport.width > 0 && renderedKey === snapshotKey && !tileError;

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; searchAbort.current?.abort(); };
  }, []);

  useEffect(() => {
    const element = viewportElement;
    if (!element) return;
    const observer = new ResizeObserver(entries => {
      const { width, height } = entries[0].contentRect;
      setViewport({ width: Math.max(1, Math.floor(width)), height: Math.max(1, Math.floor(height)) });
      setSelection(null);
      drag.current = null;
      setDragging(false);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [viewportElement]);

  const loadTile = useCallback((url: string): TileEntry => {
    const existing = tileCache.current.get(url);
    if (existing) return existing;
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.referrerPolicy = 'strict-origin-when-cross-origin';
    let entry: TileEntry;
    const promise = new Promise<HTMLImageElement>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        image.onload = null;
        image.onerror = null;
        tileCache.current.delete(url);
        reject(new Error('Kartbildet brukte for lang tid.'));
      }, 15000);
      image.onload = () => { window.clearTimeout(timer); entry.loaded = true; resolve(image); };
      image.onerror = () => { window.clearTimeout(timer); tileCache.current.delete(url); reject(new Error('Kartbildet kunne ikke lastes.')); };
    });
    entry = { image, promise, loaded: false };
    tileCache.current.set(url, entry);
    // Keep memory bounded. Browser HTTP caching remains responsible for persistence.
    if (tileCache.current.size > 160) {
      const oldKey = tileCache.current.keys().next().value;
      if (oldKey) tileCache.current.delete(oldKey);
    }
    image.src = url;
    return entry;
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || viewport.width <= 0 || viewport.height <= 0) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    let cancelled = false;
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    context.fillStyle = '#e8edf0';
    context.fillRect(0, 0, canvas.width, canvas.height);
    setTileError(false);
    const entries = tiles.map(tile => {
      const url = provider === 'mapbox'
        ? `https://api.mapbox.com/v4/mapbox.satellite/${zoom}/${tile.x}/${tile.y}.jpg90?access_token=${encodeURIComponent(mapboxToken || '')}`
        : `https://tile.openstreetmap.org/${zoom}/${tile.x}/${tile.y}.png`;
      const entry = loadTile(url);
      if (entry.loaded) context.drawImage(entry.image, tile.left, tile.top, TILE_SIZE, TILE_SIZE);
      return entry.promise.then(image => {
        if (!cancelled) context.drawImage(image, tile.left, tile.top, TILE_SIZE, TILE_SIZE);
      });
    });
    void Promise.allSettled(entries).then(outcomes => {
      if (cancelled) return;
      const failed = outcomes.some(result => result.status === 'rejected');
      setTileError(failed);
      if (!failed) setRenderedKey(snapshotKey);
    });
    return () => { cancelled = true; };
  }, [tiles, viewport, provider, zoom, mapboxToken, loadTile, snapshotKey]);

  const setViewCenter = useCallback((point: MapPoint, nextZoom = zoom) => {
    const world = TILE_SIZE * 2 ** nextZoom;
    const bounded = {
      x: Math.max(viewport.width / 2, Math.min(world - viewport.width / 2, point.x)),
      y: Math.max(viewport.height / 2, Math.min(world - viewport.height / 2, point.y)),
    };
    setCenter(unprojectPoint(bounded, nextZoom));
    setSelection(null);
  }, [zoom, viewport]);

  const changeZoom = useCallback((change: number, anchor?: MapPoint) => {
    if (exporting || drag.current) return;
    const nextZoom = Math.max(MIN_MAP_ZOOM, Math.min(MAX_MAP_ZOOM, zoom + change));
    if (nextZoom === zoom) return;
    const point = projectLocation(center, zoom);
    const offset = anchor ? { x: anchor.x - viewport.width / 2, y: anchor.y - viewport.height / 2 } : { x: 0, y: 0 };
    const factor = 2 ** (nextZoom - zoom);
    setViewCenter({ x: (point.x + offset.x) * factor - offset.x, y: (point.y + offset.y) * factor - offset.y }, nextZoom);
    setZoom(nextZoom);
    setMode('pan');
  }, [exporting, zoom, center, viewport, setViewCenter]);

  useEffect(() => {
    const element = viewportRef.current;
    if (!element) return;
    let lastZoom = 0;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (mode === 'select' || Date.now() - lastZoom < 180 || Math.abs(event.deltaY) < 3) return;
      lastZoom = Date.now();
      const rect = element.getBoundingClientRect();
      changeZoom(event.deltaY < 0 ? 1 : -1, { x: event.clientX - rect.left, y: event.clientY - rect.top });
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [changeZoom, mode]);

  const pointerPosition = (event: React.PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: Math.max(0, Math.min(viewport.width, event.clientX - rect.left)), y: Math.max(0, Math.min(viewport.height, event.clientY - rect.top)) };
  };

  const finishDrag = (event: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    const current = drag.current;
    if (!current || current.pointer !== event.pointerId) return;
    if (current.mode === 'select') {
      const rect = selectionRectangle(current.start, pointerPosition(event));
      setSelection(cancelled ? null : rect);
    }
    drag.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const search = async (event: React.FormEvent) => {
    event.preventDefault();
    const searchText = query.trim();
    if (searchText.length < 2) return;
    searchAbort.current?.abort();
    const controller = new AbortController();
    searchAbort.current = controller;
    setSearching(true);
    setResults([]);
    setSearchStatus('');
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    try {
      const params = new URLSearchParams({ sok: searchText, treffPerSide: '6', utkoordsys: '4258' });
      const requests = await Promise.allSettled([
        fetch(`https://ws.geonorge.no/adresser/v1/sok?${params}`, { signal: controller.signal }).then(response => { if (!response.ok) throw new Error('Søket er utilgjengelig.'); return response.json(); }),
        fetch(`https://api.kartverket.no/stedsnavn/v1/navn?${params}`, { signal: controller.signal }).then(response => { if (!response.ok) throw new Error('Søket er utilgjengelig.'); return response.json(); }),
      ]);
      if (!alive.current || searchAbort.current !== controller) return;
      if (requests.every(result => result.status === 'rejected')) {
        setSearchStatus('Søket er midlertidig utilgjengelig. Prøv igjen, eller finn området ved å flytte kartet.');
        return;
      }
      const addresses = requests[0].status === 'fulfilled' ? parseAddressResults(requests[0].value) : [];
      const places = requests[1].status === 'fulfilled' ? parsePlaceResults(requests[1].value) : [];
      const found = [...addresses, ...places];
      setResults(found);
      setSearchStatus(found.length ? `${found.length} treff. Velg riktig sted.` : 'Ingen treff. Prøv gatenavn med husnummer og kommune, eller et stedsnavn.');
    } finally {
      window.clearTimeout(timeout);
      if (alive.current && searchAbort.current === controller) setSearching(false);
    }
  };

  const chooseResult = (result: LocationResult) => {
    // Navigation is explicit: stale/background search responses never move the map.
    searchAbort.current?.abort();
    searchAbort.current = null;
    setSearching(false);
    setCenter({ longitude: result.longitude, latitude: result.latitude });
    setMarker({ longitude: result.longitude, latitude: result.latitude });
    setZoom(result.kind === 'address' ? 17 : 16);
    setSelection(null);
    setMode('pan');
    setLocationName(result.name);
    setResults([]);
    setSearchStatus(`Viser ${result.name}. Flytt kartet og velg området du trenger.`);
    viewportRef.current?.focus();
  };

  const exportMap = async () => {
    if (!ready || !canvasRef.current || exporting || dragging || (selection && (selection.width < MIN_CROP_SIZE || selection.height < MIN_CROP_SIZE))) return;
    setExporting(true);
    setExportError('');
    try {
      const selected = selection || { x: 0, y: 0, ...viewport };
      const captureViewportRect = expandedSelectionRectangle(selected);
      const rect = clampWorldRectangle(viewportRectangleToWorld(captureViewportRect, viewport, center, zoom), zoom);
      const output = document.createElement('canvas');
      output.width = rect.width;
      output.height = rect.height;
      const context = output.getContext('2d');
      if (!context) throw new Error('Nettleseren kunne ikke opprette kartbildet.');
      context.fillStyle = '#e8edf0';
      context.fillRect(0, 0, output.width, output.height);
      await Promise.all(tilesInWorldRectangle(rect, zoom).map(tile => {
        const url = provider === 'mapbox'
          ? `https://api.mapbox.com/v4/mapbox.satellite/${zoom}/${tile.x}/${tile.y}.jpg90?access_token=${encodeURIComponent(mapboxToken || '')}`
          : `https://tile.openstreetmap.org/${zoom}/${tile.x}/${tile.y}.png`;
        return loadTile(url).promise.then(image => {
          context.drawImage(image, tile.left, tile.top, TILE_SIZE, TILE_SIZE);
        });
      }));
      const credit = provider === 'mapbox' ? attribution : `${attribution} · openstreetmap.org/copyright`;
      const selectedWorld = viewportRectangleToWorld(selected, viewport, center, zoom);
      const focusLeft = Math.max(selectedWorld.x, rect.x);
      const focusTop = Math.max(selectedWorld.y, rect.y);
      const focusWidth = Math.min(selectedWorld.x + selectedWorld.width, rect.x + rect.width) - focusLeft;
      const focusHeight = Math.min(selectedWorld.y + selectedWorld.height, rect.y + rect.height) - focusTop;
      await onImageSelect(output.toDataURL('image/png'), { naturalWidth: output.width, naturalHeight: output.height }, {
        provider, attribution: credit, northOffset: 0, locationName,
        bounds: worldRectangleBounds(rect, zoom),
        ...(focusWidth > 0 && focusHeight > 0 ? { initialFocus: { x: focusLeft - rect.x, y: focusTop - rect.y, width: focusWidth, height: focusHeight } } : {}),
      });
      if (alive.current) onClose();
    } catch (error) {
      if (alive.current) setExportError(error instanceof Error ? error.message : 'Kartutsnittet kunne ikke åpnes. Prøv igjen.');
    } finally {
      if (alive.current) setExporting(false);
    }
  };

  const markerPoint = marker ? projectLocation(marker, zoom) : null;
  const centerPoint = projectLocation(center, zoom);
  const markerScreen = markerPoint ? { x: markerPoint.x - centerPoint.x + viewport.width / 2, y: markerPoint.y - centerPoint.y + viewport.height / 2 } : null;
  const captureSelection = selection ? expandedSelectionRectangle(selection) : null;

  return (
    <Dialog open onOpenChange={open => { if (!open && !exporting) onClose(); }}>
      <DialogContent className="flex h-[100dvh] w-screen max-w-none flex-col gap-0 overflow-hidden rounded-none border-0 p-0 sm:h-[94dvh] sm:w-[96vw] sm:max-w-[1600px] sm:rounded-2xl" onEscapeKeyDown={event => { if (exporting) event.preventDefault(); }}>
        <header className="border-b bg-background px-4 pb-4 pt-5 pr-12 sm:px-6 sm:pr-12 [@media(max-height:600px)]:pb-2 [@media(max-height:600px)]:pt-3">
          <DialogTitle className="flex items-center gap-2 text-xl"><MapPin className="h-5 w-5 text-primary" /> Finn arrangementsområdet</DialogTitle>
          <DialogDescription className="mt-1 [@media(max-height:600px)]:hidden">Søk etter en adresse eller et sted i Norge. Flytt kartet, zoom inn og velg utsnitt.</DialogDescription>
          <form onSubmit={search} className="relative mt-4 flex max-w-3xl gap-2 [@media(max-height:600px)]:mt-2">
            <label htmlFor="map-address-search" className="sr-only">Adresse eller stedsnavn</label>
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input id="map-address-search" autoFocus autoComplete="off" className="bg-muted/30 pl-10" placeholder="F.eks. Frognerparken eller Storgata 1, Oslo" value={query} maxLength={200} onChange={event => { searchAbort.current?.abort(); searchAbort.current = null; setSearching(false); setQuery(event.target.value); setResults([]); setSearchStatus(''); }} disabled={exporting} />
            </div>
            <Button type="submit" disabled={query.trim().length < 2 || searching || exporting}>{searching ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Search className="mr-2 h-4 w-4" />}Søk</Button>
            {results.length > 0 && <ul aria-label="Søkeresultater" className="absolute left-0 right-0 top-full z-30 mt-2 max-h-[45dvh] overflow-auto rounded-xl border bg-background p-1 shadow-xl">
              {results.map(result => <li key={result.id}><button type="button" onClick={() => chooseResult(result)} className="flex w-full items-start gap-3 rounded-lg p-3 text-left hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><span><span className="block text-sm font-medium">{result.name}</span><span className="block text-xs text-muted-foreground">{result.detail}</span></span></button></li>)}
              <li className="px-3 py-2 text-xs text-muted-foreground">Adresser og stedsnavn: <a href="https://www.kartverket.no/" target="_blank" rel="noreferrer" className="underline">© Kartverket</a></li>
            </ul>}
          </form>
          <p role="status" className="mt-2 min-h-4 text-xs text-muted-foreground [@media(max-height:600px)]:sr-only">{searching ? 'Søker i adresser og stedsnavn …' : searchStatus}</p>
        </header>

        <div className="flex flex-wrap items-center gap-2 border-b bg-muted/20 px-4 py-2 sm:px-6">
          <div role="group" aria-label="Kartverktøy" className="flex gap-1 rounded-lg border bg-background p-1">
            <Button size="sm" variant={mode === 'pan' ? 'default' : 'ghost'} aria-pressed={mode === 'pan'} disabled={exporting} onClick={() => setMode('pan')}><Hand className="mr-2 h-4 w-4" />Flytt kart</Button>
            <Button size="sm" variant={mode === 'select' ? 'default' : 'ghost'} aria-pressed={mode === 'select'} disabled={exporting} onClick={() => { setMode('select'); setSelection(null); }}><SquareDashed className="mr-2 h-4 w-4" />Tegn utsnitt</Button>
          </div>
          {selection && <Button variant="ghost" size="sm" disabled={exporting} onClick={() => { setSelection(null); setMode('pan'); }}><Maximize2 className="mr-2 h-4 w-4" />Hele visningen</Button>}
          {mapboxToken && <label className="ml-auto flex items-center gap-2 text-sm"><span>Karttype</span><select className="h-9 rounded-md border bg-background px-2" value={provider} disabled={exporting} onChange={event => { setProvider(event.target.value as MapProvider); setExportError(''); }}><option value="openstreetmap">Gatekart</option><option value="mapbox">Satellitt</option></select></label>}
        </div>

        <div className="relative min-h-0 flex-1 overflow-hidden bg-slate-100">
          <div ref={attachViewport} tabIndex={0} role="region" aria-label="Kartutsnitt. Bruk piltastene for å flytte og pluss eller minus for å zoome." aria-busy={!ready} className={cn('absolute inset-0 overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary', mode === 'select' ? 'cursor-crosshair' : dragging ? 'cursor-grabbing' : 'cursor-grab')} style={{ touchAction: 'none' }}
            onPointerDown={event => {
              if (exporting || event.button !== 0 || drag.current) return;
              const point = pointerPosition(event);
              drag.current = { pointer: event.pointerId, start: point, center: projectLocation(center, zoom), mode };
              setDragging(true);
              if (mode === 'select') setSelection({ ...point, width: 0, height: 0 });
              else setSelection(null);
              event.currentTarget.setPointerCapture(event.pointerId);
              event.currentTarget.focus();
              event.preventDefault();
            }}
            onPointerMove={event => {
              const current = drag.current;
              if (!current || current.pointer !== event.pointerId) return;
              const point = pointerPosition(event);
              if (current.mode === 'select') setSelection(selectionRectangle(current.start, point));
              else setViewCenter({ x: current.center.x - (point.x - current.start.x), y: current.center.y - (point.y - current.start.y) });
            }}
            onPointerUp={event => finishDrag(event)}
            onPointerCancel={event => finishDrag(event, true)}
            onLostPointerCapture={() => { drag.current = null; setDragging(false); }}
            onKeyDown={event => {
              if (exporting) return;
              if (event.key === '+' || event.key === '=') { event.preventDefault(); changeZoom(1); }
              else if (event.key === '-') { event.preventDefault(); changeZoom(-1); }
              else if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
                event.preventDefault();
                const point = projectLocation(center, zoom);
                const step = event.shiftKey ? 240 : 80;
                setViewCenter({ x: point.x + (event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0), y: point.y + (event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0) });
              }
            }}>
            <canvas ref={canvasRef} className="pointer-events-none block h-full w-full" aria-hidden="true" />
            {markerScreen && markerScreen.x >= 0 && markerScreen.x <= viewport.width && markerScreen.y >= 0 && markerScreen.y <= viewport.height && <span className="pointer-events-none absolute -translate-x-1/2 -translate-y-full text-rose-600 drop-shadow-md" style={{ left: markerScreen.x, top: markerScreen.y }}><MapPin className="h-8 w-8 fill-white" /></span>}
            {captureSelection && <div data-testid="capture-margin" className="pointer-events-none absolute border-2 border-dashed border-sky-500 bg-sky-500/5" style={{ left: captureSelection.x, top: captureSelection.y, width: captureSelection.width, height: captureSelection.height }}><span className="absolute left-2 top-2 rounded bg-sky-600 px-2 py-1 text-xs font-semibold text-white">Justeringsmarg tas med</span></div>}
            {selection && <div className="pointer-events-none absolute border-2 border-emerald-500 bg-emerald-500/10 shadow-[0_0_0_9999px_rgba(15,23,42,0.25)]" style={{ left: selection.x, top: selection.y, width: selection.width, height: selection.height }}><span className="absolute bottom-2 left-2 rounded bg-emerald-600 px-2 py-1 text-xs font-semibold text-white">Valgt område</span></div>}
          </div>
          <div className="pointer-events-none absolute left-3 top-3 right-16 flex items-center gap-2"><span className="rounded-lg border bg-background/95 px-3 py-2 text-xs shadow-sm">{mode === 'select' ? 'Dra fra et hjørne til motsatt hjørne.' : 'Dra for å flytte · Rull eller bruk +/− for å zoome'}</span>{!ready && !tileError && <span className="flex items-center gap-1 rounded-lg bg-background/95 p-2 text-xs"><Loader2 className="h-3 w-3 animate-spin" />Laster kart</span>}</div>
          <div className="absolute right-3 top-3 flex flex-col gap-1 rounded-xl border bg-background p-1 shadow-md [@media(max-height:600px)]:flex-row [@media(max-height:600px)]:items-center"><Button size="icon" variant="ghost" aria-label="Zoom inn" disabled={zoom >= MAX_MAP_ZOOM || exporting} onClick={() => changeZoom(1)}><ZoomIn className="h-5 w-5" /></Button><span className="text-center text-xs text-muted-foreground">{zoom}</span><Button size="icon" variant="ghost" aria-label="Zoom ut" disabled={zoom <= MIN_MAP_ZOOM || exporting} onClick={() => changeZoom(-1)}><ZoomOut className="h-5 w-5" /></Button><span aria-label="Nord er opp" className="mx-auto my-2 text-center text-xs font-bold [@media(max-height:600px)]:mx-2 [@media(max-height:600px)]:my-0">N<br />↑</span></div>
          {tileError && <div role="alert" className="absolute bottom-12 left-3 right-3 mx-auto flex max-w-xl flex-wrap items-center gap-3 rounded-xl border bg-background p-4 shadow-lg"><p className="flex-1 text-sm">Noen kartbilder mangler. Prøv igjen før du bruker utsnittet.</p><Button size="sm" variant="outline" onClick={() => setRetry(value => value + 1)}>Prøv igjen</Button>{provider === 'mapbox' && <Button size="sm" onClick={() => setProvider('openstreetmap')}>Bruk gatekart</Button>}</div>}
          {provider === 'mapbox' && <a className="mapboxgl-ctrl-logo absolute bottom-2 left-2" href="https://www.mapbox.com/" target="_blank" rel="noreferrer" aria-label="Mapbox" />}
          <div className="absolute bottom-0 right-0 rounded-tl bg-white/95 px-2 py-1 text-[11px] text-slate-700">
            {provider === 'mapbox' && <><a href="https://www.mapbox.com/about/maps/" target="_blank" rel="noreferrer">© Mapbox</a>{' '}<a href="https://www.maxar.com/" target="_blank" rel="noreferrer">© Maxar</a>{' '}</>}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>{' · '}<a href={provider === 'mapbox' ? `https://apps.mapbox.com/feedback/#/${center.longitude}/${center.latitude}/${zoom}` : 'https://www.openstreetmap.org/fixthemap'} target="_blank" rel="noreferrer">Rett kartet</a>
          </div>
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t bg-background px-4 py-4 sm:px-6 [@media(max-height:600px)]:py-2">
          <div className="min-w-0 text-sm [@media(max-height:600px)]:sr-only"><p className="flex items-center gap-2 font-medium"><Check className="h-4 w-4 text-emerald-600" />{selection && (selection.width < MIN_CROP_SIZE || selection.height < MIN_CROP_SIZE) ? 'Tegn et større utsnitt for et lesbart kart' : selection ? 'Vi tar med 20 % ekstra marg rundt det markerte området' : 'Vi tar med 20 % ekstra marg rundt hele kartvisningen'}</p><p className="mt-1 text-xs text-muted-foreground">Margen gjør at du kan flytte og rotere kartgrunnlaget i neste steg. Nord er opp ved import.</p>{exportError && <p role="alert" className="mt-1 text-sm text-destructive">{exportError}</p>}</div>
          <Button onClick={exportMap} size="lg" disabled={!ready || exporting || dragging || Boolean(selection && (selection.width < MIN_CROP_SIZE || selection.height < MIN_CROP_SIZE))} className="w-full gap-2 sm:w-auto">{exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowDownToLine className="h-4 w-4" />}{exporting ? 'Åpner kartutsnitt …' : 'Bruk dette kartutsnittet'}</Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
