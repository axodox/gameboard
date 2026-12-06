import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslatePipe } from '../core/i18n/pipes';
import { LanguageToggle } from '../shared/language-toggle/language-toggle';
import { PhoneLayout } from '../shared/phone-layout/phone-layout';

/** An address which is not a screen (or an event link with a broken id). */
@Component({
  selector: 'app-not-found',
  imports: [PhoneLayout, LanguageToggle, TranslatePipe],
  template: `
    <app-phone-layout>
      <header>
        <span class="sub">{{ 'app.name' | t }}</span>
        <app-language-toggle />
      </header>
      <h1 class="num">{{ 'notFound.title' | t }}</h1>
      <p>{{ 'notFound.text' | t }}</p>
    </app-phone-layout>
  `,
  styles: `
    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding-top: 12px;
    }
    .sub {
      font-size: 13px;
      color: var(--text-3);
    }
    h1 {
      margin: 0;
      font-size: 28px;
      font-weight: 700;
    }
    p {
      margin: 0;
      font-size: 15px;
      line-height: 1.45;
      color: var(--text-2);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotFound {}
