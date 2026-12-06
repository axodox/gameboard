import { CommandId } from './command-id';

describe('CommandId', () => {
  it('keeps the id while the command stays the same and was not refused', () => {
    const ids = new CommandId();
    const first = ids.for({ name: 'Orange' });
    expect(ids.for({ name: 'Orange' })).toBe(first);
    const changed = ids.for({ name: 'Blue' });
    expect(changed).not.toBe(first);
    ids.reset();
    expect(ids.for({ name: 'Blue' })).not.toBe(changed);
  });
});
