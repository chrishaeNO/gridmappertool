'use client';

import { useEffect, useId, useRef, useState, type Dispatch, type SetStateAction, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Compass, Grid2X2, MapPin, Maximize2, RotateCcw, RotateCw, Scissors, Upload, Undo2 } from 'lucide-react';
import { getCellSizePx, getGridSplitLimits, getSliceRect, normalizeRotation } from '@/lib/map-geometry';

type ControlPanelProps = {
  onImageUpload: (file: File) => void;
  imageSrc?: string | null;
  imageFile?: File | null;
  imageDimensions?: { width: number; height: number } | null;
  cellSize: number;
  setCellSize: Dispatch<SetStateAction<number>>;
  unit: 'px' | 'mm';
  setUnit: Dispatch<SetStateAction<'px' | 'mm'>>;
  dpi: number;
  gridOffset?: { x: number; y: number };
  setDpi: Dispatch<SetStateAction<number>>;
  hasImage: boolean;
  gridColor: string;
  setGridColor: Dispatch<SetStateAction<string>>;
  labelColor: string;
  setLabelColor: Dispatch<SetStateAction<string>>;
  backgroundColor: string;
  setBackgroundColor: Dispatch<SetStateAction<string>>;
  gridThickness: number;
  setGridThickness: Dispatch<SetStateAction<number>>;
  splitCols: number;
  setSplitCols: Dispatch<SetStateAction<number>>;
  splitRows: number;
  setSplitRows: Dispatch<SetStateAction<number>>;
  sliceNames: string[];
  setSliceNames: (index: number, newName: string) => void;
  showCenterCoords: boolean;
  setShowCenterCoords: Dispatch<SetStateAction<boolean>>;
  showScaleBar: boolean;
  setShowScaleBar: Dispatch<SetStateAction<boolean>>;
  isGridCropped: boolean;
  selectedSliceIndex: number | null;
  setSelectedSliceIndex: Dispatch<SetStateAction<number | null>>;
  mapName: string;
  setMapName: Dispatch<SetStateAction<string>>;
  showReferencePoints?: boolean;
  onToggleReferencePoints?: (enabled: boolean) => void;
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
  sliceImageSettings?: {
    [sliceIndex: number]: {
      zoom: number;
      panOffset: { x: number; y: number };
      rotation?: number;
    }
  };
  globalImageZoom?: number;
  globalPanOffset?: { x: number; y: number };
  onSliceImageSettingsChange?: (sliceIndex: number, settings: { zoom?: number; panOffset?: { x: number; y: number }; rotation?: number }) => void;
  onResetSliceSettings?: (sliceIndex: number) => void;
  onResetAllSliceSettings?: () => void;
  onChooseMap?: () => void;
  onImageZoomChange?: (zoom: number) => void;
  onPanOffsetChange?: (offset: { x: number; y: number }) => void;
  onInteractiveRotation?: (angle: number) => void;
  northOffset?: number;
  onNorthOffsetChange?: (angle: number) => void;
  imageRotation?: number;
  onRotateImage?: (direction: 'left' | 'right') => void;
  onSetNorthUp?: () => void;
  isRotationMode?: boolean;
  onToggleRotationMode?: () => void;
};

function NumberField({ label, value, min, max, step = 1, onChange }: { label: string; value: number; min: number; max: number; step?: number; onChange: (value: number) => void }) {
  const id = useId();
  const [draft, setDraft] = useState(String(Number(value.toFixed(3))));
  useEffect(() => setDraft(String(Number(value.toFixed(3)))), [value]);
  const commit = () => {
    const parsed = Number(draft);
    if (draft.trim() && Number.isFinite(parsed)) {
      const next = Math.max(min, Math.min(max, step === 1 ? Math.round(parsed) : parsed));
      onChange(next); setDraft(String(next));
    } else setDraft(String(value));
  };
  return <div className="space-y-1.5"><Label htmlFor={id} className="text-xs text-muted-foreground">{label}</Label><Input id={id} type="number" min={min} max={max} step={step} value={draft} onChange={event => setDraft(event.target.value)} onBlur={commit} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } }} className="h-9 bg-background" /></div>;
}

