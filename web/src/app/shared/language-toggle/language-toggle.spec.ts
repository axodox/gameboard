import { TestBed } from '@angular/core/testing';
import { I18n } from '../../core/i18n/i18n';
import { LanguageToggle } from './language-toggle';

describe('LanguageToggle', () => {
  beforeEach(() => localStorage.clear());

  it('switches the language and shows the current one', async () => {
    const fixture = TestBed.createComponent(LanguageToggle);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const [en, hu] = Array.from(element.querySelectorAll('button'));
    expect(element.querySelector('[role=group]')?.getAttribute('aria-label')).toBe('Language');
    expect([en.textContent?.trim(), hu.textContent?.trim()]).toEqual(['EN', 'HU']);
    expect(en.getAttribute('aria-pressed')).toBe('true');
    expect(hu.getAttribute('aria-pressed')).toBe('false');

    hu.click();
    await fixture.whenStable();
    expect(TestBed.inject(I18n).language()).toBe('hu');
    expect(hu.getAttribute('aria-pressed')).toBe('true');
    expect(element.querySelector('[role=group]')?.getAttribute('aria-label')).toBe('Nyelv');
    expect(localStorage.getItem('gameboard.language')).toBe('hu');
  });
});
