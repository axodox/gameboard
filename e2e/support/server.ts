import {
  APIRequestContext,
  APIResponse,
  CDPSession,
  expect,
  Locator,
  Page,
  request,
} from "@playwright/test";
import { randomUUID } from "node:crypto";

/** The admin PIN of the test server, set by the first test which needs it. */
export const adminPin = "246810";

export interface TeamSession {
  teamId: string;
  token: string;
}

export interface TestEvent {
  eventId: string;
  adminToken: string;
  /** The template it was started from, and the game of its first match. */
  templateId: string;
  gameId: string;
  orange: TeamSession;
  blue: TeamSession;
}

/** A client of the test server's API (the address and certificate settings come from the config). */
export async function api(baseURL: string): Promise<APIRequestContext> {
  return request.newContext({ baseURL, ignoreHTTPSErrors: true });
}

/** Sets the admin PIN on the first call of the run, signs in with it on the later ones (any worker may be first). */
export async function adminToken(client: APIRequestContext): Promise<string> {
  const set = await client.post("/api/admin/pin", { data: { pin: adminPin } });
  if (set.ok()) return (await set.json()).token;
  const signIn = await client.post("/api/admin/sign-in", {
    data: { pin: adminPin },
  });
  expect(signIn.ok(), await signIn.text()).toBe(true);
  return (await signIn.json()).token;
}

export interface EventOptions {
  /** Registers Team Orange and Team Blue. */
  teams?: boolean;
  /** Adds counted actions to the games: "Coins" (+10, per member) and "Fell off" (−20, at most 2). */
  actions?: boolean;
  /** Adds this many more actions ("Action 1", … +5 each), for a long breakdown. */
  moreActions?: number;
  /**
   * With `actions`, adds streaks of coins, counted by the server: "Coin double" (2 within 10 s, +15) and "Coin quad"
   * (4 within 10 s, +60).
   */
  streaks?: boolean;
  /** The number of members of Team Orange and Team Blue ("Orange 1", …), instead of the usual five and four. */
  sizes?: [number, number];
  /** Plays "Free for all" first and "Quick race" second. */
  freePlayFirst?: boolean;
  /** Plays "Quick race" in both matches (the same game, so the same rule ids), instead of "Free for all" second. */
  repeatGame?: boolean;
  /** Gives "Reach the summit" and, with `actions`, "Coins" a description (the team phone's "Details"). */
  descriptions?: boolean;
  /** The points of "Reach the summit" instead of 200 (its first team bonus stays 100), e.g. for scores of 4 digits. */
  summitPoints?: number;
}

/**
 * Starts a new event from a new template: Match 1 "Quick race" (hot seat, spies), a 10 minute break, Match 2 "Free
 * for all" (free play, no spies), or the other way round (`freePlayFirst`), or "Quick race" twice (`repeatGame`).
 * With `teams`, Team Orange (PIN 111111, five members) and Team Blue (PIN 222222, four members) are registered. Each
 * test gets its own event, so tests do not see each other's changes.
 */
