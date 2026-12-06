using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Gameboard.Domain.Events;
using Gameboard.Server.Security;

namespace Gameboard.Server.Tests.Security;

/// <summary>Setting, signing in with and resetting the PINs over HTTP, and the sessions they give.</summary>
public sealed class SignInTests : IAsyncLifetime
{
    private const string AdminPin = "246810";
    private const string OrangePin = "111111";

    private readonly TempFolder temp = new();
    private GameboardServer server = null!;
    private GameEvent ev = null!;

    private string Referee => $"/api/events/{ev.Id}/referee";
    private Team Orange => ev.Teams[0];
    private Team Blue => ev.Teams[1];
    private string TeamUrl(Team team) => $"/api/events/{ev.Id}/teams/{team.Id}";
    private string TeamSession => $"/api/events/{ev.Id}/team/session";

    public async Task InitializeAsync()
    {
        server = new GameboardServer(temp);
        ev = await server.AddEventAsync();
    }

    public async Task DisposeAsync()
    {
        await server.DisposeAsync();
        temp.Dispose();
    }

    private Task<string> AdminTokenAsync() => server.Client().TokenAsync("/api/admin/pin", AdminPin);

    private static async Task<bool> IsSetAsync(HttpClient client, string url) =>
        (await client.GetFromJsonAsync<JsonElement>(url)).GetProperty("isSet").GetBoolean();

    // ----- Admin -----

    [Fact]
    public async Task The_first_run_sets_the_admin_pin_which_signs_in_from_then_on()
    {
        var browser = server.Client();
        Assert.False(await IsSetAsync(browser, "/api/admin/pin"));
        await browser.PostAsJsonAsync("/api/admin/sign-in", new { pin = AdminPin }).ProblemAsync(HttpStatusCode.BadRequest, "pin.notSet");
        await browser.PostAsJsonAsync("/api/admin/pin", new { pin = "12345" }).ProblemAsync(HttpStatusCode.BadRequest, "pin.invalid");
        await browser.PostAsJsonAsync("/api/admin/pin", new { }).ProblemAsync(HttpStatusCode.BadRequest, "pin.invalid");

        var token = await browser.TokenAsync("/api/admin/pin", AdminPin);

        Assert.True(await IsSetAsync(browser, "/api/admin/pin"));
        Assert.Equal(HttpStatusCode.NoContent, (await server.Client(token).GetAsync("/api/admin/session")).StatusCode);
        await browser.PostAsJsonAsync("/api/admin/pin", new { pin = "135791" }).ProblemAsync(HttpStatusCode.BadRequest, "pin.alreadySet");

        // Another browser signs in, and both stay signed in: the admin is not limited to one session
        var other = await server.Client().TokenAsync("/api/admin/sign-in", AdminPin);
        Assert.Equal(HttpStatusCode.NoContent, (await server.Client(other).GetAsync("/api/admin/session")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await server.Client(token).GetAsync("/api/admin/session")).StatusCode);
    }

    [Fact]
    public async Task Admin_endpoints_need_the_admin_session()
    {
        var admin = await AdminTokenAsync();
        var referee = await server.Client().TokenAsync($"{Referee}/pin", "999999");
        var team = await server.Client().TokenAsync($"{TeamUrl(Orange)}/sign-in", OrangePin);
        var reset = $"/api/admin/events/{ev.Id}/teams/{Blue.Id}/pin";

        await server.Client().GetAsync("/api/admin/session").ProblemAsync(HttpStatusCode.Unauthorized, SessionErrors.Required);
        await server.Client().DeleteAsync(reset).ProblemAsync(HttpStatusCode.Unauthorized, SessionErrors.Required);
        await server.Client(referee).DeleteAsync(reset).ProblemAsync(HttpStatusCode.Forbidden, SessionErrors.Forbidden);
        await server.Client(team).GetAsync("/api/admin/session").ProblemAsync(HttpStatusCode.Forbidden, SessionErrors.Forbidden);

        // Other schemes and tokens which this server did not sign are not sessions
        var basic = server.Client();
        basic.DefaultRequestHeaders.Authorization = new("Basic", "YWRtaW46YWRtaW4=");
        await basic.GetAsync("/api/admin/session").ProblemAsync(HttpStatusCode.Unauthorized, SessionErrors.Required);
        await server.Client("not.signed").GetAsync("/api/admin/session").ProblemAsync(HttpStatusCode.Unauthorized, SessionErrors.Invalid);
        await server.Client(admin + "x").GetAsync("/api/admin/session").ProblemAsync(HttpStatusCode.Unauthorized, SessionErrors.Invalid);

        Assert.Equal(HttpStatusCode.NoContent, (await server.Client(admin).DeleteAsync(reset)).StatusCode);
    }

