'use client';

import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Compass, Download, Loader2 } from 'lucide-react';

type ExportDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sliceNames: string[];
  splitCols: number;
  splitRows: number;
  onExport: (selectedSlices: boolean[]) => void | Promise<void>;
  busy?: boolean;
  progress?: string;
};

export default function ExportDialog({ open, onOpenChange, sliceNames, splitCols, splitRows, onExport, busy = false, progress }: ExportDialogProps) {
  const count = splitCols * splitRows;
  const [selected, setSelected] = useState<boolean[]>([]);
  useEffect(() => { if (open) setSelected(Array.from({ length: count }, () => true)); }, [open, count]);
  const selectedCount = selected.filter(Boolean).length;
  return (
    <Dialog open={open} onOpenChange={value => { if (!busy) onOpenChange(value); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><Download className="h-5 w-5 text-primary" />Eksporter gridkart</DialogTitle><DialogDescription>Velg delene du trenger til briefing, utskrift eller deling med sikkerhetspersonellet.</DialogDescription></DialogHeader>
        <div className="rounded-lg border bg-muted/40 p-4 text-sm"><p className="font-medium">{selectedCount > 1 ? 'PNG-bilder i én ZIP-fil' : 'PNG-bilde'}</p><p className="mt-1 text-xs leading-relaxed text-muted-foreground">Kartnavn, koordinater og nordpil følger med på hver del. Eksporten bruker kartplasseringen du ser i editoren.</p><p className="mt-2 flex items-center gap-1.5 text-xs text-primary"><Compass className="h-3.5 w-3.5" />Nordretningen følger kartets rotasjon.</p></div>
        {count > 1 && <div className="space-y-3"><div className="flex items-center justify-between"><p className="text-sm font-medium">{selectedCount} av {count} deler valgt</p><div className="flex gap-2"><Button size="sm" variant="ghost" disabled={busy} onClick={() => setSelected(Array(count).fill(true))}>Alle</Button><Button size="sm" variant="ghost" disabled={busy} onClick={() => setSelected(Array(count).fill(false))}>Ingen</Button></div></div><div className="grid max-h-64 gap-2 overflow-y-auto" style={{ gridTemplateColumns: `repeat(${Math.min(splitCols, 2)}, minmax(0, 1fr))` }}>{Array.from({ length: count }, (_, index) => <label key={index} className={`flex min-w-0 cursor-pointer items-center gap-3 rounded-lg border p-3 ${selected[index] ? 'border-primary/40 bg-primary/5' : ''}`}><Checkbox checked={selected[index] || false} disabled={busy} onCheckedChange={checked => setSelected(old => old.map((value, i) => i === index ? checked === true : value))} aria-label={`Eksporter ${sliceNames[index] || `Del ${index + 1}`}`} /><span className="truncate text-sm">{sliceNames[index] || `Del ${index + 1}`}</span></label>)}</div></div>}
        {busy && <p role="status" className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" />{progress || 'Lager kartfilene …'}</p>}
        <DialogFooter><Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>Avbryt</Button><Button disabled={busy || selectedCount === 0} onClick={() => void onExport(selected)}>{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}Last ned {selectedCount > 1 ? `${selectedCount} kartdeler` : 'kartet'}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
