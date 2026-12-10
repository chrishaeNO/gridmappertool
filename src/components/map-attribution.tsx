import { cn } from '@/lib/utils';

type MapAttributionProps = {
  source?: { provider: string; attribution: string } | null;
  className?: string;
};

/** Keep map-source credit outside the movable/cropped image so it remains readable. */
export default function MapAttribution({ source, className }: MapAttributionProps) {
  if (!source?.attribution) return null;
  const provider = source.provider.toLowerCase();
  const linkClass = 'rounded-sm underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary';
  const links = provider === 'mapbox' ? [
    { label: '© Mapbox', href: 'https://www.mapbox.com/about/maps/' },
    { label: '© OpenStreetMap', href: 'https://www.openstreetmap.org/copyright' },
    { label: '© Maxar', href: 'https://www.maxar.com/' },
    { label: 'Rett kartet', href: 'https://apps.mapbox.com/feedback/' },
  ] : provider === 'openstreetmap' ? [
    { label: '© OpenStreetMap contributors', href: 'https://www.openstreetmap.org/copyright' },
  ] : null;

  return (
    <span aria-label="Kartgrunnlag og kilde" className={cn('inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground', className)}>
      {provider === 'mapbox' && <a href="https://www.mapbox.com/" target="_blank" rel="noopener noreferrer" className="mapboxgl-ctrl-logo" aria-label="Mapbox" />}
      {links ? links.map(link => <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer" className={linkClass}>{link.label}</a>) : source.attribution}
    </span>
  );
}
