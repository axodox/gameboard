import { TestBed } from '@angular/core/testing';
import { MemberView } from '../core/api/models';
import { EffectAvatars } from './effects/effect-avatars';
import { ScreenMember } from './screen-member';

describe('ScreenMember', () => {
  const anna: MemberView = {
    id: 'm1',
    name: 'Anna',
    isActive: true,
    photo: null,
    photoConsent: false,
  };

  beforeEach(() => TestBed.configureTestingModule({ providers: [EffectAvatars] }));

  const make = async (inputs: Record<string, unknown>) => {
    const fixture = TestBed.createComponent(ScreenMember);
    fixture.componentRef.setInput('member', anna);
    fixture.componentRef.setInput('color', '#FF8A3D');
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    return { fixture, host, ring: host.querySelector<HTMLElement>('.ring')! };
  };

  it('shows the initial in a pale ring of the team color, glowing with the heat', async () => {
    const { host, ring } = await make({ heat: 0.5 });
    expect(ring.textContent!.trim()).toBe('A');
    expect(host.querySelector('.name')!.textContent).toBe('Anna');
    expect(ring.style.borderColor).not.toBe('');
    expect(ring.style.borderWidth).toBe('0.1875rem');
    expect(ring.style.boxShadow).toContain(', 0 0 1rem');
    // No score yet, no tags outside the scoreboard
    expect(host.querySelector('.pill')).toBeNull();
    expect(host.querySelector('.tags')).toBeNull();
  });

  it('keeps the glow between none and full', async () => {
    expect((await make({ heat: 3 })).ring.style.boxShadow).toContain(', 0 0 1.5rem');
    expect((await make({ heat: -1 })).ring.style.boxShadow).toContain(', 0 0 0.5rem');
  });

  it('shows the photo, the score, the player and the spy, and the role tags', async () => {
    const { host, ring } = await make({
      member: { ...anna, photo: 'data:image/png;base64,AA==' },
      score: 40,
      playing: true,
      spy: true,
      tagLine: true,
      tag: 'Playing',
      nextTag: '→ spy',
      tagColor: '#FF8A3D',
    });
    expect(ring.querySelector('img')!.getAttribute('src')).toBe('data:image/png;base64,AA==');
    expect(ring.style.borderColor).toBe('rgb(255, 244, 232)');
    expect(ring.style.borderWidth).toBe('0.25rem');
    expect(ring.classList.contains('spy')).toBe(true);
    expect(host.querySelector('.pill')!.textContent!.trim()).toBe('+40');
    expect([...host.querySelectorAll('.tags span')].map((tag) => tag.textContent)).toEqual([
      'Playing',
      '→ spy',
    ]);
    expect(host.querySelector<HTMLElement>('.tags span')!.style.color).toBe('rgb(255, 138, 61)');
  });

  it('dims the teams which did not win, and greys out members switched off', async () => {
    const dim = await make({ dim: true });
    expect(dim.ring.style.boxShadow).toBe('0 0 1.125rem rgba(255, 138, 61, 0.25)');

    const off = await make({ member: { ...anna, isActive: false } });
    expect(off.host.classList.contains('off')).toBe(true);
    expect(off.ring.style.borderColor).toBe('var(--line)');
    expect(off.ring.style.boxShadow).toBe('none');
  });

  it('asks the effects for a halo or flames around the ring, while it is on the screen', async () => {
    const avatars = TestBed.inject(EffectAvatars);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      DOMRect.fromRect({ x: 10, y: 20, width: 40, height: 40 }),
    );
    expect((await make({})).fixture.componentInstance.look()).toBeNull();
    expect(avatars.read(1)).toEqual([]);

    const burning = await make({ effect: 'burn', heat: 3, spy: true });
    expect(burning.fixture.componentInstance.look()).toEqual({
      key: 'm1',
      color: '#FF8A3D',
      heat: 1,
      burning: true,
      spy: true,
    });
    expect(avatars.read(2)).toMatchObject([{ key: 'm1', x: 15, y: 20, radius: 10, heat: 1 }]);
    const halo = await make({ effect: 'halo', heat: -1 });
    expect(halo.fixture.componentInstance.look()).toMatchObject({ heat: 0, burning: false });
    // Switched off: no effect
    halo.fixture.componentRef.setInput('member', { ...anna, isActive: false });
    expect(halo.fixture.componentInstance.look()).toBeNull();

    burning.fixture.destroy();
    halo.fixture.destroy();
    expect(avatars.read(1)).toEqual([]);
  });
});
