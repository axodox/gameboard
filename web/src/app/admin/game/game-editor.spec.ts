import { CdkDropList } from '@angular/cdk/drag-drop';
import { ChangeDetectionStrategy, Component, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { GameDocument, RuleDocument } from '../../core/api/library';
import { gameDocument, ruleDocument } from '../../../testing/admin';
import { clickButton, settle, textOf, textsOf } from '../../../testing/team';
import { GameEditor } from './game-editor';

@Component({
  imports: [GameEditor],
  template: `<app-game-editor [(game)]="game" [savedRules]="saved()" />`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class Host {
  readonly game = signal<GameDocument>(gameDocument());
  readonly saved = signal<ReadonlySet<string>>(new Set(['r-summit', 'r-coins']));
  readonly editor = viewChild.required(GameEditor);
}

describe('GameEditor', () => {
  let fixture: ReturnType<typeof TestBed.createComponent<Host>>;
  let host: Host;
  let element: HTMLElement;

  const create = async (game = gameDocument()) => {
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    host.game.set(game);
    element = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  };
  const game = () => host.game();
  const rule = (id: string) => game().rules.find((r) => r.id === id)!;
  const press = async (label: string) => {
    element.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click();
    await settle(fixture);
  };
  const tap = async (text: string) => {
    clickButton(element, text);
    await settle(fixture);
  };
  /** Types into the field of the `.field` whose label is `label` (in the general panel or the rule editor). */
  const type = async (
    panel: string,
    label: string,
    text: string,
    event: 'input' | 'change' = 'input',
  ) => {
    const field = [...element.querySelectorAll<HTMLElement>(`${panel} .field`)].find(
      (f) => textOf(f, '.field-label') === label,
    )!;
    const input = field.querySelector<HTMLInputElement>('input, textarea')!;
    input.value = text;
    input.dispatchEvent(new Event(event));
    await settle(fixture);
  };
  const how = () => textOf(element, '.how');
  const rows = () => textsOf(element, '.rule-list .rule .rule-name');
  const selectRow = async (name: string) => {
    [...element.querySelectorAll<HTMLButtonElement>('.rule-list .rule')]
      .find((row) => textOf(row, '.rule-name') === name)!
      .click();
    await settle(fixture);
  };
  const switchOf = (title: string) =>
    [...element.querySelectorAll<HTMLElement>('.switch-row')]
      .find((row) => row.textContent!.includes(title))!
      .querySelector<HTMLInputElement>('input')!;
  const toggle = async (title: string) => {
    switchOf(title).dispatchEvent(new Event('change'));
    await settle(fixture);
  };
  const chooseType = async (title: string) => {
    [...element.querySelectorAll<HTMLElement>('.rule-editor .type')]
      .find((t) => textOf(t, '.type-title') === title)!
      .querySelector('input')!
      .dispatchEvent(new Event('change'));
    await settle(fixture);
  };
  const stepperValue = (label: string) =>
    element.querySelector<HTMLInputElement>(`app-stepper input[aria-label="${label}"]`)!.value;

  describe('general settings', () => {
    beforeEach(() => create());

    it('shows the game', () => {
      const name = element.querySelector<HTMLInputElement>('.general input')!;
      expect(name.value).toBe('Platformer race');
      expect(name.maxLength).toBe(40);
      expect(element.querySelector<HTMLTextAreaElement>('.general textarea')!.value).toContain(
        'Race up the level',
      );
      const pressed = element.querySelector('.icon-pick[aria-pressed="true"]')!;
      expect(pressed.getAttribute('aria-label')).toBe('Mountain icon');
      expect(stepperValue('Match length')).toBe('25');
      expect(stepperValue('Round length')).toBe('60');
      expect(textsOf(element, '.general .box > .switch-help')).toEqual([
        'Spies swap with the hot seat rounds: each spy stays for one full cycle of the other members.',
      ]);
      expect(how()).toBe(
        'Members take turns of 60 s, with one member of each team spying on the other team. 25 minute matches.',
      );
    });

    it('edits the name, description, icon and lengths', async () => {
      await type('.general', 'Name', 'Kart cup');
      await type('.general', 'Description', 'Round and round');
      await press('Flag icon');
      await press('Longer match');
      await press('Longer rounds');
      expect(game()).toMatchObject({
        name: 'Kart cup',
        description: 'Round and round',
        icon: 'flag',
        matchLength: '00:30:00',
        hotSeatInterval: '00:01:15',
      });
    });

    it('switches hot seat and spies', async () => {
      await toggle('Hot seat');
      expect(game().hotSeatInterval).toBe('00:00:00');
      expect(element.querySelector('[aria-label="Round length"]')).toBeNull();
      expect(stepperValue('Swap spies every')).toBe('3');
      expect(how()).toBe('Teams play freely; spies swap every 3 min. 25 minute matches.');
      await press('Swap spies less often');
      expect(game().spySwapInterval).toBe('00:04:00');
      await toggle('Spies');
      expect(game().spySwapInterval).toBe('00:00:00');
      expect(how()).toBe('Teams play freely. 25 minute matches.');
      await toggle('Hot seat');
      expect(game().hotSeatInterval).toBe('00:01:00');
      expect(how()).toBe('Members take turns of 60 s. 25 minute matches.');
      await toggle('Spies');
      expect(game().spySwapInterval).toBe('00:03:00');
      expect(switchOf('Spies').checked).toBe(true);
    });
  });

  describe('rules', () => {
    it('lists the rules and edits the first one', async () => {
      await create();
      expect(rows()).toEqual(['Reach the summit', 'Coins']);
      expect(textsOf(element, '.rule-list .rule-type')).toEqual(['Objective', 'Positive action']);
      expect(textsOf(element, '.rule-list .rule-points')).toEqual(['+200', '+10']);
      expect(textsOf(element, '.rule-list .flags')).toEqual(['First +100', 'Per member']);
      expect(textOf(element, '.rules-head .count')).toBe('2');
      expect(element.querySelector('.rule[aria-pressed="true"] .rule-name')!.textContent).toBe(
        'Reach the summit',
      );
      expect(element.querySelector<HTMLInputElement>('.rule-editor input')!.value).toBe(
        'Reach the summit',
      );
      expect(stepperValue('First team bonus')).toBe('100');
      await press('Smaller bonus');
      await press('Smaller bonus');
      await press('Smaller bonus');
      await press('Smaller bonus');
      expect(rule('r-summit').firstTeamBonus).toBeNull();
      expect(
        element.querySelector<HTMLInputElement>('[aria-label="First team bonus"]')!.placeholder,
      ).toBe('None');
      await type('.rule-editor', 'Name', 'Summit');
      await type('.rule-editor', 'Description', 'The top');
      await press('More points');
      expect(rule('r-summit')).toMatchObject({
        name: 'Summit',
        description: 'The top',
        points: 205,
      });
    });

    it('edits a counted action: per member, limit, and the points it loses as a negative one', async () => {
      await create();
      await selectRow('Coins');
      expect(textOf(element, '.rule-editor .setting .field-label')).toBe('Points each time');
      await toggle('Counts per member');
      expect(rule('r-coins').isPerMember).toBe(false);
      await press('Higher limit');
      expect(rule('r-coins').limit).toBe(1);
      expect(textsOf(element, '.rule-list .flags')[1]).toBe('Max 1');
      await press('Lower limit');
      expect(rule('r-coins').limit).toBeNull();
      await chooseType('Negative action');
      expect(rule('r-coins').points).toBe(-10);
      expect(textOf(element, '.rule-editor .setting .field-label')).toBe('Points lost each time');
      expect(textOf(element, '.rule-editor .sign')).toBe('−');
      expect(element.querySelector('.rule-list .rule-points.negative')).not.toBeNull();
      await press('More points');
      expect(rule('r-coins').points).toBe(-15);
      await chooseType('Finish objective');
      expect(rule('r-coins').points).toBe(15);
      expect(textOf(element, '.rule-editor > .switch-help')).toContain('the team is finished');
      expect(textOf(element, '.rule-editor .setting .field-label')).toBe('Points');
    });

    it('adds a rule and makes it a streak of an action', async () => {
      await create();
      await tap('+ Add rule');
      expect(rows()).toEqual(['Reach the summit', 'Coins', 'New rule']);
      expect(textOf(element, '.rule-foot .hint')).toBe('Not saved yet: removing deletes it');
      await chooseType('Streak');
      const streak = game().rules[2];
      expect(streak.streak).toEqual({ baseRuleId: 'r-coins', count: 5, windowSeconds: 10 });
      expect(textOf(element, '.rule-editor .info')).toContain(
        'Streaks are counted automatically from the actions the team logs',
      );
      expect(textsOf(element, '.rule-list .rule-desc')[2]).toBe('5 × Coins within 10 s');
      expect(textsOf(element, '.rule-list .flags')[2]).toBe('Automatic');
      const select = element.querySelector<HTMLSelectElement>('.rule-editor select')!;
      expect([...select.options].map((o) => o.textContent!.trim())).toEqual(['Coins']);

      const number = async (label: string, value: string) => {
        const input = element.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
        input.value = value;
        input.dispatchEvent(new Event('change'));
        await settle(fixture);
        return input.value;
      };
      expect(await number('Number of actions in the streak', '1')).toBe('2');
      expect(await number('Number of actions in the streak', '7.4')).toBe('7');
      expect(await number('Number of actions in the streak', '')).toBe('7');
      expect(await number('Time window in seconds', '5000')).toBe('3600');
      expect(game().rules[2].streak).toEqual({
        baseRuleId: 'r-coins',
        count: 7,
        windowSeconds: 3600,
      });
    });

    it('asks for the action of a streak until the game has one', async () => {
      const lonely = ruleDocument({ id: 'r-rush', name: '', type: 'streak', isPerMember: false });
      await create(
        gameDocument({
          rules: [{ ...lonely, streak: { baseRuleId: '', count: 5, windowSeconds: 10 } }],
        }),
      );
      expect(rows()).toEqual(['New rule']);
      expect(textOf(element, '.rule-list .rule-desc')).toBe('5 × (pick an action) within 10 s');
      const select = () => element.querySelector<HTMLSelectElement>('.rule-editor select')!;
      expect(select().options[0].textContent!.trim()).toBe('(pick an action)');
      // A new positive action without a name yet can be picked
      await tap('+ Add rule');
      await selectRow('New rule');
      expect([...select().options].map((o) => o.textContent!.trim())).toEqual([
        '(pick an action)',
        'New rule',
      ]);
      select().value = game().rules[1].id;
      select().dispatchEvent(new Event('change'));
      await settle(fixture);
      expect(game().rules[0].streak!.baseRuleId).toBe(game().rules[1].id);
      expect(textsOf(element, '.rule-list .rule-desc')[0]).toBe('5 × New rule within 10 s');
    });

    it('asks for another action when the one a streak counts is no positive action any more', async () => {
      const streak = ruleDocument({
        id: 'r-rush',
        name: 'Enemy streak',
        type: 'streak',
        isPerMember: false,
        streak: { baseRuleId: 'r-enemies', count: 5, windowSeconds: 30 },
      });
      const enemies = ruleDocument({ id: 'r-enemies', name: 'Enemies defeated' });
      await create(gameDocument({ rules: [ruleDocument(), enemies, streak] }));
      await selectRow('Enemies defeated');
      await chooseType('Negative action');
      await selectRow('Enemy streak');
      const select = element.querySelector<HTMLSelectElement>('.rule-editor select')!;
      // Not "Coins" as if it were chosen: picking the only action left has to be a change
      expect([...select.options].map((o) => o.textContent!.trim())).toEqual([
        '(pick an action)',
        'Coins',
      ]);
      expect(select.selectedIndex).toBe(0);
      select.value = 'r-coins';
      select.dispatchEvent(new Event('change'));
      await settle(fixture);
      expect(rule('r-rush').streak!.baseRuleId).toBe('r-coins');
      expect(select.options[0].textContent!.trim()).toBe('Coins');
    });

    it('keeps the switched off action of a streak among its choices', async () => {
      const rush: RuleDocument = ruleDocument({
        id: 'r-rush',
        name: 'Rush',
        type: 'streak',
        isPerMember: false,
        streak: { baseRuleId: 'r-coins', count: 5, windowSeconds: 10 },
      });
      const coins = ruleDocument({ isActive: false });
      const gems = ruleDocument({ id: 'r-gems', name: 'Gems' });
      const lost = ruleDocument({ id: 'r-lost', name: 'Lost', isActive: false });
      await create(gameDocument({ rules: [rush, coins, gems, lost] }));
      const select = element.querySelector<HTMLSelectElement>('.rule-editor select')!;
      expect([...select.options].map((o) => o.textContent!.trim())).toEqual(['Coins', 'Gems']);
    });

    it('switches saved rules off and on, and deletes new ones', async () => {
      await create();
      await selectRow('Coins');
      expect(textOf(element, '.rule-foot .hint')).toBe('Removed rules can be restored');
      await tap('Remove rule');
      expect(rule('r-coins').isActive).toBe(false);
      expect(rows()).toEqual(['Reach the summit']);
      expect(textOf(element, '.rules-head .count')).toBe('1');
      await tap('Show removed rules (1)');
      expect(rows()).toEqual(['Reach the summit', 'Coins']);
      expect(element.querySelector('.rule-row.removed')).not.toBeNull();
      expect(textsOf(element, '.rule-list .rule-row:nth-child(2) .chip')).toEqual([
        'Per member',
        'Removed',
      ]);
      await tap('Restore rule');
      expect(rule('r-coins').isActive).toBe(true);
      expect(element.querySelector('.rule-list .link')).toBeNull();

      await tap('+ Add rule');
      await tap('Delete rule');
      expect(game().rules.length).toBe(2);
      expect(element.querySelector('.rule[aria-pressed="true"] .rule-name')!.textContent).toBe(
        'Reach the summit',
      );
    });

    it('selects a rule with a problem, showing it when it is switched off', async () => {
      await create(
        gameDocument({ rules: [gameDocument().rules[0], ruleDocument({ isActive: false })] }),
      );
      expect(rows()).toEqual(['Reach the summit']);
      host.editor().selectRule('r-coins');
      await settle(fixture);
      expect(rows()).toEqual(['Reach the summit', 'Coins']);
      await tap('Hide removed rules');
      host.editor().selectRule('r-summit');
      await settle(fixture);
      expect(rows()).toEqual(['Reach the summit']);
    });

    it('keeps the selection while the rule is there, and picks the first one otherwise', async () => {
      await create();
      await selectRow('Coins');
      host.game.set(gameDocument({ name: 'Changed' }));
      await settle(fixture);
      expect(element.querySelector<HTMLInputElement>('.rule-editor input')!.value).toBe('Coins');
      host.game.set(gameDocument({ rules: [ruleDocument({ id: 'r-other', name: 'Other' })] }));
      await settle(fixture);
      expect(element.querySelector<HTMLInputElement>('.rule-editor input')!.value).toBe('Other');
    });

    it('says what to do without rules', async () => {
      await create(gameDocument({ rules: [] }));
      expect(textOf(element, '.rule-list .note')).toContain('No rules yet');
      expect(textOf(element, '.rule-editor .note')).toBe(
        'Add a rule, or pick one from the list to edit it.',
      );
    });

    it('selects no rule when all of them are switched off', async () => {
      await create(gameDocument({ rules: [ruleDocument({ isActive: false })] }));
      expect(textOf(element, '.rule-editor .note')).toBe(
        'Add a rule, or pick one from the list to edit it.',
      );
    });
  });

  describe('order of the rules', () => {
    // Four rules, the second one switched off (hidden until "Show removed rules")
    const four = () =>
      gameDocument({
        rules: [
          ruleDocument({ id: 'r-a', name: 'A' }),
          ruleDocument({ id: 'r-off', name: 'Off', isActive: false }),
          ruleDocument({ id: 'r-b', name: 'B' }),
          ruleDocument({ id: 'r-c', name: 'C' }),
        ],
      });
    const order = () => game().rules.map((r) => r.id);
    const handles = () => [...element.querySelectorAll<HTMLButtonElement>('.rule-list .handle')];
    const drop = async (previousIndex: number, currentIndex: number) => {
      fixture.debugElement
        .query(By.directive(CdkDropList))
        .triggerEventHandler('cdkDropListDropped', { previousIndex, currentIndex });
      await settle(fixture);
    };
    /** Presses `key` on a handle; true when the editor took it. */
    const press = (handle: HTMLElement, key: string) => {
      const event = new KeyboardEvent('keydown', { key, cancelable: true });
      handle.dispatchEvent(event);
      return event.defaultPrevented;
    };

    afterEach(() => element?.remove());

    it('gives each rule a handle which says what it moves, beside the button which selects it', async () => {
      await create();
      await tap('+ Add rule');
      expect(handles().map((h) => h.getAttribute('aria-label'))).toEqual([
        'Move Reach the summit (arrow keys)',
        'Move Coins (arrow keys)',
        'Move New rule (arrow keys)',
      ]);
      // The handle does not select its rule
      handles()[0].click();
      await settle(fixture);
      expect(textOf(element, '.rule-row.selected .rule-name')).toBe('New rule');
    });

    it('moves a rule dropped somewhere else, keeping the selected one', async () => {
      await create(four());
      await selectRow('B');
      await drop(1, 1);
      expect(order()).toEqual(['r-a', 'r-off', 'r-b', 'r-c']);
      await drop(2, 0);
      expect(rows()).toEqual(['C', 'A', 'B']);
      expect(textOf(element, '.rule-row.selected .rule-name')).toBe('B');
      expect(element.querySelector<HTMLInputElement>('.rule-editor input')!.value).toBe('B');
    });

    it('keeps the hidden switched off rules in their places', async () => {
      await create(four());
      await drop(0, 2);
      expect(rows()).toEqual(['B', 'C', 'A']);
      expect(order()).toEqual(['r-b', 'r-off', 'r-c', 'r-a']);
      // Shown, they move like the others
      await tap('Show removed rules (1)');
      expect(rows()).toEqual(['B', 'Off', 'C', 'A']);
      await drop(1, 0);
      expect(order()).toEqual(['r-off', 'r-b', 'r-c', 'r-a']);
    });

    it('moves rules with the arrow keys on their handle, the focus following the rule', async () => {
      await create(four());
      document.body.appendChild(element);
      const [first, , last] = handles();
      // Not past the ends, and other keys do nothing
      expect(press(first, 'ArrowUp')).toBe(false);
      expect(press(last, 'ArrowDown')).toBe(false);
      expect(press(first, 'Enter')).toBe(false);
      expect(order()).toEqual(['r-a', 'r-off', 'r-b', 'r-c']);

      expect(press(first, 'ArrowDown')).toBe(true);
      await settle(fixture);
      expect(rows()).toEqual(['B', 'A', 'C']);
      expect(order()).toEqual(['r-b', 'r-off', 'r-a', 'r-c']);
      expect(document.activeElement).toBe(handles()[1]);
      expect(document.activeElement!.getAttribute('aria-label')).toBe('Move A (arrow keys)');

      expect(press(handles()[1], 'ArrowDown')).toBe(true);
      await settle(fixture);
      expect(rows()).toEqual(['B', 'C', 'A']);
      expect(document.activeElement).toBe(handles()[2]);
      expect(press(handles()[2], 'ArrowUp')).toBe(true);
      await settle(fixture);
      expect(order()).toEqual(['r-b', 'r-off', 'r-a', 'r-c']);
    });

    it('ignores a key pressed again before the moved rule shows in its new place', async () => {
      await create(four());
      document.body.appendChild(element);
      const [first] = handles();
      expect(press(first, 'ArrowDown')).toBe(true);
      // Its row still says it is the first one: moving it again from there would move another rule
      expect(press(first, 'ArrowDown')).toBe(true);
      await settle(fixture);
      expect(order()).toEqual(['r-b', 'r-off', 'r-a', 'r-c']);
      expect(press(handles()[1], 'ArrowDown')).toBe(true);
      await settle(fixture);
      expect(rows()).toEqual(['B', 'C', 'A']);
    });
  });
});
