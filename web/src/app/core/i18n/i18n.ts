import { DOCUMENT } from '@angular/common';
import { computed, DestroyRef, effect, inject, Injectable, signal } from '@angular/core';
import { ApiError } from '../api/api-error';
import { DeviceStorage } from '../storage/device-storage';
import { formatClock, formatDate, formatNumber, formatSigned, formatTimeOfDay } from './format';
import { en, Message, TranslationKey, Translations } from './translations/en';
import { hu } from './translations/hu';

export type Language = 'en' | 'hu';

export const languages: readonly Language[] = ['en', 'hu'];

/** Values put into a text (`{name}`); `count` also picks the form of texts which depend on a number. */
export type TranslationParams = Readonly<Record<string, string | number>>;

const dictionaries: Readonly<Record<Language, Translations>> = { en, hu };
const locales: Readonly<Record<Language, string>> = { en: 'en-US', hu: 'hu-HU' };
const storageKey = 'gameboard.language';

export function isLanguage(value: unknown): value is Language {
  return languages.includes(value as Language);
}

/**
 * The language of the UI, switched at runtime: every text and number on the page follows it at once. The choice
 * of the device is remembered (the phone sign in pages and the games and events page have the EN / HU toggle);
 * without one the default of the settings window applies (`initialize`). The big screen follows the choice made in
 * the same browser, as it is the same device, also when it is made in another tab or window meanwhile.
 */
@Injectable({ providedIn: 'root' })
export class I18n {
  private readonly storage = inject(DeviceStorage);
  private readonly current = signal<Language>('en');

  readonly language = this.current.asReadonly();
  /** The locale of the numbers and dates. */
  readonly locale = computed(() => locales[this.current()]);
  private readonly plurals = computed(() => new Intl.PluralRules(this.locale()));

  constructor() {
    const document = inject(DOCUMENT);
    effect(() => (document.documentElement.lang = this.current()));
    // Another tab of the browser switched the language (this tab's own changes raise no storage event)
    const window = document.defaultView!;
    const switched = (event: StorageEvent) => {
      if (event.key === storageKey && isLanguage(event.newValue)) this.current.set(event.newValue);
    };
    window.addEventListener('storage', switched);
    inject(DestroyRef).onDestroy(() => window.removeEventListener('storage', switched));
  }

  /** The language the device picked before, null without a choice. */
  deviceChoice(): Language | null {
    const stored = this.storage.get(storageKey);
    return isLanguage(stored) ? stored : null;
  }

  /** Starts with the device's own choice, or else `defaultLanguage` (the default of the settings window). */
  initialize(defaultLanguage: Language): void {
    this.current.set(this.deviceChoice() ?? defaultLanguage);
  }

  /** Switches the language and remembers it as the device's choice. */
  use(language: Language): void {
    this.current.set(language);
    this.storage.set(storageKey, language);
  }

  /** The text of `key` in the current language, with `params` put in. */
  t(key: TranslationKey, params?: TranslationParams): string {
    return interpolate(this.pick(dictionaries[this.current()][key], params), params);
  }

  /** A message for a failed request or command: the translation of its problem code. */
  error(error: unknown): string {
    if (!(error instanceof ApiError)) return this.t('errors.unknown', { code: String(error) });
    if (error.isOffline) return this.t('errors.network');
    const key = `errors.${error.code}`;
    if (!(key in en)) return this.t('errors.unknown', { code: error.code ?? error.status });
    const problem = error.problem!;
    return this.t(key as TranslationKey, {
      count: problem.attemptsLeft ?? 0,
      time: formatClock(problem.retryAfterSeconds ?? 0),
    });
  }

  /** "3,040" / "3 040". */
  number(value: number): string {
    return formatNumber(value, this.locale());
  }

  /** "+100" / "−35". */
  signed(value: number): string {
    return formatSigned(value, this.locale());
  }

  /** "18:30". */
  timeOfDay(time: string | Date): string {
    return formatTimeOfDay(time, this.locale());
  }

  /** "Dec 5, 2026" / "2026. dec. 5.". */
  date(time: string | Date): string {
    return formatDate(time, this.locale());
  }

  private pick(message: Message, params: TranslationParams | undefined): string {
    if (typeof message === 'string') return message;
    return this.plurals().select(Number(params?.['count'])) === 'one' ? message.one : message.other;
  }
}

function interpolate(text: string, params: TranslationParams | undefined): string {
  return params
    ? text.replace(/\{(\w+)\}/g, (match, name: string) => String(params[name] ?? match))
    : text;
}
