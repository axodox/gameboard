import { computed, effect, Injectable } from '@angular/core';
import { TeamView, TokenResponse } from '../core/api/models';
import { PhoneContext } from '../core/live/phone-context';

/** A member as the team setup and edit screens send it (`MemberDraft` on the server). */
export interface MemberRequest {
  id: string;
  name: string;
  isActive: boolean;
  photoConsent: boolean;
  /** A new photo, as a JPEG data URL. */
  photo: string | null;
  removePhoto: boolean;
}

/** "Slide to create the team". */
export interface CreateTeamRequest {
  name: string;
  color: string;
  pin: string;
  members: MemberRequest[];
}

interface CreateTeamResponse {
  teamId: string;
  token: string;
}

/**
 * The team phone of an event (provided by `TeamPage` for its screens): its session, the live view it follows (the
 * public view until it signs in, then its team's view) and the team's requests.
 */
@Injectable()
export class TeamContext extends PhoneContext {
  /** The phone's own team, once it follows its team's view. */
  readonly team = computed<TeamView | null>(() => {
    const view = this.view();
    return view?.role === 'team' ? view.teams.find((team) => team.id === view.teamId)! : null;
  });
  /** The other teams of the event. */
  readonly others = computed(() => {
    const view = this.view();
    return view?.teams.filter((team) => team.id !== view.teamId) ?? [];
  });
  /** The team signed in on this phone: from its view, or as it was last seen (the session may end before a view). */
  readonly teamName = computed(() => {
    this.signIns();
    return this.team()?.name ?? this.sessions.teamName(this.event()) ?? '';
  });
  /** The id of the team signed in on this phone, as `teamName`; null when the phone never saw it. */
  readonly teamId = computed(() => {
    this.signIns();
    return this.team()?.id ?? this.sessions.teamId(this.event());
  });

  constructor() {
    super('team');
    effect(() => {
      const team = this.team();
      if (team) this.sessions.saveTeam(this.event(), team);
    });
  }

  /** Signs the phone in to a team with its PIN; signs out the team's other phone. */
  async signIn(team: TeamView, pin: string): Promise<void> {
    const { token } = await this.api.post<TokenResponse>(this.url(`/teams/${team.id}/sign-in`), {
      pin,
      deviceId: this.sessions.deviceId(),
    });
    this.signedIn(token, team);
  }

  /** Sets the new PIN of a team whose PIN the organizer reset, which signs the phone in. */
  async setPin(team: TeamView, pin: string): Promise<void> {
    const { token } = await this.api.post<TokenResponse>(this.url(`/teams/${team.id}/pin`), {
      pin,
      deviceId: this.sessions.deviceId(),
    });
    this.signedIn(token, team);
  }

  /** Creates the team, which signs the phone in to it. `requestId` makes sending it again harmless. */
  async createTeam(request: CreateTeamRequest, requestId: string): Promise<void> {
    const { teamId, token } = await this.api.post<CreateTeamResponse>(
      this.url('/teams'),
      { ...request, deviceId: this.sessions.deviceId() },
      { requestId },
    );
    this.signedIn(token, { id: teamId, name: request.name.trim() });
  }

  private signedIn(token: string, team: { readonly id: string; readonly name: string }): void {
    this.sessions.saveTeam(this.event(), team);
    this.saveSession(token);
  }
}
