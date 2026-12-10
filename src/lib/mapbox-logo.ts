/**
 * /mapbox-logo.svg is the unmodified SVG decoded from a.mapboxgl-ctrl-logo in
 * mapbox-gl 3.28.1/dist/mapbox-gl.css. Copyright Mapbox; the original package
 * license is retained at /mapbox-logo.LICENSE.txt. Used only for map attribution:
 * https://docs.mapbox.com/help/dive-deeper/attribution/
 */
export const MAPBOX_LOGO_WIDTH = 88;
export const MAPBOX_LOGO_HEIGHT = 23;

let cachedLogo: Promise<HTMLImageElement> | undefined;

/** One local image load serves both source capture and multi-sheet exports. */
export function loadMapboxLogo(): Promise<HTMLImageElement> {
  if (!cachedLogo) {
    cachedLogo = new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Mapbox-logoen kunne ikke lastes. Prøv igjen før du eksporterer kartet.'));
      image.src = '/mapbox-logo.svg';
    }).catch(error => {
      cachedLogo = undefined;
      throw error;
    });
  }
  return cachedLogo;
}
