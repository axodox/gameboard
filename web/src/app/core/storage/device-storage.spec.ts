import { TestBed } from '@angular/core/testing';
import { DeviceStorage } from './device-storage';

describe('DeviceStorage', () => {
  let storage: DeviceStorage;

  beforeEach(() => {
    localStorage.clear();
    storage = TestBed.inject(DeviceStorage);
  });

  afterEach(() => vi.restoreAllMocks());

  it('remembers values in the local storage', () => {
    storage.set('key', 'value');
    expect(localStorage.getItem('key')).toBe('value');
    expect(storage.get('key')).toBe('value');

    storage.remove('key');
    expect(localStorage.getItem('key')).toBeNull();
    expect(storage.get('key')).toBeNull();
  });

  it('keeps values in memory when the local storage is not available', () => {
    const unavailable = () => {
      throw new DOMException('denied', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(unavailable);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(unavailable);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(unavailable);

    expect(storage.get('key')).toBeNull();
    storage.set('key', 'value');
    expect(storage.get('key')).toBe('value');
    storage.remove('key');
    expect(storage.get('key')).toBeNull();
  });

  it('prefers the local storage, which other tabs of the device also write', () => {
    storage.set('key', 'mine');
    localStorage.setItem('key', 'other tab');
    expect(storage.get('key')).toBe('other tab');
    // Another tab signed out: the value is gone here too
    localStorage.removeItem('key');
    expect(storage.get('key')).toBeNull();
  });

  it('keeps a value in memory when the local storage is full, instead of its older value there', () => {
    storage.set('key', 'old');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    storage.set('key', 'new');
    expect(storage.get('key')).toBe('new');
    expect(localStorage.getItem('key')).toBeNull();

    vi.restoreAllMocks();
    storage.set('key', 'newer');
    localStorage.removeItem('key');
    expect(storage.get('key')).toBeNull();
  });
});
