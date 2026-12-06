/*
 * Member photos: the phone crops them into a circle and sends a small JPEG (the server takes at most 1 MB).
 */

/** The width and height of a saved photo, in px. */
export const photoSize = 512;

/** The JPEG quality of a saved photo (about 30 to 80 kB at 512 × 512). */
export const photoQuality = 0.85;

/** The highest zoom of the crop. */
export const maxZoom = 3;

/** A photo picked or taken on the phone, ready to crop. */
export interface PickedImage {
  readonly image: HTMLImageElement;
  readonly width: number;
  readonly height: number;
  /** The object URL of the file, to revoke once it is not shown any more. */
  readonly url: string;
}

/**
 * What of the photo is kept: `zoom` 1 fits the shorter side of the photo into the circle; `x` and `y` move the
 * photo's center away from the circle's center, in circle diameters.
 */
export interface Crop {
  readonly zoom: number;
  readonly x: number;
  readonly y: number;
}

export const centered: Crop = { zoom: 1, x: 0, y: 0 };

/** Loads a photo file (the browser turns it upright as the camera saved it). */
export async function loadPhoto(file: Blob): Promise<PickedImage> {
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
  return { image, width: image.naturalWidth, height: image.naturalHeight, url };
}

/** The size of the photo in circle diameters at the crop's zoom. */
export function scaledSize(picked: PickedImage, zoom: number): { width: number; height: number } {
  const shorter = Math.min(picked.width, picked.height);
  return { width: (picked.width / shorter) * zoom, height: (picked.height / shorter) * zoom };
}

/** The crop with the zoom in its range, moved so the photo still covers the whole circle. */
export function fitCrop(picked: PickedImage, crop: Crop): Crop {
  const zoom = Math.min(maxZoom, Math.max(1, crop.zoom));
  const { width, height } = scaledSize(picked, zoom);
  const limit = (value: number, size: number) => {
    const max = (size - 1) / 2;
    return Math.min(max, Math.max(-max, value));
  };
  return { zoom, x: limit(crop.x, width), y: limit(crop.y, height) };
}

/** The circle of the crop as a square JPEG data URL. */
export function renderCrop(picked: PickedImage, crop: Crop, document: Document): string {
  const canvas = document.createElement('canvas');
  canvas.width = photoSize;
  canvas.height = photoSize;
  // The circle in photo pixels: its diameter, and its center (the photo moves the other way)
  const diameter = Math.min(picked.width, picked.height) / crop.zoom;
  const left = picked.width / 2 - crop.x * diameter - diameter / 2;
  const top = picked.height / 2 - crop.y * diameter - diameter / 2;
  canvas
    .getContext('2d')!
    .drawImage(picked.image, left, top, diameter, diameter, 0, 0, photoSize, photoSize);
  return canvas.toDataURL('image/jpeg', photoQuality);
}
