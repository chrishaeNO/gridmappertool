'use client';

import NorthArrow from './north-arrow';
import { normalizeRotation } from '@/lib/map-geometry';

export default function CompassOverlay({ rotation, northOffset = 0, onSetNorthUp }: { rotation: number; northOffset?: number; onSetNorthUp?: () => void }) {
  const angle = normalizeRotation(rotation + northOffset);
  const content = <><NorthArrow rotation={angle} size={32} /><span className="whitespace-nowrap text-xs font-medium">Nord {Math.round(angle)}°</span></>;
  return (
    <div className="shrink-0" data-testid="workspace-north-control">
      {onSetNorthUp ? (
        <button type="button" onClick={onSetNorthUp} title="Roter kartet slik at nord peker opp" className="flex h-9 items-center gap-1.5 rounded-lg border bg-background px-2 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{content}</button>
      ) : <div className="flex h-9 items-center gap-1.5 rounded-lg border bg-background px-2">{content}</div>}
    </div>
  );
}
