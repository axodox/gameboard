import { EventView, TeamView } from '../app/core/api/models';

/** A team of the sample event. */
export function team(overrides: Partial<TeamView> = {}): TeamView {
  return {
    id: 'a1b2c3d4-0000-4000-8000-000000000001',
    name: 'Team Orange',
    color: '#FF8A3D',
    isApproved: false,
    isPinSet: true,
    members: [
      { id: 'm1', name: 'Anna', isActive: true, photo: null, photoConsent: false },
      { id: 'm2', name: 'Bence', isActive: false, photo: null, photoConsent: false },
    ],
    total: 0,
    matchesWon: 0,
    ...overrides,
  };
}

export const eventId = '9b1f0d4e-3c1a-4c55-9a43-2f5e0f6b7a10';

/** A view of the sample event before it started: one team, a match and a break. */
export function eventView(overrides: Partial<EventView> = {}): EventView {
  return {
    version: 1,
    serverTime: '2026-12-06T17:00:00Z',
    role: 'screen',
    teamId: null,
    id: eventId,
    name: 'Friday team building',
    description: 'Three rounds of games.',
    plannedStart: '2026-12-06T17:30:00Z',
    phase: 'beforeEvent',
    registrationOpen: true,
    maxTeams: 2,
    isRefereePinSet: false,
    finishedAt: null,
    winnerRevealedAt: null,
    archivedAt: null,
    teams: [team()],
    winners: null,
    agenda: [
      {
        id: 'i1',
        kind: 'match',
        number: 1,
        isActive: true,
        status: 'next',
        start: '2026-12-06T17:30:00Z',
        end: '2026-12-06T17:50:00Z',
        game: {
          id: 'g1',
          name: 'Quick race',
          description: '',
          icon: '🏁',
          matchSeconds: 1200,
          hotSeatSeconds: 60,
          spySwapSeconds: 60,
          rules: [],
        },
        breakSeconds: null,
        startAtSchedule: false,
        scheduledStart: null,
        replayOfId: null,
        result: null,
      },
      {
        id: 'i2',
        kind: 'break',
        number: 0,
        isActive: true,
        status: 'upcoming',
        start: '2026-12-06T17:50:00Z',
        end: '2026-12-06T18:00:00Z',
        game: null,
        breakSeconds: 600,
        startAtSchedule: false,
        scheduledStart: null,
        replayOfId: null,
        result: null,
      },
    ],
    estimatedEnd: '2026-12-06T18:00:00Z',
    break: null,
    match: null,
    referee: null,
    ...overrides,
  };
}
