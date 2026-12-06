import { Injectable } from '@angular/core';

/**
 * What the device remembers (local storage): the language, the session tokens and the device id.
 * Local storage can be unavailable (private browsing, blocked by a policy) or full: then the values are kept in
 * memory, so the page works for as long as it is open. Only values local storage could not take are kept there, so a
 * value another tab removed is gone here too.
 */
@Injectable({ providedIn: 'root' })
export class DeviceStorage {
  /** The values local storage could not take. */
  private readonly memory = new Map<string, string>();

  get(key: string): string | null {
    try {
      const value = localStorage.getItem(key);
      if (value !== null) return value;
    } catch {
      // Unavailable: the memory copy below
    }
    return this.memory.get(key) ?? null;
  }

  set(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
      this.memory.delete(key);
    } catch {
      // Unavailable or full: kept in memory only, without the older value of local storage, which would come first
      this.memory.set(key, value);
      this.removeStored(key);
    }
  }

  remove(key: string): void {
    this.memory.delete(key);
    this.removeStored(key);
  }

  private removeStored(key: string): void {
    try {
      localStorage.removeItem(key);
    } catch {
      // Unavailable: nothing stored there
    }
  }
}
