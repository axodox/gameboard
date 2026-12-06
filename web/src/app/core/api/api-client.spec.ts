import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { isId } from '../ids';
import { ApiClient } from './api-client';
import { ApiError } from './api-error';

describe('ApiClient', () => {
  let api: ApiClient;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(ApiClient);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  /** Lets the client handle an answer (its retry waits are timers). */
  const settle = () => vi.advanceTimersByTimeAsync(0);

  it('reads with the session token and without a request id', async () => {
    const answer = api.get<{ name: string }>('/api/events/e1', { token: 'abc' });
    const request = http.expectOne('/api/events/e1');
    expect(request.request.method).toBe('GET');
    expect(request.request.headers.get('Authorization')).toBe('Bearer abc');
    expect(request.request.headers.has('X-Request-Id')).toBe(false);
    request.flush({ name: 'Friday' });
    expect(await answer).toEqual({ name: 'Friday' });
  });

  it('reads the event revision from the answer of a command', async () => {
    const counted = api.command('POST', '/api/score', { ruleId: 'r1' }, { token: 't' });
    const request = http.expectOne('/api/score');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ ruleId: 'r1' });
    expect(isId(request.request.headers.get('X-Request-Id')!)).toBe(true);
    request.flush(null, { status: 204, statusText: 'No Content', headers: { 'X-Event-Version': '42' } });
    expect(await counted).toBe(42);

    const unknown = api.command('DELETE', '/api/claim');
    http.expectOne('/api/claim').flush(null, { status: 204, statusText: 'No Content' });
    expect(await unknown).toBeNull();
  });

  it('reads and saves documents with the tag of their version', async () => {
    const read = api.tagged<{ name: string }>('GET', '/api/admin/games/g1');
    const get = http.expectOne('/api/admin/games/g1');
    expect(get.request.headers.has('If-Match')).toBe(false);
    get.flush({ name: 'Kart' }, { headers: { ETag: '"v1"' } });
    expect(await read).toEqual({ body: { name: 'Kart' }, etag: '"v1"' });

    const saved = api.tagged('PUT', '/api/admin/games/g1', { name: 'Kart 2' }, { ifMatch: '"v1"' });
    const put = http.expectOne('/api/admin/games/g1');
    expect(put.request.headers.get('If-Match')).toBe('"v1"');
    put.flush({ name: 'Kart 2' });
    expect(await saved).toEqual({ body: { name: 'Kart 2' }, etag: null });
  });

  it('sends commands with a request id, a new one for each command unless given', async () => {
    const first = api.post('/api/a', { x: 1 });
    const second = api.put('/api/b', undefined, { requestId: 'my-id' });
    const third = api.delete('/api/c', { token: null });

    const a = http.expectOne('/api/a');
    expect(a.request.method).toBe('POST');
    expect(a.request.body).toEqual({ x: 1 });
    expect(a.request.headers.has('Authorization')).toBe(false);
    expect(isId(a.request.headers.get('X-Request-Id')!)).toBe(true);
    const b = http.expectOne('/api/b');
    expect(b.request.method).toBe('PUT');
    expect(b.request.body).toBeNull();
    expect(b.request.headers.get('X-Request-Id')).toBe('my-id');
    const c = http.expectOne('/api/c');
    expect(c.request.method).toBe('DELETE');
    expect(c.request.headers.get('X-Request-Id')).not.toBe(a.request.headers.get('X-Request-Id'));

    a.flush(null, { status: 204, statusText: 'No Content' });
    b.flush(null, { status: 204, statusText: 'No Content' });
    c.flush(null, { status: 204, statusText: 'No Content' });
    await expect(Promise.all([first, second, third])).resolves.toEqual([null, null, null]);
  });

  it('turns a refusal into an ApiError with the problem, without sending it again', async () => {
    const answer = api.post('/api/events/e1/teams/t1/sign-in', { pin: '000000' });
    http
      .expectOne('/api/events/e1/teams/t1/sign-in')
      .flush(
        { status: 400, code: 'pin.wrong', attemptsLeft: 4 },
        { status: 400, statusText: 'Bad Request' },
      );

    const error = await answer.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe('pin.wrong');
    expect((error as ApiError).problem?.attemptsLeft).toBe(4);
  });

  it('keeps no problem from an answer which is not one', async () => {
    const answer = api.get('/api/x');
    http
      .expectOne('/api/x')
      .flush('<html>Bad gateway</html>', { status: 500, statusText: 'Server Error' });
    const error = (await answer.catch((e: unknown) => e)) as ApiError;
    expect(error.status).toBe(500);
    expect(error.problem).toBeNull();
  });

  it('sends a command without an answer again, with the same request id', async () => {
    vi.useFakeTimers();
    const answer = api.post('/api/score', { entryId: 'e' });
    const first = http.expectOne('/api/score');
    const id = first.request.headers.get('X-Request-Id');
    first.error(new ProgressEvent('error'));
    await settle();
    http.expectNone('/api/score');

    await vi.advanceTimersByTimeAsync(500);
    const second = http.expectOne('/api/score');
    expect(second.request.headers.get('X-Request-Id')).toBe(id);
    second.flush(null, { status: 503, statusText: 'Service Unavailable' });
    await settle();

    await vi.advanceTimersByTimeAsync(1000);
    http.expectOne('/api/score').flush(null, { status: 204, statusText: 'No Content' });
    await expect(answer).resolves.toBeNull();
  });

  it('gives up as offline after about 15 seconds of retries', async () => {
    vi.useFakeTimers();
    const answer = api.get('/api/x').catch((e: unknown) => e);
    for (const delay of [...ApiClient.retryDelays, 0]) {
      http.expectOne('/api/x').error(new ProgressEvent('error'));
      await settle();
      await vi.advanceTimersByTimeAsync(delay);
    }
    const error = (await answer) as ApiError;
    expect(error.isOffline).toBe(true);
    expect(ApiClient.retryDelays.reduce((a, b) => a + b)).toBe(15_500);
  });

  it('sends a command again with the same request id when an attempt gets no answer in time', async () => {
    vi.useFakeTimers();
    const answer = api.post('/api/score', { entryId: 'e' });
    const first = http.expectOne('/api/score');
    await vi.advanceTimersByTimeAsync(ApiClient.attemptTimeout - 1);
    expect(first.cancelled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(first.cancelled).toBe(true);
    await vi.advanceTimersByTimeAsync(500);
    const second = http.expectOne('/api/score');
    expect(second.request.headers.get('X-Request-Id')).toBe(
      first.request.headers.get('X-Request-Id'),
    );
    second.flush(null, { status: 204, statusText: 'No Content' });
    await expect(answer).resolves.toBeNull();
  });

  it('fails as offline when the attempts hang until the patience is over', async () => {
    vi.useFakeTimers();
    let failure: unknown = null;
    void api.get('/api/x').catch((e: unknown) => (failure = e));
    // 5 s, a 0.5 s wait, 5 s, a 1 s wait, then the last attempt until 16 s
    for (const wait of [5000 + 500, 5000 + 1000]) {
      http.expectOne('/api/x');
      await vi.advanceTimersByTimeAsync(wait);
    }
    const last = http.expectOne('/api/x');
    await vi.advanceTimersByTimeAsync(ApiClient.patience - 11_500 - 1);
    expect(last.cancelled).toBe(false);
    expect(failure).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(last.cancelled).toBe(true);
    expect((failure as ApiError | null)?.isOffline).toBe(true);
  });

  it('retries 502 and 504 like no answer', async () => {
    vi.useFakeTimers();
    const answer = api.get('/api/x');
    http.expectOne('/api/x').flush(null, { status: 502, statusText: 'Bad Gateway' });
    await settle();
    await vi.advanceTimersByTimeAsync(500);
    http.expectOne('/api/x').flush(null, { status: 504, statusText: 'Gateway Timeout' });
    await settle();
    await vi.advanceTimersByTimeAsync(1000);
    http.expectOne('/api/x').flush({ ok: true });
    await expect(answer).resolves.toEqual({ ok: true });
  });

  it('waits as long as the server says while other PINs are checked', async () => {
    vi.useFakeTimers();
    const answer = api.post('/api/sign-in', { pin: '123456' });
    http
      .expectOne('/api/sign-in')
      .flush(
        { status: 429, code: 'pin.busy', retryAfterSeconds: 2 },
        { status: 429, statusText: 'Too Many Requests' },
      );
    await settle();
    await vi.advanceTimersByTimeAsync(1999);
    http.expectNone('/api/sign-in');
    await vi.advanceTimersByTimeAsync(1);
    http
      .expectOne('/api/sign-in')
      .flush({ status: 429, code: 'pin.busy' }, { status: 429, statusText: 'Too Many Requests' });
    await settle();
    await vi.advanceTimersByTimeAsync(1000);
    http.expectOne('/api/sign-in').flush({ token: 't' });
    await expect(answer).resolves.toEqual({ token: 't' });
  });

  it('does not retry a lockout', async () => {
    const answer = api.post('/api/sign-in', { pin: '123456' });
    http
      .expectOne('/api/sign-in')
      .flush(
        { status: 429, code: 'pin.locked', retryAfterSeconds: 60 },
        { status: 429, statusText: 'Too Many Requests' },
      );
    expect(((await answer.catch((e: unknown) => e)) as ApiError).code).toBe('pin.locked');
  });
});
