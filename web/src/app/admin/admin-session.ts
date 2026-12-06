import { DOCUMENT } from '@angular/common';
import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { ApiClient, CommandMethod, Tagged } from '../core/api/api-client';
import { ApiError } from '../core/api/api-error';
import { TokenResponse } from '../core/api/models';
import { SessionStore } from '../core/session/session-store';

/** The local storage key of the admin session (`SessionStore`), which other tabs of the browser share. */
const storageKey = 'gameboard.session.admin';

/**
 * The organizer's admin session in this browser: the games and events page and the editors are read only until it
 * is unlocked with the admin PIN (the first visit sets the PIN). The session is kept on the device until "Lock",
 * shared by the tabs of the browser (a lock in one tab locks all of them), and ends when the admin PIN is reset in
 * the Gameboard settings: a request refused with `401` locks the page.
 */
@Injectable({ providedIn: 'root' })
export class AdminSession {
  private readonly api = inject(ApiClient);
  private readonly sessions = inject(SessionStore);
  /** Bumped when the stored session changes, so the token is read again. */
  private readonly changes = signal(0);
  private readonly ended = signal(false);

  /** The admin session token, null while the page is read only. */
  readonly token = computed(() => {
    this.changes();
    return this.sessions.token('admin');
  });
  readonly unlocked = computed(() => this.token() !== null);
  /** Whether an admin PIN is set, null until known (`checkPin`). */
  readonly pinSet = signal<boolean | null>(null);
  /** The session ended on the server (the admin PIN was reset): the page says so until it is unlocked again. */
  readonly sessionEnded = this.ended.asReadonly();

  constructor() {
    const window = inject(DOCUMENT).defaultView!;
    const changed = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) this.changes.update((n) => n + 1);
    };
    window.addEventListener('storage', changed);
    inject(DestroyRef).onDestroy(() => window.removeEventListener('storage', changed));
  }

  /** Asks the server whether the admin PIN is set (first run, or after a reset in the settings window). */
  async checkPin(): Promise<boolean> {
    const status = await this.api.get<{ isSet: boolean }>('/api/admin/pin');
    this.pinSet.set(status.isSet);
    return status.isSet;
  }

  /**
   * Whether unlocking means setting the first admin PIN: asks the server unless it is known. Unknown (no answer)
   * counts as no: unlocking then finds out (`pin.notSet`).
   */
  async firstRun(): Promise<boolean> {
    const known = this.pinSet();
    if (known !== null) return !known;
    try {
      return !(await this.checkPin());
    } catch {
      return false;
    }
  }

  /** Checks that the stored session is still valid: one which ended (the admin PIN was reset) locks the page. */
  async verify(): Promise<void> {
    const token = this.token();
    if (!token) return;
    try {
      await this.api.get('/api/admin/session', { token });
    } catch (error) {
      this.check(error);
    }
  }

  /** Unlocks editing with the admin PIN. */
  async unlock(pin: string): Promise<void> {
    const { token } = await this.api.post<TokenResponse>('/api/admin/sign-in', { pin });
    this.save(token);
  }

  /**
   * Sets the first admin PIN and unlocks editing. A PIN set meanwhile (a double click whose first answer was lost,
   * or another browser) is tried for signing in: the same PIN unlocks, another one refuses with `pin.alreadySet`.
   */
  async setPin(pin: string): Promise<void> {
    try {
      const { token } = await this.api.post<TokenResponse>('/api/admin/pin', { pin });
      this.save(token);
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== 'pin.alreadySet') throw error;
      this.pinSet.set(true);
      try {
        await this.unlock(pin);
      } catch {
        throw error;
      }
    }
    this.pinSet.set(true);
  }

  /** "Lock": forgets the session in this browser (the other tabs follow). */
  lock(): void {
    this.sessions.forget('admin');
    this.changes.update((n) => n + 1);
  }

  /** A read which needs the admin session (the admin view of an event). */
  read<T>(url: string): Promise<T> {
    return this.guard(() => this.api.get<T>(url, { token: this.token() }));
  }

  /** A change with the admin session: `requestId` keeps a retried change from running twice. */
  run<T = void>(
    method: CommandMethod,
    url: string,
    body?: unknown,
    requestId?: string,
  ): Promise<T> {
    const options = { token: this.token(), requestId };
    return this.guard(() => {
      switch (method) {
        case 'POST':
          return this.api.post<T>(url, body, options);
        case 'PUT':
          return this.api.put<T>(url, body, options);
        default:
          return this.api.delete<T>(url, options);
      }
    });
  }

  /**
   * A command of an event with the admin session: resolves with the revision of the event whose live view shows it
   * (null when the answer does not say).
   */
  command(
    method: CommandMethod,
    url: string,
    body: unknown,
    requestId: string,
  ): Promise<number | null> {
    return this.guard(() =>
      this.api.command(method, url, body, { token: this.token(), requestId }),
    );
  }

  /** Reads a game or template of the library with the tag of its version, which saving it sends back. */
  readDocument<T>(url: string): Promise<Tagged<T>> {
    return this.guard(() => this.api.tagged<T>('GET', url, undefined, { token: this.token() }));
  }

  /**
   * Saves a game or template made on the version `basedOn` (its tag, null to save over any version): refused with
   * `*.changed` when another window saved a different version meanwhile. Resolves with the tag of the saved version.
   */
  async saveDocument(
    url: string,
    body: unknown,
    requestId: string,
    basedOn: string | null,
  ): Promise<string | null> {
    const options = { token: this.token(), requestId, ifMatch: basedOn };
    return (await this.guard(() => this.api.tagged('PUT', url, body, options))).etag;
  }

  /** Runs a request with the admin session: a refusal because the session ended locks the page. */
  private async guard<T>(request: () => Promise<T>): Promise<T> {
    try {
      return await request();
    } catch (error) {
      throw this.check(error);
    }
  }

  /** A refusal because the session is not valid (any more) locks the page. */
  private check(error: unknown): unknown {
    if (error instanceof ApiError && error.isSessionEnded) {
      this.lock();
      this.ended.set(true);
    }
    return error;
  }

  private save(token: string): void {
    this.sessions.save('admin', undefined, token);
    this.ended.set(false);
    this.changes.update((n) => n + 1);
  }
}
