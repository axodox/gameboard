import { TestBed } from '@angular/core/testing';
import { HubConnection, HubConnectionState } from '@microsoft/signalr';
import { createHub, HUB_FACTORY, hubOptions, keepAliveMs, serverTimeoutMs } from './hub';

describe('hub', () => {
  it('sends the session token with the connection, and nothing without one', async () => {
    const options = hubOptions('token');
    expect(await options.accessTokenFactory!()).toBe('token');
    expect(hubOptions(null)).toEqual({});
  });

  it('makes a SignalR connection which notices a lost Wi-Fi within seconds', () => {
    const hub = createHub('token') as HubConnection;
    expect(hub).toBeInstanceOf(HubConnection);
    expect(hub.state).toBe(HubConnectionState.Disconnected);
    expect(hub.serverTimeoutInMilliseconds).toBe(serverTimeoutMs);
    expect(hub.keepAliveIntervalInMilliseconds).toBe(keepAliveMs);
    // The server sends a keep alive every 5 seconds: the client waits for more than two of them
    expect(serverTimeoutMs).toBeGreaterThan(2 * 5000);
  });

  it('is the default hub factory', () => {
    expect(TestBed.inject(HUB_FACTORY)).toBe(createHub);
  });
});
