import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { PhotoApis, stubPhotoApis } from '../../../testing/photos';
import { blueTeam, clickButton, settle, TeamBed, teamEventView, textOf } from '../../../testing/team';
import { eventId, eventView, team } from '../../../testing/views';
import { PhotoCrop } from './photo-crop';
import { MemberEditor } from './member-editor';
import { DraftMember, FormMode, TeamDraft } from './team-draft';
import { By } from '@angular/platform-browser';

describe('MemberEditor', () => {
  let bed: TeamBed;
  let apis: PhotoApis;
  let draft: TeamDraft;
  let navigate: ReturnType<typeof vi.fn>;
  let fixture: ReturnType<typeof TestBed.createComponent<MemberEditor>>;
  let element: HTMLElement;

  beforeEach(() => {
    bed = new TeamBed();
    apis = stubPhotoApis();
    draft = TestBed.inject(TeamDraft);
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true) as never;
  });

  afterEach(() => apis.restore());

  const create = async (mode: FormMode, member: string) => {
    fixture = TestBed.createComponent(MemberEditor);
    fixture.componentRef.setInput('mode', mode);
    fixture.componentRef.setInput('member', member);
    element = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  };
  const nameInput = () => element.querySelector<HTMLInputElement>('#member-name')!;
  const consent = () => element.querySelector<HTMLInputElement>('input[type=checkbox]')!;
  const save = () => element.querySelector<HTMLButtonElement>('.save')!;
  const type = async (name: string) => {
    nameInput().value = name;
    nameInput().dispatchEvent(new Event('input'));
    await fixture.whenStable();
  };
  const pick = async (input: 'camera' | 'gallery', file: File | null) => {
    const element = fixture.nativeElement.querySelectorAll('input[type=file]')[input === 'camera' ? 0 : 1];
    Object.defineProperty(element, 'files', { value: file ? [file] : [], configurable: true });
    element.dispatchEvent(new Event('change'));
    await settle(fixture);
  };
  const saved = (mode: FormMode) => draft.members(mode);
  const existing = (overrides: Partial<DraftMember> = {}): DraftMember => ({
    id: 'n1',
    name: 'Dora',
    isActive: true,
    photoConsent: true,
    photo: 'data:dora',
    photoChanged: true,
    isNew: true,
    ...overrides,
  });

  it('adds a member to the team setup', async () => {
    await bed.open(eventView());
    await create('create', 'add');
    expect(textOf(element, 'h1')).toBe('Add member');
    expect(textOf(element, '.sub')).toBe('Create your team');
    expect(textOf(element, '.display')).toBe('New member');
    expect(textOf(element, '.hint')).toBe('Added to the end of the hot seat order');
    expect(textOf(element, '.empty')).toBe('No photo yet');
    expect(element.querySelector('.remove')).toBeNull();
    expect(save().disabled).toBe(true);
    // Enter does nothing without a name
    nameInput().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(saved('create')).toEqual([]);

    await type('  Emil ');
    expect(textOf(element, '.display')).toBe('Emil');
    expect(save().disabled).toBe(false);
    expect(textOf(element, '.save')).toBe('Add to team');
    nameInput().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(saved('create')).toEqual([
      expect.objectContaining({
        name: 'Emil',
        isActive: true,
        photoConsent: false,
        photo: null,
        photoChanged: false,
        isNew: true,
      }),
    ]);
    expect(navigate).toHaveBeenCalledWith(['/team', eventId, 'new']);
  });

  it('takes a photo, crops it and saves it with the consent', async () => {
    await bed.open(eventView());
    draft.updateCreate({ name: 'Green ', color: '#36D399' });
    await create('create', 'add');
    expect(textOf(element, '.sub')).toBe('Green');
    const camera = element.querySelectorAll<HTMLInputElement>('input[type=file]')[0];
    const gallery = element.querySelectorAll<HTMLInputElement>('input[type=file]')[1];
    camera.click = vi.fn();
    gallery.click = vi.fn();
    clickButton(element, 'Take photo');
    clickButton(element, 'From gallery');
    expect(camera.click).toHaveBeenCalled();
    expect(gallery.click).toHaveBeenCalled();

    await pick('gallery', null);
    expect(element.querySelector('app-photo-crop')).toBeNull();
    await pick('camera', new File(['x'], 'me.jpg'));
    expect(element.querySelector('app-photo-crop')).not.toBeNull();
    // The person in the photo agrees by ticking the box: until then the preview shows the initial
    expect(consent().checked).toBe(false);
    expect(element.querySelector('.cropped')).toBeNull();
    consent().click();
    await fixture.whenStable();
    const preview = element.querySelector<HTMLImageElement>('.cropped img')!;
    expect(preview.getAttribute('src')).toBe('blob:photo-1');
    expect(preview.style.width).toBe(`${(800 / 600) * 70}px`);

    const crop = fixture.debugElement.query(By.directive(PhotoCrop)).componentInstance as PhotoCrop;
    crop.crop.set({ zoom: 2, x: 0.1, y: 0 });
    await fixture.whenStable();
    expect(element.querySelector<HTMLImageElement>('.cropped img')!.style.transform).toBe(
      'translate(calc(-50% + 7px), calc(-50% + 0px))',
    );

    // Without consent the preview shows the initial
    consent().click();
    await fixture.whenStable();
    expect(element.querySelector('.cropped')).toBeNull();
    consent().click();
    await type('Emil');
    clickButton(element, 'Add to team');
    expect(apis.drawn.length).toBe(1);
    expect(saved('create')[0]).toMatchObject({
      name: 'Emil',
      photoConsent: true,
      photo: 'data:image/jpeg;q=0.85',
      photoChanged: true,
    });
    fixture.destroy();
    expect(apis.revoked).toEqual(['blob:photo-1']);
  });

  it('says when a photo cannot be read', async () => {
    await bed.open(eventView());
    await create('create', 'add');
    apis.failDecode = true;
    await pick('gallery', new File(['x'], 'notes.txt'));
    expect(textOf(element, '[role=alert]')).toBe('This photo could not be read. Take or pick another one.');
    apis.failDecode = false;
    await pick('gallery', new File(['x'], 'me.jpg'));
    expect(element.querySelector('[role=alert]')).toBeNull();
    // A second photo replaces the first one
    await pick('camera', new File(['x'], 'me2.jpg'));
    expect(apis.revoked).toEqual(['blob:photo-1', 'blob:photo-2']);
  });

  it('edits a member of the setup: keeps, removes or replaces its photo', async () => {
    await bed.open(eventView());
    draft.saveMember('create', existing());
    await create('create', 'n1');
    expect(textOf(element, 'h1')).toBe('Edit member');
    expect(nameInput().value).toBe('Dora');
    expect(consent().checked).toBe(true);
    expect(element.querySelector('.hint')).toBeNull();
    expect(element.querySelectorAll('img[src="data:dora"]').length).toBe(2);
    expect(textOf(element, '.save')).toBe('Done');

    clickButton(element, 'Remove photo');
    await fixture.whenStable();
    expect(textOf(element, '.empty')).toBe('No photo yet');
    clickButton(element, 'Done');
    expect(saved('create')).toEqual([existing({ photo: null })]);
    expect(navigate).toHaveBeenCalledWith(['/team', eventId, 'new']);
  });

  it('removes a member from the setup', async () => {
    await bed.open(eventView());
    draft.saveMember('create', existing());
    await create('create', 'n1');
    clickButton(element, 'Remove from the team');
    expect(saved('create')).toEqual([]);
    expect(navigate).toHaveBeenCalledWith(['/team', eventId, 'new']);
  });

  it('edits a saved member of the team before the first match', async () => {
    bed.signIn();
    const orange = team({
      members: [{ id: 'm1', name: 'Anna', isActive: false, photo: '/photos/m1', photoConsent: true }],
    });
    await bed.open(teamEventView({ registrationOpen: true, teams: [orange, blueTeam()] }));
    await create('edit', 'm1');
    expect(textOf(element, '.sub')).toBe('Team Orange');
    // Unchecking the consent hides the kept photo
    consent().click();
    await fixture.whenStable();
    expect(element.querySelector('img[src="/photos/m1"]')).not.toBeNull();
    expect(element.querySelectorAll('img[src="/photos/m1"]').length).toBe(1);

    // The view changes meanwhile: the entries stay
    await type('Anni');
    await bed.push(teamEventView({ registrationOpen: true, teams: [orange, blueTeam({ name: 'Blue Moon' })] }));
    expect(nameInput().value).toBe('Anni');
    clickButton(element, 'Done');
    expect(saved('edit')[0]).toEqual({
      id: 'm1',
      name: 'Anni',
      isActive: false,
      photoConsent: false,
      photo: '/photos/m1',
      photoChanged: false,
      isNew: false,
    });
    expect(navigate).toHaveBeenCalledWith(['/team', eventId, 'edit']);
  });

  it('removes saved members only before the first match, new ones always', async () => {
    bed.signIn();
    await bed.open(teamEventView({ registrationOpen: true }));
    draft.saveMember('edit', existing({ photo: null, photoChanged: false }));
    await create('edit', 'm1');
    expect(element.querySelector('.remove')).not.toBeNull();
    await bed.push(teamEventView());
    expect(element.querySelector('.remove')).toBeNull();
    fixture.destroy();
    await create('edit', 'n1');
    expect(element.querySelector('.remove')).not.toBeNull();
  });

  it('goes back when the member is not in the draft (a reload)', async () => {
    await create('edit', 'gone');
    expect(textOf(element, '.sub')).toBe('');
    expect(element.style.getPropertyValue('--accent')).toBe('#F2F4F8');
    expect(navigate).toHaveBeenCalledWith(['/team', '', 'edit']);
  });
});
