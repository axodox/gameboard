import { isId, newId } from './ids';

describe('ids', () => {
  it('makes random GUIDs', () => {
    const id = newId();
    expect(isId(id)).toBe(true);
    expect(newId()).not.toBe(id);
  });

  it('knows the form of an id', () => {
    expect(isId('9B1F0D4E-3C1A-4C55-9A43-2F5E0F6B7A10')).toBe(true);
    expect(isId('9b1f0d4e-3c1a-4c55-9a43-2f5e0f6b7a1')).toBe(false);
    expect(isId('not-an-id')).toBe(false);
    expect(isId(undefined)).toBe(false);
  });
});
