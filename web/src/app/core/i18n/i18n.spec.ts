import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { ApiError } from '../api/api-error';
import { minus } from './format';
import { I18n, isLanguage } from './i18n';
import { en, TranslationKey } from './translations/en';
import { hu } from './translations/hu';

describe('I18n', () => {
  let i18n: I18n;

  beforeEach(() => {
    localStorage.clear();
    i18n = TestBed.inject(I18n);
  });

  it('starts in English', () => {
    expect(i18n.language()).toBe('en');
    expect(i18n.locale()).toBe('en-US');
    expect(i18n.t('common.cancel')).toBe('Cancel');
  });

  it("starts with the device's choice, or else with the default of the settings", () => {
    i18n.initialize('hu');
    expect(i18n.language()).toBe('hu');
    expect(i18n.deviceChoice()).toBeNull();

    localStorage.setItem('gameboard.language', 'en');
    i18n.initialize('hu');
    expect(i18n.language()).toBe('en');

    localStorage.setItem('gameboard.language', 'de');
    expect(i18n.deviceChoice()).toBeNull();
  });

  it('follows a switch made in another tab of the browser', () => {
    const storage = (key: string | null, newValue: string | null) =>
      window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
    storage('gameboard.language', 'hu');
    expect(i18n.language()).toBe('hu');
    storage('gameboard.language', 'de');
    storage('gameboard.language', null);
    storage('other', 'en');
    storage(null, null);
    expect(i18n.language()).toBe('hu');

    TestBed.resetTestingModule();
    storage('gameboard.language', 'en');
    expect(i18n.language()).toBe('hu');
  });

  it('switches at runtime and remembers the choice on the device', () => {
    i18n.use('hu');
    expect(i18n.language()).toBe('hu');
    expect(i18n.locale()).toBe('hu-HU');
    expect(i18n.t('common.cancel')).toBe('Mégse');
    expect(localStorage.getItem('gameboard.language')).toBe('hu');
    expect(i18n.deviceChoice()).toBe('hu');
  });

  it('sets the language of the page', () => {
    const root = TestBed.inject(DOCUMENT).documentElement;
    i18n.use('hu');
    TestBed.tick();
    expect(root.lang).toBe('hu');
    i18n.use('en');
    TestBed.tick();
    expect(root.lang).toBe('en');
  });

  it('puts parameters into the texts and picks the form for the count', () => {
    expect(i18n.t('live.retryIn', { attempt: 3, seconds: 4 })).toBe('Attempt 3 · retrying in 4 s');
    expect(i18n.t('screen.members', { count: 1 })).toBe('1 member');
    expect(i18n.t('screen.members', { count: 5 })).toBe('5 members');
    expect(i18n.t('screen.members')).toBe('{count} members');
    i18n.use('hu');
    expect(i18n.t('screen.members', { count: 1 })).toBe('1 tag');
    expect(i18n.t('screen.members', { count: 5 })).toBe('5 tag');
    expect(i18n.t('live.retryIn', { attempt: 3 })).toBe('3. próbálkozás · újra {seconds} mp múlva');
  });

  it('translates the problem codes of the server', () => {
    expect(i18n.error(new ApiError(400, { status: 400, code: 'pin.wrong', attemptsLeft: 1 }))).toBe(
      'Wrong PIN · 1 attempt left',
    );
    expect(i18n.error(new ApiError(400, { status: 400, code: 'pin.wrong', attemptsLeft: 3 }))).toBe(
      'Wrong PIN · 3 attempts left',
    );
    expect(
      i18n.error(new ApiError(429, { status: 429, code: 'pin.locked', retryAfterSeconds: 30 })),
    ).toBe('Too many attempts · try again in 0:30');
    expect(i18n.error(new ApiError(401, { status: 401, code: 'session.revoked' }))).toBe(
      'Signed in on another phone. Sign in again to continue on this one.',
    );
    i18n.use('hu');
    expect(i18n.error(new ApiError(400, { status: 400, code: 'pin.wrong', attemptsLeft: 2 }))).toBe(
      'Hibás PIN · még 2 próbálkozás',
    );
  });

  it('explains requests without an answer, and names codes it does not know', () => {
    expect(i18n.error(new ApiError(0, null))).toBe(en['errors.network']);
    expect(i18n.error(new ApiError(400, { status: 400, code: 'stage.unknown' }))).toBe(
      'Something went wrong (stage.unknown). Try again.',
    );
    expect(i18n.error(new ApiError(500, null))).toBe('Something went wrong (500). Try again.');
    expect(i18n.error(new Error('boom'))).toBe('Something went wrong (Error: boom). Try again.');
  });

  it('formats numbers and times in the language', () => {
    expect(i18n.number(3040)).toBe('3,040');
    expect(i18n.signed(-35)).toBe(`${minus}35`);
    i18n.use('hu');
    expect(i18n.number(3040)).toBe('3 040');
    expect(i18n.signed(100)).toBe('+100');
    expect(i18n.timeOfDay(new Date(2026, 11, 6, 18, 30))).toBe('18:30');
    expect(i18n.date(new Date(2026, 11, 6, 18, 30))).toBe('2026. dec. 6.');
  });

  it('knows its languages', () => {
    expect(isLanguage('en')).toBe(true);
    expect(isLanguage('hu')).toBe(true);
    expect(isLanguage('de')).toBe(false);
    expect(isLanguage(null)).toBe(false);
  });
});

describe('translations', () => {
  const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  const forms = (message: (typeof en)[TranslationKey]) =>
    typeof message === 'string' ? [message] : [message.one, message.other];

  it('have a Hungarian text with the same parameters for every English one', () => {
    for (const key of Object.keys(en) as TranslationKey[]) {
      const english = forms(en[key]);
      const hungarian = forms(hu[key]);
      expect(hungarian.length, key).toBe(english.length);
      hungarian.forEach((text, i) => {
        expect(text.trim(), key).not.toBe('');
        // The singular form may name the number instead of {count}
        expect(
          placeholders(text).filter((p) => p !== 'count'),
          key,
        ).toEqual(placeholders(english[i]).filter((p) => p !== 'count'));
      });
    }
    expect(Object.keys(hu).sort()).toEqual(Object.keys(en).sort());
  });
});
