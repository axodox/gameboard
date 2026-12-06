import { TestBed } from '@angular/core/testing';
import { blueTeam, settle, TeamBed, textOf, textsOf } from '../../../testing/team';
import { eventView, team } from '../../../testing/views';
import { TeamJoin } from './team-join';

describe('TeamJoin', () => {
  let bed: TeamBed;
  let fixture: ReturnType<typeof TestBed.createComponent<TeamJoin>>;
  let element: HTMLElement;

  beforeEach(async () => {
    bed = new TeamBed();
    fixture = TestBed.createComponent(TeamJoin);
    element = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  });

  it('waits for the event', () => {
    expect(textOf(element, 'h1')).toBe('Which team are you?');
    expect(textOf(element, '.loading')).toBe('Loading…');
  });

  it('lists the teams with their PIN state, and offers a new team while slots are free', async () => {
    await bed.open(eventView({ maxTeams: 3, teams: [team(), blueTeam({ isPinSet: false })] }), fixture);
    expect(textOf(element, '.sub')).toBe('Friday team building');
    expect(textsOf(element, '.team .name')).toEqual(['Team Orange', 'Team Blue']);
    expect(textsOf(element, '.team .members')).toEqual(['2 members', '1 member']);
    expect(textsOf(element, '.team .reset')).toEqual(['PIN reset · set a new one']);
    const links = [...element.querySelectorAll<HTMLAnchorElement>('a.team')];
    expect(links[1].getAttribute('href')).toBe(`/sign-in/${blueTeam().id}`);
    expect(element.querySelector('a.create')!.getAttribute('href')).toBe('/new');
    expect(textOf(element, '.slots')).toBe('1 of 3 team slots left');
    expect(textOf(element, '.one-phone')).toContain('Only one phone can control a team at a time.');

    await bed.push(eventView({ teams: [team(), blueTeam()] }), fixture);
    expect(element.querySelector('a.create')).toBeNull();
    expect(textOf(element, '.box')).toContain('All team slots are taken');

    await bed.push(eventView({ registrationOpen: false }), fixture);
    expect(textOf(element, '.box')).toContain('Registration is closed');
  });

  it('invites the first team', async () => {
    await bed.open(eventView({ teams: [] }), fixture);
    expect(textOf(element, '.box')).toBe('No teams yet. Create the first one below.');
    expect(textOf(element, '.slots')).toBe('2 of 2 team slots left');
  });
});
