import { TestBed } from '@angular/core/testing';
import { RefereeBed, refereeView } from '../../testing/referee';
import { matchView } from '../../testing/team';
import { MatchActions } from './match-actions';

describe('MatchActions', () => {
  let bed: RefereeBed;
  let actions: MatchActions;
  const ended = matchView([], { status: 'ended', endReason: 'referee', timeLeftSeconds: 300 });

  beforeEach(async () => {
    bed = new RefereeBed();
    bed.signIn();
    actions = TestBed.inject(MatchActions);
    await bed.open(refereeView({ phase: 'matchEnded', match: ended }));
  });

  afterEach(() => bed.http.verify());

  it('knows when the time ran out', () => {
    expect(actions.timedOut(ended)).toBe(false);
    expect(actions.timedOut({ ...ended, endReason: 'timeUp' })).toBe(true);
    expect(actions.timedOut({ ...ended, timeLeftSeconds: 0 })).toBe(true);
  });

  it('resumes a match at once', async () => {
    const resuming = actions.resume();
    const request = await bed.run('POST', '/match/resume', refereeView({ phase: 'matchRunning' }));
    expect(request.request.body).toEqual({ addSeconds: 0 });
    expect(await resuming).toBe(true);
  });

  it('adds time to resume, as overtime on a tie', async () => {
    const resuming = actions.addTime(ended, 5);
    expect(bed.sheet).toMatchObject({
      title: 'Resume with 5 min?',
      slideLabel: 'Slide to resume the match',
      color: 'var(--yellow)',
    });
    void bed.confirmation.confirm();
    const request = await bed.run('POST', '/match/resume', refereeView({ phase: 'matchRunning' }));
    expect(request.request.body).toEqual({ addSeconds: 300 });
    expect(await resuming).toBe(true);

    void actions.addTime({ ...ended, isTiePending: true }, 2);
    expect(bed.sheet.title).toBe('Add 2 min overtime?');
    expect(bed.sheet.detail).toContain('runs for 2 min more');
    expect(bed.sheet.slideLabel).toBe('Slide to start overtime');
    bed.confirmation.cancel();
  });

  it('abandons a match after the slide', async () => {
    const abandoning = actions.abandon(ended);
    expect(bed.sheet).toMatchObject({ title: 'Abandon Match 1?', color: 'var(--red)' });
    void bed.confirmation.confirm();
    await bed.run('POST', '/match/abandon', refereeView({ phase: 'break' }));
    expect(await abandoning).toBe(true);
  });
});
