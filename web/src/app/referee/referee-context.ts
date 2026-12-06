import { computed, inject, Injectable, signal } from '@angular/core';
import { CommandMethod } from '../core/api/api-client';
import { ApiError } from '../core/api/api-error';
import { CommandId } from '../core/api/command-id';
import { EventView, TokenResponse } from '../core/api/models';
import { I18n } from '../core/i18n/i18n';
import { PhoneContext } from '../core/live/phone-context';
import { ConfirmRequest, Confirmation } from '../shared/confirm-sheet/confirmation';

/** What the confirmation sheet of a referee command says (the command is its action). */
export type ConfirmTexts = Omit<ConfirmRequest, 'action'>;

/**
 * The referee phone of an event (provided by `RefereePage` for its screens): its session, the live view it follows
 * (the public view until it signs in, then the referee's view) and the referee's commands.
 *
 * Commands which change the game for players or spectators are confirmed with a slide on the confirmation sheet
 * (`confirm`); quick ones (approving a team, cancelling a queued break, …) run on a tap (`tap`), once at a time, and
 * say at the top of the screen when they failed (`notice`). Both wait for the pushed view which shows them, so the
 * screen never shows the old state after the sheet closed or the button stopped being busy.
 */
@Injectable()
export class RefereeContext extends PhoneContext {
  private readonly confirmation = inject(Confirmation);
  private readonly i18n = inject(I18n);
  private readonly running = signal<ReadonlySet<string>>(new Set());
  private readonly failure = signal<string | null>(null);

  /** The referee's view, once the phone follows it (null while loading, and in the public view before signing in). */
  readonly referee = computed<EventView | null>(() => {
    const view = this.view();
    return view?.role === 'referee' ? view : null;
  });
  /** Why the last quick action failed (translated), until it is dismissed or the next one succeeds. */
  readonly notice = this.failure.asReadonly();

  constructor() {
    super('referee');
  }

  /** Signs the phone in as the referee; signs out the referee's other phone. */
  async signIn(pin: string): Promise<void> {
    await this.pinRequest('/referee/sign-in', pin);
  }

  /** Sets the referee PIN (the first phone, or after the organizer reset it), which signs the phone in. */
  async setPin(pin: string): Promise<void> {
    await this.pinRequest('/referee/pin', pin);
  }

  /** A quick action with the key `key` is running (its button shows it, and a second tap does nothing). */
  isBusy(key: string): boolean {
    return this.running().has(key);
  }

  /**
   * Runs a quick action without a slider (`path` under `/api/events/{event}/referee`), unless one with the same
   * `key` is running (a double tap). Resolves true once the view shows it; on failure the notice says why.
   */
  async tap(
    key: string,
    method: CommandMethod,
    path: string,
    body: unknown = {},
  ): Promise<boolean> {
    if (this.isBusy(key)) return false;
    this.running.update((keys) => new Set(keys).add(key));
    try {
      await this.shown(await this.command(method, path, body));
      this.failure.set(null);
      return true;
    } catch (error) {
      this.failure.set(this.i18n.error(error));
      return false;
    } finally {
      this.running.update((keys) => {
        const left = new Set(keys);
        left.delete(key);
        return left;
      });
    }
  }

  /**
   * Opens the confirmation sheet for a command; the slide sends it and the sheet closes once the view shows it.
   * Resolves true when it ran, false when the sheet was cancelled.
   */
  confirm(
    texts: ConfirmTexts,
    method: CommandMethod,
    path: string,
    body: unknown = {},
  ): Promise<boolean> {
    // One id for the slides of this sheet: sliding again after a lost answer does not run it twice
    const id = new CommandId();
    return this.confirmation.open({ ...texts, action: () => this.send(id, method, path, body) });
  }

  /**
   * Sends a command confirmed by a slider of the screen (not the sheet), with the request id of `id`, and resolves
   * once the view shows it. Only a command whose answer was lost is sent again with the same id: one which ran or
   * was refused gets a new id the next time, even with the same body (approve, undo, approve again).
   */
  async send(
    id: CommandId,
    method: CommandMethod,
    path: string,
    body: unknown = {},
  ): Promise<void> {
    let version: number | null;
    try {
      version = await this.command(method, path, body, id.for({ method, path, body }));
    } catch (error) {
      if (!(error instanceof ApiError && error.isOffline)) id.reset();
      throw error;
    }
    id.reset();
    await this.shown(version);
  }

  /** Hides the notice of a failed quick action. */
  dismissNotice(): void {
    this.failure.set(null);
  }

  private async pinRequest(path: string, pin: string): Promise<void> {
    const { token } = await this.api.post<TokenResponse>(this.url(path), {
      pin,
      deviceId: this.sessions.deviceId(),
    });
    this.saveSession(token);
  }
}
