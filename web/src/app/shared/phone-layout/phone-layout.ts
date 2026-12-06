import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * The page of the team and referee phones: the content scrolls, and the submit-like controls (keypad, sliders,
 * the referee's match actions) given with the `footer` attribute stay fixed at the bottom of the screen, one
 * below the other.
 * On tablets and desktops the page is a centered phone wide column. On short screens (a phone held sideways) the
 * whole page scrolls with the footer at its end, as a fixed footer would cover most of the content.
 *
 * ```html
 * <app-phone-layout>
 *   <header>…</header>
 *   …
 *   <app-pin-keypad footer … />
 *   <button footer …>Sign in</button>
 * </app-phone-layout>
 * ```
 */
@Component({
  selector: 'app-phone-layout',
  template: `
    <div class="content"><ng-content /></div>
    <div class="footer"><ng-content select="[footer]" /></div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 16px;
      height: 100vh;
      height: 100dvh;
      max-width: 520px;
      margin: 0 auto;
      padding: max(16px, env(safe-area-inset-top)) 16px max(16px, env(safe-area-inset-bottom));
    }
    .content {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      overscroll-behavior: contain;
      display: flex;
      flex-direction: column;
      gap: 16px;
      /* Room for focus outlines at the edges of the scroll area */
      margin: -4px;
      padding: 4px;
    }
    .footer {
      flex: none;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .footer:empty {
      display: none;
    }
    @media (max-height: 520px) {
      :host {
        height: auto;
        min-height: 100vh;
        min-height: 100dvh;
      }
      .content {
        flex: none;
        overflow-y: visible;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PhoneLayout {}
