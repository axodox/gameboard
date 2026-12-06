import { AvatarLook, EffectAvatars } from './effect-avatars';
import { rgb } from './particles';

describe('EffectAvatars', () => {
  const ring = (left: number, top: number, size: number) =>
    ({
      getBoundingClientRect: () => ({ left, top, width: size, height: size }),
    }) as HTMLElement;
  const look: AvatarLook = { key: 'm1', color: '#FF8A3D', heat: 0.4, burning: true, spy: true };

  it('reads where the rings of the avatars with an effect are, in reference px', () => {
    const avatars = new EffectAvatars();
    avatars.add({ ring: () => ring(100, 200, 40), look: () => look });
    // A member switched off, and one which is not laid out
    avatars.add({ ring: () => ring(0, 0, 40), look: () => null });
    avatars.add({ ring: () => ring(0, 0, 0), look: () => look });
    expect(avatars.read(0.5)).toEqual([
      {
        key: 'm1',
        x: 240,
        y: 440,
        radius: 40,
        color: rgb('#FF8A3D'),
        heat: 0.4,
        burning: true,
        spy: true,
      },
    ]);
  });

  it('forgets an avatar which left the screen', () => {
    const avatars = new EffectAvatars();
    const remove = avatars.add({ ring: () => ring(100, 200, 40), look: () => look });
    remove();
    expect(avatars.read(1)).toEqual([]);
  });
});
