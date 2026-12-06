import { Injectable } from '@angular/core';

/**
 * What the device remembers (local storage): the language, the session tokens and the device id.
 * Local storage can be unavailable (private browsing, blocked by a policy): then the values are kept in memory,
 * so the page works for as long as it is open.
 */
@Injectable({ providedIn: 'root' })
export class DeviceStorage {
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
    this.memory.set(key, value);
    try {
      localStorage.setItem(key, value);
    } catch {
      // Unavailable or full: kept in memory only
    }
  }

  remove(key: string): void {
    this.memory.delete(key);
    try {
      localStorage.removeItem(key);
    } catch {
      // Unavailable: nothing stored there
    }
  }
}