export async function createEvent(
  baseURL: string,
  {
    teams = true,
    actions = false,
    moreActions = 0,
    streaks = false,
    sizes,
    freePlayFirst,
    repeatGame,
    descriptions,
    summitPoints = 200,
  }: EventOptions = {},
): Promise<TestEvent> {
  const client = await api(baseURL);
  const token = await adminToken(client);
  const headers = { Authorization: `Bearer ${token}` };
  const coins = randomUUID();
  const coinStreak = (name: string, count: number, points: number) => ({
    id: randomUUID(),
    name,
    type: "streak",
    points,
    streak: { baseRuleId: coins, count, windowSeconds: 10 },
  });
  const rules = [
    {
      id: randomUUID(),
      name: "Reach the summit",
      description: descriptions ? "The whole team stands on the summit tile." : "",
      type: "objective",
      points: summitPoints,
      firstTeamBonus: 100,
    },
    ...(actions
      ? [
          {
            id: coins,
            name: "Coins",
            description: descriptions ? "Gold coins only, silver ones do not count." : "",
            type: "positive",
            points: 10,
            isPerMember: true,
          },
          {
            id: randomUUID(),
            name: "Fell off",
            type: "negative",
            points: -20,
            limit: 2,
          },
          ...(streaks ? [coinStreak("Coin double", 2, 15), coinStreak("Coin quad", 4, 60)] : []),
        ]
      : []),
    ...Array.from({ length: moreActions }, (_, i) => ({
      id: randomUUID(),
      name: `Action ${i + 1}`,
      type: "positive",
      points: 5,
    })),
  ];
  const game = {
    id: randomUUID(),
    name: "Quick race",
    description: "A short race",
    icon: "🏁",
    matchLength: "00:20:00",
    hotSeatInterval: "00:01:00",
    spySwapInterval: "00:01:00",
    rules,
  };
  const freePlay = {
    ...game,
    id: randomUUID(),
    name: "Free for all",
    hotSeatInterval: "00:00:00",
    spySwapInterval: "00:00:00",
  };
  await ok(client.put(`/api/admin/games/${game.id}`, { data: game, headers }));
  await ok(
    client.put(`/api/admin/games/${freePlay.id}`, { data: freePlay, headers }),
  );
  const templateId = randomUUID();
  await ok(
    client.put(`/api/admin/templates/${templateId}`, {
      headers,
      data: {
        id: templateId,
        name: "Friday team building",
        description: "Three rounds of games, then the awards.",
        plannedStartTime: "17:30:00",
        maxTeams: 2,
        agenda: [
          { id: randomUUID(), game: freePlayFirst ? freePlay : game },
          { id: randomUUID(), breakDuration: "00:10:00" },
          { id: randomUUID(), game: freePlayFirst || repeatGame ? game : freePlay },
        ],
      },
    }),
  );
  const eventId = randomUUID();
  await ok(
    client.post(`/api/admin/templates/${templateId}/start`, {
      data: { eventId },
      headers,
    }),
  );
  const event: TestEvent = {
    eventId,
    adminToken: token,
    templateId,
    gameId: freePlayFirst ? freePlay.id : game.id,
    orange: null!,
    blue: null!,
  };
  if (teams) {
    const named = (team: string, count: number) =>
      Array.from({ length: count }, (_, i) => `${team} ${i + 1}`);
    event.orange = await createTeam(
      client,
      eventId,
      "Team Orange",
      "#FF8A3D",
      "111111",
      sizes ? named("Orange", sizes[0]) : ["Anna", "Bence", "Csilla", "Dóra", "Ede"],
    );
    event.blue = await createTeam(
      client,
      eventId,
      "Team Blue",
      "#3DA5FF",
      "222222",
      sizes ? named("Blue", sizes[1]) : ["Gergő", "Hanna", "István", "Júlia"],
    );
  }
  await client.dispose();
  return event;
}

/** Creates a team the way its first phone does, and returns that phone's session. */
export async function createTeam(
  client: APIRequestContext,
  eventId: string,
  name: string,
  color: string,
  pin: string,
  members: string[],
): Promise<TeamSession> {
  const response = await ok(
    client.post(`/api/events/${eventId}/teams`, {
      data: {
        name,
        color,
        pin,
        deviceId: randomUUID(),
        members: members.map((member) => ({ id: randomUUID(), name: member })),
      },
    }),
  );
  return (await response.json()) as TeamSession;
}

/** Signs a team in on "another phone", which signs out the phone holding the team's session. */
export async function signInTeamElsewhere(
  baseURL: string,
  eventId: string,
  teamId: string,
  pin: string,
): Promise<void> {
  const client = await api(baseURL);
  await ok(
    client.post(`/api/events/${eventId}/teams/${teamId}/sign-in`, {
      data: { pin, deviceId: randomUUID() },
    }),
  );
  await client.dispose();
}

/** Waits for the answer of a request, which must be a success. */
export async function ok(response: Promise<APIResponse>): Promise<APIResponse> {
  const answer = await response;
  expect(answer.ok(), `${answer.url()}: ${await answer.text()}`).toBe(true);
  return answer;
}

/** Puts a team session on the phone, as signing in would. */
export async function storeTeamSession(
  page: Page,
  eventId: string,
  token: string,
): Promise<void> {
  await storeSession(page, "team", eventId, token);
}

/** Puts the referee session on the phone, as signing in would. */
export async function storeRefereeSession(
  page: Page,
  eventId: string,
  token: string,
): Promise<void> {
  await storeSession(page, "referee", eventId, token);
}

/**
 * Opens a page of the site which touches no event (its "Page not found"), so the site's local storage can be written
 * before the screen under test loads.
 */
export async function openSite(page: Page): Promise<void> {
  await page.goto("/e2e-storage");
}

