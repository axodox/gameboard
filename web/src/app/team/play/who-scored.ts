import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { MemberView, RuleView } from '../../core/api/models';
import { I18n } from '../../core/i18n/i18n';
import { TranslatePipe } from '../../core/i18n/pipes';
import { Avatar } from '../../shared/avatar/avatar';

/**
 * "Who scored?": the bottom sheet of a per member rule in a game without hot seat. Tapping a member adds the point to
 * them, "Team only" adds it without a member, Cancel (or a tap outside, or Escape) adds nothing.
 */
@Component({
  selector: 'app-who-scored',
  imports: [Avatar, TranslatePipe],
  host: { '(document:keydown.escape)': 'cancelled.emit()', '(window:resize)': 'measure()' },
  template: `
    <div class="backdrop" (click)="cancelled.emit()"></div>
    <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="who-title">
      <div class="head">
        <h2 id="who-title">{{ 'scoring.whoScored' | t }}</h2>
        <span class="rule" [class.negative]="rule().points < 0"
          >{{ rule().name }} · {{ points() }}</span
        >
      </div>
      <div class="members">
        @for (member of members(); track member.id) {
          <button type="button" class="member" (click)="picked.emit(member.id)">
            <app-avatar [name]="member.name" [photo]="member.photo" [color]="color()" [size]="64" />
            <span>{{ member.name }}</span>
          </button>
        }
      </div>
      @if (overflows()) {
        <span class="swipe">{{ 'scoring.swipe' | t }}</span>
      }
      <div class="buttons">
        <button type="button" class="btn" (click)="picked.emit(null)">
          {{ 'scoring.teamOnly' | t }}
        </button>
        <button type="button" class="btn cancel" (click)="cancelled.emit()">
          {{ 'common.cancel' | t }}
        </button>
      </div>
    </section>
  `,
  styles: `
    .backdrop {
      position: fixed;
      inset: 0;
      z-index: 50;
      background: rgba(5, 7, 11, 0.6);
    }
    .sheet {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 51;
      max-width: 520px;
      margin: 0 auto;
      padding: 20px 16px max(24px, env(safe-area-inset-bottom));
      border-radius: 24px 24px 0 0;
      background: var(--surface);
      box-shadow: 0 -12px 40px rgba(0, 0, 0, 0.5);
      display: flex;
      flex-direction: column;
      gap: 16px;
      animation: rise 0.2s ease-out;
    }
    .head {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: baseline;
      gap: 4px 12px;
    }
    h2 {
      margin: 0;
      font-size: 20px;
      font-weight: 700;
    }
    .rule {
      font-size: 14px;
      color: var(--text-2);
    }
    .rule.negative {
      color: var(--pink);
    }
    .members {
      display: flex;
      gap: 14px;
      overflow-x: auto;
      padding: 6px 2px 10px;
      scroll-snap-type: x mandatory;
    }
    .member {
      flex: none;
      width: 76px;
      padding: 0;
      border: none;
      background: transparent;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      font-size: 14px;
      font-weight: 500;
      overflow-wrap: anywhere;
      scroll-snap-align: start;
    }
    .swipe {
      font-size: 12px;
      color: var(--text-3);
      text-align: center;
    }
    .buttons {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
    }
    .cancel {
      color: var(--text-2);
    }
    @keyframes rise {
      from {
        transform: translateY(100%);
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WhoScored {
  readonly rule = input.required<RuleView>();
  /** The team's active members. */
  readonly members = input.required<readonly MemberView[]>();
  readonly color = input.required<string>();
  /** A member's id, or null for "Team only". */
  readonly picked = output<string | null>();
  readonly cancelled = output<void>();

  private readonly i18n = inject(I18n);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  /** The members do not all fit on the screen: "Swipe for more players". */
  protected readonly overflows = signal(false);

  constructor() {
    afterNextRender(() => {
      // The sheet takes the focus, so a screen reader and the keyboard start in it
      this.host.querySelector<HTMLElement>('.sheet button')!.focus();
      this.measure();
    });
  }

  /** Whether the row of members is wider than the screen (it depends on the phone and the names). */
  protected measure(): void {
    const row = this.host.querySelector<HTMLElement>('.members')!;
    this.overflows.set(row.scrollWidth > row.clientWidth);
  }

  protected points(): string {
    return this.i18n.signed(this.rule().points);
  }
}
