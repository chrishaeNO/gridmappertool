import { documentFromApi } from './map-document';

/** Shared maps and editing use the same legacy parsing and transform upgrade. */
export function parseSharedMap(value: unknown) {
  if (!value || typeof value !== 'object') throw new Error('Kartdata mangler.');
  const data = value as Record<string, unknown>;
  if (typeof data.id !== 'string' || data.shared !== true || data.requiresAccessCode === true) {
    throw new Error('Kartet er ikke tilgjengelig.');
  }
  const document = documentFromApi(data);
  if (!document.imageSrc || !document.imageDimensions) throw new Error('Kartbildet mangler.');
  return {
    ...document,
    id: data.id,
    imageSrc: document.imageSrc,
    imageDimensions: document.imageDimensions,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
  };
}

export type SharedMapDocument = ReturnType<typeof parseSharedMap>;

export { mapSharePath, parseSliceParameter } from './map-share-links';