    [Fact]
    public async Task Resetting_the_admin_pin_from_the_desktop_ends_every_admin_session()
    {
        var token = await AdminTokenAsync();

        await server.Service<SessionService>().ResetAdminPinAsync();

        await server.Client(token).GetAsync("/api/admin/session").ProblemAsync(HttpStatusCode.Unauthorized, SessionErrors.Ended);
        Assert.False(await IsSetAsync(server.Client(), "/api/admin/pin"));
        Assert.Null(server.Store.Settings.AdminPinHash);

        // The next browser sets a new PIN; the old token stays invalid even if the same PIN is chosen again
        var next = await server.Client().TokenAsync("/api/admin/pin", AdminPin);
        Assert.Equal(HttpStatusCode.NoContent, (await server.Client(next).GetAsync("/api/admin/session")).StatusCode);
        await server.Client(token).GetAsync("/api/admin/session").ProblemAsync(HttpStatusCode.Unauthorized, SessionErrors.Ended);
    }

    [Fact]
    public async Task Wrong_pins_lock_out_for_a_minute()
    {
        await AdminTokenAsync();
        var browser = server.Client();
        for (var left = PinAttempts.MaxAttempts - 1; left > 0; left--)
        {
            var wrong = await browser.PostAsJsonAsync("/api/admin/sign-in", new { pin = "000000" }).ProblemAsync(HttpStatusCode.BadRequest, "pin.wrong");
            Assert.Equal(left, wrong.GetProperty("attemptsLeft").GetInt32());
        }

        var locked = await browser.PostAsJsonAsync("/api/admin/sign-in", new { pin = "000000" });
        Assert.Equal(60, (await locked.ProblemAsync(HttpStatusCode.TooManyRequests, "pin.locked")).GetProperty("retryAfterSeconds").GetInt32());
        Assert.Equal(TimeSpan.FromSeconds(60), locked.Headers.RetryAfter!.Delta);

        // Even the right PIN waits for the end of the lockout
        server.Time.Advance(TimeSpan.FromSeconds(30.5));
        var waiting = await browser.PostAsJsonAsync("/api/admin/sign-in", new { pin = AdminPin }).ProblemAsync(HttpStatusCode.TooManyRequests, "pin.locked");
        Assert.Equal(30, waiting.GetProperty("retryAfterSeconds").GetInt32());

        server.Time.Advance(TimeSpan.FromSeconds(30));
        await browser.TokenAsync("/api/admin/sign-in", AdminPin);

        // A sign in starts the count again
        var again = await browser.PostAsJsonAsync("/api/admin/sign-in", new { pin = "000000" }).ProblemAsync(HttpStatusCode.BadRequest, "pin.wrong");
        Assert.Equal(PinAttempts.MaxAttempts - 1, again.GetProperty("attemptsLeft").GetInt32());
    }

    // ----- Referee -----

    [Fact]
    public async Task The_first_phone_opening_the_referee_link_sets_the_pin()
    {
        var phone = server.Client();
        Assert.False(await IsSetAsync(phone, $"{Referee}/pin"));
        await phone.PostAsJsonAsync($"{Referee}/sign-in", new { pin = "999999" }).ProblemAsync(HttpStatusCode.BadRequest, "pin.notSet");
        await phone.PostAsJsonAsync($"{Referee}/pin", new { pin = "99999a" }).ProblemAsync(HttpStatusCode.BadRequest, "pin.invalid");

        var token = await phone.TokenAsync($"{Referee}/pin", "999999");

        Assert.True(await IsSetAsync(phone, $"{Referee}/pin"));
        Assert.Equal(HttpStatusCode.NoContent, (await server.Client(token).GetAsync($"{Referee}/session")).StatusCode);
        await server.Client().PostAsJsonAsync($"{Referee}/pin", new { pin = "888888" }).ProblemAsync(HttpStatusCode.BadRequest, "pin.alreadySet");
        Assert.True(Pin.Verify("999999", server.Store.Events.Find(ev.Id)!.RefereePinHash));
    }

