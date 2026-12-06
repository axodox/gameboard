import { DestroyRef, inject, Signal, signal } from '@angular/core';
import { ApiClient } from '../core/api/api-client';

/** The answer of `GET /api/site-address`. */
interface SiteAddressResponse {
  url: string;
}

/** How often the address of the QR codes is asked again, in ms (the laptop may change networks before the event). */
export const addressRefreshMs = 30_000;

/**
 * The address phones open the website at (`GET /api/site-address`: the laptop's network address when the screen
 * runs on the laptop itself), null until the server said it. It is asked again every `addressRefreshMs` while the
 * caller lives, and the last one is kept when the server does not answer. Call it in an injection context.
 */
export function siteAddress(): Signal<string | null> {
  const api = inject(ApiClient);
  const site = signal<string | null>(null);
  const refresh = async () => {
    try {
      site.set((await api.get<SiteAddressResponse>('/api/site-address')).url);
    } catch {
      // The live connection shows that the server is gone; the next refresh tries again
    }
  };
  void refresh();
  const timer = setInterval(() => void refresh(), addressRefreshMs);
  inject(DestroyRef).onDestroy(() => clearInterval(timer));
  return site.asReadonly();
}

/**
 * The link of a page of the event on the phones at `site`: the team page (the team list, or with `team` the sign in
 * of that team) or the referee page.
 */
export function joinLink(
  site: string,
  event: string,
  page: 'team' | 'referee',
  team?: string,
): string {
  return `${site}/${page}/${event}${team ? `/sign-in/${team}` : ''}`;
}

/** The host of `site` as people read it, without `https://`, e.g. `192.168.1.10:7100`. */
export function siteHost(site: string): string {
  return site.replace(/^https:\/\//, '');
}

/**
 * The link as shown under its QR code: the host and the page, the rest (ids nobody types) is in the code, e.g.
 * `192.168.1.10:7100/team/…`.
 */
export function shownLink(site: string, page: 'team' | 'referee'): string {
  return `${siteHost(site)}/${page}/…`;
}
