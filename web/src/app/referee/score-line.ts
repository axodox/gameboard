import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TeamView } from '../core/api/models';
import { NumberPipe } from '../core/i18n/pipes';

/**
 * The score of the two teams on one row, each name next to its score in the team color: "● Team Orange 485 : 585
 * Team Blue ●". On narrow screens the scores get smaller to leave room for the names. A name which still does not
 * fit ends with "…" (the full name is its tooltip); next to scores of four digits it wraps between its words
 * instead, as "Team …" would no longer say which team it is. A word is never broken.
 */
@Component({
  selector: 'app-score-line',
  imports: [NumberPipe],
  host: { '[class.large]': 'large()', '[class.long]': 'long()' },
  template: `
    @let both = teams();
    <div class="line">
      <span class="team left" [title]="both[0].name">
        <span class="dot" [style.background]="both[0].color"></span>
        <span class="name">{{ both[0].name }}</span>
      </span>
      <span class="num score">{{ scores()[0] | num }}</span>
      <span class="num colon">:</span>
      <span class="num score">{{ scores()[1] | num }}</span>
      <span class="team right" [title]="both[1].name">
        <span class="name">{{ both[1].name }}</span>
        <span class="dot" [style.background]="both[1].color"></span>
      </span>
    </div>
  `,
  styles: `
    :host {
      display: block;
      container-type: inline-size;
    }
    .line {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    /* The names share the room left by the scores by their length: a short name leaves room for a long one */
    .team {
      flex: 1 1 auto;
      min-width: 0;
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 15px;
      line-height: 1.3;
    }
    .right {
      justify-content: flex-end;
      text-align: right;
    }
    .name {
      min-width: 0;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    :host(.long) .name {
      white-space: normal;
    }
    .dot {
      flex: none;
      width: 10px;
      height: 10px;
      border-radius: 50%;
    }
    .score,
    .colon {
      flex: none;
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
    /* Phones: smaller scores and names, so the names fit next to them ("Team Orange" on 360 px phones) */
    @container (max-width: 340px) {
      .line,
      .team {
        gap: 6px;
      }
      .team {
        font-size: 14px;
      }
      .dot {
        width: 8px;
        height: 8px;
      }
      .score,
      :host(.large) .score {
        font-size: 26px;
      }
      .colon {
        font-size: 18px;
      }
    }
    @container (max-width: 310px) {
      .team {
        font-size: 13px;
      }
      .score,
      :host(.large) .score {
        font-size: 22px;
      }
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

  /** A score has four digits or more. */
  protected readonly long = computed(() => this.scores().some((score) => Math.abs(score) >= 1000));
}
