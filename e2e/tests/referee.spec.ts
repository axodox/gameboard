import { expect, Locator, Page, test } from "@playwright/test";
import {
  api,
  createEvent,
  Referee,
  refereePin,
  signInRefereeElsewhere,
  storeRefereeSession,
  TeamPhone,
  TestEvent,
  touchDrag,
  touchMove,
} from "../support/server";

/** Completes the slider named `label` with a finger (`dx` < 0 for the sliders which point left). */
async function slide(
  page: Page,
  label: string | RegExp,
  dx = 400,
): Promise<void> {
  await touchDrag(page, page.getByRole("slider", { name: label }), dx);
  // A slider of the confirmation sheet: the sheet closes once the command ran
  await expect(page.getByRole("dialog")).toBeHidden();
}

/**
 * Taps `target` until `done` shows: Chromium may take the first tap after a slide as the end of that gesture (the
 * emulated touch events of the tests; a finger lifts in between).
 */
async function tapUntil(target: Locator, done: Locator): Promise<void> {
  await expect(async () => {
    if (await target.isVisible()) await target.tap({ timeout: 1000 });
    await expect(done).toBeVisible({ timeout: 1000 });
  }).toPass();
}

/** Taps the button named `name`, which opens a sheet. */
async function openSheet(page: Page, name: string | RegExp): Promise<void> {
  await expect(async () => {
    if (!(await page.getByRole("dialog").isVisible()))
      await page.getByRole("button", { name }).tap({ timeout: 1000 });
    await expect(page.getByRole("dialog")).toBeVisible({ timeout: 1000 });
  }).toPass();
}

async function enterPin(page: Page): Promise<void> {
  for (const digit of refereePin)
    await page.getByRole("button", { name: `Digit ${digit}` }).tap();
}

/**
 * The event with both teams approved and Match 1 running (started through the API), and this phone signed in as
 * its referee on the event control screen.
 */
async function runningMatch(
  page: Page,
  baseURL: string,
  options = {},
): Promise<{ event: TestEvent; referee: Referee }> {
  const event = await createEvent(baseURL, options);
  const referee = await Referee.signIn(baseURL, event);
  await referee.approveAndStart(event);
  await storeRefereeSession(page, event.eventId, referee.token);
  return { event, referee };
}

