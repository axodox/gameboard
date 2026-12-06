import { DOCUMENT } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
} from '@angular/core';
import { EventView } from '../../core/api/models';
import { I18n } from '../../core/i18n/i18n';
import { TranslatePipe } from '../../core/i18n/pipes';
import { Clock } from '../../core/time/clock';
import { QrCode } from '../qr-code';
import { joinLink, siteAddress, siteHost } from '../site-address';

/**
 * A click outside sooner than this (ms) after the dialog opened does not close it: it is the second tap of a double
 * tap (or click) on the button, which the dialog now covers.
 */
export const doubleTapMs = 700;

/** A card of the dialog: the sign in of a team, or the referee page. */
interface JoinCard {
  readonly key: string;
  readonly name: string;
  readonly color: string;
  /** The whole link, null until the server said its address. */
  readonly link: string | null;
  /** The link as shown under the code, the host and the page (`/team/…`) on two lines when it does not fit. */
  readonly host: string;
  readonly page: string;
  /** What the QR code is for, for screen readers. */
  readonly label: string;
  readonly hint: string;
}

/**
 * The join links of the big screen, for the organizer at the laptop once the welcome screen (which shows the QR
 * codes) is gone: a card per team with the QR code and the link of its sign in, and one with the referee page, at
 * the address phones reach (`siteAddress`, asked while the dialog is open). Escape, a click outside (not the second
 * tap of a double tap on the button) and ✕ close it (`closed`). It is modal: the focus starts on ✕, and Tab stays
 * inside it.
 */
@Component({
  selector: 'app-join-links-dialog',
  imports: [QrCode, TranslatePipe],
  host: { '(document:keydown)': 'key($event)' },
  templateUrl: './join-links-dialog.html',
  styleUrl: './join-links-dialog.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class JoinLinksDialog {
  readonly view = input.required<EventView>();
  /** Escape, a click outside, or ✕. */
  readonly closed = output<void>();

  private readonly i18n = inject(I18n);
  private readonly document = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly site = siteAddress();
  private readonly clock = inject(Clock);
  private readonly openedAt = this.clock.now();

  protected readonly cards = computed<JoinCard[]>(() => {
    const view = this.view();
    const site = this.site();
    const link = (page: 'team' | 'referee', team?: string) =>
      site ? joinLink(site, view.id, page, team) : null;
    const shownHost = site ? siteHost(site) : '';
    return [
      ...view.teams.map((team) => ({
        key: team.id,
        name: team.name,
        color: team.color,
        link: link('team', team.id),
        host: shownHost,
        page: '/team/…',
        label: this.i18n.t('screen.joinLinks.qrTeam', { team: team.name }),
        hint: this.i18n.t('screen.joinLinks.teamHint', { team: team.name }),
      })),
      {
        key: 'referee',
        name: this.i18n.t('screen.referee'),
        color: 'var(--text)',
        link: link('referee'),
        host: shownHost,
        page: '/referee/…',
        label: this.i18n.t('screen.qrReferee'),
        hint: this.i18n.t('screen.joinLinks.refereeHint'),
      },
    ];
  });

  constructor() {
    afterNextRender(() => this.controls()[0].focus());
  }

  /** A click on the dimmed page around the dialog (not one inside it, nor a double tap's second) closes it. */
  protected outside(event: MouseEvent): void {
    if (event.target === event.currentTarget && this.clock.now() - this.openedAt >= doubleTapMs) {
      this.closed.emit();
    }
  }

  /** Escape closes; Tab and Shift+Tab go round the dialog's controls instead of reaching the page behind it. */
  protected key(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      this.closed.emit();
      return;
    }
    if (event.key !== 'Tab') return;
    const controls = this.controls();
    const active = this.document.activeElement;
    const edge = event.shiftKey ? controls[0] : controls.at(-1);
    if (this.host.contains(active) && active !== edge) return;
    event.preventDefault();
    (event.shiftKey ? controls.at(-1)! : controls[0]).focus();
  }

  /** The controls which take the focus, in page order: ✕ first, then the links (once the address is known). */
  private controls(): HTMLElement[] {
    return Array.from(this.host.querySelectorAll<HTMLElement>('button, a[href]'));
  }
}
