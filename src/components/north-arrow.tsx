import { normalizeRotation } from '@/lib/map-geometry';

/** Rotation is the clockwise direction of north in the displayed image, including source calibration. */
export default function NorthArrow({ rotation = 0, size = 64, className }: { rotation?: number; size?: number; className?: string }) {
  const angle = normalizeRotation(rotation);
  return (
    <svg width={size} height={size} viewBox="0 0 80 80" role="img" aria-label={`Nord, ${Math.round(angle)} grader med klokken`} className={className}>
      <circle cx="40" cy="40" r="37" fill="white" fillOpacity="0.94" stroke="#cbd5e1" strokeWidth="1.5" />
      <g transform={`rotate(${angle} 40 40)`}>
        <path d="M40 19 L49 56 L40 49 L31 56 Z" fill="#0f172a" stroke="white" strokeWidth="1.5" />
        <path d="M40 19 L40 49 L31 56 Z" fill="#e11d48" />
        <text x="40" y="15" textAnchor="middle" fill="#0f172a" fontFamily="Arial, sans-serif" fontSize="12" fontWeight="800" transform={`rotate(${-angle} 40 11)`}>N</text>
      </g>
    </svg>
  );
}
