import { inject, Pipe, PipeTransform } from '@angular/core';
import { formatClock } from './format';
import { I18n, TranslationParams } from './i18n';
import { TranslationKey } from './translations/en';

/**
 * `{{ 'live.reconnecting' | t }}`, `{{ 'live.retryIn' | t: { attempt, seconds } }}`.
 * Not pure: the text changes with the language, not only with the key.
 */
@Pipe({ name: 't', pure: false })
export class TranslatePipe implements PipeTransform {
  private readonly i18n = inject(I18n);

  transform(key: TranslationKey, params?: TranslationParams): string {
    return this.i18n.t(key, params);
  }
}

/** `{{ total | num }}`: "3,040" / "3 040". */
@Pipe({ name: 'num', pure: false })
export class NumberPipe implements PipeTransform {
  private readonly i18n = inject(I18n);

  transform(value: number): string {
    return this.i18n.number(value);
  }
}

/** `{{ total | signed }}`: "+100" / "−35". */
@Pipe({ name: 'signed', pure: false })
export class SignedPipe implements PipeTransform {
  private readonly i18n = inject(I18n);

  transform(value: number): string {
    return this.i18n.signed(value);
  }
}

/** `{{ timeLeft | clock }}`: "12:47", "1:05:00". */
@Pipe({ name: 'clock' })
export class ClockPipe implements PipeTransform {
  transform(seconds: number): string {
    return formatClock(seconds);
  }
}

/** `{{ item.start | timeOfDay }}`: "18:30". */
@Pipe({ name: 'timeOfDay', pure: false })
export class TimeOfDayPipe implements PipeTransform {
  private readonly i18n = inject(I18n);

  transform(time: string | Date): string {
    return this.i18n.timeOfDay(time);
  }
}
