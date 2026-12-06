import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { newId } from '../ids';
import { ApiError, Problem } from './api-error';

export interface RequestOptions {
  /** The session token, sent as `Authorization: Bearer`. */
  token?: string | null;
  /**
   * Commands: the id which makes sending them again harmless (`X-Request-Id`, the server answers a repeated id with
   * the first answer). A new one per call if not given; give your own to keep it over the user's own retries.
   */
  requestId?: string;
}

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

/**
 * The REST API of the server. Requests which get no answer (the phone lost the Wi-Fi for a moment, the server
 * restarts) are sent again a few times, commands with the same request id, so they never count twice. Answers
 * with an error become an `ApiError` with the problem's code. Commands answer without content: the pages wait for
 * the pushed view.
 */
@Injectable({ providedIn: 'root' })
export class ApiClient {
  /** The waits before sending again, in ms: about 15 s in all, then the request fails as offline. */
  static readonly retryDelays: readonly number[] = [500, 1000, 2000, 4000, 8000];

  private readonly http = inject(HttpClient);

  get<T>(url: string, options?: RequestOptions): Promise<T> {
    return this.request<T>('GET', url, undefined, options);
  }

  post<T = void>(url: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>('POST', url, body, options);
  }

  put<T = void>(url: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>('PUT', url, body, options);
  }

  delete<T = void>(url: string, options?: RequestOptions): Promise<T> {
    return this.request<T>('DELETE', url, undefined, options);
  }

  private async request<T>(
    method: Method,
    url: string,
    body: unknown,
    options: RequestOptions = {},
  ): Promise<T> {
    let headers = new HttpHeaders();
    if (options.token) headers = headers.set('Authorization', `Bearer ${options.token}`);
    if (method !== 'GET') headers = headers.set('X-Request-Id', options.requestId ?? newId());

    for (let attempt = 0; ; attempt++) {
      try {
        return await firstValueFrom(this.http.request<T>(method, url, { body, headers }));
      } catch (error) {
        const failure = toApiError(error as HttpErrorResponse);
        const delay = retryDelay(failure, attempt);
        if (delay === null) throw failure;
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
