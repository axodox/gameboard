import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { CommandMethod } from '../../core/api/api-client';
import { ApiError } from '../../core/api/api-error';
import { I18n } from '../../core/i18n/i18n';
import { newId } from '../../core/ids';
import { DeviceStorage } from '../../core/storage/device-storage';
import { TeamContext } from '../team-context';

/** How long the queue waits before it tries again after the server could not be reached, in ms. */
export const queueRetryMs = 5000;

/**
 * - `score`: "+" (with the member of "Who scored?").
 * - `remove`: "−", removes the last instance of the rule.
 * - `report`: "Report reached".
 * - `cancel`: "Cancel report".
 */
export type ScoreCommandKind = 'score' | 'remove' | 'report' | 'cancel';

/** A tap of the scoring screen, kept on the phone until the server has it. */
export interface ScoreCommand {
  /** The request id, the same for every resend, so the server runs it once. */
  readonly id: string;
  readonly kind: ScoreCommandKind;
  /** The match the tap was made in: the server refuses it once that match is over. */
  readonly matchId: string;
  readonly ruleId: string;
  /** `score` and `report`: the id of the entry. */
  readonly entryId?: string;
  /** `score`: who scored, for per member rules without hot seat. */
  readonly memberId?: string | null;
  /** Once the server ran it: the revision whose view shows it. Until that view arrives, the screen counts it in. */
  readonly shownIn?: number;
}

/** What the commands waiting in the queue make of an objective's report: reported, or the report cancelled. */
export type ClaimOverride = 'reported' | 'cancelled' | null;

/** The taps the server refused since the team last saw the notice, and why it refused the last one. */
export interface Refused {
  readonly count: number;
  readonly reason: string;
}

/**
 * The taps of the team's scoring screen, sent one after the other in the order they were made. The screen shows
 * them at once (counted in until the view has them); a tap which cannot be sent stays on the phone (local
 * storage, so a reload keeps it) and is sent again when the connection is back, with the same request id, so it
 * counts once. A tap the server refuses (the match is over, the limit was reached meanwhile) is dropped, and
 * `refused` counts it until the team saw the notice. Once the session ended (another phone took the team), nothing
 * is sent any more: `unsent` says how many taps are lost with it.
 */
@Injectable()
export class ScoreQueue {
  private readonly context = inject(TeamContext);
  private readonly storage = inject(DeviceStorage);
  private readonly i18n = inject(I18n);

  private readonly list = signal<readonly ScoreCommand[]>([]);
  private readonly refusals = signal<Refused | null>(null);
  private sending = false;
  private retryTimer?: ReturnType<typeof setTimeout>;

  /** The taps the view does not show yet, oldest first. */
  readonly commands = this.list.asReadonly();
  /** The taps the server refused, null once the team dismissed the notice. */
  readonly refused = this.refusals.asReadonly();
  /** Taps the server has not answered yet. */
  readonly unsent = computed(() => this.list().filter((c) => c.shownIn === undefined).length);

  constructor() {
    effect(() => {
      const event = this.context.event();
      untracked(() => {
        this.list.set(this.load(event));
        void this.pump();
      });
    });
    // The view caught up: the commands it shows are done
    effect(() => {
      const version = this.context.view()?.version;
      if (version !== undefined) untracked(() => this.dropShown(version));
    });
    // Back online (or signed in): what is waiting goes now
    effect(() => {
      if (this.context.live.state() === 'connected') untracked(() => void this.pump());
    });
  }

  /** Queues a tap and sends it as soon as the ones before it are sent. */
  add(command: Omit<ScoreCommand, 'id' | 'shownIn'>): void {
    this.save([...this.list(), { ...command, id: newId() }]);
    void this.pump();
  }

  /** Forgets every waiting tap (the session ended: another phone has the team). */
  clear(): void {
    clearTimeout(this.retryTimer);
    this.save([]);
  }

  /** The team saw the notice of the refused taps. */
  dismiss(): void {
    this.refusals.set(null);
  }

