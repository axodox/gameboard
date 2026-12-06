import { Injectable } from '@angular/core';
import { AvatarState } from './effects-engine';
import { rgb } from './particles';

/** How the effects show an avatar: not at all, with a pulsing halo (the event start), or burning. */
export type AvatarEffect = 'none' | 'halo' | 'burn';

/** What an avatar on the screen asks of the effects (null for none, e.g. a member switched off). */
export interface AvatarLook {
  readonly key: string;
  readonly color: string;
  readonly heat: number;
  readonly burning: boolean;
  readonly spy: boolean;
}

/** An avatar on the screen: its ring and how it burns. */
export interface AvatarSource {
  readonly ring: () => HTMLElement;
  readonly look: () => AvatarLook | null;
}

/**
 * The avatars of the big screen which the effects burn: each `ScreenMember` adds itself while it is on the screen, and
 * the effects read where their rings are every frame, so the flames follow the layout (provided by `ScreenPage`).
 */
@Injectable()
export class EffectAvatars {
  private readonly sources = new Set<AvatarSource>();

  /** Adds an avatar; the answer removes it. */
  add(source: AvatarSource): () => void {
    this.sources.add(source);
    return () => this.sources.delete(source);
  }

  /** The avatars with an effect, where they are on the screen in reference px (`scale` CSS px each). */
  read(scale: number): AvatarState[] {
    const avatars: AvatarState[] = [];
    for (const source of this.sources) {
      const look = source.look();
      if (!look) continue;
      const rect = source.ring().getBoundingClientRect();
      // Not laid out (yet): nothing to burn
      if (rect.width === 0) continue;
      avatars.push({
        key: look.key,
        x: (rect.left + rect.width / 2) / scale,
        y: (rect.top + rect.height / 2) / scale,
        radius: rect.width / 2 / scale,
        color: rgb(look.color),
        heat: look.heat,
        burning: look.burning,
        spy: look.spy,
      });
    }
    return avatars;
  }
}
