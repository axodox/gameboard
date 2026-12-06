import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TeamView } from '../core/api/models';
import { NumberPipe } from '../core/i18n/pipes';

/**
 * The score of the two teams, each name next to its score in the team color: "● Team Orange 485 : 585 Team Blue ●".
 * Long names wrap below each other instead of pushing the scores off the screen.
 */
@Component({
  selector: 'app-score-line',
  imports: [NumberPipe],
  host: { '[class.large]': 'large()' },
  template: `
    @let both = teams();
    <span class="team left">
      <span class="dot" [style.background]="both[0].color"></span>
      <span class="name">{{ both[0].name }}</span>
    </span>
    <span class="num score">{{ scores()[0] | num }}</span>
    <span class="num colon">:</span>
    <span class="num score">{{ scores()[1] | num }}</span>
    <span class="team right">
      <span class="name">{{ both[1].name }}</span>
      <span class="dot" [style.background]="both[1].color"></span>
    </span>
  `,
  styles: `
    :host {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto auto auto minmax(0, 1fr);
      align-items: center;
      gap: 8px;
    }
    .team {
      min-width: 0;
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 15px;
      line-height: 1.3;
      overflow-wrap: anywhere;
    }
    .right {
      justify-content: flex-end;
      text-align: right;
    }
    .dot {
      flex: none;
      width: 10px;
      height: 10px;
      border-radius: 50%;
    }
    .score {
      font-size: 28px;
      font-weight: 700;
    }
    :host(.large) .score {
      font-size: 32px;
    }
    .colon {
      font-size: 20px;
      color: var(--text-4);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScoreLine {
  /** The two teams, left and right. */
  readonly teams = input.required<readonly TeamView[]>();
  /** Their scores, in the same order. */
  readonly scores = input.required<readonly number[]>();
  readonly large = input(false);
}
