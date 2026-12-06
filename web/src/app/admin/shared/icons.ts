import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RuleType } from '../../core/api/models';

/** The icons a game can have (`Game.Icon` holds the name), as SVG paths on a 24 × 24 grid. */
export const gameIcons: Readonly<Record<string, string>> = {
  mountain: 'M3 19l6-9 4 5 3-4 5 8z',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  flag: 'M5 21V4h11l-2 4 2 4H5',
  tower: 'M6 21V9h2V6h2v3h4V6h2v3h2v12zM10 21v-4h4v4',
  question:
    'M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.7M12 17h.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  music: 'M9 18V6l10-2v12M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM19 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
};

/** The icon names in the order of the game editor's picker. */
export const gameIconNames = Object.keys(gameIcons);

/** How each rule type is shown: its icon (an SVG path) and its color. */
export const ruleTypeLooks: Readonly<Record<RuleType, { icon: string; color: string }>> = {
  objective: {
    icon: 'M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z',
    color: '#7CC2FF',
  },
  finish: { icon: 'M5 21V4h11l-2 4 2 4H5', color: '#7CC2FF' },
  positive: { icon: 'M12 5v14M5 12h14', color: 'var(--green)' },
  negative: { icon: 'M5 12h14', color: 'var(--pink)' },
  streak: {
    icon: 'M12 3c1 3 4 5 4 9a4 4 0 0 1-8 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 0-8z',
    color: 'var(--yellow)',
  },
};

/**
 * The icon of a game in its rounded box. A name the picker does not know (a game made by hand or by an older
 * version, e.g. an emoji) is shown as it is.
 */
@Component({
  selector: 'app-game-icon',
  host: { 'aria-hidden': 'true', '[style.--size.px]': 'size()' },
  template: `
    @if (path(); as path) {
      <svg viewBox="0 0 24 24"><path [attr.d]="path" /></svg>
    } @else {
      <span>{{ icon().slice(0, 2) }}</span>
    }
  `,
  styles: `
    :host {
      flex: none;
      width: var(--size);
      height: var(--size);
      border-radius: calc(var(--size) / 4);
      background: var(--line-soft);
      color: var(--text-2);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: calc(var(--size) / 2.2);
    }
    svg {
      width: 50%;
      height: 50%;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.8;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GameIcon {
  readonly icon = input.required<string>();
  readonly size = input(48);
  protected readonly path = computed(() => gameIcons[this.icon()] ?? null);
}
