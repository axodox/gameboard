import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';
import { DeviceStorage } from '../../core/storage/device-storage';
import { Quality, RendererKind, rendererKinds } from './renderer';

/** The quality of the effects, or none at all. */
export type EffectsQuality = Quality | 'off';

const qualities: readonly EffectsQuality[] = ['high', 'low', 'off'];

/** Where the device keeps the quality picked with the address. */
export const qualityKey = 'gameboard.effects';

/**
 * The settings of the big screen's effects, read when the screen opens:
 *
 * - The quality (`?effects=high`, `low` or `off` in the address, kept on the device for the next time): high by
 *   default, low on a device which asks for reduced motion. Low spawns half the particles on a smaller budget and
 *   draws at a lower resolution, for a weak laptop driving a large display.
 * - The renderer (`?renderer=webgpu`, `webgl2` or `2d`, for this page only): the kind tried first; the simpler ones
 *   are still tried after it, so the fallbacks can be checked on a machine which has WebGPU.
 */
@Injectable({ providedIn: 'root' })
export class EffectsSettings {
  readonly quality: EffectsQuality;
  readonly kinds: readonly RendererKind[];

  constructor() {
    const storage = inject(DeviceStorage);
    const window = inject(DOCUMENT).defaultView!;
    const query = new URLSearchParams(window.location.search);
    const asked = query.get('effects') as EffectsQuality | null;
    if (asked && qualities.includes(asked)) storage.set(qualityKey, asked);
    const stored = storage.get(qualityKey) as EffectsQuality | null;
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.quality = stored && qualities.includes(stored) ? stored : calm ? 'low' : 'high';
    const first = rendererKinds.indexOf(query.get('renderer') as RendererKind);
    this.kinds = rendererKinds.slice(Math.max(0, first));
  }
}