function Section({ number, title, icon, children }: { number: string; title: string; icon: ReactNode; children: ReactNode }) {
  return <section className="space-y-4 border-b px-5 py-5"><h2 className="flex items-center gap-2 text-sm font-semibold"><span className="grid h-6 w-6 place-items-center rounded-md bg-primary/10 text-xs text-primary">{number}</span>{title}<span className="ml-auto text-muted-foreground">{icon}</span></h2>{children}</section>;
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  const id = useId();
  return <div className="flex items-center justify-between gap-3"><Label htmlFor={id} className="text-sm font-normal">{label}</Label><Switch id={id} checked={checked} onCheckedChange={onChange} /></div>;
}

export default function ControlPanel(props: ControlPanelProps) {
  const {
    onImageUpload, imageFile, imageDimensions, hasImage, cellSize, setCellSize, unit, setUnit, dpi, setDpi,
    gridColor, setGridColor, labelColor, setLabelColor, backgroundColor, setBackgroundColor, gridThickness, setGridThickness,
    splitCols, setSplitCols, splitRows, setSplitRows, sliceNames, setSliceNames, showCenterCoords, setShowCenterCoords,
    showScaleBar, setShowScaleBar, selectedSliceIndex, setSelectedSliceIndex, mapName, setMapName,
    showReferencePoints = false, onToggleReferencePoints, referenceColors, setReferenceColors,
    compassLetters, onCompassLettersChange, sliceImageSettings, globalImageZoom = 1, globalPanOffset = { x: 0, y: 0 },
    onSliceImageSettingsChange, onResetSliceSettings, onResetAllSliceSettings,
    imageRotation = 0, onRotateImage, onSetNorthUp, isRotationMode, onToggleRotationMode,
    onChooseMap, onImageZoomChange, onPanOffsetChange, onInteractiveRotation, northOffset = 0, onNorthOffsetChange, gridOffset = { x: 0, y: 0 },
  } = props;
  const fileInput = useRef<HTMLInputElement>(null);
  const nameId = useId(); const scopeId = useId(); const sliceNameId = useId(); const zoomId = useId(); const densityId = useId();
  const total = splitCols * splitRows;
  const slice = selectedSliceIndex === null ? undefined : sliceImageSettings?.[selectedSliceIndex];
  const zoom = slice?.zoom ?? globalImageZoom;
  const pan = slice?.panOffset ?? globalPanOffset;
  const rotation = slice?.rotation ?? imageRotation;
  const cellPx = getCellSizePx(cellSize, unit, dpi);
  let limits = { cols: 24, rows: 24 };
  let gridError: string | null = null;
  try { if (imageDimensions) limits = getGridSplitLimits(imageDimensions, cellPx, gridOffset); }
  catch (error) { limits = { cols: 1, rows: 1 }; gridError = error instanceof Error ? error.message : 'Kontroller rutestørrelsen.'; }
  const cols = limits.cols;
  const validSplit = !gridError && splitCols <= limits.cols && splitRows <= limits.rows;
  const changeZoom = (value: number) => selectedSliceIndex === null ? onImageZoomChange?.(value) : onSliceImageSettingsChange?.(selectedSliceIndex, { zoom: value });
  const changePan = (value: { x: number; y: number }) => selectedSliceIndex === null ? onPanOffsetChange?.(value) : onSliceImageSettingsChange?.(selectedSliceIndex, { panOffset: value });
  const requestedCols = imageDimensions ? Math.floor(imageDimensions.width / cellPx + 1e-9) : cols;
  const sliderCols = Math.min(100, Math.max(4, requestedCols));
  const referenceControls = (
    <div className="space-y-3 rounded-lg border bg-muted/20 p-3">
      <Toggle label="Fargede referansekanter" checked={showReferencePoints} onChange={value => onToggleReferencePoints?.(value)} />
      {showReferencePoints && referenceColors && <>
        <div className="grid grid-cols-2 gap-3">{(['top', 'right', 'bottom', 'left'] as const).map((side, index) => <label key={side} className="text-xs text-muted-foreground">{['Øvre side', 'Høyre side', 'Nedre side', 'Venstre side'][index]}<input aria-label={`Referansefarge ${side}`} className="mt-1 h-8 w-full cursor-pointer rounded border bg-background p-0.5" type="color" value={referenceColors[side]} onChange={event => setReferenceColors?.(previous => ({ ...previous, [side]: event.target.value }))} /></label>)}</div>
        <Button type="button" size="sm" variant="outline" className="h-8 w-full text-xs" onClick={() => setReferenceColors?.({ top: '#ffffff', right: '#ff0000', bottom: '#000000', left: '#01b050' })}>Bruk standardfarger</Button>
      </>}
      <p className="text-xs leading-relaxed text-muted-foreground">Fargene følger sidene på gridkartet. Nordpilen har et eget felt under kartet.</p>
    </div>
  );
  const fitSource = () => {
    if (!imageDimensions || !validSplit) return;
    const radians = rotation * Math.PI / 180;
    const rotatedWidth = Math.abs(Math.cos(radians)) * imageDimensions.width + Math.abs(Math.sin(radians)) * imageDimensions.height;
    const rotatedHeight = Math.abs(Math.sin(radians)) * imageDimensions.width + Math.abs(Math.cos(radians)) * imageDimensions.height;
    const target = selectedSliceIndex === null ? (() => {
      const first = getSliceRect(imageDimensions, splitCols, splitRows, 0, cellPx, gridOffset);
      const last = getSliceRect(imageDimensions, splitCols, splitRows, splitCols * splitRows - 1, cellPx, gridOffset);
      return { x: first.x, y: first.y, width: last.x + last.width - first.x, height: last.y + last.height - first.y };
    })() : getSliceRect(imageDimensions, splitCols, splitRows, selectedSliceIndex, cellPx, gridOffset);
    changeZoom(Math.max(.1, Math.min(10, target.width / rotatedWidth, target.height / rotatedHeight)));
    changePan({ x: target.x + target.width / 2 - imageDimensions.width / 2, y: target.y + target.height / 2 - imageDimensions.height / 2 });
  };
  return (
    <div className="h-full overflow-y-auto overscroll-contain bg-card pb-6">
      <div className="space-y-4 border-b px-5 py-5">
        <div><p className="mb-1 text-[10px] font-semibold uppercase tracking-[.18em] text-muted-foreground">Arrangementskart</p><Label htmlFor={nameId} className="sr-only">Kartnavn</Label><Input id={nameId} value={mapName} maxLength={100} placeholder="Navn på arrangementet" onChange={event => setMapName(event.target.value)} className="h-10 text-base font-semibold" /></div>
        <div className="flex gap-2"><Button size="sm" onClick={onChooseMap} className="flex-1"><MapPin className="mr-1.5 h-4 w-4" />Finn område</Button><Button size="sm" variant="outline" onClick={() => fileInput.current?.click()}><Upload className="mr-1.5 h-4 w-4" />Last opp</Button></div>
        <input ref={fileInput} type="file" accept="image/*,application/pdf" className="hidden" aria-label="Last opp kartgrunnlag" onChange={event => { const file = event.target.files?.[0]; if (file) onImageUpload(file); event.target.value = ''; }} />
        {imageDimensions && <p className="truncate text-xs text-muted-foreground" title={imageFile?.name}>{imageFile?.name || 'Kartgrunnlag'} · {imageDimensions.width} × {imageDimensions.height} px</p>}
      </div>
      <fieldset disabled={!hasImage} className="min-w-0 disabled:opacity-50">
        <Section number="1" title="Rutenett" icon={<Grid2X2 className="h-4 w-4" />}>
          <div className="space-y-3"><div className="flex justify-between"><Label htmlFor={densityId} className="text-xs">Ruter i kartets bredde</Label><span className="text-xs font-semibold tabular-nums">{cols} kolonner</span></div><Slider aria-label="Ruter i kartets bredde" id={densityId} min={4} max={100} step={1} value={[sliderCols]} onValueChange={([value]) => { if (imageDimensions) setCellSize(unit === 'px' ? imageDimensions.width / value : imageDimensions.width / value * 25.4 / dpi); }} /></div>
          <Toggle label="Koordinater i rutene" checked={showCenterCoords} onChange={setShowCenterCoords} />
          <div className="grid grid-cols-3 gap-3">{[['Linjer', gridColor, setGridColor], ['Tekst', labelColor, setLabelColor], ['Ramme', backgroundColor, setBackgroundColor]].map(([name, color, setter]) => <label key={String(name)} className="space-y-1 text-xs text-muted-foreground"><span>{String(name)}</span><input aria-label={`${name} farge`} className="h-8 w-full cursor-pointer rounded border bg-background p-0.5" type="color" value={color as string} onChange={event => (setter as (color: string) => void)(event.target.value)} /></label>)}</div>
          {referenceControls}
          <details className="group text-xs"><summary className="cursor-pointer text-muted-foreground hover:text-foreground">Finjuster rutenettet</summary><div className="mt-3 space-y-3"><div className="grid grid-cols-2 gap-3"><NumberField label={`Rutestørrelse (${unit})`} value={cellSize} min={1} max={10000} step={.1} onChange={setCellSize} /><NumberField label="Linjetykkelse" value={gridThickness} min={.25} max={10} step={.25} onChange={setGridThickness} /></div><label className="flex items-center justify-between">Måleenhet<select aria-label="Måleenhet" className="rounded border bg-background p-2" value={unit} onChange={event => { const next = event.target.value as 'px' | 'mm'; if (next !== unit) { setCellSize(next === 'px' ? cellSize * dpi / 25.4 : cellSize * 25.4 / dpi); setUnit(next); } }}><option value="px">Piksler</option><option value="mm">Millimeter</option></select></label>{unit === 'mm' && <NumberField label="DPI for millimeterberegning" value={dpi} min={36} max={1200} onChange={setDpi} />}<Toggle label="Vis rutestørrelse" checked={showScaleBar} onChange={setShowScaleBar} /><p className="leading-relaxed text-muted-foreground">Rutene er posisjonsreferanser. Millimeter og piksler beskriver kartbildet, ikke avstand i terrenget. Kantrester som ikke blir hele kvadratiske ruter beskjæres.</p></div></details>
        </Section>
        <Section number="2" title="Plasser kartet" icon={<Maximize2 className="h-4 w-4" />}>
          {total > 1 && <div className="space-y-1.5"><Label htmlFor={scopeId} className="text-xs">Endringene gjelder</Label><select id={scopeId} className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={selectedSliceIndex ?? 'all'} onChange={event => setSelectedSliceIndex(event.target.value === 'all' ? null : Number(event.target.value))}><option value="all">Hele kartet · alle deler</option>{sliceNames.map((name, i) => <option key={i} value={i}>{name}</option>)}</select></div>}
          <div className="space-y-3"><div className="flex justify-between"><Label htmlFor={zoomId} className="text-xs">Forstørrelse av kartgrunnlag</Label><span className="text-xs font-semibold tabular-nums">{Math.round(zoom * 100)} %</span></div><Slider aria-label="Forstørrelse av kartgrunnlag" id={zoomId} min={.1} max={5} step={.01} value={[Math.min(5, zoom)]} onValueChange={([value]) => changeZoom(value)} /></div>
          <p className="text-xs leading-relaxed text-muted-foreground">Velg «Flytt kart» over kartet og dra for å plassere kartgrunnlaget under rutenettet.</p>
          <div className="grid grid-cols-[1fr_auto_auto] items-end gap-2"><NumberField label="Rotasjon (grader)" value={normalizeRotation(rotation)} min={-359} max={359} step={.1} onChange={angle => onInteractiveRotation?.(angle)} /><Button size="icon" variant="outline" className="h-9 w-9" aria-label="Roter 90 grader mot klokken" onClick={() => onRotateImage?.('left')}><RotateCcw className="h-4 w-4" /></Button><Button size="icon" variant="outline" className="h-9 w-9" aria-label="Roter 90 grader med klokken" onClick={() => onRotateImage?.('right')}><RotateCw className="h-4 w-4" /></Button></div>
          <div className="flex gap-2"><Button size="sm" variant={isRotationMode ? 'default' : 'outline'} className="flex-1" onClick={onToggleRotationMode}>Fri rotasjon</Button><Button size="sm" variant="outline" className="flex-1" onClick={onSetNorthUp}><Compass className="mr-1.5 h-4 w-4" />Nord opp</Button></div>
          <Button size="sm" variant="ghost" className="w-full text-xs" disabled={!validSplit} onClick={fitSource}><Maximize2 className="mr-2 h-3.5 w-3.5" />Tilpass hele kartgrunnlaget</Button>
          {selectedSliceIndex !== null && slice && <Button size="sm" variant="ghost" className="w-full text-xs" onClick={() => onResetSliceSettings?.(selectedSliceIndex)}><Undo2 className="mr-2 h-3.5 w-3.5" />Bruk felles plassering igjen</Button>}
          <details className="text-xs"><summary className="cursor-pointer text-muted-foreground hover:text-foreground">Nordretning og nøyaktig plassering</summary><div className="mt-3 space-y-3"><NumberField label="Nord i originalkartet (grader)" value={northOffset} min={0} max={359} step={.1} onChange={angle => onNorthOffsetChange?.(angle)} /><p className="leading-relaxed text-muted-foreground">0° = opp, 90° = høyre. Kart fra adressesøk har nord opp. Kontroller nordretningen i kart du laster opp.</p><div className="grid grid-cols-2 gap-3"><NumberField label="Forskyvning X (px)" value={pan.x} min={-100000} max={100000} step={.1} onChange={x => changePan({ ...pan, x })} /><NumberField label="Forskyvning Y (px)" value={pan.y} min={-100000} max={100000} step={.1} onChange={y => changePan({ ...pan, y })} /></div>{compassLetters && <Toggle label="Vis N, E, S og W i retningsfeltet" checked={Object.values(compassLetters).some(Boolean)} onChange={enabled => onCompassLettersChange?.({ north: enabled, south: enabled, east: enabled, west: enabled })} />}</div></details>
        </Section>
        <Section number="3" title="Del inn området" icon={<Scissors className="h-4 w-4" />}>
          <div className="grid grid-cols-2 gap-3"><NumberField label="Kolonner med kartdeler" value={splitCols} min={1} max={Math.min(10, limits.cols)} onChange={setSplitCols} /><NumberField label="Rader med kartdeler" value={splitRows} min={1} max={Math.min(10, limits.rows)} onChange={setSplitRows} /></div>
          <div className="grid grid-cols-4 gap-1.5">{[[1, 1], [2, 2], [3, 2], [4, 3]].map(([cols, rows]) => <Button key={`${cols}-${rows}`} size="sm" disabled={cols > limits.cols || rows > limits.rows} variant={splitCols === cols && splitRows === rows ? 'default' : 'outline'} className="h-8 px-1 text-xs" onClick={() => { setSplitCols(cols); setSplitRows(rows); }}>{cols} × {rows}</Button>)}</div>
          <p className="text-xs leading-relaxed text-muted-foreground">{total} kartdel{total > 1 ? 'er' : ''}. Delene møtes på gridlinjene. Radnumrene fortsetter nedover, og bokstavene fortsetter mot høyre. Kantrester som ikke er hele ruter beskjæres. Ny inndeling bruker felles kartplassering.</p>
          {!validSplit && <p role="alert" className="text-xs font-medium text-destructive">{gridError || `Rutenettet har ${limits.cols} kolonner og ${limits.rows} rader. Velg færre kartdeler eller mindre gridruter.`}</p>}
          {total > 1 && <><div className="grid max-h-36 gap-1.5 overflow-y-auto" style={{ gridTemplateColumns: `repeat(${Math.min(4, splitCols)}, minmax(0, 1fr))` }}>{sliceNames.map((name, index) => <button key={index} title={name} className={`min-h-9 truncate rounded-md border px-2 text-xs ${selectedSliceIndex === index ? 'border-primary bg-primary/10 font-semibold text-primary' : 'bg-background hover:border-primary/50'}`} onClick={() => setSelectedSliceIndex(selectedSliceIndex === index ? null : index)}>{name}</button>)}</div>{selectedSliceIndex !== null && <div className="space-y-1.5"><Label htmlFor={sliceNameId} className="text-xs">Navn på valgt del</Label><Input id={sliceNameId} value={sliceNames[selectedSliceIndex] || ''} maxLength={100} onChange={event => setSliceNames(selectedSliceIndex, event.target.value)} placeholder={`Del ${selectedSliceIndex + 1}`} className="h-9" /></div>}{Object.keys(sliceImageSettings || {}).length > 0 && <Button size="sm" variant="ghost" className="w-full text-xs" onClick={onResetAllSliceSettings}>Bruk felles plassering på alle deler</Button>}</>}
        </Section>
      </fieldset>
    </div>
  );
}
