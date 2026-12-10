'use client';

import { Suspense, use, useCallback, useEffect, useRef, useState, type SetStateAction } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ChevronLeft, ChevronRight, Info, LockKeyhole, Map, RefreshCw } from 'lucide-react';
import ImageWorkspace from '@/components/image-workspace';
import MapAttribution from '@/components/map-attribution';
import AccessCodeModal from '@/components/access-code-modal';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { mapSharePath, parseSharedMap, parseSliceParameter, type SharedMapDocument } from '@/lib/shared-map';

const ignoreChange = () => {};

function LoadingMap() {
  return <div className="flex h-dvh items-center justify-center bg-background text-muted-foreground" role="status"><RefreshCw className="mr-2 h-5 w-5 animate-spin" /> Laster kartet …</div>;
}

function SharedMapView({ id }: { id: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [mapData, setMapData] = useState<SharedMapDocument | null>(null);
  const [status, setStatus] = useState<'loading' | 'locked' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [clickedCoords, setClickedCoords] = useState<{ col: string; row: number } | null>(null);
  const [accessCodeError, setAccessCodeError] = useState('');
  const [isVerifyingCode, setIsVerifyingCode] = useState(false);
  const [showReferenceInfo, setShowReferenceInfo] = useState(false);
  const imageRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    setMapData(null);
    setStatus('loading');
    setError('');
    setClickedCoords(null);
    async function fetchMap() {
      try {
        const response = await fetch(`/api/grid-maps/${encodeURIComponent(id)}`, {
          credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
        });
        if (!response.ok) throw new Error(response.status === 403 || response.status === 404
          ? 'Kartet finnes ikke, eller eieren har slått av delingen.'
          : 'Kartet kunne ikke lastes. Kontroller forbindelsen og prøv igjen.');
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (data.requiresAccessCode) {
          setStatus('locked');
          return;
        }
        const map = parseSharedMap(data);
        setMapData(map);
        setStatus('ready');
      } catch (cause) {
        if (controller.signal.aborted) return;
        setError(cause instanceof Error && !('issues' in cause)
          ? cause.message : 'Kartet inneholder innstillinger som ikke kan vises. Be eieren åpne og lagre kartet på nytt.');
        setStatus('error');
      }
    }
    void fetchMap();
    return () => controller.abort();
  }, [id, reloadKey]);

  const totalSlices = mapData ? mapData.splitCols * mapData.splitRows : 1;
  const sliceParameter = searchParams.get('slice');
  const selectedSliceIndex = parseSliceParameter(sliceParameter, totalSlices);
  const invalidSlice = Boolean(sliceParameter && selectedSliceIndex === null);
  const selectSlice = useCallback((action: SetStateAction<number | null>) => {
    const candidate = typeof action === 'function' ? action(selectedSliceIndex) : action;
    const next = candidate !== null && Number.isInteger(candidate) && candidate >= 0 && candidate < totalSlices ? candidate : null;
    router.replace(mapSharePath(id, next), { scroll: false });
    setClickedCoords(null);
  }, [id, router, selectedSliceIndex, totalSlices]);

  async function submitCode(code: string) {
    setIsVerifyingCode(true);
    setAccessCodeError('');
    try {
      const response = await fetch(`/api/grid-maps/${encodeURIComponent(id)}/access`, {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessCode: code }),
      });
      if (response.ok) {
        setReloadKey(value => value + 1);
      } else {
        setAccessCodeError(response.status === 429
          ? 'For mange forsøk. Vent en stund før du prøver igjen.'
          : response.status === 404 ? 'Kartet deles ikke lenger med denne tilgangskoden.' : 'Tilgangskoden er feil. Prøv igjen.');
      }
    } catch {
      setAccessCodeError('Kunne ikke kontrollere koden. Kontroller forbindelsen og prøv igjen.');
    } finally {
      setIsVerifyingCode(false);
    }
  }

  if (status === 'loading') return <LoadingMap />;
  if (status === 'locked') {
    return (
      <div className="flex h-dvh items-center justify-center bg-background">
        <div className="flex items-center gap-2 text-muted-foreground"><LockKeyhole className="h-5 w-5" /> Beskyttet kart</div>
        <AccessCodeModal open mapName="Delt kart" onSubmit={submitCode} error={accessCodeError} isLoading={isVerifyingCode} onCancel={() => router.push('/')} />
      </div>
    );
  }
  if (status === 'error' || !mapData) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-background p-6">
        <div className="max-w-md space-y-4 rounded-xl border bg-card p-6 text-center">
          <Map className="mx-auto h-8 w-8 text-muted-foreground" />
          <h1 className="text-xl font-semibold">Kartet er ikke tilgjengelig</h1>
          <p role="alert" className="text-sm text-muted-foreground">{error}</p>
          <Button onClick={() => setReloadKey(value => value + 1)} variant="outline"><RefreshCw className="mr-2 h-4 w-4" />Prøv igjen</Button>
        </div>
      </main>
    );
  }

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <header className="z-10 shrink-0 border-b bg-card px-3 py-3 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">GridMapper · Delt kart</p>
            <h1 className="max-w-[85vw] truncate text-lg font-semibold sm:max-w-xl">{mapData.name}</h1>
          </div>
          <div className="flex items-center gap-2">
            {clickedCoords && <output className="rounded-lg bg-primary px-3 py-1.5 font-mono text-lg font-bold text-primary-foreground" aria-live="polite">{clickedCoords.col}{clickedCoords.row}</output>}
            {mapData.showReferencePoints && <Button variant="outline" size="icon" aria-label="Forklaring til referansesidene" onClick={() => setShowReferenceInfo(true)}><Info className="h-4 w-4" /></Button>}
          </div>
        </div>
        {totalSlices > 1 && (
          <nav aria-label="Kartdeler" className="mt-3 flex items-center gap-2">
            <label htmlFor="shared-slice" className="sr-only">Velg kartdel</label>
            <select id="shared-slice" value={selectedSliceIndex === null ? 'all' : selectedSliceIndex}
              onChange={event => selectSlice(event.target.value === 'all' ? null : Number(event.target.value))}
              className="h-10 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm sm:max-w-sm">
              <option value="all">Oversikt · alle {totalSlices} deler</option>
              {mapData.sliceNames.map((name, index) => <option key={index} value={index}>{index + 1}. {name}</option>)}
            </select>
            <Button size="icon" variant="outline" aria-label="Forrige kartdel" disabled={selectedSliceIndex === null || selectedSliceIndex <= 0} onClick={() => selectSlice((selectedSliceIndex ?? 1) - 1)}><ChevronLeft className="h-4 w-4" /></Button>
            <Button size="icon" variant="outline" aria-label="Neste kartdel" disabled={selectedSliceIndex === null || selectedSliceIndex >= totalSlices - 1} onClick={() => selectSlice((selectedSliceIndex ?? -1) + 1)}><ChevronRight className="h-4 w-4" /></Button>
          </nav>
        )}
        {invalidSlice && <p className="mt-2 text-xs text-amber-700 dark:text-amber-400" role="status">Denne kartdelen finnes ikke lenger. Hele kartoversikten vises.</p>}
      </header>
      <main className="min-h-0 flex-1 overflow-hidden">
        <ImageWorkspace
          key={`${mapData.id}:${selectedSliceIndex ?? 'all'}`}
          imageSrc={mapData.imageSrc}
          imageRef={imageRef}
          imageDimensions={mapData.imageDimensions}
          onImageLoad={ignoreChange}
          cellSize={mapData.cellSize}
          unit={mapData.unit}
          dpi={mapData.dpi}
          gridOffset={mapData.gridOffset}
          onHover={ignoreChange}
          hoveredCoords={null}
          clickedCoords={clickedCoords}
          onCellClick={setClickedCoords}
          gridColor={mapData.gridColor}
          labelColor={mapData.labelColor}
          backgroundColor={mapData.backgroundColor}
          gridThickness={mapData.gridThickness}
          splitCols={mapData.splitCols}
          splitRows={mapData.splitRows}
          showCenterCoords={mapData.showCenterCoords}
          showScaleBar={mapData.showScaleBar}
          onGridCropChange={ignoreChange}
          sliceNames={mapData.sliceNames}
          setSliceNames={ignoreChange}
          selectedSliceIndex={selectedSliceIndex}
          setSelectedSliceIndex={selectSlice}
          visibleSliceIndex={selectedSliceIndex}
          isReadOnly
          imageZoom={mapData.imageZoom}
          setImageZoom={ignoreChange}
          panOffset={mapData.panOffset}
          setPanOffset={ignoreChange}
          showReferencePoints={mapData.showReferencePoints}
          referenceColors={mapData.referenceColors}
          sliceImageSettings={mapData.sliceImageSettings}
          imageRotation={mapData.imageRotation}
          northOffset={mapData.northOffset}
          compassLetters={mapData.compassLetters}
        />
      </main>
      <footer className="flex flex-wrap justify-between gap-1 border-t bg-card px-3 py-2 text-[11px] text-muted-foreground">
        <span>Trykk på en rute for koordinat. Zoom og dra for å lese kartet.</span>
        <MapAttribution source={mapData.mapSource} className="text-[11px]" />
      </footer>
      <Dialog open={showReferenceInfo} onOpenChange={setShowReferenceInfo}>
        <DialogContent>
          <DialogHeader><DialogTitle>Referansesider</DialogTitle><DialogDescription>Fargene identifiserer sidene av dette kartet. Nordpilen viser kartets nordretning.</DialogDescription></DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            {([['top', 'Øvre side'], ['right', 'Høyre side'], ['bottom', 'Nedre side'], ['left', 'Venstre side']] as const).map(([key, label]) => (
              <div className="flex items-center gap-3 rounded-lg border p-3" key={key}>
                <span className="h-5 w-5 rounded-full border border-foreground/20" style={{ backgroundColor: mapData.referenceColors[key] }} />
                <span className="text-sm">{label}</span>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function SharedMapPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <Suspense fallback={<LoadingMap />}><SharedMapView id={id} /></Suspense>;
}