    [Fact]
    public async Task Signing_in_on_a_second_phone_signs_out_the_first()
    {
        var first = await server.Client().TokenAsync($"{Referee}/pin", "999999");
        var second = await server.Client().TokenAsync($"{Referee}/sign-in", "999999");

        await server.Client(first).GetAsync($"{Referee}/session").ProblemAsync(HttpStatusCode.Unauthorized, SessionErrors.Revoked);
        Assert.Equal(HttpStatusCode.NoContent, (await server.Client(second).GetAsync($"{Referee}/session")).StatusCode);

        // "Sign in again" on the first phone takes the role back
        var again = await server.Client().TokenAsync($"{Referee}/sign-in", "999999");
        await server.Client(second).GetAsync($"{Referee}/session").ProblemAsync(HttpStatusCode.Unauthorized, SessionErrors.Revoked);
        Assert.Equal(HttpStatusCode.NoContent, (await server.Client(again).GetAsync($"{Referee}/session")).StatusCode);

        // The same for teams, each team on its own
        var orange1 = await server.Client().TokenAsync($"{TeamUrl(Orange)}/sign-in", OrangePin);
        var blue = await server.Client().TokenAsync($"{TeamUrl(Blue)}/sign-in", "222222");
        var orange2 = await server.Client().TokenAsync($"{TeamUrl(Orange)}/sign-in", OrangePin);
        await server.Client(orange1).GetAsync(TeamSession).ProblemAsync(HttpStatusCode.Unauthorized, SessionErrors.Revoked);
        Assert.Equal(Orange.Id, (await server.Client(orange2).GetFromJsonAsync<JsonElement>(TeamSession)).GetProperty("teamId").GetGuid());
        Assert.Equal(Blue.Id, (await server.Client(blue).GetFromJsonAsync<JsonElement>(TeamSession)).GetProperty("teamId").GetGuid());
    }

    [Fact]
    public async Task Signing_in_again_on_the_same_phone_keeps_its_session()
    {
        var admin = await AdminTokenAsync();
        var phone = Guid.NewGuid();
        var other = Guid.NewGuid();
        var set = await PostTokenAsync($"{Referee}/pin", "999999", phone);

        // A double tap: both answers are the same session, whichever arrives last
        var taps = await Task.WhenAll(PostTokenAsync($"{Referee}/sign-in", "999999", phone), PostTokenAsync($"{Referee}/sign-in", "999999", phone));
        foreach (var token in taps.Append(set))
            Assert.Equal(HttpStatusCode.NoContent, (await server.Client(token).GetAsync($"{Referee}/session")).StatusCode);

        // Another phone still takes over, and back
        var taken = await PostTokenAsync($"{Referee}/sign-in", "999999", other);
        await server.Client(set).GetAsync($"{Referee}/session").ProblemAsync(HttpStatusCode.Unauthorized, SessionErrors.Revoked);
        await PostTokenAsync($"{Referee}/sign-in", "999999", phone);
        await server.Client(taken).GetAsync($"{Referee}/session").ProblemAsync(HttpStatusCode.Unauthorized, SessionErrors.Revoked);
        Assert.Equal(HttpStatusCode.NoContent, (await server.Client(set).GetAsync($"{Referee}/session")).StatusCode);

        // The same for teams
        var team = await PostTokenAsync($"{TeamUrl(Orange)}/sign-in", OrangePin, phone);
        await PostTokenAsync($"{TeamUrl(Orange)}/sign-in", OrangePin, phone);
        Assert.Equal(HttpStatusCode.OK, (await server.Client(team).GetAsync(TeamSession)).StatusCode);
        await server.Client(admin).DeleteAsync($"/api/admin/events/{ev.Id}/teams/{Orange.Id}/pin");
        var reset = await PostTokenAsync($"{TeamUrl(Orange)}/pin", "123456", phone);
        Assert.Equal(HttpStatusCode.OK, (await server.Client(reset).GetAsync(TeamSession)).StatusCode);
    }

    private Task<string> PostTokenAsync(string url, string pin, Guid deviceId) =>
        server.Client().TokenAsync(url, new { pin, deviceId });

