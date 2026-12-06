import { EventView, JoinResult } from '../app/core/api/models';
import { Hub, HubFactory } from '../app/core/live/hub';

/** A promise with its resolve and reject, to finish a step of the fake connection when a test wants. */
export interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/**
 * A SignalR connection in memory: `start` and `Join` answer when the test resolves them (or at once, see
 * `autoJoin`), and the test pushes messages and closes the connection.
 */
export class FakeHub implements Hub {
  readonly started = deferred<void>();
  readonly joined = deferred<JoinResult>();
  readonly handlers = new Map<string, (...args: never[]) => void>();
  closeHandler?: (error?: Error) => void;
  joins: unknown[][] = [];
  stopped = false;
  stopFails = false;

  constructor(readonly token: string | null) {}

  start(): Promise<void> {
    return this.started.promise;
  }

  stop(): Promise<void> {
    this.stopped = true;
    return this.stopFails ? Promise.reject(new Error('stop failed')) : Promise.resolve();
  }

  invoke<T>(method: string, ...args: unknown[]): Promise<T> {
    this.joins.push([method, ...args]);
    return this.joined.promise as Promise<T>;
  }

  on(name: string, handler: (...args: never[]) => void): void {
    this.handlers.set(name, handler);
  }

  onclose(handler: (error?: Error) => void): void {
    this.closeHandler = handler;
  }

  /** A message from the server. */
  push(name: 'view', view: EventView): void;
  push(name: 'ended', code: string): void;
  push(name: string, arg: unknown): void {
    (this.handlers.get(name) as (arg: unknown) => void)(arg);
  }

  /** The connection drops. */
  close(): void {
    this.closeHandler?.(new Error('closed'));
  }

  /** Connects and answers the join with `view`. */
  connect(view: EventView): void {
    this.started.resolve();
    this.joined.resolve({ view, error: null });
  }
}

/** A hub factory which keeps the connections it made; each one waits for the test unless `autoJoin` gives a view. */
export class FakeHubs {
  readonly made: FakeHub[] = [];
  /** Views the next connections join with at once (one per connection, the last one repeats). */
  autoJoin: EventView[] = [];

  readonly factory: HubFactory = (token) => {
    const hub = new FakeHub(token);
    this.made.push(hub);
    const view = this.autoJoin.length > 1 ? this.autoJoin.shift() : this.autoJoin[0];
    if (view) hub.connect(view);
    return hub;
  };

  get last(): FakeHub {
    return this.made[this.made.length - 1];
  }
}
