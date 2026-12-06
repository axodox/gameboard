import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { AgendaItemView, EventView, MatchView, MemberView, RuleView } from '../app/core/api/models';
import { I18n } from '../app/core/i18n/i18n';
import { HUB_FACTORY } from '../app/core/live/hub';
import { tickMs } from '../app/core/live/server-clock';
import { Clock } from '../app/core/time/clock';
import { RendererKind, RendererOptions } from '../app/screen/effects/renderer';
import { ANIMATION_FRAMES, EFFECTS_RENDERER } from '../app/screen/effects/screen-effects';
import { AUDIO_CONTEXT } from '../app/screen/screen-sound';
import { ScreenMember } from '../app/screen/screen-member';
import { ScreenPage } from '../app/screen/screen-page';
import { FakeRenderer, ManualFrames } from './effects';
import { FakeHubs } from './fake-hub';
import { agendaBreak, agendaMatch, matchResult, refereeMatch } from './referee';
import { blueId, blueTeam, orangeId, role, rule, ruleScore, settle } from './team';
import { eventId, eventView, team } from './views';
import { setWindow } from './window';

/** A node of the fake audio graph: connecting returns the target, so calls chain like Web Audio's. */
function node<T extends object>(extra: T) {
  return { connect: <N>(target: N) => target, ...extra };
}

/** An oscillator of the fake audio context. */
export interface FakeOscillator {
  type: string;
  frequency: { value: number };
  started: number | null;
  stopped: number | null;
}

/**
 * A Web Audio context of the tests: suspended like a fresh one in a browser without a tap, resumed by `resume` (or
 * refusing it), keeping the oscillators the sounds made.
 */
export class FakeAudio {
  state: AudioContextState = 'suspended';
  currentTime = 10;
  readonly destination = {};
  readonly oscillators: FakeOscillator[] = [];
  resumes = 0;
  closed = false;
  /** The browser refuses to resume (no tap yet), or fails to close. */
  refuseResume = false;
  failClose = false;
  private readonly listeners = new Set<() => void>();

  addEventListener(_: 'statechange', listener: () => void): void {
    this.listeners.add(listener);
  }

  removeEventListener(_: 'statechange', listener: () => void): void {
    this.listeners.delete(listener);
  }

  get listening(): number {
    return this.listeners.size;
  }

  resume(): Promise<void> {
    this.resumes++;
    if (this.refuseResume) return Promise.reject(new Error('NotAllowedError'));
    this.set('running');
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.closed = true;
    return this.failClose ? Promise.reject(new Error('closed')) : Promise.resolve();
  }

  /** The browser changes the state (and says so). */
  set(state: AudioContextState): void {
    this.state = state;
    for (const listener of this.listeners) listener();
  }

  createGain() {
    const param = {
      value: 1,
      setValueAtTime: () => undefined,
      exponentialRampToValueAtTime: () => undefined,
    };
    return node({ gain: param });
  }

  createOscillator() {
    const oscillator = {
      type: 'sine',
      frequency: { value: 0 },
      started: null as number | null,
      stopped: null as number | null,
      connect: <N>(target: N) => target,
      start: (at: number) => (oscillator.started = at),
      stop: (at: number) => (oscillator.stopped = at),
    };
    this.oscillators.push(oscillator);
    return oscillator;
  }

  /** A context of the browser, for the code under test. */
  get context(): AudioContext {
    return this as unknown as AudioContext;
  }
}

/** The time of the sample views: the server's time when they were made. */
export const viewTime = Date.parse('2026-12-06T17:00:00Z');

/** The time `seconds` after the sample views' time, as ISO text. */
export function at(seconds: number): string {
  return new Date(viewTime + seconds * 1000).toISOString();
}

/** The rules of the sample game: an objective with a first team bonus, an action, a penalty. */
export const summit = rule({
  id: 'summit',
  name: 'Reach the summit',
  type: 'objective',
  points: 200,
  firstTeamBonus: 100,
});
export const coins = rule({ id: 'coins', name: 'Coins collected', points: 10, isPerMember: true });
export const falls = rule({ id: 'falls', name: 'Falls', type: 'negative', points: -20, limit: 8 });
export const sampleRules: RuleView[] = [summit, coins, falls];

