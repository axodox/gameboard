using System.Net;
using System.Net.Http.Json;
using Gameboard.Domain;
using Gameboard.Domain.Events;
using Gameboard.Server.Api;
using Gameboard.Server.Live;
using Gameboard.Server.Security;

namespace Gameboard.Server.Tests.Api;

/// <summary>Creating teams, the team setup and edit drafts with photos, and the referee's team approval.</summary>
public sealed class TeamApiTests : IAsyncLifetime
{
    private static readonly byte[] Jpeg = [0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46];

    private readonly TempFolder temp = new();
    private GameboardServer server = null!;
    private Guid eventId;

    private string Photos => $"data/photos/{eventId}";

    public async Task InitializeAsync()
    {
        server = new GameboardServer(temp);
        var ev = await server.AddEventAsync();
        // Room for two more teams
        await server.UpdateEventAsync(ev.Id, e =>
        {
            e.MaxTeams = 4;
            return e;
        });
        eventId = ev.Id;
    }

    public async Task DisposeAsync()
    {
        await server.DisposeAsync();
        temp.Dispose();
    }

    private static string Photo(byte[]? content = null) => "data:image/jpeg;base64," + Convert.ToBase64String(content ?? Jpeg);

    private Task<HttpResponseMessage> CreateAsync(object body, Guid? requestId = null)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, $"/api/events/{eventId}/teams") { Content = JsonContent.Create(body) };
        if (requestId is { } id) request.Headers.Add(EventCommands.RequestIdHeader, id.ToString());
        return server.Client().SendAsync(request);
    }

    [Fact]
    public async Task A_team_is_created_with_its_members_and_photos_and_signed_in()
    {
        await using var screen = await LiveClient.JoinAsync(server, eventId, ViewRole.Screen);
        var (fanni, gabor) = (Guid.NewGuid(), Guid.NewGuid());
        var request = Guid.NewGuid();
        var body = new
        {
            name = " Team Green ", color = "#36D399", pin = "333333", deviceId = Guid.NewGuid(),
            members = new object[]
            {
                new { id = fanni, name = "Fanni", photoConsent = true, photo = Photo() },
                new { id = gabor, name = "Gábor", isActive = false }
            }
        };

        // The slide sent twice (the answer was lost): one team, the same answer
        var created = await (await CreateAsync(body, request).OkAsync()).Content.ReadFromJsonAsync<CreateTeamResponse>();
        var again = await (await CreateAsync(body, request).OkAsync()).Content.ReadFromJsonAsync<CreateTeamResponse>();
        Assert.Equal(created, again);
        Assert.Single(temp.Files(Photos)); // the repeated request's photo is not kept

        var view = await screen.WaitForAsync(v => v.Teams.Count == 3);
        var green = view.Teams[2];
        Assert.Equal((created!.TeamId, "Team Green", "#36D399", false, true), (green.Id, green.Name, green.Color, green.IsApproved, green.IsPinSet));
        Assert.Equal([(fanni, true, true), (gabor, false, false)], green.Members.Select(m => (m.Id, m.IsActive, m.PhotoConsent)));
        var photo = await server.Client().GetAsync(green.Members[0].Photo).OkAsync();
        Assert.Equal("image/jpeg", photo.Content.Headers.ContentType!.MediaType);
        Assert.Equal(Jpeg, await photo.Content.ReadAsByteArrayAsync());
        Assert.Null(green.Members[1].Photo);

        // The phone is signed in to its team
        var phone = server.Client(created.Token);
        var teamView = await phone.GetFromJsonAsync<EventView>($"/api/events/{eventId}/team/view", DomainJson.Options);
        Assert.Equal(created.TeamId, teamView!.TeamId);
        Assert.Equal(created.TeamId, (await phone.GetFromJsonAsync<TeamSessionResponse>($"/api/events/{eventId}/team/session"))!.TeamId);

        // Taken names and colors, a full event
        await CreateAsync(new { name = "team green", color = "#8B7CFF", pin = "444444" }).ProblemAsync(HttpStatusCode.BadRequest, "team.nameTaken");
        await CreateAsync(new { name = "Team Purple", color = "#36d399", pin = "444444" }).ProblemAsync(HttpStatusCode.BadRequest, "team.colorTaken");
        await CreateAsync(new { name = "Team Purple", color = "purple", pin = "444444" }).ProblemAsync(HttpStatusCode.BadRequest, "team.colorInvalid");
        await CreateAsync(new { name = "Team Purple", color = "#8B7CFF", pin = "44" }).ProblemAsync(HttpStatusCode.BadRequest, "pin.invalid");
        await CreateAsync(new { name = "Team Purple", color = "#8B7CFF" }).ProblemAsync(HttpStatusCode.BadRequest, "pin.invalid");
        await CreateAsync(new { name = "Team Purple", color = "#8B7CFF", pin = "444444", members = new[] { new { id = Guid.NewGuid(), name = "Kata", photo = Photo() } } })
            .ProblemAsync(HttpStatusCode.BadRequest, "member.consent");
        Assert.Single(temp.Files(Photos)); // the rejected team's photo is not kept

        // A team needs a member; names fit on the screens
        var kata = new[] { new { id = Guid.NewGuid(), name = "Kata" } };
        await CreateAsync(new { name = "Team Purple", color = "#8B7CFF", pin = "444444" }).ProblemAsync(HttpStatusCode.BadRequest, "team.noMembers");
        await CreateAsync(new { name = "Team Purple", color = "#8B7CFF", pin = "444444", members = Array.Empty<object>() }).ProblemAsync(HttpStatusCode.BadRequest, "team.noMembers");
        await CreateAsync(new { name = new string('P', 41), color = "#8B7CFF", pin = "444444", members = kata }).ProblemAsync(HttpStatusCode.BadRequest, "name.tooLong");
        await CreateAsync(new { name = "Team Purple", color = "#8B7CFF", pin = "444444", members = new[] { new { id = Guid.NewGuid(), name = new string('K', 41) } } })
            .ProblemAsync(HttpStatusCode.BadRequest, "name.tooLong");
        await CreateAsync(new { name = new string('P', 40), color = "#8B7CFF", pin = "444444", members = kata }).OkAsync();
        await CreateAsync(new { name = "Team Red", color = "#FF0000", pin = "444444", members = kata }).ProblemAsync(HttpStatusCode.BadRequest, "registration.full");
        await server.Client().PostAsJsonAsync($"/api/events/{Guid.NewGuid()}/teams", new { name = "x", color = "#FF0000", pin = "444444" })
            .ProblemAsync(HttpStatusCode.NotFound, "event.notFound");
    }

    [Fact]
    public async Task Photos_must_be_small_jpeg_images()
    {
        object Member(string photo) => new { name = "Team Purple", color = "#8B7CFF", pin = "444444", members = new[] { new { id = Guid.NewGuid(), name = "Kata", photoConsent = true, photo } } };

        await CreateAsync(Member("not base64!")).ProblemAsync(HttpStatusCode.BadRequest, "photo.invalid");
        await CreateAsync(Member(Convert.ToBase64String("GIF89a"u8.ToArray()))).ProblemAsync(HttpStatusCode.BadRequest, "photo.invalid");
        await CreateAsync(Member(Photo([.. Jpeg, .. new byte[MemberPhotos.MaxBytes]]))).ProblemAsync(HttpStatusCode.BadRequest, "photo.tooLarge");
        Assert.Empty(temp.Files(Photos));
        await server.Client().GetAsync($"/api/events/{eventId}/photos/{Guid.NewGuid()}.jpg").ProblemAsync(HttpStatusCode.NotFound, "photo.notFound");

        // Plain base64 works as well as a data URL
        await CreateAsync(Member(Convert.ToBase64String(Jpeg))).OkAsync();
        Assert.Single(temp.Files(Photos));
    }

    [Fact]
    public async Task The_team_edit_draft_is_saved_at_once()
    {
        var token = await server.TeamTokenAsync(eventId, server.Store.Events.Find(eventId)!.Teams[0].Id, Steps.OrangePin);
        var phone = server.Client(token);
        await using var screen = await LiveClient.JoinAsync(server, eventId, ViewRole.Screen);
        var url = $"/api/events/{eventId}/team/members";
        var anna = server.Store.Events.Find(eventId)!.Teams[0].Members[0].Id;
        var (bence, csaba) = (Guid.NewGuid(), Guid.NewGuid());

        // Before the first match: add with photos, rename, reorder
        await phone.PutAsJsonAsync(url, new
        {
            members = new object[]
            {
                new { id = bence, name = "Bence", photoConsent = true, photo = Photo() },
                new { id = anna, name = "Anna K." },
                new { id = csaba, name = "Csaba", photoConsent = true, photo = Photo() }
            }
        }).OkAsync();
        var view = await screen.WaitForAsync(v => v.Teams[0].Members.Count == 3);
        Assert.Equal(["Bence", "Anna K.", "Csaba"], view.Teams[0].Members.Select(m => m.Name));
        Assert.Equal(2, temp.Files(Photos).Count);
        var bencePhoto = view.Teams[0].Members[0].Photo;

        // A new photo replaces the old file, a removed photo and a deleted member take theirs with them
        await phone.PutAsJsonAsync(url, new
        {
            members = new object[]
            {
                new { id = bence, name = "Bence", photoConsent = true, photo = Photo() },
                new { id = anna, name = "Anna K.", photoConsent = true, removePhoto = true }
            }
        }).OkAsync();
        view = await screen.WaitForAsync(v => v.Teams[0].Members.Count == 2);
        Assert.NotEqual(bencePhoto, view.Teams[0].Members[0].Photo);
        Assert.Single(temp.Files(Photos));

        // A member listed twice, unknown teams; a rejected draft changes nothing
        await phone.PutAsJsonAsync(url, new { members = new[] { new { id = bence, name = "Bence" }, new { id = bence, name = "Bence" } } })
            .ProblemAsync(HttpStatusCode.BadRequest, "member.orderInvalid");
        await phone.PutAsJsonAsync(url, new { members = new[] { new { id = bence, name = " " } } }).ProblemAsync(HttpStatusCode.BadRequest, "member.nameRequired");
        await phone.PutAsJsonAsync(url, new { members = new[] { new { id = bence, name = new string('B', 41) } } }).ProblemAsync(HttpStatusCode.BadRequest, "name.tooLong");
        await phone.PutAsJsonAsync(url, new { members = Array.Empty<object>() }).ProblemAsync(HttpStatusCode.BadRequest, "team.noMembers");
        Assert.Equal(2, server.Store.Events.Find(eventId)!.Teams[0].Members.Count);
        Assert.Single(temp.Files(Photos));
    }

    [Fact]
    public async Task Once_the_event_started_members_are_switched_off_and_added_but_not_deleted()
    {
        var ev = server.Store.Events.Find(eventId)!;
        var (orange, blue, anna) = (ev.Teams[0].Id, ev.Teams[1].Id, ev.Teams[0].Members[0].Id);
        var phone = server.Client(await server.TeamTokenAsync(eventId, orange, Steps.OrangePin));
        var referee = server.Client(await server.RefereeTokenAsync(eventId));
        var url = $"/api/events/{eventId}/team/members";
        var bence = Guid.NewGuid();
        await phone.PutAsJsonAsync(url, new { members = new[] { new { id = anna, name = "Anna" }, new { id = bence, name = "Bence" } } }).OkAsync();
        await referee.PutAsJsonAsync($"/api/events/{eventId}/referee/teams/{orange}/approval", new { approved = true }).OkAsync();
        await referee.PutAsJsonAsync($"/api/events/{eventId}/referee/teams/{blue}/approval", new { approved = true }).OkAsync();
        await referee.PostAsync($"/api/events/{eventId}/referee/match/start", null).OkAsync();

        // Switching off and adding at the end works during the match; deleting, renaming and reordering do not
        var csaba = Guid.NewGuid();
        await phone.PutAsJsonAsync(url, new
        {
            members = new object[] { new { id = anna, name = "Anna", isActive = false }, new { id = bence, name = "Bence" }, new { id = csaba, name = "Csaba" } }
        }).OkAsync();
        Assert.Equal([false, true, true], server.Store.Events.Find(eventId)!.Teams[0].Members.Select(m => m.IsActive));
        await phone.PutAsJsonAsync(url, new { members = new[] { new { id = bence, name = "Bence" }, new { id = csaba, name = "Csaba" } } })
            .ProblemAsync(HttpStatusCode.BadRequest, "member.locked");
        await phone.PutAsJsonAsync(url, new { members = new object[] { new { id = anna, name = "Anna", isActive = false }, new { id = bence, name = "Ben" }, new { id = csaba, name = "Csaba" } } })
            .ProblemAsync(HttpStatusCode.BadRequest, "member.locked");
        await phone.PutAsJsonAsync(url, new { members = new object[] { new { id = bence, name = "Bence" }, new { id = anna, name = "Anna", isActive = false }, new { id = csaba, name = "Csaba" } } })
            .ProblemAsync(HttpStatusCode.BadRequest, "member.orderLocked");
    }

    [Fact]
    public async Task The_first_match_needs_a_member_who_plays_in_every_team()
    {
        var ev = server.Store.Events.Find(eventId)!;
        var (orange, blue, anna) = (ev.Teams[0].Id, ev.Teams[1].Id, ev.Teams[0].Members[0].Id);
        var phone = server.Client(await server.TeamTokenAsync(eventId, orange, Steps.OrangePin));
        var refereeToken = await server.RefereeTokenAsync(eventId);
        var referee = server.Client(refereeToken);
        await using var live = await LiveClient.JoinAsync(server, eventId, ViewRole.Referee, refereeToken);
        await referee.PutAsJsonAsync($"/api/events/{eventId}/referee/teams/{orange}/approval", new { approved = true }).OkAsync();
        await referee.PutAsJsonAsync($"/api/events/{eventId}/referee/teams/{blue}/approval", new { approved = true }).OkAsync();

        // Team Orange's only member is switched off
        await phone.PutAsJsonAsync($"/api/events/{eventId}/team/members", new { members = new[] { new { id = anna, name = "Anna", isActive = false } } }).OkAsync();
        await live.WaitForAsync(v => v.Referee!.StartBlockedBy == "teams.noMembers");
        await referee.PostAsync($"/api/events/{eventId}/referee/match/start", null).ProblemAsync(HttpStatusCode.BadRequest, "teams.noMembers");

        await phone.PutAsJsonAsync($"/api/events/{eventId}/team/members", new { members = new[] { new { id = anna, name = "Anna" } } }).OkAsync();
        await live.WaitForAsync(v => v.Referee!.StartBlockedBy is null);
        await referee.PostAsync($"/api/events/{eventId}/referee/match/start", null).OkAsync();
    }

    [Fact]
    public async Task The_referee_removes_a_team_which_is_not_approved()
    {
        var ev = server.Store.Events.Find(eventId)!;
        var (orange, blue) = (ev.Teams[0].Id, ev.Teams[1].Id);
        var refereeToken = await server.RefereeTokenAsync(eventId);
        var referee = server.Client(refereeToken);
        var bluePhone = await server.TeamTokenAsync(eventId, blue, Steps.BluePin);
        await using var live = await LiveClient.JoinAsync(server, eventId, ViewRole.Team, bluePhone);
        Assert.Equal(ViewRole.Referee, (await referee.GetFromJsonAsync<EventView>($"/api/events/{eventId}/referee/view", DomainJson.Options))!.Role);

        await referee.PutAsJsonAsync($"/api/events/{eventId}/referee/teams/{blue}/approval", new { approved = true }).OkAsync();
        await referee.DeleteAsync($"/api/events/{eventId}/referee/teams/{blue}").ProblemAsync(HttpStatusCode.BadRequest, "team.approved");
        await referee.PutAsJsonAsync($"/api/events/{eventId}/referee/teams/{blue}/approval", new { approved = false }).OkAsync();
        await referee.DeleteAsync($"/api/events/{eventId}/referee/teams/{blue}").OkAsync();

        // Its phone is signed out, its slot is free
        Assert.Equal(SessionErrors.Ended, await live.WaitForEndAsync());
        await server.Client(bluePhone).GetAsync($"/api/events/{eventId}/team/view").ProblemAsync(HttpStatusCode.Unauthorized, SessionErrors.Ended);
        var view = (await server.Client().GetFromJsonAsync<EventView>($"/api/events/{eventId}", DomainJson.Options))!;
        Assert.Equal([orange], view.Teams.Select(t => t.Id));
        await referee.DeleteAsync($"/api/events/{eventId}/referee/teams/{blue}").ProblemAsync(HttpStatusCode.NotFound, "team.notFound");
        await referee.GetAsync($"/api/events/{Guid.NewGuid()}/referee/view").ProblemAsync(HttpStatusCode.Forbidden, SessionErrors.Forbidden);
    }
}
