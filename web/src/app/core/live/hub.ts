import { InjectionToken } from '@angular/core';
import {
  HubConnection,
  HubConnectionBuilder,
  IHttpConnectionOptions,
  LogLevel,
} from '@microsoft/signalr';

/** The address of the server's hub (`EventHub.Path`). */
export const hubPath = '/hubs/events';

/**
 * How long the client waits for any message before it treats the connection as lost. The server sends a keep alive
 * every 5 s (Program.cs), so a phone which left the Wi-Fi notices it after 12 s instead of SignalR's default 30 s.
 */
export const serverTimeoutMs = 12_000;

/** How often the client tells the server that it is still there (the server drops it after 15 s of silence). */
export const keepAliveMs = 5_000;

/** The part of a SignalR connection the live connection uses (so tests can replace it). */
export type Hub = Pick<HubConnection, 'start' | 'stop' | 'invoke' | 'on' | 'onclose'>;

/** Creates the connection to the hub for a session token (null: the anonymous screen view). */
export type HubFactory = (token: string | null) => Hub;

/** The connection options: the token goes in the query string, as WebSockets cannot send headers. */
export function hubOptions(token: string | null): IHttpConnectionOptions {
  return token ? { accessTokenFactory: () => token } : {};
}

/** A SignalR connection without automatic reconnects: `LiveConnection` reconnects itself, with its own popup. */
export function createHub(token: string | null): Hub {
  const connection = new HubConnectionBuilder()
    // An absolute address: the client cannot resolve a relative one outside a browser (unit tests)
    .withUrl(new URL(hubPath, document.baseURI).href, hubOptions(token))
    .configureLogging(LogLevel.Warning)
    .build();
  connection.serverTimeoutInMilliseconds = serverTimeoutMs;
  connection.keepAliveIntervalInMilliseconds = keepAliveMs;
  return connection;
}

export const HUB_FACTORY = new InjectionToken<HubFactory>('HUB_FACTORY', {
  providedIn: 'root',
  factory: () => createHub,
});