/** Both teams of the screen's events, approved, with their event totals. */
export function screenTeams(orangeTotal = 120, blueTotal = 80) {
  return [
    team({ isApproved: true, total: orangeTotal, matchesWon: 1 }),
    blueTeam({
      total: blueTotal,
      members: [
        { id: 'b1', name: 'Csaba', isActive: true, photo: null, photoConsent: false },
        { id: 'b2', name: 'Dóra', isActive: true, photo: null, photoConsent: false },
      ],
    }),
  ];
}

/**
 * The agenda of the screen's event: Match 1 (played, Orange 120 : 80), a break, Match 2 (`status`, the current
 * match), Match 3, with the given overrides of Match 2.
 */
export function screenAgenda(
  status: AgendaItemView['status'],
  overrides: Partial<AgendaItemView> = {},
) {
  return [
    agendaMatch('i1', 1, 'done', { result: matchResult(120, 80) }),
    agendaBreak('b1', 'done'),
    agendaMatch('i2', 2, status, overrides),
    agendaMatch('i3', 3, 'upcoming'),
  ];
}

/** Match 2 as the screen sees it: both teams' reports (Orange 30 : 20), every member's role, the hot seat round. */
export function screenMatch(overrides: Partial<MatchView> = {}): MatchView {
  const match = refereeMatch(sampleRules);
  return {
    ...match,
    itemId: 'i2',
    number: 2,
    endsAt: at(600),
    log: [],
    round: { number: 3, seconds: 60, endsAt: at(45) },
    teams: [
      {
        teamId: orangeId,
        total: 30,
        before: 120,
        rules: [
          ruleScore('summit'),
          ruleScore('coins', { counted: 3, points: 30 }),
          ruleScore('falls'),
        ],
        members: [
          role('m1', { role: 'playing', score: 30, next: 'spy' }),
          role('m2', { role: 'off' }),
        ],
        spySwapAt: null,
      },
      {
        teamId: blueId,
        total: 20,
        before: 80,
        rules: [
          ruleScore('summit'),
          ruleScore('coins', { counted: 2, points: 20 }),
          ruleScore('falls'),
        ],
        members: [
          role('b1', { role: 'spying', score: 20, next: 'player' }),
          role('b2', { next: 'player' }),
        ],
        spySwapAt: null,
      },
    ],
    ...overrides,
  };
}

/** `count` members named after `prefix` ("Member 1", …), all active. */
export function members(count: number, prefix = 'Member'): MemberView[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `${prefix}-${i + 1}`,
    name: `${prefix} ${i + 1}`,
    isActive: true,
    photo: null,
    photoConsent: false,
  }));
}

/** The event of the big screen with both teams, at `phase`. */
export function screenView(overrides: Partial<EventView> = {}): EventView {
  return eventView({
    registrationOpen: false,
    teams: screenTeams(),
    agenda: screenAgenda('running'),
    phase: 'matchRunning',
    match: screenMatch(),
    ...overrides,
  });
}

/**
 * The test bed of the big screen: the screen page following the sample event over a fake live connection, a fake
 * clock at the sample views' time, a fake audio context, fake effects (renderers on recording backends, animation
 * frames run by the test) and the HTTP testing backend.
 */
export class ScreenBed {
  readonly hubs = new FakeHubs();
  /** The device's time, in ms. */
  now = viewTime;
  /** The audio context the page gets, null for a browser without Web Audio. */
  audio: FakeAudio | null = new FakeAudio();
  fixture!: ComponentFixture<ScreenPage>;
  /** The animation frames of the effects: they run when the test says so. */
  readonly frames = new ManualFrames();
  /** The renderers the effects asked for, with the options of each request. */
  readonly renderers: { options: RendererOptions; renderer: FakeRenderer | null }[] = [];
  /** Makes the renderer of a request: the first kind asked for, by default. */
  makeRenderer: (kinds: readonly RendererKind[]) => Promise<FakeRenderer | null> = async (kinds) =>
    new FakeRenderer(kinds[0]);
  private version = 100;

