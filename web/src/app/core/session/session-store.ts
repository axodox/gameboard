import { inject, Injectable } from '@angular/core';
import { newId } from '../ids';
import { DeviceStorage } from '../storage/device-storage';

/** Who a device signs in as. A team or referee session belongs to an event, the admin session to the browser. */
export type SessionRole = 'team' | 'referee' | 'admin';

const deviceKey = 'gameboard.device';

/**
 * The sessions of this device: the tokens of its sign ins (kept on the device, so a phone stays signed in for the
 * whole event, also after a reload) and the device id. The device id goes with every sign in: the same phone
 * signing in again (double tap, retry, second tab) keeps its session instead of signing itself out.
 */
@Injectable({ providedIn: 'root' })
export class SessionStore {
  private readonly storage = inject(DeviceStorage);

  /** The random id of this device, created the first time it is needed. */
  deviceId(): string {
    let id = this.storage.get(deviceKey);
    if (!id) {
      id = newId();
      this.storage.set(deviceKey, id);
    }
    return id;
  }

  /** The token of the sign in, null without one. `eventId` is needed for team and referee sessions. */
  token(role: SessionRole, eventId?: string): string | null {
    return this.storage.get(key(role, eventId));
  }

  save(role: SessionRole, eventId: string | undefined, token: string): void {
    this.storage.set(key(role, eventId), token);
  }

  /** Forgets the sign in (signed out, or the session ended on the server). */
  forget(role: SessionRole, eventId?: string): void {
    this.storage.remove(key(role, eventId));
  }
}

function key(role: SessionRole, eventId: string | undefined): string {
  return role === 'admin' ? 'gameboard.session.admin' : `gameboard.session.${role}.${eventId}`;
}
