'use client';

import React, { useRef, useState } from 'react';
import { ArrowRight, FileImage, Grid2X2, MapPin, Search, Share2, UploadCloud } from 'lucide-react';
import { Button } from '@/components/ui/button';
import MapboxSelector from './mapbox-selector';
import { cn } from '@/lib/utils';
import type { MapImageSelect } from '@/lib/map-source';

interface ImageSourceSelectorProps {
  onImageUpload: (file: File) => void | Promise<void>;
  onMapboxImageSelect: MapImageSelect;
}

export default function ImageSourceSelector({ onImageUpload, onMapboxImageSelect }: ImageSourceSelectorProps) {
  const [showMap, setShowMap] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isCompressing, setIsCompressing] = useState(false);
  const processFile = async (file: File) => {
    setError('');
    if (!file.type.startsWith('image/') && file.type !== 'application/pdf') {
      setError('Velg en bildefil eller en PDF.');
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setError('Filen er større enn 50 MB. Velg et mindre bilde eller en PDF med færre sider.');
      return;
    }
    setIsCompressing(true);
    try { await onImageUpload(file); }
    catch (uploadError) { setError(uploadError instanceof Error ? uploadError.message : 'Kartfilen kunne ikke åpnes.'); }
    finally { setIsCompressing(false); }
  };
  const dragProps = {
    onDragEnter: (event: React.DragEvent<HTMLElement>) => { event.preventDefault(); event.stopPropagation(); setIsDragOver(true); },
    onDragOver: (event: React.DragEvent<HTMLElement>) => { event.preventDefault(); event.stopPropagation(); },
    onDragLeave: (event: React.DragEvent<HTMLElement>) => {
      event.preventDefault();
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientX <= rect.left || event.clientX >= rect.right || event.clientY <= rect.top || event.clientY >= rect.bottom) setIsDragOver(false);
    },
    onDrop: (event: React.DragEvent<HTMLElement>) => { event.preventDefault(); event.stopPropagation(); setIsDragOver(false); const file = event.dataTransfer.files[0]; if (file && !isCompressing) void processFile(file); },
  };

  return (
    <section {...dragProps} className={cn('flex min-h-full items-center justify-center px-5 py-10 sm:px-10', isDragOver && 'bg-primary/10 outline outline-2 outline-dashed outline-primary')} aria-label="Velg kartgrunnlag">
      <div className="w-full max-w-4xl">
        <div className="mb-8 max-w-2xl">
          <span className="mb-3 inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/5 px-3 py-1 text-xs font-semibold tracking-wide text-primary"><Grid2X2 className="h-3.5 w-3.5" />KART FOR OPERATIVT ARBEID</span>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Et felles kart. Tydelige koordinater.</h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-muted-foreground">Lag gridkart for festivaler, konserter og arrangementer. Finn området, fordel kartdeler og gi sikkerhetspersonellet samme referanse.</p>
        </div>

        <div className="grid gap-4 md:grid-cols-[1.15fr_1fr]">
          <div className="relative overflow-hidden rounded-2xl border border-primary/25 bg-gradient-to-br from-primary/10 via-background to-background p-6 shadow-sm sm:p-7">
            <div aria-hidden="true" className="absolute -right-10 -top-10 h-48 w-48 rotate-12 opacity-[0.08]" style={{ backgroundImage: 'linear-gradient(currentColor 1px, transparent 1px), linear-gradient(90deg, currentColor 1px, transparent 1px)', backgroundSize: '24px 24px' }} />
            <div className="relative">
              <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-primary-foreground"><MapPin className="h-6 w-6" /></div>
              <h2 className="text-xl font-semibold">Finn området på kartet</h2>
              <p className="mb-6 mt-2 min-h-12 text-sm leading-relaxed text-muted-foreground">Søk etter adresse eller stedsnavn, og velg nøyaktig det området du vil bruke.</p>
              <Button onClick={() => setShowMap(true)} size="lg" className="w-full justify-between"><span className="flex items-center gap-2"><Search className="h-4 w-4" />Søk i kart</span><ArrowRight className="h-4 w-4" /></Button>
              <p className="mt-3 text-xs text-muted-foreground">Gatekart klart til bruk · Nordpil følger kartet</p>
            </div>
          </div>
          <div className="flex flex-col rounded-2xl border border-dashed bg-card p-6 sm:p-7">
            <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-xl bg-muted"><FileImage className="h-6 w-6 text-muted-foreground" /></div>
            <h2 className="text-xl font-semibold">Bruk et eksisterende kart</h2>
            <p className="mb-6 mt-2 min-h-12 text-sm leading-relaxed text-muted-foreground">Last opp et oversiktskart, en arena- eller områdeplan. Du kan også dra filen rett inn.</p>
            <input ref={fileRef} type="file" accept="image/*,.pdf" className="sr-only" aria-label="Velg kartfil" onChange={event => { const file = event.target.files?.[0]; if (file) void processFile(file); event.target.value = ''; }} />
            <Button variant="outline" size="lg" className="mt-auto w-full gap-2" disabled={isCompressing} onClick={() => fileRef.current?.click()}><UploadCloud className="h-4 w-4" />{isCompressing ? 'Klargjør kartfil …' : isDragOver ? 'Slipp kartfilen her' : 'Last opp kartfil'}</Button>
            <p className="mt-3 text-xs text-muted-foreground">Bilde eller PDF · Store bilder tilpasses automatisk</p>
          </div>
        </div>
        {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}

        <ol className="mt-8 grid gap-4 text-sm text-muted-foreground sm:grid-cols-3" aria-label="Slik lager du et gridkart">
          {[{ icon: MapPin, title: '1. Velg kartgrunnlag', text: 'Finn området eller last opp en fil.' }, { icon: Grid2X2, title: '2. Tilpass rutenettet', text: 'Still inn utsnitt, nord og kartdeler.' }, { icon: Share2, title: '3. Del med personellet', text: 'Bruk delingslenker eller eksporter kart.' }].map(step => <li key={step.title} className="flex items-start gap-3"><step.icon className="mt-0.5 h-4 w-4 shrink-0" /><span><strong className="block font-medium text-foreground">{step.title}</strong><span className="mt-1 block text-xs">{step.text}</span></span></li>)}
        </ol>
      </div>
      {showMap && <MapboxSelector onImageSelect={onMapboxImageSelect} onClose={() => setShowMap(false)} />}
    </section>
  );
}