    [Fact]
    public async Task Setting_the_pin_again_from_the_same_phone_keeps_its_session()
    {
        var admin = await AdminTokenAsync();
        var phone = Guid.NewGuid();
        var other = Guid.NewGuid();

        // A double tap on "Set PIN", then a retry after a lost answer: every answer is the session of the phone
        var taps = await Task.WhenAll(PostTokenAsync($"{Referee}/pin", "999999", phone), PostTokenAsync($"{Referee}/pin", "999999", phone));
        var retry = await PostTokenAsync($"{Referee}/pin", "999999", phone);
        foreach (var token in taps.Append(retry))
            Assert.Equal(HttpStatusCode.NoContent, (await server.Client(token).GetAsync($"{Referee}/session")).StatusCode);
        Assert.True(Pin.Verify("999999", server.Store.Events.Find(ev.Id)!.RefereePinHash));

        // Not for another phone, another PIN, or a phone without a device id
        await server.Client().PostAsJsonAsync($"{Referee}/pin", new { pin = "999999", deviceId = other }).ProblemAsync(HttpStatusCode.BadRequest, "pin.alreadySet");
        await server.Client().PostAsJsonAsync($"{Referee}/pin", new { pin = "888888", deviceId = phone }).ProblemAsync(HttpStatusCode.BadRequest, "pin.alreadySet");
        await server.Client().PostAsJsonAsync($"{Referee}/pin", new { pin = "999999" }).ProblemAsync(HttpStatusCode.BadRequest, "pin.alreadySet");

        // Once another phone signed in, the first one has to sign in like any other
        await PostTokenAsync($"{Referee}/sign-in", "999999", other);
        await server.Client().PostAsJsonAsync($"{Referee}/pin", new { pin = "999999", deviceId = phone }).ProblemAsync(HttpStatusCode.BadRequest, "pin.alreadySet");

        // A team whose PIN came with it, which no phone signed in to yet
        await server.Client().PostAsJsonAsync($"{TeamUrl(Blue)}/pin", new { pin = "222222", deviceId = phone }).ProblemAsync(HttpStatusCode.BadRequest, "pin.alreadySet");

        // The same for a team setting its new PIN after a reset
        await server.Client(admin).DeleteAsync($"/api/admin/events/{ev.Id}/teams/{Orange.Id}/pin");
        await PostTokenAsync($"{TeamUrl(Orange)}/pin", "123456", phone);
        var again = await PostTokenAsync($"{TeamUrl(Orange)}/pin", "123456", phone);
        Assert.Equal(Orange.Id, (await server.Client(again).GetFromJsonAsync<JsonElement>(TeamSession)).GetProperty("teamId").GetGuid());
    }

    /// <summary>Holds the event's lock with a long command until the returned function is called, which ends it after <paramref name="change"/>.</summary>
    private async Task<Func<Task>> HoldEventAsync(Action<GameEvent>? change = null)
    {
        var entered = new TaskCompletionSource();
        var release = new TaskCompletionSource();
        var command = Task.Run(() => server.UpdateEventAsync(ev.Id, e =>
        {
            entered.SetResult();
            release.Task.Wait();
            change?.Invoke(e);
            return true;
        }));
        await entered.Task;
        return async () =>
        {
            release.SetResult();
            await command;
        };
    }

    [Fact]
    public async Task Wrong_pins_are_checked_without_holding_up_the_event()
    {
        var release = await HoldEventAsync();

        // The event is busy with another command, the wrong PIN is answered anyway
        var wrong = server.Client().PostAsJsonAsync($"{TeamUrl(Orange)}/sign-in", new { pin = "000000" });
        await wrong.WaitAsync(TimeSpan.FromSeconds(10)).ProblemAsync(HttpStatusCode.BadRequest, "pin.wrong");

        await release();
    }

    [Fact]
    public async Task Sign_ins_waiting_for_others_being_checked_retry_shortly_instead_of_a_lockout()
    {
        var sessions = server.Service<SessionService>();
        var release = await HoldEventAsync();

        // Five phones with the right PIN at once: their PINs are checked, and they wait for the event
        var phones = Enumerable.Range(0, PinAttempts.MaxAttempts).Select(_ => sessions.SignInTeamAsync(ev.Id, Orange.Id, OrangePin, Guid.NewGuid())).ToList();

        // A sixth one is told to try again in a second, not that there were too many wrong PINs
        var busy = await server.Client().PostAsJsonAsync($"{TeamUrl(Orange)}/sign-in", new { pin = OrangePin });
        Assert.Equal(1, (await busy.ProblemAsync(HttpStatusCode.TooManyRequests, "pin.busy")).GetProperty("retryAfterSeconds").GetInt32());
        Assert.Equal(TimeSpan.FromSeconds(1), busy.Headers.RetryAfter!.Delta);

        await release();
        Assert.All(await Task.WhenAll(phones), result => Assert.NotNull(result.Token));
        await server.Client().TokenAsync($"{TeamUrl(Orange)}/sign-in", OrangePin);
    }

