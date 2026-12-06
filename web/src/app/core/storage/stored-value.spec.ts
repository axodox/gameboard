import { Injector, runInInjectionContext, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { StoredValue } from './stored-value';

describe('StoredValue', () => {
  interface Draft {
    readonly count: number;
  }
  const empty: Draft = { count: 0 };
  const key = signal('test.a');
  let value: StoredValue<Draft>;

  beforeEach(() => {
    localStorage.clear();
    key.set('test.a');
    value = runInInjectionContext(
      TestBed.inject(Injector),
      () => new StoredValue<Draft>(() => key(), empty),
    );
  });

  it('starts empty, keeps what is set, and forgets it when set to empty', () => {
    expect(value.value()).toBe(empty);
    value.set({ count: 2 });
    expect(value.value()).toEqual({ count: 2 });
    expect(localStorage.getItem('test.a')).toBe('{"count":2}');
    value.set(empty);
    expect(value.value()).toBe(empty);
    expect(localStorage.getItem('test.a')).toBeNull();
  });

  it('reads the stored value again when the key changes', () => {
    localStorage.setItem('test.b', '{"count":5}');
    value.set({ count: 1 });
    key.set('test.b');
    expect(value.value()).toEqual({ count: 5 });
    key.set('test.a');
    expect(value.value()).toEqual({ count: 1 });
  });

  it('starts over from a value this app did not write', () => {
    localStorage.setItem('test.b', 'not json');
    key.set('test.b');
    expect(value.value()).toBe(empty);
  });
});
