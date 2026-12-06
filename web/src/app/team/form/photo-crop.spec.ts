import { TestBed } from '@angular/core/testing';
import { Crop, PickedImage } from './photos';
import { circlePx, PhotoCrop } from './photo-crop';

describe('PhotoCrop', () => {
  const picked: PickedImage = { image: new Image(), width: 800, height: 400, url: 'blob:x' };
  let fixture: ReturnType<typeof TestBed.createComponent<PhotoCrop>>;
  let element: HTMLElement;
  let crops: Crop[];

  beforeEach(async () => {
    fixture = TestBed.createComponent(PhotoCrop);
    fixture.componentRef.setInput('picked', picked);
    fixture.componentRef.setInput('crop', { zoom: 1, x: 0, y: 0 });
    crops = [];
    fixture.componentInstance.crop.subscribe((crop) => {
      crops.push(crop);
      fixture.componentRef.setInput('crop', crop);
    });
    element = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  });

  const frame = () => element.querySelector<HTMLElement>('.frame')!;
  const pointer = (type: string, id: number, x: number, y: number) => {
    // jsdom has no PointerEvent: a mouse event with the pointer's fields
    const event = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true });
    Object.defineProperty(event, 'pointerId', { value: id });
    frame().dispatchEvent(event);
  };
  const image = () => element.querySelector('img')!;

  it('shows the photo covering the circle', () => {
    expect(image().getAttribute('src')).toBe('blob:x');
    expect(image().style.width).toBe(`${2 * circlePx}px`);
    expect(image().style.height).toBe(`${circlePx}px`);
    expect(image().style.transform).toBe('translate(calc(-50% + 0px), calc(-50% + 0px))');
  });

  it('moves the photo with one finger, within the photo', async () => {
    frame().setPointerCapture = vi.fn();
    pointer('pointermove', 1, 0, 0);
    expect(crops).toEqual([]);
    pointer('pointerdown', 1, 100, 100);
    expect(frame().setPointerCapture).toHaveBeenCalledWith(1);
    pointer('pointermove', 1, 100 + circlePx / 4, 120);
    expect(crops.at(-1)).toEqual({ zoom: 1, x: 0.25, y: 0 });
    pointer('pointermove', 1, 100 + circlePx * 2, 100);
    // The photo is as high as the circle: it cannot move up or down (the finger went up, hence -0)
    expect(crops.at(-1)).toEqual({ zoom: 1, x: 0.5, y: -0 });
    pointer('pointerup', 1, 0, 0);
    pointer('pointermove', 1, 0, 0);
    expect(crops.length).toBe(2);
    await fixture.whenStable();
    expect(image().style.transform).toBe(`translate(calc(-50% + ${circlePx / 2}px), calc(-50% + 0px))`);
  });

  it('zooms with two fingers and with the slider', async () => {
    frame().setPointerCapture = vi.fn();
    pointer('pointerdown', 1, 100, 100);
    pointer('pointerdown', 2, 200, 100);
    pointer('pointermove', 2, 300, 100);
    expect(crops.at(-1)).toEqual({ zoom: 2, x: 0, y: 0 });
    // Fingers on the same spot do not divide by zero
    pointer('pointercancel', 2, 0, 0);
    pointer('pointerdown', 2, 100, 100);
    pointer('pointermove', 2, 102, 100);
    expect(crops.at(-1)).toEqual({ zoom: 3, x: 0, y: 0 });

    const slider = element.querySelector<HTMLInputElement>('input[type=range]')!;
    expect(slider.max).toBe('300');
    slider.value = '150';
    slider.dispatchEvent(new Event('input'));
    expect(crops.at(-1)).toEqual({ zoom: 1.5, x: 0, y: 0 });
    await fixture.whenStable();
    expect(image().style.width).toBe(`${3 * circlePx}px`);
  });
});