    [Fact]
    public async Task A_pin_changed_while_a_sign_in_waits_for_the_event_makes_it_wrong()
    {
        // The organizer reset the PIN and a phone set a new one, while the old PIN was being checked
        var release = await HoldEventAsync(e => e.Team(Orange.Id).PinHash = Pin.Hash("123456"));
        var signIn = server.Service<SessionService>().SignInTeamAsync(ev.Id, Orange.Id, OrangePin, Guid.NewGuid());

        await release();

        var result = await signIn;
        Assert.Null(result.Token);
        Assert.Equal(PinAttempts.MaxAttempts - 1, result.AttemptsLeft);
        Assert.Null(server.Store.Events.Find(ev.Id)!.Team(Orange.Id).SessionId);
    }

    [Fact]
    public async Task The_organizer_resets_the_referee_pin_and_the_next_phone_sets_a_new_one()
    {
        var admin = await AdminTokenAsync();
        var referee = await server.Client().TokenAsync($"{Referee}/pin", "999999");
        for (var i = 0; i < PinAttempts.MaxAttempts; i++) await server.Client().PostAsJsonAsync($"{Referee}/sign-in", new { pin = "000000" });

        Assert.Equal(HttpStatusCode.NoContent, (await server.Client(admin).DeleteAsync($"/api/admin/events/{ev.Id}/referee/pin")).StatusCode);

        await server.Client(referee).GetAsync($"{Referee}/session").ProblemAsync(HttpStatusCode.Unauthorized, SessionErrors.Ended);
        Assert.False(await IsSetAsync(server.Client(), $"{Referee}/pin"));
        await server.Client().PostAsJsonAsync($"{Referee}/sign-in", new { pin = "999999" }).ProblemAsync(HttpStatusCode.BadRequest, "pin.notSet");

        // The lockout of the old PIN does not hold up the new one
        await server.Client().TokenAsync($"{Referee}/pin", "777777");
        var next = await server.Client().TokenAsync($"{Referee}/sign-in", "777777");
        Assert.Equal(HttpStatusCode.NoContent, (await server.Client(next).GetAsync($"{Referee}/session")).StatusCode);
    }

    // ----- Teams -----

    [Fact]
    public async Task The_organizer_resets_a_team_pin_keeping_its_members()
    {
        var admin = await AdminTokenAsync();
        var orange = await server.Client().TokenAsync($"{TeamUrl(Orange)}/sign-in", OrangePin);
        var blue = await server.Client().TokenAsync($"{TeamUrl(Blue)}/sign-in", "222222");
        Assert.True(await IsSetAsync(server.Client(), $"{TeamUrl(Orange)}/pin"));
        await server.Client().PostAsJsonAsync($"{TeamUrl(Orange)}/pin", new { pin = "123456" }).ProblemAsync(HttpStatusCode.BadRequest, "pin.alreadySet");

        Assert.Equal(HttpStatusCode.NoContent, (await server.Client(admin).DeleteAsync($"/api/admin/events/{ev.Id}/teams/{Orange.Id}/pin")).StatusCode);

        await server.Client(orange).GetAsync(TeamSession).ProblemAsync(HttpStatusCode.Unauthorized, SessionErrors.Ended);
        Assert.Equal(HttpStatusCode.OK, (await server.Client(blue).GetAsync(TeamSession)).StatusCode);
        Assert.False(await IsSetAsync(server.Client(), $"{TeamUrl(Orange)}/pin"));
        await server.Client().PostAsJsonAsync($"{TeamUrl(Orange)}/sign-in", new { pin = OrangePin }).ProblemAsync(HttpStatusCode.BadRequest, "pin.notSet");

        var next = await server.Client().TokenAsync($"{TeamUrl(Orange)}/pin", "123456");
        Assert.Equal(Orange.Id, (await server.Client(next).GetFromJsonAsync<JsonElement>(TeamSession)).GetProperty("teamId").GetGuid());
        var stored = server.Store.Events.Find(ev.Id)!.Team(Orange.Id);
        Assert.Equal("Anna", Assert.Single(stored.Members).Name);
        Assert.True(Pin.Verify("123456", stored.PinHash));
    }

