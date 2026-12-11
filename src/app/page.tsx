'use client';

import { Suspense, useCallback, useEffect, useEffectEvent, useRef, useState, type SetStateAction } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import { Check, Loader2 } from 'lucide-react';
import Header from '@/components/layout/header';
import MobileBottomNav from '@/components/layout/mobile-bottom-nav';
import GridMapper, { type GridMapperProps } from '@/components/grid-mapper';
import ControlPanel from '@/components/control-panel';
import ImageSourceSelector from '@/components/image-source-selector';
import MapboxSelector from '@/components/mapbox-selector';
import MapAttribution from '@/components/map-attribution';
import ShareModal from '@/components/share-modal';
import ExportDialog from '@/components/export-dialog';
import LoginModal from '@/components/auth/login-modal';
import MicrosoftIntegrationModal from '@/components/microsoft/microsoft-integration-modal';
import GoogleDriveIntegrationModal from '@/components/google/google-drive-integration-modal';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { createMapDocument, documentFromApi, getEffectiveSettings, updateGlobalTransform, type MapDocument, type SliceSettings } from '@/lib/map-document';
import { getCellSizePx, getGridPartitions, getGridSplitLimits, getSliceRect, normalizeRotation } from '@/lib/map-geometry';
import { prepareMapImage } from '@/lib/map-image';
import { loadMapImage, renderMapSheet, safeExportName } from '@/lib/map-export';
import type { MapImageSelect, MapImportMetadata } from '@/lib/map-source';

const errorMessage = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;

