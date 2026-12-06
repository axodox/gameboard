import { TestBed } from '@angular/core/testing';
import { FakeAudio } from '../../testing/screen';
import { AUDIO_CONTEXT, CueSounds, RoundCues, ScreenSound } from './screen-sound';

describe('ScreenSound', () => {
  let audio: FakeAudio;

  const make = (context: FakeAudio | null = audio) => {
    TestBed.configureTestingModule({
      providers: [
        ScreenSound,
        { provide: AUDIO_CONTEXT, useValue: () => context?.context ?? null },
      ],
    });
    return TestBed.inject(ScreenSound);
  };
  const flush = () => new Promise((resolve) => setTimeout(resolve));

  beforeEach(() => {
    audio = new FakeAudio();
  });

  it('is blocked while the browser keeps the audio suspended, until a tap or a key', async () => {
    const sound = make();
    expect(sound.blocked()).toBe(true);

    document.dispatchEvent(new Event('pointerdown'));
    await flush();
    expect(audio.resumes).toBe(1);
    expect(sound.blocked()).toBe(false);

    // Running already: nothing to resume
    document.dispatchEvent(new Event('keydown'));
    expect(audio.resumes).toBe(1);
  });

  it('is enabled by a finger lifted anywhere on a touch screen', async () => {
    // A touch only lets a page start audio when it ends (pointerdown is not enough there)
    const sound = make();
    document.dispatchEvent(new Event('pointerup'));
    await flush();
    expect(audio.resumes).toBe(1);
    expect(sound.blocked()).toBe(false);
  });

  it('stays blocked when the browser refuses to resume', async () => {
    audio.refuseResume = true;
    const sound = make();
    sound.enable();
    await flush();
    expect(audio.resumes).toBe(1);
    expect(sound.blocked()).toBe(true);

    document.dispatchEvent(new Event('keydown'));
    await flush();
    expect(audio.resumes).toBe(2);
  });

  it('follows the state the browser reports', () => {
    audio.state = 'running';
    const sound = make();
    expect(sound.blocked()).toBe(false);
    audio.set('suspended');
    expect(sound.blocked()).toBe(true);
  });

  it('plays the gong and the ticks only while it can', () => {
    const sound = make();
    sound.gong();
    sound.tick(1);
    expect(audio.oscillators).toEqual([]);

    audio.set('running');
    sound.gong();
    expect(audio.oscillators.map((o) => Math.round(o.frequency.value))).toEqual([
      110, 222, 304, 454, 594,
    ]);
    expect(audio.oscillators.every((o) => o.started === 10 && o.stopped === 14)).toBe(true);

    sound.tick(0.5);
    sound.tick(0);
    const ticks = audio.oscillators.slice(5);
    expect(ticks.map((o) => [o.type, o.frequency.value])).toEqual([
      ['triangle', 1800],
      ['triangle', 1800],
    ]);
    expect(ticks[0].stopped).toBeCloseTo(10.06);
  });

  it('lets go of the page and closes the audio when the screen closes', async () => {
    audio.failClose = true;
    make();
    expect(audio.listening).toBe(1);
    TestBed.resetTestingModule();
    await flush();
    expect(audio.closed).toBe(true);
    expect(audio.listening).toBe(0);
    for (const type of ['pointerdown', 'pointerup', 'keydown']) {
      document.dispatchEvent(new Event(type));
    }
    expect(audio.resumes).toBe(0);
  });

  it('stays silent without Web Audio', () => {
    const sound = make(null);
    expect(sound.blocked()).toBe(false);
    sound.enable();
    sound.gong();
    sound.tick(1);
  });

  it('makes the audio context of the browser, if it has one', () => {
    const made: unknown[] = [];
    vi.stubGlobal(
      'AudioContext',
      class {
        constructor() {
          made.push(this);
        }
      },
    );
    try {
      const create = TestBed.inject(AUDIO_CONTEXT);
      expect(create()).toBe(made[0]);
      vi.stubGlobal('AudioContext', undefined);
      expect(create()).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('RoundCues', () => {
  let played: string[];
  let cues: RoundCues;

  beforeEach(() => {
    played = [];
    const sounds: CueSounds = {
      gong: () => played.push('gong'),
      tick: (volume) => played.push(`tick ${volume.toFixed(1)}`),
    };
    cues = new RoundCues(sounds);
  });

  it('ticks each of the last ten seconds, louder and louder, then gongs once', () => {
    cues.update(1, 30);
    cues.update(1, 10.4);
    cues.update(1, 9.6);
    cues.update(1, 8.2);
    cues.update(1, 8.1);
    cues.update(1, 1);
    cues.update(1, 0);
    cues.update(1, 0);
    expect(played).toEqual(['tick 0.1', 'tick 0.2', 'tick 1.0', 'gong']);
  });

  it('gongs when the next round arrives before the countdown reached zero', () => {
    cues.update(1, 0.2);
    cues.update(2, 60);
    // The gong of the round end was played once
    cues.update(2, 59);
    expect(played).toEqual(['tick 1.0', 'gong']);
  });

  it('does not gong twice when the next round arrives after the countdown reached zero', () => {
    cues.update(1, 0.5);
    cues.update(1, 0);
    cues.update(2, 60);
    expect(played).toEqual(['tick 1.0', 'gong']);
  });

  it('gongs when the scoreboard closes at the end of a round (a queued break starts)', () => {
    cues.update(1, 1.4);
    cues.update(1, 0.8);
    cues.leave();
    cues.leave();
    expect(played).toEqual(['tick 0.9', 'tick 1.0', 'gong']);
  });

  it('stays silent when the scoreboard closes in the middle of a round, or after its gong', () => {
    cues.update(1, 12);
    cues.update(1, 1.2);
    cues.leave();
    expect(played).toEqual(['tick 0.9']);

    const after = new RoundCues({ gong: () => played.push('gong 2'), tick: () => undefined });
    after.update(1, 0.5);
    after.update(1, 0);
    after.leave();
    expect(played).toEqual(['tick 0.9', 'gong 2']);

    // A round which was over when the screen opened
    const late = new RoundCues({ gong: () => played.push('gong 3'), tick: () => undefined });
    late.update(1, 0);
    late.leave();
    expect(played).toEqual(['tick 0.9', 'gong 2']);
  });

  it('stays silent for a round which was over when the screen opened, and outside rounds', () => {
    cues.update(1, 0);
    cues.update(2, 60);
    cues.update(null, 0);
    cues.update(null, 5);
    cues.update(3, 5);
    cues.update(null, 0);
    expect(played).toEqual(['tick 0.6']);
  });
});
