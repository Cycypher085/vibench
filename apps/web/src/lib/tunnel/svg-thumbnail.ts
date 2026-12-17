import { svgDataUrl } from './preview.ts';

// An SVG artifact's thumbnail on the hosted page (security review 4): drawn into a PNG in the page, so
// the <img> shows a blob that is only an image. The SVG itself never becomes a blob of the app's
// origin, where opening it on its own (pasted into the address bar, dragged to the tab strip) would
// run its scripts with the page's storage. It is decoded from a data: URL as an image, where an SVG
// runs no script and loads nothing, and drawn at a fixed size, whatever size it says it is.
// Browser only (Image, canvas): the stories run it in Chromium; preview.ts takes it as an option.

/** The longer side of an SVG's thumbnail, in pixels: the largest tile at three device pixels per point. */
const SVG_THUMBNAIL_PX = 640;

export async function svgThumbnail(svg: Uint8Array): Promise<Blob> {
  const image = new Image();
  image.src = svgDataUrl(svg);
  await image.decode();
  // An SVG without a size of its own is the replaced element's default, 300 × 150.
  const width = image.naturalWidth || 300;
  const height = image.naturalHeight || 150;
  const scale = SVG_THUMBNAIL_PX / Math.max(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
  // A canvas the browser counts as tainted throws here: no thumbnail, the tile keeps its icon.
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('the SVG could not be drawn'))), 'image/png'),
  );
}
