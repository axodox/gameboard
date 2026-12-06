import { afterNextRender, computed, effect, inject, Signal, signal, untracked } from '@angular/core';
import { ApiError } from '../../core/api/api-error';
import { formatClock } from '../../core/i18n/format';
import { I18n } from '../../core/i18n/i18n';
import { TranslationKey } from '../../core/i18n/translations/en';
import { serverClock } from '../../core/live/server-clock';
import { pinMinLength } from './pin-keypad';

/** The prompts which differ between the sign in screens (team, referee). */
export interface PinEntryTexts {
  /** "Enter the team PIN". */
  readonly enter: TranslationKey;
  /** "Choose a new PIN (at least 6 digits)", the first entry when the PIN is set. */
  readonly choose: TranslationKey;
}

/**
 * The state of a PIN sign in screen (the keypad, the dots and the message below them): signing in with the PIN, or
 * setting a new one, entered twice (on a mismatch it starts over). A wrong PIN starts over with the server's
 * message; without a connection the PIN stays, to try again; after too many wrong PINs the lockout counts down and
 * nothing is sent until it is over, also on a page opened (or reloaded) during the lockout. Create it in the
 * injection context of the screen.
 */
export class PinEntry {
  private readonly i18n = inject(I18n);
  private readonly now = serverClock();

  readonly pin = signal('');
  /** Setting a PIN: the first entry, while it is entered again. */
  private readonly first = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  /** The PIN was accepted: the phone is signed in. */
  readonly done = signal(false);
  /** Too many wrong PINs: when the server takes the next one (ms, server clock). */
  private readonly lockedUntil = signal<number | null>(null);
  /** The seconds of the lockout left, counting down; null when the PIN can be entered. */
  private readonly lockLeft = computed(() => {
    const left = Math.ceil(((this.lockedUntil() ?? 0) - this.now()) / 1000);
    return left > 0 ? left : null;
  });
  readonly locked = computed(() => this.lockLeft() !== null);
  readonly canSubmit = computed(
    () => !this.busy() && !this.locked() && this.pin().length >= pinMinLength,
  );

  readonly prompt = computed<TranslationKey>(() => {
    if (!this.setting()) return this.texts.enter;
    return this.first() === null ? this.texts.choose : 'signIn.againPin';
  });
  readonly submitLabel = computed<TranslationKey>(() => {
    if (this.busy()) return 'signIn.checking';
    if (!this.setting()) return 'signIn.signIn';
    return this.first() === null ? 'signIn.next' : 'signIn.setPin';
  });
  readonly message = computed(() => {
    if (this.done()) return this.i18n.t(this.setting() ? 'signIn.pinSet' : 'signIn.signedIn');
    const lockLeft = this.lockLeft();
    if (lockLeft !== null) return this.i18n.t('errors.pin.locked', { time: formatClock(lockLeft) });
    if (this.error()) return this.error();
    return this.setting()
      ? this.i18n.t('signIn.step', { step: this.first() === null ? 1 : 2 })
      : '';
  });

  /**
   * @param setting The PIN is not set (first phone, or the organizer reset it): the entry sets a new one.
   * @param send Signs in with the PIN, or sets it (`setting`); rejects with the server's refusal.
   * @param lockout The seconds left of a lockout which began before the screen opened (null for none), asked once it
   *   shows: the server refuses every PIN until it is over.
   */
  constructor(
    private readonly setting: Signal<boolean>,
    private readonly texts: PinEntryTexts,
    private readonly send: (pin: string, setting: boolean) => Promise<void>,
    lockout: () => Promise<number | null>,
  ) {
    afterNextRender(async () => {
      const seconds = await lockout();
      if (seconds) this.lockFor(seconds);
    });
    // The PIN was reset (or set on another phone) meanwhile: the entry starts over in the other mode
    effect(() => {
      this.setting();
      untracked(() => {
        this.first.set(null);
        this.pin.set('');
      });
    });
  }

  /** A digit typed or deleted. */
  type(pin: string): void {
    this.pin.set(pin);
    this.error.set(null);
  }

  /** The submit button or Enter: the next step, or the PIN goes to the server. */
  async submit(): Promise<void> {
    // A second tap before the button shows it is busy
    if (!this.canSubmit()) return;
    const pin = this.pin();
    const setting = this.setting();
    if (setting && this.first() === null) {
      this.first.set(pin);
      this.pin.set('');
      return;
    }
    if (setting && pin !== this.first()) {
      this.startOver(this.i18n.t('signIn.mismatch'));
      return;
    }
    this.busy.set(true);
    try {
      await this.send(pin, setting);
      this.done.set(true);
    } catch (error) {
      const message = this.i18n.error(error);
      // Without a connection the entry stays, to try again; a refused PIN is entered again, after a lockout once
      // it is over (the keypad waits, counting down)
      if (error instanceof ApiError && error.isOffline) this.error.set(message);
      else if (error instanceof ApiError && error.code === 'pin.locked') this.lockOut(error);
      else this.startOver(message);
    } finally {
      this.busy.set(false);
    }
  }

  private startOver(message: string | null): void {
    this.first.set(null);
    this.pin.set('');
    this.error.set(message);
  }

  private lockOut(error: ApiError): void {
    // The server always says how long the lockout lasts
    this.lockFor(error.problem!.retryAfterSeconds!);
    this.startOver(null);
  }

  private lockFor(seconds: number): void {
    this.lockedUntil.set(this.now() + seconds * 1000);
  }
}
