'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/hooks/use-toast';
import { Copy, ExternalLink, LockKeyhole, Map } from 'lucide-react';
import { mapSharePath } from '@/lib/map-share-links';

interface ShareModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mapId: string;
  mapName: string;
  isShared: boolean;
  accessCode?: string | null;
  sliceNames?: string[];
  selectedSliceIndex?: number | null;
  onToggleShare: (shared: boolean, accessCode?: string | null) => Promise<void>;
}

export default function ShareModal({
  open, onOpenChange, mapId, mapName, isShared, accessCode,
  sliceNames = [], selectedSliceIndex = null, onToggleShare,
}: ShareModalProps) {
  const [isUpdating, setIsUpdating] = useState(false);
  const [useAccessCode, setUseAccessCode] = useState(Boolean(accessCode));
  const [currentAccessCode, setCurrentAccessCode] = useState(accessCode ?? '');
  const [targetSlice, setTargetSlice] = useState<number | null>(null);
  const [origin, setOrigin] = useState('');
  const { toast } = useToast();

  useEffect(() => { setOrigin(window.location.origin); }, []);
  useEffect(() => {
    if (!open) return;
    setUseAccessCode(Boolean(accessCode));
    setCurrentAccessCode(accessCode ?? '');
    setTargetSlice(selectedSliceIndex !== null && selectedSliceIndex >= 0 && selectedSliceIndex < sliceNames.length
      ? selectedSliceIndex : null);
  }, [open, mapId, accessCode, selectedSliceIndex, sliceNames.length]);

  const shareUrl = `${origin}${mapSharePath(mapId, targetSlice)}`;
  const desiredCode = useAccessCode ? currentAccessCode.trim() : null;
  const codeIsValid = !useAccessCode || Boolean(desiredCode && desiredCode.length <= 128);
  const codeChanged = desiredCode !== (accessCode ?? null);

  async function saveSharing(shared: boolean) {
    if (shared && !codeIsValid) return;
    setIsUpdating(true);
    try {
      await onToggleShare(shared, shared ? desiredCode : null);
      toast({
        title: shared ? 'Delingen er oppdatert' : 'Kartet er privat',
        description: shared
          ? desiredCode ? 'Mottakere må oppgi tilgangskoden for å åpne kartet.' : 'Kartet kan åpnes av alle som har lenken.'
          : 'Delingslenkene gir ikke lenger tilgang til kartet.',
      });
    } catch {
      toast({ variant: 'destructive', title: 'Kunne ikke lagre delingen', description: 'Prøv igjen. Delingsinnstillingene er ikke endret.' });
    } finally {
      setIsUpdating(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast({ title: 'Lenken er kopiert', description: targetSlice === null ? 'Lenken åpner hele kartoversikten.' : `Lenken åpner ${sliceNames[targetSlice] || `del ${targetSlice + 1}`}.` });
    } catch {
      toast({ variant: 'destructive', title: 'Kopier lenken manuelt', description: 'Marker adressen i lenkefeltet og kopier den.' });
    }
  }

  return (
    <Dialog open={open} onOpenChange={isUpdating ? undefined : onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Del kartet</DialogTitle>
          <DialogDescription className="break-words">{mapName} · Mottakere får en visning de kan zoome og navigere i.</DialogDescription>
        </DialogHeader>
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-4 rounded-xl border p-4">
            <div className="space-y-1">
              <Label htmlFor="share-toggle">Aktiver delingslenke</Label>
              <p className="text-xs text-muted-foreground">Tilgangen gjelder hele kartet og alle kartdelene.</p>
            </div>
            <Switch id="share-toggle" checked={isShared} onCheckedChange={value => void saveSharing(value)} disabled={isUpdating || (!isShared && !codeIsValid)} />
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <Label htmlFor="access-code-toggle" className="flex items-center gap-2"><LockKeyhole className="h-4 w-4" /> Beskytt med tilgangskode</Label>
              <Switch id="access-code-toggle" checked={useAccessCode} onCheckedChange={setUseAccessCode} disabled={isUpdating} />
            </div>
            {useAccessCode && (
              <div className="space-y-2">
                <Label htmlFor="sharing-access-code" className="sr-only">Tilgangskode</Label>
                <Input id="sharing-access-code" placeholder="Skriv en tilgangskode" value={currentAccessCode} maxLength={128}
                  onChange={event => setCurrentAccessCode(event.target.value)} disabled={isUpdating} autoComplete="off" />
                <p className="text-xs text-muted-foreground">Send koden separat til mottakerne. Koden legges aldri i lenken.</p>
              </div>
            )}
            {isShared && codeChanged && (
              <div className="space-y-2 rounded-lg bg-muted p-3">
                <p className="text-xs">Endringen i kodebeskyttelsen er ikke lagret.</p>
                <Button type="button" variant="outline" size="sm" disabled={!codeIsValid || isUpdating} onClick={() => void saveSharing(true)}>
                  {isUpdating ? 'Lagrer …' : useAccessCode ? 'Lagre tilgangskode' : 'Fjern tilgangskode'}
                </Button>
              </div>
            )}
          </div>

          {isShared ? (
            <div className="space-y-3 border-t pt-4">
              {sliceNames.length > 1 && (
                <div className="space-y-2">
                  <Label htmlFor="share-slice" className="flex items-center gap-2"><Map className="h-4 w-4" /> Åpne lenken på</Label>
                  <select id="share-slice" value={targetSlice === null ? 'all' : String(targetSlice)}
                    onChange={event => setTargetSlice(event.target.value === 'all' ? null : Number(event.target.value))}
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                    <option value="all">Oversikt over alle {sliceNames.length} kartdeler</option>
                    {sliceNames.map((name, index) => <option value={index} key={index}>{index + 1}. {name || `Del ${index + 1}`}</option>)}
                  </select>
                  <p className="text-xs text-muted-foreground">En dellink velger startvisning. Mottakeren kan også åpne de andre delene.</p>
                </div>
              )}
              <Label htmlFor="share-url">Delingslenke</Label>
              <div className="flex gap-2">
                <Input id="share-url" value={shareUrl} readOnly onFocus={event => event.target.select()} className="min-w-0 flex-1" />
                <Button type="button" size="icon" variant="outline" disabled={!origin || isUpdating} onClick={() => void copyLink()} aria-label="Kopier delingslenken"><Copy className="h-4 w-4" /></Button>
                <Button type="button" size="icon" variant="outline" disabled={!origin || isUpdating} asChild>
                  <a href={shareUrl} target="_blank" rel="noopener noreferrer" aria-label="Åpne delingslenken i ny fane"><ExternalLink className="h-4 w-4" /></a>
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">{accessCode ? 'Gjeldende deling er beskyttet med tilgangskode.' : 'Alle med lenken kan se kartet.'} Mottakere kan ikke redigere originalen.</p>
            </div>
          ) : <p className="text-sm text-muted-foreground">Aktiver delingslenken når kartet er klart for mottakerne.</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
