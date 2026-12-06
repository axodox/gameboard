import { hasSavedOrder, inSavedOrder, mostUsedFirst } from './action-order';

describe('action order', () => {
  const rules = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
  const ids = (list: { id: string }[]) => list.map((rule) => rule.id);

  it("keeps the game's order without a saved one", () => {
    expect(ids(inSavedOrder(rules, null))).toEqual(['a', 'b', 'c', 'd']);
    expect(hasSavedOrder(rules, null)).toBe(false);
  });

  it('puts the saved rules first, then the others in the game order, without the ids of rules gone', () => {
    expect(ids(inSavedOrder(rules, ['c', 'gone', 'a']))).toEqual(['c', 'a', 'b', 'd']);
    expect(hasSavedOrder(rules, ['c', 'gone', 'a'])).toBe(true);
    expect(hasSavedOrder(rules, ['gone'])).toBe(false);
  });

  it('takes a stored value this app did not write as no order', () => {
    for (const stored of [{ a: 1 }, 'abc', 7, [1, 2]]) {
      expect(ids(inSavedOrder(rules, stored))).toEqual(['a', 'b', 'c', 'd']);
      expect(hasSavedOrder(rules, stored)).toBe(false);
    }
    // Only the ids of a list count
    expect(ids(inSavedOrder(rules, [3, 'd']))).toEqual(['d', 'a', 'b', 'c']);
  });

  it('sorts by use, most first, equal counts in the game order', () => {
    const counts: Record<string, number> = { a: 1, b: 4, c: 1, d: 0 };
    expect(mostUsedFirst(rules, (rule) => counts[rule.id])).toEqual(['b', 'a', 'c', 'd']);
    // Nothing used yet: the game order
    expect(mostUsedFirst(rules, () => 0)).toEqual(['a', 'b', 'c', 'd']);
  });
});
