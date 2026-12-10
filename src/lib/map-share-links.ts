/** Links are 1-based for people; slice indices in the renderer remain 0-based. */
export function parseSliceParameter(value: string | null, totalSlices: number): number | null {
  if (!value || !/^[1-9]\d*$/.test(value)) return null;
  const index = Number(value) - 1;
  return Number.isSafeInteger(index) && index >= 0 && index < totalSlices ? index : null;
}

export function mapSharePath(mapId: string, sliceIndex: number | null = null): string {
  const path = `/map/${encodeURIComponent(mapId)}`;
  return sliceIndex !== null && Number.isInteger(sliceIndex) && sliceIndex >= 0
    ? `${path}?slice=${sliceIndex + 1}` : path;
}
