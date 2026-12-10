/** Keep a saved inline map below common serverless JSON payload limits, without changing its aspect ratio. */
export const MAX_MAP_DATA_URL_LENGTH = 4_000_000;
const MAX_IMAGE_SIDE = 8192;
const MAX_IMAGE_PIXELS = 24_000_000;

export async function prepareMapImage(src: string, image: HTMLImageElement) {
  const factor = Math.min(1, MAX_IMAGE_SIDE / image.naturalWidth, MAX_IMAGE_SIDE / image.naturalHeight,
    Math.sqrt(MAX_IMAGE_PIXELS / (image.naturalWidth * image.naturalHeight)));
  let width = Math.max(1, Math.round(image.naturalWidth * factor));
  let height = Math.max(1, Math.round(image.naturalHeight * factor));
  if (factor === 1 && src.length <= MAX_MAP_DATA_URL_LENGTH) return { src, width, height, optimized: false };
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Kartbildet kunne ikke behandles.');
  try {
    for (let attempt = 0; attempt < 8; attempt++) {
      canvas.width = width; canvas.height = height;
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image, 0, 0, width, height);
      // Prefer lossless PNG for maps, line art and transparent plans.
      const png = canvas.toDataURL('image/png');
      if (png.length <= MAX_MAP_DATA_URL_LENGTH) return { src: png, width, height, optimized: true };
      for (const quality of [.95, .9, .85]) {
        const webp = canvas.toDataURL('image/webp', quality);
        if (webp.startsWith('data:image/webp') && webp.length <= MAX_MAP_DATA_URL_LENGTH) return { src: webp, width, height, optimized: true };
      }
      // Small dimension steps only after high-quality encoding cannot meet the budget.
      width = Math.max(1, Math.floor(width * .85));
      height = Math.max(1, Math.round(width * image.naturalHeight / image.naturalWidth));
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    }
    throw new Error('Kartbildet er for stort. Eksporter et mindre område eller bruk en komprimert kartfil.');
  } finally { canvas.width = 0; canvas.height = 0; }
}