function HomeContent() {
  const [map, setMap] = useState<MapDocument>(createMapDocument);
  const [savedMap, setSavedMap] = useState<MapDocument | null>(null);
  const [currentMapId, setCurrentMapId] = useState<string | null>(null);
  const mapIdRef = useRef<string | null>(null);
  const documentGeneration = useRef(0);
  const loadedMapIdentity = useRef<{ id: string; ownerId: string } | null>(null);
  const loadingMap = useRef(false);
  const loginSucceeded = useRef(false);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [selectedSliceIndex, setSelectedSliceIndex] = useState<number | null>(null);
  const [isRotationMode, setIsRotationMode] = useState(false);
  const [isShared, setIsShared] = useState(false);
  const [accessCode, setAccessCode] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const saving = useRef<Promise<string | null> | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const importRequest = useRef(0);
  const importingRequest = useRef<number | null>(null);
  const [isLoadingMap, setIsLoadingMap] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState('');
  const [showMapPicker, setShowMapPicker] = useState(false);
  const [showMobileControls, setShowMobileControls] = useState(false);
  const [showLogin, setShowLogin] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [confirmNew, setConfirmNew] = useState(false);
  const [microsoftTab, setMicrosoftTab] = useState<'onedrive' | 'teams'>('onedrive');
  const [showMicrosoft, setShowMicrosoft] = useState(false);
  const [microsoftImage, setMicrosoftImage] = useState<Blob>();
  const [showGoogleDrive, setShowGoogleDrive] = useState(false);
  const pendingAction = useRef<'save' | 'share' | null>(null);
  const { user, loading: authLoading } = useAuth();
  const { toast } = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();
  const editId = searchParams.get('edit');
  const userId = user?.id;
  const dirty = !!map.imageSrc && map !== savedMap;

  const setField = <K extends keyof MapDocument>(field: K, action: SetStateAction<MapDocument[K]>) => {
    setMap(previous => {
      const value = typeof action === 'function' ? (action as (old: MapDocument[K]) => MapDocument[K])(previous[field]) : action;
      if (Object.is(value, previous[field])) return previous;
      if (field === 'imageZoom') return updateGlobalTransform(previous, { zoom: value as number });
      if (field === 'imageRotation') return updateGlobalTransform(previous, { rotation: value as number });
      if (field === 'panOffset') return updateGlobalTransform(previous, { panOffset: value as MapDocument['panOffset'] });
      return { ...previous, [field]: value };
    });
  };

  useEffect(() => {
    if (!editId || !userId) return;
    // Reauthentication must preserve the open owner's unsaved work.
    if (loadedMapIdentity.current?.id === editId && loadedMapIdentity.current.ownerId === userId && mapIdRef.current === editId) return;
    const controller = new AbortController();
    const generation = ++documentGeneration.current;
    const finishLoading = () => {
      if (generation === documentGeneration.current) {
        loadingMap.current = false;
        setIsLoadingMap(false);
      }
    };
    importRequest.current++; importingRequest.current = null; setIsImporting(false);
    loadingMap.current = true;
    saving.current = null; setIsSaving(false);
    setIsLoadingMap(true);
    void (async () => {
      try {
        const response = await fetch(`/api/grid-maps/${encodeURIComponent(editId)}`, { credentials: 'include', signal: controller.signal });
        const data = await response.json();
        if (!response.ok || data.userId !== userId) throw new Error('Kartet finnes ikke, eller du har ikke tilgang til å redigere det.');
        if (controller.signal.aborted || generation !== documentGeneration.current) return;
        const loadedMap = documentFromApi(data);
        setMap(loadedMap);
        setSavedMap(loadedMap);
        setCurrentMapId(editId); mapIdRef.current = editId;
        loadedMapIdentity.current = { id: editId, ownerId: userId };
        setImageFile(null); setSelectedSliceIndex(null); setIsRotationMode(false);
        setIsShared(data.shared === true); setAccessCode(data.accessCode ?? null);
      } catch (error) {
        if (!controller.signal.aborted && generation === documentGeneration.current) {
          pendingAction.current = null;
          toast({ variant: 'destructive', title: 'Kunne ikke åpne kartet', description: errorMessage(error, 'Prøv igjen.') });
        }
      } finally { if (!controller.signal.aborted) finishLoading(); }
    })();
    return () => {
      controller.abort();
      finishLoading();
    };
  }, [editId, userId, toast]);

  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [dirty]);

  const updateSlice = useCallback((index: number, changes: Partial<SliceSettings>) => {
    setMap(previous => {
      if (index < 0 || index >= previous.splitCols * previous.splitRows) return previous;
      return { ...previous, sliceImageSettings: { ...previous.sliceImageSettings, [index]: {
        ...getEffectiveSettings(previous, index), ...changes,
      } } };
    });
  }, []);

  const resetSlice = (index: number) => setMap(previous => {
    const settings = { ...previous.sliceImageSettings };
    delete settings[index];
    return { ...previous, sliceImageSettings: settings };
  });

  const changeSplit = (axis: 'splitCols' | 'splitRows', action: SetStateAction<number>) => {
    setSelectedSliceIndex(null); setIsRotationMode(false);
    setMap(previous => {
      const count = typeof action === 'function' ? action(previous[axis]) : action;
      if (!Number.isFinite(count)) return previous;
      let limits = { cols: 10, rows: 10 };
      try { if (previous.imageDimensions) limits = getGridSplitLimits(previous.imageDimensions, getCellSizePx(previous.cellSize, previous.unit, previous.dpi), previous.gridOffset); }
      catch { return previous; }
      const next = { ...previous, [axis]: Math.min(10, axis === 'splitCols' ? limits.cols : limits.rows, Math.max(1, Math.round(count))) };
      if (next[axis] === previous[axis]) return previous;
      // A different layout defines different geographic sheets; do not silently reassign old crops.
      return { ...next, sliceImageSettings: {}, sliceNames: Array.from({ length: next.splitCols * next.splitRows }, (_, i) => previous.sliceNames[i] || `Del ${i + 1}`) };
    });
  };

  const rotate = (angle: number) => {
    if (!Number.isFinite(angle)) return;
    if (selectedSliceIndex === null) setField('imageRotation', normalizeRotation(angle));
    else updateSlice(selectedSliceIndex, { rotation: normalizeRotation(angle) });
  };
  const activeSettings = getEffectiveSettings(map, selectedSliceIndex);

  const importImage = async (src: string, file?: File, source?: MapImportMetadata, request = ++importRequest.current) => {
    const image = await loadMapImage(src);
    if (request !== importRequest.current) return;
    const prepared = await prepareMapImage(src, image);
    if (request !== importRequest.current) return;
    const { width, height, src: imageSrc, optimized } = prepared;
    const focus = source?.initialFocus;
    const persistentSource = source ? (({ initialFocus: _initialFocus, ...metadata }) => metadata)(source) : null;
    const preparationScale = width / image.naturalWidth;
    const scaledFocus = focus && [focus.x, focus.y, focus.width, focus.height].every(Number.isFinite) && focus.width > 0 && focus.height > 0
      ? { x: focus.x * preparationScale, y: focus.y * preparationScale, width: focus.width * preparationScale, height: focus.height * preparationScale }
      : null;
    const cellSize = Math.max(8, Math.round(width / 24));
    let initialZoom = 1;
    let initialPan = { x: 0, y: 0 };
    if (scaledFocus) {
      // The stored image may have been scaled for the save payload. Scale the ephemeral
      // picker focus with it, then place that selected area in the first full-cell frame.
      try {
        const frame = getSliceRect({ width, height }, 1, 1, 0, cellSize);
        const zoom = Math.min(frame.width / scaledFocus.width, frame.height / scaledFocus.height);
        if (Number.isFinite(zoom) && zoom >= 0.1 && zoom <= 10) {
          const focusCenter = { x: scaledFocus.x + scaledFocus.width / 2, y: scaledFocus.y + scaledFocus.height / 2 };
          initialZoom = zoom;
          initialPan = {
            x: frame.x + frame.width / 2 - width / 2 - zoom * (focusCenter.x - width / 2),
            y: frame.y + frame.height / 2 - height / 2 - zoom * (focusCenter.y - height / 2),
          };
        }
      } catch {
        // Very small imports cannot form a full default cell; the controls will explain the grid error.
      }
    }
    // Determine contrast locally: no map image needs to be sent to an AI service.
    const sample = document.createElement('canvas'); sample.width = 32; sample.height = 32;
    const ctx = sample.getContext('2d');
    let gridColor = '#172554';
    if (ctx) {
      ctx.drawImage(image, 0, 0, 32, 32);
      const pixels = ctx.getImageData(0, 0, 32, 32).data;
      let luminance = 0;
      for (let i = 0; i < pixels.length; i += 4) luminance += .2126 * pixels[i] + .7152 * pixels[i + 1] + .0722 * pixels[i + 2];
      if (luminance / 1024 < 120) gridColor = '#ffffff';
    }
    documentGeneration.current++;
    saving.current = null; setIsSaving(false);
    setMap(previous => ({ ...createMapDocument(),
      name: (source?.locationName || (previous.imageSrc ? previous.name : file?.name.replace(/\.[^.]+$/, '') || previous.name)).slice(0, 100),
      imageSrc, imageDimensions: { width, height }, cellSize,
      imageZoom: initialZoom, panOffset: initialPan,
      gridColor, labelColor: '#172554',
      ...(file ? { imageFile: { name: file.name, type: file.type, size: file.size } } : {}),
      mapSource: persistentSource, northOffset: source?.northOffset ?? 0,
    }));
    setImageFile(file ?? null); setSelectedSliceIndex(null); setIsRotationMode(false); setShowMobileControls(false);
    toast({ title: 'Kartgrunnlaget er klart', description: optimized ? `Bildet er optimalisert for lagring (${width} × ${height} piksler). Kontroller at viktige detaljer er tydelige.` : 'Velg rutenett, plasser kartet og del inn området ved behov.' });
  };

  const handleUpload = async (file: File) => {
    const request = ++importRequest.current;
    importingRequest.current = request;
    setIsImporting(true);
    try {
      if (file.size > 50 * 1024 * 1024) throw new Error('Filen er større enn 50 MB. Bruk et mindre bilde eller en PDF med færre sider.');
      if (file.type === 'application/pdf') {
        const pdfjs = await import('pdfjs-dist');
        pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.js';
        const task = pdfjs.getDocument({ data: await file.arrayBuffer() });
        try {
          const pdf = await task.promise;
          const page = await pdf.getPage(1);
          const base = page.getViewport({ scale: 1 });
          const factor = Math.min(2.5, 8192 / base.width, 8192 / base.height, Math.sqrt(24_000_000 / (base.width * base.height)));
          const viewport = page.getViewport({ scale: factor });
          const canvas = document.createElement('canvas'); canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
          const context = canvas.getContext('2d');
          if (!context) throw new Error('PDF-en kunne ikke åpnes.');
          await page.render({ canvasContext: context, viewport }).promise;
          await importImage(canvas.toDataURL('image/png'), file, undefined, request);
          canvas.width = 0; canvas.height = 0;
          if (pdf.numPages > 1 && request === importRequest.current) toast({ title: 'Første PDF-side er importert', description: `PDF-en har ${pdf.numPages} sider. Eksporter en annen side som egen fil hvis du vil bruke den.` });
        } finally { await task.destroy(); }
      } else if (file.type.startsWith('image/')) {
        const src = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error('Filen kunne ikke leses.')); reader.onabort = () => reject(new Error('Innlesingen ble avbrutt.'));
          reader.readAsDataURL(file);
        });
        await importImage(src, file, undefined, request);
      } else throw new Error('Bruk et bilde (PNG, JPG, WebP) eller en PDF.');
    } catch (error) {
      if (request === importRequest.current) toast({ variant: 'destructive', title: 'Kunne ikke importere kartet', description: errorMessage(error, 'Prøv en annen fil.') });
    } finally { if (request === importRequest.current) { importingRequest.current = null; setIsImporting(false); } }
  };

  const handleMapImage: MapImageSelect = async (src, _dimensions, metadata) => {
    const request = ++importRequest.current;
    importingRequest.current = request;
    setIsImporting(true);
    try { await importImage(src, undefined, metadata, request); }
    finally { if (request === importRequest.current) { importingRequest.current = null; setIsImporting(false); } }
  };

  const saveMap = useCallback(async (): Promise<string | null> => {
    if (loadingMap.current || importingRequest.current !== null) return null;
    const requestedGeneration = documentGeneration.current;
    while (saving.current) {
      const existingSave = saving.current;
      await existingSave;
      if (requestedGeneration !== documentGeneration.current) return null;
      if (saving.current === existingSave) saving.current = null;
    }
    if (loadingMap.current || importingRequest.current !== null) return null;
    if (!user) { pendingAction.current = 'save'; setShowLogin(true); return null; }
    if (!map.imageSrc || !map.imageDimensions) return null;
    if (!map.name.trim()) { toast({ variant: 'destructive', title: 'Gi kartet et navn før du lagrer.' }); return null; }
    try { getGridPartitions(map.imageDimensions, map.splitCols, map.splitRows, getCellSizePx(map.cellSize, map.unit, map.dpi), map.gridOffset); }
    catch (error) { toast({ variant: 'destructive', title: 'Tilpass oppdelingen før du lagrer', description: errorMessage(error, 'Velg færre kartdeler eller mindre gridruter.') }); return null; }
    const snapshot = map;
    const generation = documentGeneration.current;
    setIsSaving(true);
    const promise = (async () => {
      try {
        const id = mapIdRef.current;
        const response = await fetch(id ? `/api/grid-maps/${id}` : '/api/grid-maps', {
          method: id ? 'PUT' : 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...snapshot, name: snapshot.name.trim() }),
        });
        const data = await response.json().catch(() => ({}));
        if (response.status === 413) throw new Error('Kartbildet er for stort for serveren. Last inn bildet på nytt for å optimalisere det, eller eksporter kartdelene lokalt.');
        if (!response.ok) throw new Error(data.error || 'Kartet kunne ikke lagres. Prøv igjen.');
        if (generation !== documentGeneration.current) return null;
        const savedId = id || data.id;
        mapIdRef.current = savedId; setCurrentMapId(savedId); setSavedMap(snapshot);
        window.dispatchEvent(new CustomEvent('mapCountChanged'));
        toast({ title: 'Kartet er lagret', description: 'Kartutsnitt, nordretning og alle deler er tatt vare på.' });
        return savedId as string;
      } catch (error) {
        if (generation === documentGeneration.current) toast({ variant: 'destructive', title: 'Lagringen mislyktes', description: errorMessage(error, 'Prøv igjen.') });
        return null;
      } finally { if (generation === documentGeneration.current) { saving.current = null; setIsSaving(false); } }
    })();
    saving.current = promise;
    return promise;
  }, [map, user, toast]);

  const handleShare = useCallback(async () => {
    if (!user) { pendingAction.current = 'share'; setShowLogin(true); return; }
    // Save the current document even when it was saved previously.
    const id = await saveMap();
    if (id) setShowShare(true);
  }, [saveMap, user]);

  useEffect(() => {
    if (!user || !pendingAction.current || loadingMap.current || importingRequest.current !== null) return;
    const action = pendingAction.current; pendingAction.current = null; setShowLogin(false);
    if (action === 'share') void handleShare(); else void saveMap();
  }, [user, handleShare, saveMap, isLoadingMap, isImporting]);

  const saveFromShortcut = useEffectEvent(saveMap);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        const active = document.activeElement;
        if (active instanceof HTMLInputElement && active.type === 'number') {
          active.blur();
          window.setTimeout(() => void saveFromShortcut(), 0);
        } else void saveFromShortcut();
      }
      if (event.key === 'Escape') setIsRotationMode(false);
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, []);

  const toggleShare = async (shared: boolean, code?: string | null) => {
    const id = mapIdRef.current;
    const generation = documentGeneration.current;
    if (!id) throw new Error('Lagre kartet før du deler det.');
    const response = await fetch(`/api/grid-maps/${id}`, { method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ shared, ...(code !== undefined ? { accessCode: code } : {}) }) });
    if (!response.ok) { const data = await response.json(); throw new Error(data.error || 'Delingsinnstillingene kunne ikke lagres.'); }
    if (generation !== documentGeneration.current || mapIdRef.current !== id) return;
    setIsShared(shared); if (code !== undefined) setAccessCode(code || null);
  };

  const newMap = () => {
    importRequest.current++; documentGeneration.current++;
    importingRequest.current = null; loadingMap.current = false; loadedMapIdentity.current = null;
    saving.current = null; setIsSaving(false); pendingAction.current = null;
    setIsImporting(false); setIsLoadingMap(false); setMap(createMapDocument()); setSavedMap(null);
    mapIdRef.current = null; setCurrentMapId(null); setImageFile(null);
    setSelectedSliceIndex(null); setIsRotationMode(false); setIsShared(false); setAccessCode(null);
    setShowShare(false); setShowMobileControls(false); setConfirmNew(false);
    router.replace('/');
  };

  const exportMap = async (selected: boolean[]) => {
    if (!map.imageSrc || isExporting) return;
    const indices = Array.from({ length: map.splitCols * map.splitRows }, (_, i) => i).filter(i => selected[i]);
    if (!indices.length) return;
    setIsExporting(true);
    try {
      const image = await loadMapImage(map.imageSrc);
      const zip = new JSZip();
      for (let i = 0; i < indices.length; i++) {
        const index = indices[i]; setExportProgress(`Lager kart ${i + 1} av ${indices.length}`);
        const blob = await renderMapSheet(map, index, image);
        const filename = `${safeExportName(map.name)}-${String(index + 1).padStart(2, '0')}-${safeExportName(map.sliceNames[index] || `Del-${index + 1}`)}.png`;
        if (indices.length === 1) saveAs(blob, filename); else zip.file(filename, blob);
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      }
      if (indices.length > 1) {
        setExportProgress('Pakker kartdelene');
        saveAs(await zip.generateAsync({ type: 'blob', compression: 'STORE' }), `${safeExportName(map.name)}-kartdeler.zip`);
      }
      setShowExport(false);
      toast({ title: 'Eksporten er klar', description: `${indices.length} kartdel${indices.length > 1 ? 'er' : ''} med rutenett og nordpil.` });
    } catch (error) { toast({ variant: 'destructive', title: 'Eksporten mislyktes', description: errorMessage(error, 'Prøv igjen med færre kartdeler.') }); }
    finally { setIsExporting(false); setExportProgress(''); }
  };

  const openMicrosoft = async (tab: 'onedrive' | 'teams') => {
    if (!map.imageSrc) return;
    try {
      if (tab === 'teams') {
        const id = await saveMap();
        if (!id) return;
        if (!isShared) { setShowShare(true); toast({ title: 'Aktiver delingslenken først', description: 'Åpne Microsoft Teams fra menyen når kartet er delt.' }); return; }
      }
      setMicrosoftImage(await renderMapSheet(map, selectedSliceIndex ?? 0));
      setMicrosoftTab(tab); setShowMicrosoft(true);
    } catch (error) { toast({ variant: 'destructive', title: 'Kartbildet kunne ikke klargjøres', description: errorMessage(error, 'Prøv igjen.') }); }
  };

  const gridProps: GridMapperProps = {
    imageSrc: map.imageSrc, imageFile, imageDimensions: map.imageDimensions,
    onImageUpload: handleUpload,
    onImageLoad: dimensions => setMap(previous => previous.imageDimensions?.width === dimensions.width && previous.imageDimensions.height === dimensions.height ? previous : { ...previous, imageDimensions: dimensions }),
    cellSize: map.cellSize, setCellSize: value => setField('cellSize', value), unit: map.unit, setUnit: value => setField('unit', value), dpi: map.dpi, setDpi: value => setField('dpi', value),
    gridOffset: map.gridOffset, gridColor: map.gridColor, setGridColor: value => setField('gridColor', value), labelColor: map.labelColor, setLabelColor: value => setField('labelColor', value),
    backgroundColor: map.backgroundColor, setBackgroundColor: value => setField('backgroundColor', value), gridThickness: map.gridThickness, setGridThickness: value => setField('gridThickness', value),
    splitCols: map.splitCols, setSplitCols: value => changeSplit('splitCols', value), splitRows: map.splitRows, setSplitRows: value => changeSplit('splitRows', value),
    sliceNames: map.sliceNames, setSliceNames: value => setField('sliceNames', value), showCenterCoords: map.showCenterCoords, setShowCenterCoords: value => setField('showCenterCoords', value),
    showScaleBar: map.showScaleBar, setShowScaleBar: value => setField('showScaleBar', value), isGridCropped: false, onGridCropChange: () => {},
    selectedSliceIndex, setSelectedSliceIndex, mapName: map.name, setMapName: value => setField('name', value),
    imageZoom: map.imageZoom, setImageZoom: value => setField('imageZoom', value), panOffset: map.panOffset, setPanOffset: value => setField('panOffset', value),
    sliceImageSettings: map.sliceImageSettings, onSliceImageSettingsChange: updateSlice, onResetSliceSettings: resetSlice,
    onResetAllSliceSettings: () => setField('sliceImageSettings', {}), showReferencePoints: map.showReferencePoints, onToggleReferencePoints: value => setField('showReferencePoints', value),
    referenceColors: map.referenceColors, setReferenceColors: value => setField('referenceColors', value),
    imageRotation: map.imageRotation, onRotateImage: direction => rotate((activeSettings.rotation ?? 0) + (direction === 'left' ? -90 : 90)),
    onSetNorthUp: () => rotate(-map.northOffset), isRotationMode, onToggleRotationMode: () => setIsRotationMode(previous => !previous), onInteractiveRotation: rotate,
    compassLetters: map.compassLetters, onCompassLettersChange: value => setField('compassLetters', value),
    northOffset: map.northOffset, onNorthOffsetChange: value => setField('northOffset', normalizeRotation(value)),
    onChooseMap: () => setShowMapPicker(true),
  };

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background text-foreground">
      <Header onExport={() => setShowExport(true)} onShare={handleShare} onSave={saveMap}
        onNewMap={() => dirty ? setConfirmNew(true) : newMap()}
        onOneDriveIntegration={() => openMicrosoft('onedrive')} onTeamsIntegration={() => openMicrosoft('teams')} onGoogleDriveIntegration={() => setShowGoogleDrive(true)}
        hasImage={!!map.imageSrc && !isImporting && !isLoadingMap} gridMapperProps={gridProps} currentEditId={currentMapId}
        onSignIn={() => setShowLogin(true)} onMobileControlsToggle={() => setShowMobileControls(true)} busy={isSaving || isExporting} saveStatus={isSaving ? 'Lagrer …' : dirty ? 'Ikke lagret' : map.imageSrc ? 'Lagret' : undefined} />
      <div className="flex h-10 shrink-0 items-center justify-between gap-3 border-b bg-card px-4 text-xs text-muted-foreground md:px-6">
        <nav aria-label="Arbeidsflyt" className="flex items-center gap-2 sm:gap-4">
          <span className={map.imageSrc ? 'text-foreground' : 'font-semibold text-primary'}>1. Finn området</span><span aria-hidden="true">/</span>
          <span className={map.imageSrc ? 'font-semibold text-primary' : ''}>2. Lag gridkart</span><span aria-hidden="true">/</span>
          <button className="font-medium hover:text-foreground disabled:cursor-default" disabled={!map.imageSrc} onClick={() => setShowExport(true)}>3. Eksporter og del</button>
        </nav>
        {map.imageSrc && <span className="hidden items-center gap-1.5 sm:flex"><Check className="h-3.5 w-3.5 text-emerald-600" />{map.splitCols * map.splitRows} kartdel{map.splitCols * map.splitRows > 1 ? 'er' : ''} · Nordpil på alle deler</span>}
      </div>
      <main className={`relative min-h-0 flex-1 pb-16 md:pb-0 ${map.imageSrc ? 'overflow-hidden' : 'overflow-y-auto'}`} aria-label="Kartredigering" aria-busy={isImporting || isLoadingMap}>
        {editId && !user && !authLoading ? <div className="grid h-full place-content-center gap-4 p-8 text-center"><h2 className="text-xl font-semibold">Åpne kartet ditt</h2><p>Logg inn for å fortsette redigeringen.</p><button className="rounded-lg bg-primary px-5 py-3 font-semibold text-primary-foreground" onClick={() => setShowLogin(true)}>Logg inn</button></div> :
          map.imageSrc ? <div className="flex h-full min-h-0 flex-col"><div className="min-h-0 flex-1"><GridMapper {...gridProps} /></div>{map.mapSource && <footer className="shrink-0 border-t bg-card px-4 py-1 text-right text-[11px]"><MapAttribution source={map.mapSource} /></footer>}</div> : <ImageSourceSelector onImageUpload={handleUpload} onMapboxImageSelect={handleMapImage} />}
        {(isImporting || isLoadingMap) && <div className="absolute inset-0 z-40 grid place-content-center bg-background/90 text-center" role="status"><Loader2 className="mx-auto mb-3 h-8 w-8 animate-spin text-primary" /><p>{isLoadingMap ? 'Åpner kartet …' : 'Klargjør kartgrunnlaget …'}</p></div>}
      </main>
      <MobileBottomNav onControlsToggle={() => setShowMobileControls(true)} onSave={saveMap} onShare={handleShare} onNewMap={() => dirty ? setConfirmNew(true) : newMap()} onSignIn={() => setShowLogin(true)} hasImage={!!map.imageSrc && !isImporting && !isLoadingMap} busy={isSaving || isExporting} isEditorPage />
      <Sheet open={showMobileControls} onOpenChange={setShowMobileControls}>
        <SheetContent side="left" className="flex h-full w-full max-w-sm flex-col p-0">
          <SheetHeader className="border-b p-5"><SheetTitle>Tilpass gridkartet</SheetTitle><SheetDescription>Rutenett, kartutsnitt, inndeling og nordretning.</SheetDescription></SheetHeader>
          <div className="min-h-0 flex-1"><ControlPanel {...gridProps} hasImage={!!map.imageSrc} globalImageZoom={map.imageZoom} globalPanOffset={map.panOffset}
            onImageZoomChange={value => setField('imageZoom', value)} onPanOffsetChange={value => setField('panOffset', value)}
            setSliceNames={(index, value) => setField('sliceNames', previous => previous.map((name, i) => i === index ? value : name))} /></div>
        </SheetContent>
      </Sheet>
      {showMapPicker && <MapboxSelector onImageSelect={handleMapImage} onClose={() => setShowMapPicker(false)} />}
      <LoginModal open={showLogin} onOpenChange={open => { setShowLogin(open); if (!open && !loginSucceeded.current) pendingAction.current = null; loginSucceeded.current = false; }} onSuccess={() => { loginSucceeded.current = true; setShowLogin(false); }} title="Lagre og del kartet" description="Logg inn for å lagre kartet og dele lenker. Du kan eksportere kartbilder uten å logge inn." />
      <ExportDialog open={showExport} onOpenChange={setShowExport} sliceNames={map.sliceNames} splitCols={map.splitCols} splitRows={map.splitRows} onExport={exportMap} busy={isExporting} progress={exportProgress} />
      {currentMapId && <ShareModal open={showShare} onOpenChange={setShowShare} mapId={currentMapId} mapName={map.name} isShared={isShared} accessCode={accessCode} onToggleShare={toggleShare} sliceNames={map.sliceNames} selectedSliceIndex={selectedSliceIndex} />}
      <MicrosoftIntegrationModal key={microsoftTab} open={showMicrosoft} onOpenChange={setShowMicrosoft} mapName={map.name} mapImageBlob={microsoftImage} mapUrl={currentMapId && isShared ? `${typeof window === 'undefined' ? '' : window.location.origin}/map/${currentMapId}${selectedSliceIndex !== null ? `?slice=${selectedSliceIndex + 1}` : ''}` : undefined} initialTab={microsoftTab} />
      <GoogleDriveIntegrationModal key={`${map.splitCols}-${map.splitRows}`} open={showGoogleDrive} onOpenChange={setShowGoogleDrive} mapName={map.name} splitCols={map.splitCols} splitRows={map.splitRows} sliceNames={map.sliceNames} onGenerateImage={() => renderMapSheet(map, 0)} onGenerateSliceImage={index => renderMapSheet(map, index)} />
      <AlertDialog open={confirmNew} onOpenChange={setConfirmNew}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Lage et nytt kart?</AlertDialogTitle><AlertDialogDescription>Dette kartet har endringer som ikke er lagret. Lagre eller eksporter dem først hvis du vil beholde dem.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Fortsett redigering</AlertDialogCancel><AlertDialogAction onClick={newMap}>Start nytt kart</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    </div>
  );
}

export default function Home() {
  return <Suspense fallback={<div className="grid min-h-screen place-content-center" role="status">Åpner GridMapper …</div>}><HomeContent /></Suspense>;
}
