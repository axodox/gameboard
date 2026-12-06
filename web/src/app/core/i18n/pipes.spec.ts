import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { minus } from './format';
import { I18n } from './i18n';
import { ClockPipe, NumberPipe, SignedPipe, TimeOfDayPipe, TranslatePipe } from './pipes';

@Component({
  imports: [TranslatePipe, NumberPipe, SignedPipe, ClockPipe, TimeOfDayPipe],
  template: `
    <span>{{ 'common.cancel' | t }}</span>
    <span>{{ 'live.retryIn' | t: { attempt: 2, seconds: 3 } }}</span>
    <span>{{ 3040 | num }}</span>
    <span>{{ -35 | signed }}</span>
    <span>{{ 767 | clock }}</span>
    <span>{{ time | timeOfDay }}</span>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class Host {
  readonly time = new Date(2026, 11, 6, 18, 30);
}

describe('pipes', () => {
  beforeEach(() => localStorage.clear());

  it('follow the language at runtime', async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const text = () =>
      Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll('span'),
        (span) => span.textContent,
      ).join('|');
    expect(text()).toBe(`Cancel|Attempt 2 · retrying in 3 s|3,040|${minus}35|12:47|18:30`);

    TestBed.inject(I18n).use('hu');
    await fixture.whenStable();
    expect(text()).toBe(`Mégse|2. próbálkozás · újra 3 mp múlva|3 040|${minus}35|12:47|18:30`);
  });
});
