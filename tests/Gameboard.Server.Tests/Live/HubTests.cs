using System.Net.Http.Json;
using Gameboard.Domain.Events;
using Gameboard.Server.Live;
using Gameboard.Server.Security;

namespace Gameboard.Server.Tests.Live;

/// <summary>Joining the live updates: who may see which view, snapshots, reconnects and sessions ending.</summary>
public sealed class HubTests : IAsyncLifetime
{
    private readonly TempFolder temp = new();
    private GameboardServer server = null!;
    private GameEvent ev = null!;

    private Team Orange => ev.Teams[0];
    private Team Blue => ev.Teams[1];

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

    [Fact]
    public async Task A_screen_joins_without_a_session_and_gets_the_public_view()
    {
        await using var screen = await LiveClient.ConnectAsync(server);

        var result = await screen.JoinAsync(ev.Id, ViewRole.Screen);

        var view = Assert.IsType<EventView>(result.View);
        Assert.Equal((ViewRole.Screen, EventPhase.BeforeEvent, "Friday team building"), (view.Role, view.Phase, view.Name));
        Assert.Equal(["Team Orange", "Team Blue"], view.Teams.Select(t => t.Name));
        Assert.Equal(["Anna"], view.Teams[0].Members.Select(m => m.Name));
        Assert.True(view.RegistrationOpen);
        Assert.Null(view.Referee);
        Assert.Null(view.Match);
        Assert.Equal(Sample.T0, view.ServerTime);
        Assert.Equal([AgendaKind.Match, AgendaKind.Break, AgendaKind.Match], view.Agenda.Select(i => i.Kind));
        Assert.Equal([1, 0, 2], view.Agenda.Select(i => i.Number));
    }

    [Fact]
    public async Task Phones_need_their_session_for_their_view()
    {
        var orange = await server.TeamTokenAsync(ev.Id, Orange.Id, Steps.OrangePin);
        var referee = await server.RefereeTokenAsync(ev.Id);
        var admin = await server.AdminTokenAsync();

        await using var team = await LiveClient.ConnectAsync(server, orange);
        var teamView = (await team.JoinAsync(ev.Id, ViewRole.Team)).View!;
        Assert.Equal((ViewRole.Team, Orange.Id), (teamView.Role, teamView.TeamId));

        await using var refereePhone = await LiveClient.ConnectAsync(server, referee, longPolling: true);
        var refereeView = (await refereePhone.JoinAsync(ev.Id, ViewRole.Referee)).View!;
        Assert.Equal("teams.notApproved", refereeView.Referee!.StartBlockedBy);

        await using var manage = await LiveClient.ConnectAsync(server, admin);
        Assert.Equal(ViewRole.Admin, (await manage.JoinAsync(ev.Id, ViewRole.Admin)).View!.Role);

        // Wrong roles, other events, no or broken tokens
        Assert.Equal(SessionErrors.Forbidden, (await team.JoinAsync(ev.Id, ViewRole.Referee)).Error);
        Assert.Equal(SessionErrors.Forbidden, (await team.JoinAsync(ev.Id, ViewRole.Admin)).Error);
        Assert.Equal(SessionErrors.Forbidden, (await refereePhone.JoinAsync(ev.Id, ViewRole.Team)).Error);
        Assert.Equal(SessionErrors.Forbidden, (await team.JoinAsync(Guid.NewGuid(), ViewRole.Team)).Error);
        Assert.Equal(SessionErrors.Forbidden, (await manage.JoinAsync(ev.Id, ViewRole.Referee)).Error);
        await using var anonymous = await LiveClient.ConnectAsync(server);
        Assert.Equal(SessionErrors.Required, (await anonymous.JoinAsync(ev.Id, ViewRole.Team)).Error);
        await using var forged = await LiveClient.ConnectAsync(server, "not.signed");
        Assert.Equal(SessionErrors.Invalid, (await forged.JoinAsync(ev.Id, ViewRole.Referee)).Error);
        Assert.Equal("event.notFound", (await anonymous.JoinAsync(Guid.NewGuid(), ViewRole.Screen)).Error);
        Assert.Equal("event.notFound", (await manage.JoinAsync(Guid.NewGuid(), ViewRole.Admin)).Error);

        // A connection which failed to join does not get updates of what it followed before
        var views = team.ViewCount + refereePhone.ViewCount;
        await using var screen = await LiveClient.JoinAsync(server, ev.Id, ViewRole.Screen);
        await server.Client(referee).PutAsJsonAsync($"/api/events/{ev.Id}/referee/teams/{Orange.Id}/approval", new { approved = true }).OkAsync();
        await screen.WaitForAsync(v => v.Teams[0].IsApproved);
        Assert.Equal(views, team.ViewCount + refereePhone.ViewCount);
    }

