import { HttpClient, HttpErrorResponse, HttpHeaders, HttpResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom, timeout, TimeoutError } from 'rxjs';
import { newId } from '../ids';
import { Clock } from '../time/clock';
import { ApiError, Problem } from './api-error';

export interface RequestOptions {
  /** The session token, sent as `Authorization: Bearer`. */
  token?: string | null;
  /**
   * Commands: the id which makes sending them again harmless (`X-Request-Id`, the server answers a repeated id with
   * the first answer). A new one per call if not given; give your own to keep it over the user's own retries.
   */
  requestId?: string;
  /**
   * The tag of the version a save was made on (`If-Match`, from `tagged`): the server refuses it when another
   * version was saved meanwhile. Null or left out saves over any version.
   */
  ifMatch?: string | null;
}

/** An answer with the tag of the version it is (`ETag`), null when the answer has none. */
export interface Tagged<T> {
  readonly body: T;
  readonly etag: string | null;
}

export type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

/** The methods of commands. */
export type CommandMethod = Exclude<Method, 'GET'>;

/** The header of a command's answer with the event revision whose view shows its effect. */
export const versionHeader = 'X-Event-Version';

/**
 * The REST API of the server. Requests which get no answer (the phone lost the Wi-Fi for a moment, the server
 * restarts) are sent again a few times, commands with the same request id, so they never count twice. An attempt
 * which hangs (a connection to a server which went away, which the browser may keep for minutes) counts as no
 * answer after `attemptTimeout`, and the request fails as offline once `patience` is over. Answers
 * with an error become an `ApiError` with the problem's code. Commands answer without content: the pages wait for
 * the pushed view.
 */
@Injectable({ providedIn: 'root' })
export class ApiClient {
  /** The waits before sending again, in ms: about 15 s in all, then the request fails as offline. */
  static readonly retryDelays: readonly number[] = [500, 1000, 2000, 4000, 8000];
  /** How long one attempt waits for its answer, in ms (the server answers in well under a second). */
  static readonly attemptTimeout = 5000;
  /** How long a request is tried in all, in ms: no further attempt starts after it. */
  static readonly patience = 16_000;

  private readonly http = inject(HttpClient);
  private readonly clock = inject(Clock);

  get<T>(url: string, options?: RequestOptions): Promise<T> {
    return this.body<T>('GET', url, undefined, options);
  }

  post<T = void>(url: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.body<T>('POST', url, body, options);
  }

  put<T = void>(url: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.body<T>('PUT', url, body, options);
  }

  delete<T = void>(url: string, options?: RequestOptions): Promise<T> {
    return this.body<T>('DELETE', url, undefined, options);
  }

  /**
   * Sends a command of an event and resolves with the revision of the event once it ran (`X-Event-Version`): the
   * pushed view with this version or a later one shows its effect. Null when the answer does not say.
   */
  async command(
    method: CommandMethod,
    url: string,
    body?: unknown,
    options?: RequestOptions,
  ): Promise<number | null> {
    const response = await this.request<unknown>(method, url, body, options);
    const version = response.headers.get(versionHeader);
    return version === null ? null : Number(version);
  }

  /** A request whose answer has the tag of the version it is about (`ETag`): reading a document, saving it. */
  async tagged<T>(
    method: Method,
    url: string,
    body?: unknown,
    options?: RequestOptions,
  ): Promise<Tagged<T>> {
    const response = await this.request<T>(method, url, body, options);
    return { body: response.body as T, etag: response.headers.get('ETag') };
  }

  private async body<T>(
    method: Method,
    url: string,
    body: unknown,
    options?: RequestOptions,
  ): Promise<T> {
    return (await this.request<T>(method, url, body, options)).body as T;
  }

  private async request<T>(
    method: Method,
    url: string,
    body: unknown,
    options: RequestOptions = {},
  ): Promise<HttpResponse<T>> {
    let headers = new HttpHeaders();
    if (options.token) headers = headers.set('Authorization', `Bearer ${options.token}`);
    if (method !== 'GET') headers = headers.set('X-Request-Id', options.requestId ?? newId());
    if (options.ifMatch) headers = headers.set('If-Match', options.ifMatch);

    const deadline = this.clock.now() + ApiClient.patience;
    for (let attempt = 0; ; attempt++) {
      // The last attempt only waits until the deadline
      const wait = Math.min(ApiClient.attemptTimeout, deadline - this.clock.now());
      try {
        return await firstValueFrom(
          this.http
            .request<T>(method, url, { body, headers, observe: 'response' })
            .pipe(timeout(wait)),
        );
      } catch (error) {
        const failure =
          error instanceof TimeoutError
            ? new ApiError(0, null)
            : toApiError(error as HttpErrorResponse);
        const delay = retryDelay(failure, attempt);
        if (delay === null || this.clock.now() + delay >= deadline) throw failure;
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }
}

/** How long to wait before sending a failed request again, null to give up. */
function retryDelay(failure: ApiError, attempt: number): number | null {
  if (attempt >= ApiClient.retryDelays.length) return null;
  // No answer, or a proxy / server which is (re)starting
  if (
    failure.status === 0 ||
    failure.status === 502 ||
    failure.status === 503 ||
    failure.status === 504
  ) {
    return ApiClient.retryDelays[attempt];
  }
  // Other phones' PINs are being checked: the server says when to try again
  if (failure.code === 'pin.busy') return (failure.problem?.retryAfterSeconds ?? 1) * 1000;
  return null;
}

function toApiError(response: HttpErrorResponse): ApiError {
  // Problems always carry their status; without an answer the body is the browser's error event instead
  const body = response.error as Problem | null;
  const problem = typeof body?.status === 'number' ? body : null;
  return new ApiError(response.status, problem);
}