async function storeSession(
  page: Page,
  role: "team" | "referee",
  eventId: string,
  token: string,
): Promise<void> {
  await openSite(page);
  await page.evaluate(
    ([key, value]) => localStorage.setItem(key, value),
    [`gameboard.session.${role}.${eventId}`, token],
  );
}

/** Signs the referee in on "another phone", which signs out the phone holding the referee session. */
export async function signInRefereeElsewhere(
  baseURL: string,
  eventId: string,
): Promise<void> {
  const client = await api(baseURL);
  await ok(
    client.post(`/api/events/${eventId}/referee/sign-in`, {
      data: { pin: refereePin, deviceId: randomUUID() },
    }),
  );
  await client.dispose();
}

/** A team's phone reporting through the API: objectives claimed and counted actions. */
export class TeamPhone {
  constructor(
    private readonly client: APIRequestContext,
    private readonly eventId: string,
    private readonly team: TeamSession,
  ) {}

  /** Claims the objective `ruleId` in the match `matchId`. */
  async claim(matchId: string, ruleId: string): Promise<void> {
    await this.report("claims", matchId, ruleId);
  }

  /** Counts the action `ruleId` once in the match `matchId` (for `memberId`, or the hot seat player). */
  async score(matchId: string, ruleId: string, memberId?: string): Promise<void> {
    await this.report("scores", matchId, ruleId, memberId);
  }

  private async report(
    kind: "claims" | "scores",
    matchId: string,
    ruleId: string,
    memberId?: string,
  ): Promise<void> {
    await ok(
      this.client.post(
        `/api/events/${this.eventId}/team/matches/${matchId}/${kind}`,
        {
          headers: {
            Authorization: `Bearer ${this.team.token}`,
            "X-Request-Id": randomUUID(),
          },
          data: { entryId: randomUUID(), ruleId, memberId },
        },
      ),
    );
  }
}

/**
 * Drags with a finger (real touch events, so the browser applies `touch-action`), at the pace of a person: an
 * instant flick would be taken as a fling, and Chromium swallows the next tap to stop it. The finger stays on the
 * screen, and starts on the target once it is still: a swipe elsewhere can start the browser's back navigation.
 */
export async function touchDrag(
  page: Page,
  target: Locator,
  dx: number,
): Promise<void> {
  // Waits until the target stopped moving (a knob sliding back, a sheet sliding in) and nothing covers it (but
  // unlike a tap, not until it is enabled: a finished slider can be tried too)
  await target.hover({ trial: true });
  const box = (await target.boundingBox())!;
  const width = page.viewportSize()!.width;
  const cdp: CDPSession = await page.context().newCDPSession(page);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const end = Math.min(width - 8, Math.max(8, x + dx));
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x, y }],
  });
  for (let step = 1; step <= 10; step++) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: x + ((end - x) * step) / 10, y }],
    });
    await page.waitForTimeout(30);
  }
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await cdp.detach();
  // Lets the browser finish the gesture, or it may take the next tap as part of it
  await page.waitForTimeout(300);
}

/** Renames the event as the organizer, which every screen and phone of the event sees live. */
export async function renameEvent(
  baseURL: string,
  event: TestEvent,
  name: string,
): Promise<void> {
  const client = await api(baseURL);
  await ok(
    client.put(`/api/admin/events/${event.eventId}/details`, {
      headers: { Authorization: `Bearer ${event.adminToken}` },
      data: {
        name,
        description: "Three rounds of games, then the awards.",
        plannedStart: "2026-12-06T17:30:00+01:00",
      },
    }),
  );
  await client.dispose();
}

/** Removes the event as the organizer, or restores it. */
export async function setEventRemoved(
  baseURL: string,
  event: TestEvent,
  removed: boolean,
): Promise<void> {
  const client = await api(baseURL);
  const headers = { Authorization: `Bearer ${event.adminToken}` };
  const path = `/api/admin/events/${event.eventId}`;
  await ok(
    removed
      ? client.delete(path, { headers })
      : client.post(`${path}/restore`, { headers }),
  );
  await client.dispose();
}

/** Resets a team's PIN as the organizer ("Manage · PINs"): the team's phone is signed out. */
export async function resetTeamPin(
  baseURL: string,
  event: TestEvent,
  teamId: string,
): Promise<void> {
  const client = await api(baseURL);
  await ok(
    client.delete(`/api/admin/events/${event.eventId}/teams/${teamId}/pin`, {
      headers: { Authorization: `Bearer ${event.adminToken}` },
    }),
  );
  await client.dispose();
}

