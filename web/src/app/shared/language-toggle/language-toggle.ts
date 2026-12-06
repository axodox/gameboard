import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { I18n, languages } from '../../core/i18n/i18n';
import { TranslatePipe } from '../../core/i18n/pipes';

/** The EN / HU toggle of the sign in pages and the games and events page; the choice is remembered on the device. */
@Component({
  selector: 'app-language-toggle',
  imports: [TranslatePipe],
  template: `
    <div class="toggle" role="group" [attr.aria-label]="'common.language' | t">
      @for (language of languages; track language) {
        <button
          type="button"
          [attr.aria-pressed]="language === i18n.language()"
          [attr.lang]="language"
          (click)="i18n.use(language)"
        >
          {{ language.toUpperCase() }}
        </button>
      }
    </div>
  `,
  styles: `
    :host {
      flex: none;
    }
    .toggle {
      display: flex;
      gap: 2px;
      padding: 3px;
      border-radius: 10px;
      background: var(--surface);
    }
    button {
      height: 32px;
      min-width: 40px;
      padding: 0 10px;
      border: none;
      border-radius: 8px;
      background: transparent;
      color: var(--text-3);
      font-size: 13px;
      font-weight: 700;
    }
    button[aria-pressed='true'] {
      background: var(--surface-2);
      color: var(--text);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LanguageToggle {
  protected readonly i18n = inject(I18n);
  protected readonly languages = languages;
}
