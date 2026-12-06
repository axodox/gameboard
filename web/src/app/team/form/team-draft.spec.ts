import { TestBed } from '@angular/core/testing';
import { blueTeam, matchView, role, TeamBed, teamEventView } from '../../../testing/team';
import { team } from '../../../testing/views';
import { DraftMember, emptyCreateDraft, memberRequest, savedMembers, TeamDraft } from './team-draft';

function member(overrides: Partial<DraftMember> = {}): DraftMember {
  return {
    id: 'n1',
    name: 'Dora',
    isActive: true,
    photoConsent: false,
    photo: null,
    photoChanged: false,
    isNew: true,
    ...overrides,
  };
}

describe('team drafts', () => {
  it('turn the saved members into draft members', () => {
    expect(savedMembers(team())).toEqual([
      member({ id: 'm1', name: 'Anna', isNew: false }),
      member({ id: 'm2', name: 'Bence', isActive: false, isNew: false }),
    ]);
  });

  it('send a photo only when it changed and the member agreed', () => {
    const base = { id: 'n1', name: 'Dora', isActive: true };
    expect(memberRequest(member({ name: ' Dora ' }))).toEqual({
      ...base,
      photoConsent: false,
      photo: null,
      removePhoto: false,
    });
    expect(memberRequest(member({ photo: 'data:new', photoChanged: true, photoConsent: true }))).toEqual({
      ...base,
      photoConsent: true,
      photo: 'data:new',
      removePhoto: false,
    });
    // A saved photo stays as it is
    expect(memberRequest(member({ photo: '/photos/1', photoConsent: true }))).toMatchObject({
      photo: null,
      removePhoto: false,
    });
    // Without consent, a saved photo is removed and a new one is not sent
    expect(memberRequest(member({ photo: '/photos/1' }))).toMatchObject({ photo: null, removePhoto: true });
    expect(memberRequest(member({ photo: 'data:new', photoChanged: true }))).toMatchObject({
      photo: null,
      removePhoto: true,
    });
    // A removed photo
    expect(memberRequest(member({ photoChanged: true, photoConsent: true }))).toMatchObject({
      photo: null,
      removePhoto: true,
    });
  });
});

describe('TeamDraft', () => {
  let bed: TeamBed;
  let draft: TeamDraft;

  beforeEach(() => {
    bed = new TeamBed();
    draft = TestBed.inject(TeamDraft);
  });

  it('keeps the team setup', () => {
    expect(draft.create()).toEqual(emptyCreateDraft);
    draft.updateCreate({ name: 'Green', color: '#36D399' });
    draft.updateCreate({ pin: '123456' });
    draft.saveMember('create', member());
    draft.saveMember('create', member({ id: 'n2', name: 'Emil' }));
    draft.saveMember('create', member({ name: 'Dóra' }));
    expect(draft.create()).toMatchObject({ name: 'Green', color: '#36D399', pin: '123456' });
    expect(draft.members('create').map((m) => m.name)).toEqual(['Dóra', 'Emil']);

    draft.move('create', 0, 1);
    expect(draft.members('create').map((m) => m.id)).toEqual(['n2', 'n1']);
    draft.move('create', 1, 1);
    draft.move('create', 1, 2);
    draft.move('create', 0, -1);
    expect(draft.members('create').map((m) => m.id)).toEqual(['n2', 'n1']);
    draft.removeMember('create', 'n2');
    expect(draft.members('create').map((m) => m.id)).toEqual(['n1']);
    // The edit screen is not touched
    expect(draft.changes()).toEqual([]);

    draft.resetCreate();
    expect(draft.create()).toEqual(emptyCreateDraft);
  });

  it('has no saved members before the team view', () => {
    expect(draft.saved()).toEqual([]);
    expect(draft.editMembers()).toEqual([]);
    draft.saveMember('edit', member());
    expect(draft.changes()).toEqual(['Dora added']);
  });

  it('holds the changes of the team edit, and forgets a draft which is back to the saved team', async () => {
    bed.signIn();
    await bed.open(teamEventView());
    expect(draft.members('edit')).toEqual(savedMembers(team()));
    expect(draft.changes()).toEqual([]);

    draft.toggle('m2');
    expect(draft.changes()).toEqual(['Bence back in']);
    draft.toggle('m2');
    expect(draft.changes()).toEqual([]);

    draft.toggle('m1');
    draft.saveMember('edit', { ...draft.editMembers()[1], name: 'Benedek ', photo: 'data:x', photoChanged: true });
    draft.saveMember('edit', member());
    draft.move('edit', 0, 1);
    expect(draft.changes()).toEqual([
      'Benedek renamed',
      'photo of Benedek changed',
      'Anna switched off',
      'Dora added',
      'hot seat order changed',
    ]);

    draft.removeMember('edit', 'm1');
    expect(draft.changes()).toEqual(['Benedek renamed', 'photo of Benedek changed', 'Dora added', 'Anna removed']);
    draft.discard();
    expect(draft.changes()).toEqual([]);
    expect(draft.editMembers()).toEqual(savedMembers(team()));
  });

  it('notices a consent change and a name change with spaces only', async () => {
    bed.signIn();
    await bed.open(teamEventView());
    draft.saveMember('edit', { ...draft.editMembers()[0], name: 'Anna ' });
    expect(draft.changes()).toEqual([]);
    draft.saveMember('edit', { ...draft.editMembers()[0], photoConsent: true });
    expect(draft.changes()).toEqual(['photo of Anna changed']);
  });

  it('says a member switched off in the running round finishes it', async () => {
    bed.signIn();
    const view = teamEventView({
      phase: 'matchRunning',
      teams: [
        team({ members: [...team().members, { id: 'm3', name: 'Cili', isActive: true, photo: null, photoConsent: false }] }),
        blueTeam(),
      ],
    });
    const match = matchView([]);
    match.teams[0].members = [role('m1', { role: 'spying' }), role('m3')];
    await bed.open({ ...view, match });
    draft.toggle('m1');
    draft.toggle('m3');
    expect(draft.changes()).toEqual(['Anna switched off (finishes the current round)', 'Cili switched off']);

    // A member the match does not know (added during it)
    draft.discard();
    match.teams[0].members = [];
    await bed.push({ ...view, match });
    draft.toggle('m1');
    expect(draft.changes()).toEqual(['Anna switched off']);

    // Between matches nobody is in a round
    draft.discard();
    await bed.push(teamEventView({ phase: 'break', match: matchView([]) }));
    draft.toggle('m1');
    expect(draft.changes()).toEqual(['Anna switched off']);
  });
});