/** The referee PIN the tests set. */
export const refereePin = "999999";

/** The parts of the referee's view the tests look at. */
export interface RefereeView {
  phase: string;
  teams: {
    id: string;
    name: string;
    members: {
      id: string;
      name: string;
      isActive: boolean;
      photo: string | null;
    }[];
  }[];
  match: {
    itemId: string;
    game: { rules: { id: string; name: string; type: string }[] };
    teams: {
      teamId: string;
      total: number;
      rules: { ruleId: string; reported: number; claim: string | null; streakCounts?: number[] | null }[];
    }[];
  } | null;
  referee: {
    claims: {
      entryId: string;
      teamId: string;
      ruleId: string;
      status: string;
    }[];
  };
}

/** The referee of an event, driving it through the API (to get the event where a test starts). */
export class Referee {
  private constructor(
    private readonly client: APIRequestContext,
    private readonly eventId: string,
    /** The referee session, for the referee phone of a test (`storeRefereeSession`). */
    readonly token: string,
  ) {}

  /** Sets the referee PIN of the event, which signs the referee in. */
  static async signIn(baseURL: string, event: TestEvent): Promise<Referee> {
    const client = await api(baseURL);
    const response = await ok(
      client.post(`/api/events/${event.eventId}/referee/pin`, {
        data: { pin: refereePin, deviceId: randomUUID() },
      }),
    );
    return new Referee(client, event.eventId, (await response.json()).token);
  }

  async view(): Promise<RefereeView> {
    return (await (
      await ok(this.client.get(this.url("/view"), { headers: this.headers() }))
    ).json()) as RefereeView;
  }

  /** Approves both teams and starts Match 1. */
  async approveAndStart(event: TestEvent): Promise<void> {
    for (const team of [event.orange, event.blue]) {
      await this.send("PUT", `/teams/${team.teamId}/approval`, {
        approved: true,
      });
    }
    await this.send("POST", "/match/start");
  }

  async send(
    method: "POST" | "PUT" | "DELETE",
    path: string,
    data: unknown = {},
  ): Promise<void> {
    await ok(
      this.client.fetch(this.url(path), {
        method,
        data,
        headers: this.headers(),
      }),
    );
  }

  async dispose(): Promise<void> {
    await this.client.dispose();
  }

  private url(path: string): string {
    return `/api/events/${this.eventId}/referee${path}`;
  }

  private headers() {
    return {
      Authorization: `Bearer ${this.token}`,
      "X-Request-Id": randomUUID(),
    };
  }
}

/**
 * The event with both teams approved and Match 1 running (started through the API), and this phone holding its
 * referee session (`options` as for `createEvent`). The phone opens the referee screen itself.
 */
export async function runningMatch(
  page: Page,
  baseURL: string,
  options: EventOptions = {},
): Promise<{ event: TestEvent; referee: Referee }> {
  const event = await createEvent(baseURL, options);
  const referee = await Referee.signIn(baseURL, event);
  await referee.approveAndStart(event);
  await storeRefereeSession(page, event.eventId, referee.token);
  return { event, referee };
}

/** A 640 × 480 PNG photo (a white circle on green), drawn by the page. */
export async function testPhoto(page: Page): Promise<Buffer> {
  const data = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#36D399";
    context.fillRect(0, 0, 640, 480);
    context.fillStyle = "#ffffff";
    context.beginPath();
    context.arc(320, 240, 140, 0, 2 * Math.PI);
    context.fill();
    return canvas.toDataURL("image/png").split(",")[1];
  });
  return Buffer.from(data, "base64");
}

/** Drags with a finger from the middle of `target` by (`dx`, `dy`), at the pace of a person (see `touchDrag`). */
export async function touchMove(
  page: Page,
  target: Locator,
  dx: number,
  dy: number,
): Promise<void> {
  await target.hover({ trial: true });
  const box = (await target.boundingBox())!;
  const cdp: CDPSession = await page.context().newCDPSession(page);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x, y }],
  });
  for (let step = 1; step <= 15; step++) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: x + (dx * step) / 15, y: y + (dy * step) / 15 }],
    });
    await page.waitForTimeout(30);
  }
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await cdp.detach();
  await page.waitForTimeout(300);
}