test.describe("referee", () => {
  test("sets the PIN, approves the teams and runs a match up to its certification", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const event = await createEvent(baseURL!, { actions: true });
    await page.goto(`/referee/${event.eventId}`);
    await expect(
      page.getByRole("heading", { name: "Set the referee PIN" }),
    ).toBeVisible();
    for (const step of ["Next", "Set PIN"]) {
      await enterPin(page);
      await page.getByRole("button", { name: step }).tap();
    }
    await expect(page.getByText("PIN set · you are signed in")).toBeVisible();
    await page
      .getByRole("button", { name: "Continue to referee controls" })
      .tap();

    // Before the event: approve both teams, then start
    await expect(
      page.getByRole("heading", { name: "Ready to start" }),
    ).toBeVisible();
    await expect(page.getByText("0 of 2 approved")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Start now" }),
    ).toBeDisabled();
    await page.getByRole("button", { name: "Approve Team Orange" }).tap();
    await page.getByRole("button", { name: "Approve Team Blue" }).tap();
    await expect(page.getByText("2 of 2 approved")).toBeVisible();
    await openSheet(page, "Start now");
    await expect(page.getByRole("dialog")).toContainText("Start Match 1 now?");
    await slide(page, "Slide to start Match 1");
    await expect(page.getByText("Time remaining")).toBeVisible();

    // The teams report: both claim the summit, Team Orange counts coins
    const client = await api(baseURL!);
    const view = await (
      await client.get(`/api/events/${event.eventId}`)
    ).json();
    const matchId = view.match.itemId as string;
    const rules = view.match.game.rules as { id: string; name: string }[];
    const summit = rules.find((r) => r.name === "Reach the summit")!.id;
    const coins = rules.find((r) => r.name === "Coins")!.id;
    const orange = new TeamPhone(client, event.eventId, event.orange);
    const blue = new TeamPhone(client, event.eventId, event.blue);
    await orange.claim(matchId, summit);
    await blue.claim(matchId, summit);
    for (let i = 0; i < 3; i++) await orange.score(matchId, coins);

    await expect(page.getByText("Needs your decision · 1 of 2")).toBeVisible();
    await page.getByRole("button", { name: "Show team reports" }).tap();
    await expect(page.locator(".reports")).toContainText("Coins");
    await expect(page.locator(".reports")).toContainText("×3");
    await expect(
      page.getByText("Team Orange reports: Reach the summit"),
    ).toBeVisible();
    await slide(page, "Slide to approve");
    await expect(
      page.getByText("Team Blue reports: Reach the summit"),
    ).toBeVisible();
    await expect(page.locator(".last")).toContainText(
      "Approved · Team Orange · Reach the summit",
    );
    // Undone and approved again: the second approval runs too (it is a new request)
    await tapUntil(
      page.getByRole("button", { name: "Undo" }),
      page.getByText("Team Orange reports: Reach the summit"),
    );
    await expect(page.locator(".last")).toHaveCount(0);
    await slide(page, "Slide to approve");
    await expect(page.locator(".last")).toContainText(
      "Approved · Team Orange · Reach the summit",
    );
    await expect(
      page.getByText("Team Blue reports: Reach the summit"),
    ).toBeVisible();
    // The team reports show the approval in match time, like the claim card
    await expect(page.locator(".reports")).toContainText(/Done · 0:\d\d/);

    // Time and a break (queued: a hot seat game waits for the end of the round)
    await openSheet(page, "+5 min");
    await expect(page.getByRole("dialog")).toContainText("Add 5 min?");
    await slide(page, "Slide to add 5 min");
    await expect(
      page.getByText("20:00 planned · extended +5:00"),
    ).toBeVisible();
    await openSheet(page, "Start break");
    await slide(page, "Slide to start the break");
    await expect(
      page.getByText(/The break starts when the current hot seat round ends/),
    ).toBeVisible();
    await tapUntil(
      page.getByRole("button", { name: "Cancel break" }),
      page.getByRole("button", { name: "Start break" }),
    );

    // End the match: certification opens, where the second claim is rejected and a count corrected
    await openSheet(page, "End match");
    await slide(page, "Slide to end the match");
    await expect(
      page.getByRole("heading", { name: "Certify results" }),
    ).toBeVisible();
    await expect(
      page.getByText("Decide the reported objectives above before certifying."),
    ).toBeVisible();
    await slide(page, "Slide to reject", -400);
    await expect(page.locator(".last")).toContainText(
      "Rejected · Team Blue · Reach the summit",
    );
    // The first tap after the slide may end its gesture: tapped again until it counts (once)
    await expect(async () => {
      if (!(await page.locator(".change").isVisible()))
        await page.getByRole("button", { name: "One less Coins" }).tap({ timeout: 1000 });
      await expect(page.locator(".change")).toHaveText("−1", { timeout: 1000 });
    }).toPass();
    // A reload keeps the correction
    await page.reload();
    await expect(page.locator(".change")).toHaveText("−1");
    await expect(page.locator(".result-text")).toHaveText("Team Orange wins");
    await slide(page, "Slide to certify both teams");
    await expect(page.getByText("Certified · Team Orange wins")).toBeVisible();
    await tapUntil(
      page.getByRole("button", { name: "Back to event control" }),
      page.getByText("Break · time left"),
    );

    // The break after the match runs; the agenda shows the result
    await expect(page.locator(".item").first()).toContainText(/\d+ : 0/);
    await openSheet(page, "+5 min");
    await slide(page, "Slide to add 5 min");
    await expect(page.getByText(/^15:00 break/)).toBeVisible();
    await client.dispose();
  });

  test("resolves a tie with overtime, and certifies a draw", async ({
    page,
    baseURL,
  }) => {
    const { event, referee } = await runningMatch(page, baseURL!);
    // The time runs out with no points on either side
    await referee.send("POST", "/match/time", { seconds: -3600 });
    await page.goto(`/referee/${event.eventId}`);
    await expect(page.getByText("Time is up · it’s a tie")).toBeVisible();
    await openSheet(page, "+2 min overtime");
    await expect(page.getByRole("dialog")).toContainText("Add 2 min overtime?");
    await slide(page, "Slide to start overtime");
    await expect(page.locator(".pill")).toHaveText("Overtime");
    await expect(page.getByText("Overtime remaining")).toBeVisible();

    await referee.send("POST", "/match/time", { seconds: -3600 });
    await expect(page.getByText("Time is up · it’s a tie")).toBeVisible();
    await tapUntil(
      page.getByRole("link", { name: "Accept the draw · certify" }),
      page.locator(".result.draw"),
    );
    await expect(page.locator(".result-text")).toHaveText("Draw");
    await expect(
      page.getByRole("button", { name: "Resume for overtime" }),
    ).toBeVisible();
    await slide(page, "Slide to certify as a draw");
    await expect(page.getByText("Certified · draw")).toBeVisible();
  });

  test("abandons a match, then replays it later in the agenda", async ({
    page,
    baseURL,
  }) => {
    const { event, referee } = await runningMatch(page, baseURL!);
    await referee.send("POST", "/match/end", { reason: "referee" });
    await page.goto(`/referee/${event.eventId}`);
    await expect(
      page.getByRole("heading", { name: "Match 1 ended" }),
    ).toBeVisible();
    await openSheet(page, "Abandon match…");
    await slide(page, "Slide to abandon the match");
    await expect(page.getByText("Break · time left")).toBeVisible();
    await expect(page.locator(".item").first()).toContainText("Abandoned");

    await tapUntil(
      page.getByRole("link", { name: "Edit agenda" }),
      page.getByRole("heading", { name: "Edit agenda" }),
    );
    await openSheet(page, "Options for Match 1 · Quick race");
    await expect(
      page
        .getByRole("dialog")
        .getByRole("button", { name: /Exclude from results/ }),
    ).toHaveCount(0);
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /Replay match/ })
      .tap();
    await expect(page.getByRole("dialog")).toBeHidden();
    const titles = page.locator(".upcoming .title");
    await expect(titles).toHaveText([
      "Match 2 · Quick race (replay)",
      "Match 3 · Free for all",
    ]);

    // Dragged below the other match by its handle
    const handle = page.getByRole("button", {
      name: "Move Match 2 · Quick race (replay) (arrow keys)",
    });
    const rowHeight = (await page
      .locator(".upcoming .row")
      .first()
      .boundingBox())!.height;
    await touchMove(page, handle, 0, rowHeight + 20);
    await expect(titles).toHaveText([
      "Match 2 · Free for all",
      "Match 3 · Quick race (replay)",
    ]);
    await expect(page.getByText("Unsaved changes")).toBeVisible();
    await slide(page, "Slide to save changes");
    await expect(
      page.getByText("Agenda saved · the big screen is updated"),
    ).toBeVisible();
    await tapUntil(
      page.getByRole("button", { name: "Done" }),
      page.locator(".agenda"),
    );
    await expect(page.locator(".item-title")).toHaveText([
      "Match 1 · Quick race",
      "Break · 10 min",
      "Match 2 · Free for all",
      "Match 3 · Quick race",
    ]);
  });

  test("finishes the event once every match is played, and reveals the winner", async ({
    page,
    baseURL,
  }) => {
    const { event, referee } = await runningMatch(page, baseURL!);
    await referee.send("POST", "/match/end", { reason: "referee" });
    await page.goto(`/referee/${event.eventId}/agenda`);
    // The rest of the agenda is dropped
    await page.getByRole("button", { name: "Remove Break · 10 min" }).tap();
    await page
      .getByRole("button", { name: "Remove Match 2 · Free for all" })
      .tap();
    await expect(page.locator(".upcoming .row")).toHaveCount(0);
    await slide(page, "Slide to save changes");
    await expect(page.getByText("Agenda saved")).toBeVisible();
    await tapUntil(
      page.getByRole("button", { name: "Back to referee controls" }),
      page.getByRole("link", { name: "Certify results" }),
    );
    await tapUntil(
      page.getByRole("link", { name: "Certify results" }),
      page.getByRole("heading", { name: "Certify results" }),
    );
    await slide(page, "Slide to certify as a draw");
    await tapUntil(
      page.getByRole("button", { name: "Back to event control" }),
      page.getByRole("heading", { name: "All matches played" }),
    );
    await openSheet(page, "Finish event");
    await slide(page, "Slide to finish the event");
    await expect(page.getByRole('status').filter({ hasText: 'Event finished · the big screen shows' })).toBeVisible();
    await expect(page.getByRole("link", { name: "Edit agenda" })).toHaveCount(
      0,
    );
    await openSheet(page, "Reveal the winner");
    await slide(page, "Slide to reveal the winner");
    await expect(
      page.getByRole("heading", { name: "Winner revealed" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "See the results screen" }),
    ).toBeVisible();
  });

  test("a phone signed out by another referee phone signs in again, and signs out", async ({
    page,
    baseURL,
  }) => {
    const { event } = await runningMatch(page, baseURL!);
    await page.goto(`/referee/${event.eventId}`);
    await expect(page.getByText("Time remaining")).toBeVisible();
    await signInRefereeElsewhere(baseURL!, event.eventId);
    const popup = page.getByRole("alertdialog");
    await expect(popup).toContainText(
      "Someone signed in as referee on another phone",
    );
    await popup.getByRole("button", { name: "Sign in again" }).tap();
    await expect(
      page.getByRole("heading", { name: "Referee sign in" }),
    ).toBeVisible();
    await enterPin(page);
    await page.getByRole("button", { name: "Sign in" }).tap();
    await expect(page.getByText("Signed in", { exact: true })).toBeVisible();
    await page
      .getByRole("button", { name: "Continue to referee controls" })
      .tap();
    await expect(page.getByText("Time remaining")).toBeVisible();

    // The agenda of the live screen, back, then the event control screen's sign out (after the match)
    await page.getByRole("link", { name: "Edit agenda" }).tap();
    await expect(
      page.getByRole("heading", { name: "Edit agenda" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Done" }).tap();
    await openSheet(page, "End match");
    await slide(page, "Slide to end the match");

    // Signed out on the certification: signing in again returns there
    await expect(
      page.getByRole("heading", { name: "Certify results" }),
    ).toBeVisible();
    await signInRefereeElsewhere(baseURL!, event.eventId);
    // The first tap after the slide may end its gesture
    await tapUntil(
      popup.getByRole("button", { name: "Sign in again" }),
      page.getByRole("heading", { name: "Referee sign in" }),
    );
    await enterPin(page);
    await page.getByRole("button", { name: "Sign in" }).tap();
    await page
      .getByRole("button", { name: "Continue to referee controls" })
      .tap();
    await expect(
      page.getByRole("heading", { name: "Certify results" }),
    ).toBeVisible();
    await tapUntil(
      page.getByRole("button", { name: "Back to referee controls" }),
      page.getByRole("button", { name: "Sign out" }),
    );
    await tapUntil(
      page.getByRole("button", { name: "Sign out" }),
      page.getByRole("heading", { name: "Referee sign in" }),
    );
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Referee sign in" }),
    ).toBeVisible();
  });

  test("a quick action whose request was lost is sent again, and runs once", async ({
    page,
    baseURL,
  }) => {
    const event = await createEvent(baseURL!);
    const referee = await Referee.signIn(baseURL!, event);
    await storeRefereeSession(page, event.eventId, referee.token);
    await page.goto(`/referee/${event.eventId}`);
    await expect(page.getByText("0 of 2 approved")).toBeVisible();

    // The Wi-Fi drops the first two tries; the phone tries again (with the same request id) until one gets through
    let lost = 0;
    await page.route("**/referee/teams/*/approval", async (route) => {
      if (lost++ < 2) await route.abort("internetdisconnected");
      else await route.continue();
    });
    await page.getByRole("button", { name: "Approve Team Orange" }).tap();
    await expect(
      page.getByRole("button", { name: "Approve Team Orange" }),
    ).toBeDisabled();
    await expect(page.getByText("1 of 2 approved")).toBeVisible();
    expect(lost).toBe(3);
    await expect(
      page.getByRole("button", { name: "Withdraw approval of Team Orange" }),
    ).toBeEnabled();
    await expect(page.locator(".notice")).toHaveCount(0);
  });
});
