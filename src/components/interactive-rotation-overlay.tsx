'use client';

import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw, RotateCw, Check } from 'lucide-react';
import { normalizeRotation, rotationDelta } from '@/lib/map-geometry';
import { Button } from './ui/button';

interface InteractiveRotationOverlayProps {
  isActive: boolean;
  currentRotation: number;
  onRotationChange: (angle: number) => void;
  containerRef: React.RefObject<HTMLDivElement | null>;
  onClose?: () => void;
}

export default function InteractiveRotationOverlay({ isActive, currentRotation, onRotationChange, containerRef, onClose }: InteractiveRotationOverlayProps) {
  const ringRef = useRef<HTMLDivElement>(null);
  const start = useRef<{ pointerId: number; pointerAngle: number; rotation: number; cx: number; cy: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const rotation = normalizeRotation(currentRotation);
  useEffect(() => { if (!isActive) { start.current = null; setDragging(false); } }, [isActive]);

  if (!isActive) return null;

  function finish(event: React.PointerEvent<HTMLDivElement>) {
    if (start.current?.pointerId !== event.pointerId) return;
    start.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }

  return (
    <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-6 bg-slate-950/35 p-4 backdrop-blur-[1px]" onClick={(event) => event.stopPropagation()}>
      <div className="rounded-xl border bg-background px-4 py-3 text-center shadow-xl">
        <p className="font-semibold">Roter kartgrunnlaget</p>
        <p className="mt-1 text-xs text-muted-foreground">Dra rundt sirkelen. Piltastene justerer 1°, Shift + pil 15°.</p>
      </div>
      <div
        ref={ringRef}
        role="slider"
        tabIndex={0}
        aria-label="Kartrotasjon"
        aria-valuemin={0}
        aria-valuemax={359}
        aria-valuenow={Math.round(rotation)}
        aria-valuetext={`${Math.round(rotation)} grader med klokken`}
        className={`relative flex h-44 w-44 touch-none select-none items-center justify-center rounded-full border-4 border-white bg-slate-900/85 text-white shadow-xl outline-none focus-visible:ring-4 focus-visible:ring-sky-400 ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        onKeyDown={(event) => {
          if (event.key === 'Escape') { event.preventDefault(); onClose?.(); return; }
          if (!['ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowUp'].includes(event.key)) return;
          event.preventDefault();
          const sign = event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -1 : 1;
          onRotationChange(normalizeRotation(rotation + sign * (event.shiftKey ? 15 : 1)));
        }}
        onPointerDown={(event) => {
          if (event.button !== 0 || start.current) return;
          const rect = (ringRef.current || containerRef.current)?.getBoundingClientRect();
          if (!rect) return;
          const cx = rect.left + rect.width / 2;
          const cy = rect.top + rect.height / 2;
          if (Math.hypot(event.clientX - cx, event.clientY - cy) < 12) return;
          event.preventDefault(); event.stopPropagation();
          // Preserve the offset between the pointer and existing rotation; first motion never jumps.
          start.current = { pointerId: event.pointerId, pointerAngle: Math.atan2(event.clientX - cx, -(event.clientY - cy)) * 180 / Math.PI, rotation, cx, cy };
          setDragging(true);
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (start.current?.pointerId !== event.pointerId) return;
          event.preventDefault();
          const { cx, cy, pointerAngle, rotation: startRotation } = start.current;
          if (Math.hypot(event.clientX - cx, event.clientY - cy) < 12) return;
          const angle = Math.atan2(event.clientX - cx, -(event.clientY - cy)) * 180 / Math.PI;
          onRotationChange(normalizeRotation(startRotation + rotationDelta(pointerAngle, angle)));
        }}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={() => { start.current = null; setDragging(false); }}
      >
        <div className="pointer-events-none absolute inset-2 rounded-full border border-white/30" />
        <div className="pointer-events-none absolute inset-3" style={{ transform: `rotate(${rotation}deg)` }}><div className="absolute left-1/2 top-0 h-4 w-4 -translate-x-1/2 rounded-full bg-sky-400 ring-4 ring-slate-900" /><div className="absolute bottom-1/2 left-1/2 top-2 w-0.5 bg-sky-300" /></div>
        <span className="pointer-events-none text-3xl font-semibold tabular-nums">{Math.round(rotation)}°</span>
      </div>
      <div className="flex items-center gap-2 rounded-xl border bg-background p-2 shadow-xl">
        <Button type="button" variant="outline" size="icon" aria-label="Roter én grad mot klokken" onClick={() => onRotationChange(normalizeRotation(rotation - 1))}><RotateCcw className="h-4 w-4" /></Button>
        <Button type="button" variant="outline" size="icon" aria-label="Roter én grad med klokken" onClick={() => onRotationChange(normalizeRotation(rotation + 1))}><RotateCw className="h-4 w-4" /></Button>
        {onClose && <Button type="button" onClick={onClose} className="gap-2"><Check className="h-4 w-4" />Ferdig</Button>}
      </div>
    </div>
  );
}
