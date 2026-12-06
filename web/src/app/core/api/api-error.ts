/** A problem answer of the server (problem details with the stable Gameboard `code`, e.g. `pin.wrong`). */
export interface Problem {
  status?: number;
  title?: string;
  detail?: string;
  code?: string;
  /** `pin.wrong`: wrong PINs left before the lockout. */
  attemptsLeft?: number;
  /** `pin.locked`, `pin.busy`: when to try again. */
  retryAfterSeconds?: number;
}

/** A request which failed: refused by the server (with its problem), or without an answer (`status` 0). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly problem: Problem | null,
  ) {
    super(problem?.detail ?? (status === 0 ? 'No answer from the server.' : `HTTP ${status}`));
    this.name = 'ApiError';
  }

  /** The stable code of the problem, which the pages translate (`errors.<code>`). */
  get code(): string | null {
    return this.problem?.code ?? null;
  }

  /** The server could not be reached, even after the retries. */
  get isOffline(): boolean {
    return this.status === 0;
  }

  /** The device's session is no longer valid (signed in on another phone, PIN reset, …): sign in again. */
  get isSessionEnded(): boolean {
    return this.status === 401;
  }
}
