import { ApiError } from './api-error';

describe('ApiError', () => {
  it('carries the problem of a refused request', () => {
    const error = new ApiError(400, {
      status: 400,
      code: 'pin.wrong',
      detail: 'Wrong PIN.',
      attemptsLeft: 3,
    });
    expect(error.code).toBe('pin.wrong');
    expect(error.message).toBe('Wrong PIN.');
    expect(error.name).toBe('ApiError');
    expect(error.isOffline).toBe(false);
    expect(error.isSessionEnded).toBe(false);
  });

  it('knows a request without an answer', () => {
    const error = new ApiError(0, null);
    expect(error.isOffline).toBe(true);
    expect(error.code).toBeNull();
    expect(error.message).toBe('No answer from the server.');
  });

  it('knows an ended session, also without a problem body', () => {
    const error = new ApiError(401, null);
    expect(error.isSessionEnded).toBe(true);
    expect(error.message).toBe('HTTP 401');
    expect(new ApiError(404, { status: 404 }).code).toBeNull();
  });
});
