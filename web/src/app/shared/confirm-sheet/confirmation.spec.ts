import { TestBed } from '@angular/core/testing';
import { ApiError } from '../../core/api/api-error';
import { deferred } from '../../../testing/fake-hub';
import { Confirmation, ConfirmRequest } from './confirmation';

describe('Confirmation', () => {
  let confirmation: Confirmation;

  beforeEach(() => {
    localStorage.clear();
    confirmation = TestBed.inject(Confirmation);
  });

  const request = (action: () => Promise<unknown> = () => Promise.resolve()): ConfirmRequest => ({
    title: 'End the match?',
    detail: 'Team scoring stops.',
    slideLabel: 'Slide to end the match',
    action,
  });

  it('runs the action once the slide completes, then closes', async () => {
    const step = deferred<void>();
    const action = vi.fn(() => step.promise);
    const result = confirmation.open(request(action));
    expect(confirmation.request()?.title).toBe('End the match?');

    const running = confirmation.confirm();
    expect(confirmation.busy()).toBe(true);
    // A second slide, a cancel or another sheet while it runs change nothing
    await confirmation.confirm();
    confirmation.cancel();
    await expect(confirmation.open(request())).resolves.toBe(false);
    expect(action).toHaveBeenCalledTimes(1);
    expect(confirmation.request()).not.toBeNull();

    step.resolve();
    await running;
    await expect(result).resolves.toBe(true);
    expect(confirmation.request()).toBeNull();
    expect(confirmation.busy()).toBe(false);
  });

  it('closes without the action when cancelled', async () => {
    const action = vi.fn(() => Promise.resolve());
    const result = confirmation.open(request(action));
    confirmation.cancel();
    await expect(result).resolves.toBe(false);
    expect(confirmation.request()).toBeNull();
    expect(action).not.toHaveBeenCalled();

    confirmation.cancel();
    await confirmation.confirm();
    expect(action).not.toHaveBeenCalled();
  });

  it('shows why the action failed and lets it be tried again', async () => {
    const action = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(0, null))
      .mockResolvedValueOnce(undefined);
    const result = confirmation.open(request(action));

    await confirmation.confirm();
    expect(confirmation.error()).toContain('No connection to the Gameboard server');
    expect(confirmation.request()).not.toBeNull();
    expect(confirmation.busy()).toBe(false);

    await confirmation.confirm();
    expect(confirmation.error()).toBeNull();
    await expect(result).resolves.toBe(true);
  });

  it('replaces a sheet which is open', async () => {
    const first = confirmation.open(request());
    const second = confirmation.open({ ...request(), title: 'Start a break?' });
    await expect(first).resolves.toBe(false);
    expect(confirmation.request()?.title).toBe('Start a break?');
    confirmation.cancel();
    await expect(second).resolves.toBe(false);
  });

  it('forgets the error of an earlier sheet', async () => {
    void confirmation.open(request(() => Promise.reject(new ApiError(0, null))));
    await confirmation.confirm();
    expect(confirmation.error()).not.toBeNull();
    void confirmation.open(request());
    expect(confirmation.error()).toBeNull();
  });
});
