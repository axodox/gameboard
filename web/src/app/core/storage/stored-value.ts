import { inject, linkedSignal, Signal, WritableSignal } from '@angular/core';
import { DeviceStorage } from './device-storage';

/**
 * A value the phone keeps in `DeviceStorage` as JSON, so a reload loses nothing (the referee's certification and
 * agenda drafts). It is read again when its key changes; `empty` is the value without anything stored, and setting
 * it forgets the stored one.
 *
 * Created in an injection context (a field of a component or service).
 */
export class StoredValue<T> {
  private readonly storage = inject(DeviceStorage);
  private readonly current: WritableSignal<T>;
  readonly value: Signal<T>;

  constructor(
    private readonly key: () => string,
    private readonly empty: T,
  ) {
    this.current = linkedSignal(() => this.load(this.key()));
    this.value = this.current.asReadonly();
  }

  set(value: T): void {
    this.current.set(value);
    if (value === this.empty) this.storage.remove(this.key());
    else this.storage.set(this.key(), JSON.stringify(value));
  }

  private load(key: string): T {
    try {
      return (JSON.parse(this.storage.get(key) ?? 'null') as T | null) ?? this.empty;
    } catch {
      // Not written by this app: start over
      return this.empty;
    }
  }
}
