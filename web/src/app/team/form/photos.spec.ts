import { PhotoApis, stubPhotoApis } from '../../../testing/photos';
import { centered, fitCrop, loadPhoto, maxZoom, PickedImage, renderCrop, scaledSize } from './photos';

describe('photos', () => {
  let apis: PhotoApis;
  const wide: PickedImage = { image: new Image(), width: 800, height: 400, url: 'blob:x' };

  beforeEach(() => (apis = stubPhotoApis()));
  afterEach(() => apis.restore());

  it('loads a photo file', async () => {
    const picked = await loadPhoto(new Blob(['x']));
    expect(picked).toMatchObject({ width: 800, height: 600, url: 'blob:photo-1' });
    expect(picked.image.src).toBe('blob:photo-1');
    expect(apis.revoked).toEqual([]);
  });

  it('releases a file which is not a photo', async () => {
    apis.failDecode = true;
    await expect(loadPhoto(new Blob(['x']))).rejects.toThrow('not an image');
    expect(apis.revoked).toEqual(['blob:photo-1']);
  });

  it('sizes the photo in circle diameters', () => {
    expect(scaledSize(wide, 1)).toEqual({ width: 2, height: 1 });
    expect(scaledSize({ ...wide, width: 300, height: 600 }, 2)).toEqual({ width: 2, height: 4 });
  });

  it('keeps the crop inside the photo', () => {
    expect(fitCrop(wide, centered)).toEqual(centered);
    expect(fitCrop(wide, { zoom: 0.5, x: 2, y: 1 })).toEqual({ zoom: 1, x: 0.5, y: 0 });
    expect(fitCrop(wide, { zoom: 9, x: -9, y: 9 })).toEqual({ zoom: maxZoom, x: -2.5, y: 1 });
  });

  it('renders the circle as a small JPEG', () => {
    const url = renderCrop(wide, { zoom: 2, x: 0.25, y: 0 }, document);
    expect(url).toBe('data:image/jpeg;q=0.85');
    // The circle is 200 px of the photo, moved a quarter diameter left of the center
    expect(apis.drawn).toEqual([[wide.image, 250, 100, 200, 200, 0, 0, 512, 512]]);
  });
});
