import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { MockInstance } from 'vitest';
import { deferred } from '../../../testing/fake-hub';
import {
  blueTeam,
  clickButton,
  matchView,
  role,
  settle,
  TeamBed,
  teamEventView,
  textOf,
  textsOf,
} from '../../../testing/team';
import { eventId, eventView, team } from '../../../testing/views';
import { ApiError } from '../../core/api/api-error';
import { Confirmation } from '../../shared/confirm-sheet/confirmation';
import { TeamContext } from '../team-context';
import { TeamDraft } from './team-draft';
import { TeamForm } from './team-form';

describe('TeamForm', () => {
  let bed: TeamBed;
  let context: TeamContext;
  let draft: TeamDraft;
  let navigate: MockInstance;
  let fixture: ReturnType<typeof TestBed.createComponent<TeamForm>>;
  let element: HTMLElement;

  beforeEach(() => {
    bed = new TeamBed();
    context = bed.context;
    draft = TestBed.inject(TeamDraft);
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  });

  const create = async (mode: 'create' | 'edit') => {
    fixture = TestBed.createComponent(TeamForm);
    fixture.componentRef.setInput('mode', mode);
    element = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  };
  const stable = () => settle(fixture);
  const input = (selector: string) => element.querySelector<HTMLInputElement>(selector)!;
  const type = async (selector: string, value: string) => {
    input(selector).value = value;
    input(selector).dispatchEvent(new Event('input'));
    await stable();
  };
  const swatch = (name: string) => element.querySelector<HTMLButtonElement>(`.swatch[aria-label^="${name}"]`)!;
  const slider = () => element.querySelector<HTMLElement>('[role=slider]')!;
  const slide = async () => {
    slider().dispatchEvent(new KeyboardEvent('keydown', { key: 'End', cancelable: true }));
    await stable();
  };
  const status = () => textOf(element, '.status');
  const member = { id: 'n1', name: 'Dora', isActive: true, photoConsent: false, photo: null, photoChanged: false, isNew: true };

  describe('creating a team', () => {
    it('waits for the event', async () => {
      await create('create');
      expect(textOf(element, '.sub')).toBe(' · registration'.trim());
      expect(textOf(element, 'h1')).toBe('Create your team');
      expect(swatch('Orange').disabled).toBe(false);
      expect(status()).toBe('To create the team: a name, a color, a PIN of 6 to 12 digits, at least one member');
      // Nothing to reorder yet
      expect(element.querySelector('.hint')).toBeNull();
    });

    it('fills in the team and creates it', async () => {
      const createTeam = vi.spyOn(context, 'createTeam').mockResolvedValue();
      await bed.open(eventView());
      await create('create');
      expect(textOf(element, '.sub')).toBe('Friday team building · registration');
      expect(swatch('Orange').disabled).toBe(true);
      expect(swatch('Orange').getAttribute('aria-label')).toBe('Orange (taken)');
      expect(element.querySelectorAll('.swatch.taken svg').length).toBe(1);
      expect(textOf(element, '.note')).toBe('Crossed out colors are taken by other teams.');
      expect(slider().getAttribute('aria-disabled')).toBe('true');

      await type('#team-name', ' Green Team ');
      swatch('Green').click();
      await type('#team-pin', '12a34-56789012345');
      expect(input('#team-pin').value).toBe('123456789012');
      expect(status()).toBe('To create the team: at least one member');
      expect(swatch('Green').getAttribute('aria-pressed')).toBe('true');
      expect(element.style.getPropertyValue('--accent')).toBe('#36D399');

      clickButton(element, 'Add member');
      expect(navigate).toHaveBeenCalledWith(['/team', eventId, 'new', 'member', 'add']);
      draft.saveMember('create', member);
      draft.saveMember('create', { ...member, id: 'n2', name: 'Emil', photo: 'data:emil', photoConsent: true, photoChanged: true });
      await stable();
      expect(textsOf(element, '.note')).toContain('No photo');
      expect(element.querySelector('.status')).toBeNull();
      element.querySelector<HTMLButtonElement>('.edit')!.click();
      expect(navigate).toHaveBeenCalledWith(['/team', eventId, 'new', 'member', 'n1']);
      expect(textOf(element, '.hint')).toBe('Drag to reorder');

      await slide();
      expect(createTeam).toHaveBeenCalledWith(
        {
          name: 'Green Team',
          color: '#36D399',
          pin: '123456789012',
          members: [
            { id: 'n1', name: 'Dora', isActive: true, photoConsent: false, photo: null, removePhoto: false },
            { id: 'n2', name: 'Emil', isActive: true, photoConsent: true, photo: 'data:emil', removePhoto: false },
          ],
        },
        expect.any(String),
      );
      expect(status()).toBe('Team created · it is on the scoreboard now');
      expect(input('#team-name').disabled).toBe(true);
      expect(element.querySelector('.add')).toBeNull();
      expect(element.querySelector('.edit')).toBeNull();
      expect(element.querySelector('.hint')).toBeNull();
      clickButton(element, 'Continue to the team controller');
      expect(navigate).toHaveBeenCalledWith(['/team', eventId]);
      expect(draft.create().name).toBe('');
    });

    it('keeps the request id after a lost answer, and starts a new one after a refusal', async () => {
      const createTeam = vi
        .spyOn(context, 'createTeam')
        .mockRejectedValueOnce(new ApiError(0, null))
        .mockRejectedValueOnce(new ApiError(409, { status: 409, code: 'team.nameTaken' }))
        .mockResolvedValue();
      await bed.open(eventView());
      draft.updateCreate({ name: 'Green', color: '#36D399', pin: '123456' });
      draft.saveMember('create', member);
      await create('create');

      await slide();
      expect(textOf(element, '[role=alert]')).toBe('No connection to the Gameboard server. Check that the device is on the event Wi-Fi and try again.');
      expect(slider().getAttribute('aria-valuenow')).toBe('0');
      await slide();
      expect(textOf(element, '[role=alert]')).toBe('Another team has this name. Pick another one.');
      await slide();
      const ids = createTeam.mock.calls.map((call) => call[1]);
      expect(ids[1]).toBe(ids[0]);
      expect(ids[2]).not.toBe(ids[1]);
      expect(element.querySelector('[role=alert]')).toBeNull();
    });

    it('cannot create a team once registration closed or the slots are taken', async () => {
      await bed.open(eventView({ teams: [team(), blueTeam()] }));
      draft.updateCreate({ name: 'Green', color: '#FF8A3D', pin: '123456' });
      draft.saveMember('create', member);
      await create('create');
      expect(status()).toBe('All team slots are taken for this event.');
      await bed.push(eventView({ registrationOpen: false }), fixture);
      expect(status()).toBe('Registration is closed: the first match has started.');
      expect(slider().getAttribute('aria-disabled')).toBe('true');
      // The color picked was taken meanwhile
      await bed.push(eventView({ maxTeams: 3 }), fixture);
      expect(status()).toBe('To create the team: a color');
    });

    it('reorders the setup and discards it on cancel', async () => {
      await bed.open(eventView());
      draft.saveMember('create', member);
      draft.saveMember('create', { ...member, id: 'n2', name: 'Emil' });
      await create('create');
      element.querySelectorAll<HTMLElement>('.handle')[0].dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
      );
      expect(draft.members('create').map((m) => m.name)).toEqual(['Emil', 'Dora']);

      // Cancel asks before it throws the setup away
      const confirmation = TestBed.inject(Confirmation);
      clickButton(element, 'Cancel');
      expect(confirmation.request()).toMatchObject({
        title: 'Discard this team setup?',
        detail: 'The name, color, PIN and members entered on this phone are deleted.',
        slideLabel: 'Slide to discard',
      });
      confirmation.cancel();
      await stable();
      expect(draft.members('create').length).toBe(2);
      expect(navigate).not.toHaveBeenCalled();

      element.querySelector<HTMLButtonElement>('.back')!.click();
      await confirmation.confirm();
      await stable();
      expect(draft.members('create')).toEqual([]);
      expect(navigate).toHaveBeenCalledWith(['/team', eventId]);

      // Nothing entered: nothing to ask
      navigate.mockClear();
      clickButton(element, 'Cancel');
      expect(confirmation.request()).toBeNull();
      expect(navigate).toHaveBeenCalledWith(['/team', eventId]);
    });

    it('forgets the setup of a created team when the phone leaves it without Continue', async () => {
      vi.spyOn(context, 'createTeam').mockResolvedValue();
      await bed.open(eventView());
      draft.updateCreate({ name: 'Green', color: '#36D399', pin: '123456' });
      draft.saveMember('create', member);
      await create('create');
      await slide();
      expect(status()).toBe('Team created · it is on the scoreboard now');
      expect(draft.hasCreate()).toBe(true);
      // The phone's back button
      fixture.destroy();
      expect(draft.hasCreate()).toBe(false);
    });
  });

  describe('editing the team', () => {
    beforeEach(() => bed.signIn());

    it('waits for the team view', async () => {
      await create('edit');
      expect(textOf(element, '.photos')).toBe('Loading…');
      expect(textOf(element, '.sub')).toBe('');
      expect(element.style.getPropertyValue('--accent')).toBe('#F2F4F8');
    });

    it('shows the team locked, and its members editable before the first match', async () => {
      await bed.open(teamEventView({ registrationOpen: true }));
      await create('edit');
      expect(textOf(element, 'h1')).toBe('Your team');
      expect(textOf(element, '.sub')).toBe('Friday team building');
      expect(input('#team-name').value).toBe('Team Orange');
      expect(input('#team-name').disabled).toBe(true);
      expect(textOf(element, 'label[for=team-name]')).toBe('Team name · locked');
      expect(input('#team-pin').placeholder).toBe('••••••');
      expect(textsOf(element, '.note')).toContain('Ask the organizer to reset the PIN if needed.');
      expect(swatch('Blue').disabled).toBe(true);
      expect(swatch('Blue').getAttribute('aria-label')).toBe('Blue');
      expect(swatch('Orange').classList.contains('dim')).toBe(false);
      expect(swatch('Green').classList.contains('dim')).toBe(true);
      expect(textsOf(element, 'app-member-list .note')).toEqual(['Active', 'Switched off']);
      expect(element.querySelectorAll('.edit').length).toBe(2);
      expect(element.querySelectorAll('[role=switch]').length).toBe(0);
      expect(textOf(element, '.hint')).toBe('Drag to reorder');
      clickButton(element, 'Add member');
      expect(navigate).toHaveBeenCalledWith(['/team', eventId, 'edit', 'member', 'add']);
      clickButton(element, 'Done');
      expect(navigate).toHaveBeenCalledWith(['/team', eventId]);
    });

    it('switches members on and off, and saves the changes with a slide', async () => {
      const answer = deferred<number | null>();
      const command = vi.spyOn(context, 'command').mockReturnValue(answer.promise);
      await bed.open(teamEventView());
      await create('edit');
      expect(textOf(element, '.hint')).toBe('Switch off members who left');
      expect(textOf(element, '.info')).toContain('Switch off members who left: they are skipped');
      // Saved members cannot be renamed after the first match, new ones can
      expect(element.querySelectorAll('.edit').length).toBe(0);
      draft.saveMember('edit', member);
      await stable();
      expect(textsOf(element, 'app-member-list .note')).toEqual(['Active', 'Switched off', 'New · not saved yet']);
      expect(element.querySelectorAll('.edit').length).toBe(1);

      element.querySelectorAll<HTMLInputElement>('[role=switch]')[1].click();
      await stable();
      expect(textsOf(element, '.changes span')).toEqual(['Unsaved changes', 'Bence back in · Dora added']);
      await slide();
      expect(command).toHaveBeenCalledWith(
        'PUT',
        '/members',
        {
          members: [
            { id: 'm1', name: 'Anna', isActive: true, photoConsent: false, photo: null, removePhoto: false },
            { id: 'm2', name: 'Bence', isActive: true, photoConsent: false, photo: null, removePhoto: false },
            { id: 'n1', name: 'Dora', isActive: true, photoConsent: false, photo: null, removePhoto: false },
          ],
        },
        expect.any(String),
      );
      expect(element.querySelector<HTMLButtonElement>('.discard')!.disabled).toBe(true);

      // The draft stays until the view shows the saved team
      answer.resolve(300);
      await stable();
      expect(element.querySelector('.changes')).not.toBeNull();
      const members = [
        ...team().members.map((m) => ({ ...m, isActive: true })),
        { id: 'n1', name: 'Dora', isActive: true, photo: null, photoConsent: false },
      ];
      await bed.push(teamEventView({ version: 300, teams: [team({ members }), blueTeam()] }), fixture);
      expect(element.querySelector('.changes')).toBeNull();
      expect(status()).toBe('Saved · the scoreboard and hot seat are updated');

      // The next change hides "Saved"
      element.querySelectorAll<HTMLInputElement>('[role=switch]')[0].click();
      await stable();
      expect(element.querySelector('.status')).toBeNull();
      clickButton(element, 'Discard');
      await stable();
      expect(element.querySelector('.changes')).toBeNull();
      expect(element.querySelector('.status')).toBeNull();
    });

    it('says why saving failed', async () => {
      vi.spyOn(context, 'command').mockRejectedValue(
        new ApiError(409, { status: 409, code: 'member.orderInvalid' }),
      );
      await bed.open(teamEventView());
      await create('edit');
      element.querySelectorAll<HTMLInputElement>('[role=switch]')[0].click();
      await stable();
      await slide();
      expect(textOf(element, '[role=alert]')).toBe('The member list changed meanwhile. Discard and try again.');
      expect(element.querySelector('.changes')).not.toBeNull();
    });

    it('locks the order during a match and shows who plays', async () => {
      const match = matchView([]);
      match.teams[0].members = [role('m1', { role: 'playerAndSpy' }), role('m2', { next: 'player' })];
      const members = [...team().members.map((m) => ({ ...m, isActive: true }))];
      members.push({ id: 'm3', name: 'Cili', isActive: true, photo: null, photoConsent: false });
      await bed.open(teamEventView({ phase: 'matchRunning', match, teams: [team({ members }), blueTeam()] }));
      await create('edit');
      expect(textOf(element, '.sub')).toBe('Match 1 · in progress');
      // Members can be switched off during a match, not moved
      expect(textOf(element, '.hint')).toBe('Switch off members who left');
      expect(element.querySelectorAll('.handle').length).toBe(0);
      expect(textsOf(element, 'app-member-list .note')).toEqual(['Playing now', 'Next player', 'Active']);

      match.teams[0].members = [role('m1', { role: 'spying' })];
      await bed.push(teamEventView({ phase: 'matchPaused', match, teams: [team({ members }), blueTeam()] }), fixture);
      expect(textsOf(element, 'app-member-list .note')).toEqual(['Spying', 'Active', 'Active']);

      // Once the match ended the order can change again
      await bed.push(teamEventView({ phase: 'matchEnded', match, teams: [team({ members }), blueTeam()] }), fixture);
      expect(textsOf(element, 'app-member-list .note')).toEqual(['Active', 'Active', 'Active']);
      expect(element.querySelectorAll('.handle').length).toBe(3);
    });

    it('changes nothing once the event is finished', async () => {
      await bed.open(teamEventView({ phase: 'finished' }));
      await create('edit');
      expect(element.querySelector('.add')).toBeNull();
      expect(element.querySelector('.hint')).toBeNull();
      expect(element.querySelectorAll('[role=switch], .handle, .edit').length).toBe(0);
      await bed.push(teamEventView({ phase: 'revealed' }), fixture);
      expect(element.querySelector('.add')).toBeNull();
      await bed.push(teamEventView({ phase: 'beforeEvent', archivedAt: '2026-12-07T10:00:00Z' }), fixture);
      expect(element.querySelector('.add')).toBeNull();
    });
  });
});