    [Fact]
    public async Task Every_change_is_pushed_with_a_higher_version_and_a_reconnect_gets_the_latest()
    {
        var referee = await server.RefereeTokenAsync(ev.Id);
        await using var screen = await LiveClient.JoinAsync(server, ev.Id, ViewRole.Screen);
        var first = screen.Latest!;

        await server.Client(referee).PutAsJsonAsync($"/api/events/{ev.Id}/referee/teams/{Orange.Id}/approval", new { approved = true }).OkAsync();
        var approved = await screen.WaitForAsync(v => v.Teams[0].IsApproved);
        Assert.True(approved.Version > first.Version);

        // A screen which was offline meanwhile joins again and gets the current state
        await server.Client(referee).PutAsJsonAsync($"/api/events/{ev.Id}/referee/teams/{Blue.Id}/approval", new { approved = true }).OkAsync();
        await using var reconnected = await LiveClient.ConnectAsync(server);
        var resync = (await reconnected.JoinAsync(ev.Id, ViewRole.Screen)).View!;
        Assert.True(resync.Teams.All(t => t.IsApproved));
    }

    [Fact]
    public async Task A_phone_signed_in_elsewhere_is_told_and_stops_getting_updates()
    {
        var first = await server.TeamTokenAsync(ev.Id, Orange.Id, Steps.OrangePin);
        await using var phone = await LiveClient.JoinAsync(server, ev.Id, ViewRole.Team, first);
        await using var screen = await LiveClient.JoinAsync(server, ev.Id, ViewRole.Screen);

        var second = await server.TeamTokenAsync(ev.Id, Orange.Id, Steps.OrangePin);

        Assert.Equal(SessionErrors.Revoked, await phone.WaitForEndAsync());
        // The new phone follows the team, the old one cannot join again
        await using var other = await LiveClient.JoinAsync(server, ev.Id, ViewRole.Team, second);
        Assert.Equal(SessionErrors.Revoked, (await phone.JoinAsync(ev.Id, ViewRole.Team)).Error);

        // A PIN reset by the organizer ends the session: sign in from the start
        var admin = await server.AdminTokenAsync();
        await server.Client(admin).DeleteAsync($"/api/admin/events/{ev.Id}/teams/{Orange.Id}/pin").OkAsync();
        Assert.Equal(SessionErrors.Ended, await other.WaitForEndAsync());
        Assert.Empty(screen.Ended);
        await screen.WaitForAsync(v => !v.Teams[0].IsPinSet);
    }

    [Fact]
    public async Task A_removed_event_is_not_found_by_every_view_until_it_is_restored()
    {
        var orange = await server.TeamTokenAsync(ev.Id, Orange.Id, Steps.OrangePin);
        var referee = await server.RefereeTokenAsync(ev.Id);
        var admin = await server.AdminTokenAsync();
        await using var phone = await LiveClient.JoinAsync(server, ev.Id, ViewRole.Team, orange);

        await server.Client(admin).DeleteAsync($"/api/admin/events/{ev.Id}").OkAsync();
        Assert.Equal("event.notFound", await phone.WaitForEndAsync());

        // Not "session ended": the sessions come back with the event
        Assert.Equal("event.notFound", (await phone.JoinAsync(ev.Id, ViewRole.Team)).Error);
        await using var refereePhone = await LiveClient.ConnectAsync(server, referee);
        Assert.Equal("event.notFound", (await refereePhone.JoinAsync(ev.Id, ViewRole.Referee)).Error);
        await using var screen = await LiveClient.ConnectAsync(server);
        Assert.Equal("event.notFound", (await screen.JoinAsync(ev.Id, ViewRole.Screen)).Error);

        await server.Client(admin).PostAsync($"/api/admin/events/{ev.Id}/restore", null).OkAsync();
        Assert.Equal(ViewRole.Team, (await phone.JoinAsync(ev.Id, ViewRole.Team)).View!.Role);
        Assert.Equal(ViewRole.Referee, (await refereePhone.JoinAsync(ev.Id, ViewRole.Referee)).View!.Role);
        Assert.NotNull((await screen.JoinAsync(ev.Id, ViewRole.Screen)).View);
    }

    [Fact]
    public async Task Joining_again_follows_the_new_view_only()
    {
        var referee = await server.RefereeTokenAsync(ev.Id);
        var other = await server.AddEventAsync();
        await using var screen = await LiveClient.JoinAsync(server, ev.Id, ViewRole.Screen);
        Assert.Equal(other.Id, (await screen.JoinAsync(other.Id, ViewRole.Screen)).View!.Id);

        await server.Client(referee).PutAsJsonAsync($"/api/events/{ev.Id}/referee/teams/{Orange.Id}/approval", new { approved = true }).OkAsync();
        await server.Client(await server.RefereeTokenAsync(other.Id))
            .PutAsJsonAsync($"/api/events/{other.Id}/referee/teams/{other.Teams[1].Id}/approval", new { approved = true }).OkAsync();

        var latest = await screen.WaitForAsync(v => v.Teams[1].IsApproved);
        Assert.Equal(other.Id, latest.Id);
        Assert.False(latest.Teams[0].IsApproved);
    }
}
