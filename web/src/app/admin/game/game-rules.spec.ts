import { gameDocument, ruleDocument } from '../../../testing/admin';
import { gameProblem, isClaimed, newGame, newRule, trimGame, withType } from './game-rules';

describe('game rules', () => {
  it('makes new games and rules', () => {
    const game = newGame();
    expect(game).toMatchObject({ name: '', icon: 'mountain', matchLength: '00:20:00', rules: [] });
    expect(newGame().id).not.toBe(game.id);
    expect(newRule()).toMatchObject({
      type: 'positive',
      points: 10,
      isPerMember: true,
      streak: null,
    });
  });

  it('tells claimed rules from counted ones', () => {
    expect(
      ['objective', 'finish', 'positive', 'negative', 'streak'].map((t) => isClaimed(t as never)),
    ).toEqual([true, true, false, false, false]);
  });

  describe('withType', () => {
    const game = gameDocument();
    const coins = game.rules[1];

    it('keeps the size of the points, with the sign of the type', () => {
      expect(withType(coins, 'negative', game)).toMatchObject({ points: -10, isPerMember: true });
      expect(withType({ ...coins, points: -20 }, 'positive', game).points).toBe(20);
    });

    it('drops what the new type cannot have', () => {
      const summit = game.rules[0];
      expect(withType(summit, 'finish', game)).toMatchObject({ firstTeamBonus: 100, limit: null });
      expect(withType(summit, 'positive', game)).toMatchObject({
        firstTeamBonus: null,
        isPerMember: false,
      });
      expect(withType({ ...coins, limit: 3 }, 'objective', game)).toMatchObject({
        limit: null,
        isPerMember: false,
      });
    });

    it('makes a streak of the first other positive action, or keeps its definition', () => {
      const other = ruleDocument({ id: 'r-gems', name: 'Gems' });
      const withGems = gameDocument({ rules: [...game.rules, other] });
      expect(withType(coins, 'streak', withGems).streak).toEqual({
        baseRuleId: 'r-gems',
        count: 5,
        windowSeconds: 10,
      });
      expect(withType(coins, 'streak', game).streak!.baseRuleId).toBe('');
      const streak = { baseRuleId: 'r-coins', count: 3, windowSeconds: 20 };
      expect(withType({ ...other, streak }, 'streak', game).streak).toBe(streak);
      expect(withType({ ...other, type: 'streak', streak }, 'positive', game).streak).toBeNull();
    });
  });

  describe('gameProblem', () => {
    it('finds no problem in a good game', () => {
      expect(gameProblem(gameDocument())).toBeNull();
    });

    it('needs names', () => {
      expect(gameProblem(gameDocument({ name: '  ' }))).toEqual({
        key: 'errors.game.nameRequired',
        ruleId: null,
      });
      const unnamed = gameDocument({ rules: [ruleDocument({ name: ' ' })] });
      expect(gameProblem(unnamed)).toEqual({ key: 'errors.rule.nameRequired', ruleId: 'r-coins' });
    });

    it('needs the positive action of a streak', () => {
      const streak = (baseRuleId: string) =>
        ruleDocument({
          id: 'r-rush',
          name: 'Rush',
          type: 'streak',
          streak: { baseRuleId, count: 5, windowSeconds: 10 },
        });
      const game = (baseRuleId: string) =>
        gameDocument({ rules: [...gameDocument().rules, streak(baseRuleId)] });
      expect(gameProblem(game('r-coins'))).toBeNull();
      expect(gameProblem(game(''))).toEqual({ key: 'errors.rule.streakBase', ruleId: 'r-rush' });
      expect(gameProblem(game('r-summit'))).toEqual({
        key: 'errors.rule.streakBase',
        ruleId: 'r-rush',
      });
    });
  });

  it('trims the texts', () => {
    const game = gameDocument({
      name: ' Race ',
      description: ' Fast ',
      rules: [ruleDocument({ name: ' Coins ', description: ' Each ' })],
    });
    expect(trimGame(game)).toMatchObject({
      name: 'Race',
      description: 'Fast',
      rules: [{ name: 'Coins', description: 'Each' }],
    });
  });
});