    [Fact]
    public async Task Lockouts_are_per_team_and_referee()
    {
        await server.Client().TokenAsync($"{Referee}/pin", "999999");
        for (var i = 0; i < PinAttempts.MaxAttempts; i++) await server.Client().PostAsJsonAsync($"{TeamUrl(Orange)}/sign-in", new { pin = "000000" });

        await server.Client().PostAsJsonAsync($"{TeamUrl(Orange)}/sign-in", new { pin = OrangePin }).ProblemAsync(HttpStatusCode.TooManyRequests, "pin.locked");
        await server.Client().TokenAsync($"{TeamUrl(Blue)}/sign-in", "222222");
        await server.Client().TokenAsync($"{Referee}/sign-in", "999999");

        // The PIN status says how long the lockout lasts, so a reloaded page counts it down too
        Assert.Equal(60, await RetryAfterAsync($"{TeamUrl(Orange)}/pin"));
        Assert.Null(await RetryAfterAsync($"{TeamUrl(Blue)}/pin"));
        Assert.Null(await RetryAfterAsync($"{Referee}/pin"));
        for (var i = 0; i < PinAttempts.MaxAttempts; i++) await server.Client().PostAsJsonAsync($"{Referee}/sign-in", new { pin = "000000" });
        server.Time.Advance(TimeSpan.FromSeconds(30.5));
        Assert.Equal(30, await RetryAfterAsync($"{TeamUrl(Orange)}/pin"));
        Assert.Equal(30, await RetryAfterAsync($"{Referee}/pin"));
        server.Time.Advance(TimeSpan.FromSeconds(30));
        Assert.Null(await RetryAfterAsync($"{TeamUrl(Orange)}/pin"));
    }

    private async Task<int?> RetryAfterAsync(string url) =>
        (await server.Client().GetFromJsonAsync<PinStatus>(url))!.RetryAfterSeconds;

    [Fact]
    public async Task A_session_only_works_for_its_own_role_and_event()
    {
        var team = await server.Client().TokenAsync($"{TeamUrl(Orange)}/sign-in", OrangePin);
        var referee = await server.Client().TokenAsync($"{Referee}/pin", "999999");
        var other = await server.AddEventAsync();
        await server.Client().TokenAsync($"/api/events/{other.Id}/referee/pin", "999999");

        await server.Client(team).GetAsync($"{Referee}/session").ProblemAsync(HttpStatusCode.Forbidden, SessionErrors.Forbidden);
        await server.Client(referee).GetAsync(TeamSession).ProblemAsync(HttpStatusCode.Forbidden, SessionErrors.Forbidden);
        await server.Client(referee).GetAsync($"/api/events/{other.Id}/referee/session").ProblemAsync(HttpStatusCode.Forbidden, SessionErrors.Forbidden);
        await server.Client(team).GetAsync($"/api/events/{other.Id}/team/session").ProblemAsync(HttpStatusCode.Forbidden, SessionErrors.Forbidden);

        // The event id of the route may be written in capitals
        Assert.Equal(HttpStatusCode.NoContent, (await server.Client(referee).GetAsync($"/api/events/{ev.Id.ToString().ToUpperInvariant()}/referee/session")).StatusCode);
    }

    [Fact]
    public async Task Removing_the_team_or_the_event_ends_its_sessions()
    {
        var orange = await server.Client().TokenAsync($"{TeamUrl(Orange)}/sign-in", OrangePin);
        var referee = await server.Client().TokenAsync($"{Referee}/pin", "999999");

        await server.UpdateEventAsync(ev.Id, e =>
        {
            e.RemoveTeam(Orange.Id);
            return true;
        });
        await server.Client(orange).GetAsync(TeamSession).ProblemAsync(HttpStatusCode.Unauthorized, SessionErrors.Ended);
        await server.Client().PostAsJsonAsync($"{TeamUrl(Orange)}/sign-in", new { pin = OrangePin }).ProblemAsync(HttpStatusCode.NotFound, "team.notFound");
        Assert.Equal(HttpStatusCode.NoContent, (await server.Client(referee).GetAsync($"{Referee}/session")).StatusCode);

        await server.UpdateEventAsync(ev.Id, e => e.IsActive = false);
        await server.Client(referee).GetAsync($"{Referee}/session").ProblemAsync(HttpStatusCode.Unauthorized, SessionErrors.Ended);
        await server.Client().GetAsync($"{Referee}/pin").ProblemAsync(HttpStatusCode.NotFound, "event.notFound");
    }