  constructor() {
    localStorage.clear();
    this.screen(1024, 768);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: HUB_FACTORY, useValue: this.hubs.factory },
        { provide: Clock, useValue: { now: () => this.now } },
        { provide: AUDIO_CONTEXT, useValue: () => this.audio?.context ?? null },
        { provide: ANIMATION_FRAMES, useValue: this.frames },
        {
          provide: EFFECTS_RENDERER,
          useValue: async (_: HTMLElement, options: RendererOptions) => {
            const request = { options, renderer: null as FakeRenderer | null };
            this.renderers.push(request);
            request.renderer = await this.makeRenderer(options.kinds);
            return request.renderer;
          },
        },
      ],
    });
  }

  get http(): HttpTestingController {
    return TestBed.inject(HttpTestingController);
  }

  get element(): HTMLElement {
    return this.fixture.nativeElement as HTMLElement;
  }

  /**
   * The size of the browser window and its page zoom (`setWindow`; jsdom's 1024 × 768 at 100 % until then: 120 × 90 rem
   * on the stage). Before `open`, or after it: the stage follows the `resize` it fires.
   */
  screen(width: number, height: number, zoom = 1): void {
    setWindow(width, height, zoom);
  }

  /** Switches the language of the page. */
  language(language: 'en' | 'hu'): void {
    TestBed.inject(I18n).use(language);
  }

  /**
   * Opens the screen of the sample event, whose connection joins with `view` (null: the join waits for the test,
   * `hubs.last.connect`).
   */
  async open(view: EventView | null): Promise<void> {
    this.hubs.autoJoin = view ? [view] : [];
    this.fixture = TestBed.createComponent(ScreenPage);
    this.fixture.componentRef.setInput('event', eventId);
    await settle(this.fixture);
  }

  /** The server pushes `view` as a newer version. */
  async push(view: EventView): Promise<void> {
    this.hubs.last.push('view', { ...view, version: ++this.version });
    await settle(this.fixture);
  }

  /** Moves the device's time on by `ms`, and waits for the screens' clocks to tick. */
  async later(ms: number): Promise<void> {
    this.now += ms;
    await new Promise((resolve) => setTimeout(resolve, tickMs + 10));
    await settle(this.fixture);
  }

  /** Answers the open requests for the site address with `url`. */
  async site(url = 'https://192.168.1.10:7190'): Promise<void> {
    for (const request of this.http.match('/api/site-address')) request.flush({ url });
    await settle(this.fixture);
  }

  /** What the members on the screen ask of the effects, by name (null for no effect). */
  looks(): Record<string, { heat: number; burning: boolean } | null> {
    const looks: Record<string, { heat: number; burning: boolean } | null> = {};
    for (const element of this.fixture.debugElement.queryAll(By.directive(ScreenMember))) {
      const member = element.componentInstance as ScreenMember;
      const look = member.look();
      looks[member.member().name] = look && { heat: look.heat, burning: look.burning };
    }
    return looks;
  }

  /** The text of the first element matching `selector`, trimmed and with single spaces. */
  text(selector: string): string | undefined {
    return this.element.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();
  }

  /** The texts of all elements matching `selector`. */
  texts(selector: string): string[] {
    return [...this.element.querySelectorAll(selector)].map((e) =>
      e.textContent!.replace(/\s+/g, ' ').trim(),
    );
  }

  /** The texts of the cells (child elements) of each element matching `selector`, joined by spaces. */
  rows(selector: string): string[] {
    return [...this.element.querySelectorAll(selector)].map((row) =>
      [...row.children]
        .map((cell) => cell.textContent!.replace(/\s+/g, ' ').trim())
        .filter((text) => text)
        .join(' '),
    );
  }

  /** The element matching `selector` (which must be there). */
  get<T extends HTMLElement = HTMLElement>(selector: string): T {
    const element = this.element.querySelector<T>(selector);
    if (!element) throw new Error(`No ${selector}`);
    return element;
  }
}