  /** How the waiting taps change the points of the team in a match (the counted rules: + and −). */
  points(matchId: string, rules: readonly { readonly id: string; readonly points: number }[]): number {
    return rules.reduce((sum, rule) => sum + this.delta(matchId, rule.id) * rule.points, 0);
  }

  /** How the waiting taps change the count of a counted rule in a match. */
  delta(matchId: string, ruleId: string): number {
    let delta = 0;
    for (const command of this.waiting(matchId, ruleId)) {
      if (command.kind === 'score') delta++;
      else if (command.kind === 'remove') delta--;
    }
    return delta;
  }

  /** The report of an objective as the last waiting tap leaves it, null without one. */
  claim(matchId: string, ruleId: string): ClaimOverride {
    const last = this.waiting(matchId, ruleId)
      .filter((c) => c.kind === 'report' || c.kind === 'cancel')
      .at(-1);
    if (!last) return null;
    return last.kind === 'report' ? 'reported' : 'cancelled';
  }

  private waiting(matchId: string, ruleId: string): ScoreCommand[] {
    return this.list().filter((c) => c.matchId === matchId && c.ruleId === ruleId);
  }

  private async pump(): Promise<void> {
    if (this.sending || !this.context.token()) return;
    this.sending = true;
    clearTimeout(this.retryTimer);
    try {
      for (let next = this.next(); next; next = this.next()) {
        if (!(await this.send(next))) return;
      }
    } finally {
      this.sending = false;
    }
  }

  private next(): ScoreCommand | undefined {
    return this.list().find((c) => c.shownIn === undefined);
  }

  /** Sends a command; false when the queue has to stop (no connection, or the session ended). */
  private async send(command: ScoreCommand): Promise<boolean> {
    const [method, path, body] = request(command);
    try {
      const version = await this.context.command(method, path, body, command.id);
      this.save(this.list().map((c) => (c === command ? { ...c, shownIn: version ?? -1 } : c)));
      this.dropShown(this.context.view()?.version ?? -1);
      return true;
    } catch (error) {
      if (error instanceof ApiError && error.isOffline) {
        this.retryTimer = setTimeout(() => void this.pump(), queueRetryMs);
        return false;
      }
      // The popup of the ended session says how many taps were not sent; "Sign in again" forgets them
      if (error instanceof ApiError && error.isSessionEnded) return false;
      this.save(this.list().filter((c) => c !== command));
      const count = (this.refusals()?.count ?? 0) + 1;
      this.refusals.set({ count, reason: this.i18n.error(error) });
      return true;
    }
  }

  private dropShown(version: number): void {
    const left = this.list().filter((c) => c.shownIn === undefined || c.shownIn > version);
    if (left.length !== this.list().length) this.save(left);
  }

  private save(list: readonly ScoreCommand[]): void {
    this.list.set(list);
    const key = storageKey(this.context.event());
    if (list.length === 0) this.storage.remove(key);
    else this.storage.set(key, JSON.stringify(list));
  }

  /** The taps a reload left; the answered ones are in the next view anyway. */
  private load(event: string): ScoreCommand[] {
    try {
      const stored = JSON.parse(this.storage.get(storageKey(event)) ?? '[]') as ScoreCommand[];
      return stored.filter((c) => c.shownIn === undefined);
    } catch {
      return [];
    }
  }
}

function storageKey(event: string): string {
  return `gameboard.team.queue.${event}`;
}

/** The method, address (under the team's API) and body of a command. */
function request(command: ScoreCommand): [CommandMethod, string, unknown] {
  const match = `/matches/${command.matchId}`;
  switch (command.kind) {
    case 'score':
      return [
        'POST',
        `${match}/scores`,
        { entryId: command.entryId, ruleId: command.ruleId, memberId: command.memberId ?? null },
      ];
    case 'remove':
      return ['POST', `${match}/rules/${command.ruleId}/remove-last`, null];
    case 'report':
      return ['POST', `${match}/claims`, { entryId: command.entryId, ruleId: command.ruleId }];
    case 'cancel':
      return ['DELETE', `${match}/claims/${command.ruleId}`, null];
  }
}