    [Fact]
    public async Task A_session_of_an_event_which_is_not_there_has_ended()
    {
        // An import replaces the events but keeps the session key: a phone may still hold a token of an older event
        var gone = Guid.NewGuid();
        var token = server.Service<SessionTokens>().Create(new Session(SessionRole.Referee, Guid.NewGuid().ToString(), gone));

        await server.Client(token).GetAsync($"/api/events/{gone}/referee/session").ProblemAsync(HttpStatusCode.Unauthorized, SessionErrors.Ended);
    }

    [Fact]
    public async Task Unknown_events_and_teams_are_not_found()
    {
        var admin = await AdminTokenAsync();
        var unknown = Guid.NewGuid();

        await server.Client().GetAsync($"/api/events/{unknown}/referee/pin").ProblemAsync(HttpStatusCode.NotFound, "event.notFound");
        await server.Client().PostAsJsonAsync($"/api/events/{unknown}/referee/sign-in", new { pin = "999999" }).ProblemAsync(HttpStatusCode.NotFound, "event.notFound");
        await server.Client().GetAsync($"/api/events/{ev.Id}/teams/{unknown}/pin").ProblemAsync(HttpStatusCode.NotFound, "team.notFound");
        await server.Client().PostAsJsonAsync($"/api/events/{ev.Id}/teams/{unknown}/pin", new { pin = "123456" }).ProblemAsync(HttpStatusCode.NotFound, "team.notFound");
        await server.Client(admin).DeleteAsync($"/api/admin/events/{unknown}/referee/pin").ProblemAsync(HttpStatusCode.NotFound, "event.notFound");
    }

    [Fact]
    public async Task A_wrong_pin_does_not_write_the_event_file()
    {
        var file = new FileInfo(temp.PathOf($"data/events/{ev.Id}.json"));
        var written = file.LastWriteTimeUtc;

        await server.Client().PostAsJsonAsync($"{TeamUrl(Orange)}/sign-in", new { pin = "000000" }).ProblemAsync(HttpStatusCode.BadRequest, "pin.wrong");
        file.Refresh();
        Assert.Equal(written, file.LastWriteTimeUtc);

        // The sign in itself is saved, so it survives a restart
        await server.Client().TokenAsync($"{TeamUrl(Orange)}/sign-in", OrangePin);
        file.Refresh();
        Assert.NotEqual(written, file.LastWriteTimeUtc);
    }

    [Fact]
    public async Task Phones_stay_signed_in_after_a_restart()
    {
        var admin = await AdminTokenAsync();
        var team = await server.Client().TokenAsync($"{TeamUrl(Orange)}/sign-in", OrangePin);
        var referee = await server.Client().TokenAsync($"{Referee}/pin", "999999");
        await server.DisposeAsync();

        server = new GameboardServer(temp);

        Assert.Equal(HttpStatusCode.NoContent, (await server.Client(admin).GetAsync("/api/admin/session")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await server.Client(team).GetAsync(TeamSession)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await server.Client(referee).GetAsync($"{Referee}/session")).StatusCode);
    }

    [Fact]
    public async Task A_team_created_on_a_phone_is_signed_in_on_it()
    {
        var sessions = server.Service<SessionService>();

        var token = await server.UpdateEventAsync(ev.Id, e =>
        {
            e.MaxTeams = 3;
            var team = e.CreateTeam("Team Green", "#3DFF8A", Pin.Hash("333333"));
            return sessions.StartSession(e, team);
        });

        var green = server.Store.Events.Find(ev.Id)!.Teams.Single(t => t.Name == "Team Green");
        Assert.Equal(green.Id, (await server.Client(token).GetFromJsonAsync<JsonElement>(TeamSession)).GetProperty("teamId").GetGuid());
    }
}
