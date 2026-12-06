using System.Security.Claims;
using Gameboard.Domain;
using Gameboard.Domain.Events;
using Gameboard.Server.Events;
using Gameboard.Server.Live;
using Gameboard.Server.Security;
using Gameboard.Server.Storage;

namespace Gameboard.Server.Api;

/// <summary>
/// The public event endpoints (the screen view, member photos, creating a team) and the team phone's commands
/// (<c>/api/events/{eventId}/team</c>, team session of the event: the team is the session's).
/// </summary>
public static class TeamEndpoints
{
    public static void MapTeamEndpoints(this IEndpointRouteBuilder app)
    {
        var ev = app.MapGroup("/api/events/{eventId:guid}");
        ev.MapGet("", (Guid eventId, EventService events, TimeProvider time) =>
            EventViews.Current(events, eventId, ViewRole.Screen, null, time.GetUtcNow()));
        ev.MapGet("/photos/{photoId:guid}.jpg", async (Guid eventId, Guid photoId, DataStore store, HttpContext http) =>
        {
            var photo = await store.Photos.ReadAsync(eventId, photoId) ?? throw new DomainException("photo.notFound", "No such photo.");
            // Photo files never change (a new photo gets a new name); archiving deletes them, so they are not kept for long
            http.Response.Headers.CacheControl = "private, max-age=3600";
            return Results.File(photo, "image/jpeg");
        });
        ev.MapPost("/teams", CreateTeamAsync);

        var team = ev.MapGroup("/team").RequireAuthorization(SessionPolicies.Team);
        team.MapGet("/view", (Guid eventId, ClaimsPrincipal user, EventService events, TimeProvider time) =>
            EventViews.Current(events, eventId, ViewRole.Team, TeamOf(user), time.GetUtcNow()));
        team.MapPut("/members", SaveMembersAsync);

        // Scoring names the match the phone scored in, so a command it queued while offline never lands in the next match
        var match = team.MapGroup("/matches/{matchId:guid}");
        match.MapPost("/scores", (Guid eventId, Guid matchId, ScoreRequest request, ClaimsPrincipal user, EventCommands commands) =>
            commands.RunAsync(eventId, (ev, now) => ev.AddScore(matchId, request.EntryId, TeamOf(user), request.RuleId, request.MemberId, now)));
        match.MapPost("/rules/{ruleId:guid}/remove-last", (Guid eventId, Guid matchId, Guid ruleId, ClaimsPrincipal user, EventCommands commands) =>
            commands.RunAsync(eventId, (ev, now) => ev.RemoveScore(matchId, TeamOf(user), ruleId, now)));
        match.MapPost("/claims", (Guid eventId, Guid matchId, ClaimRequest request, ClaimsPrincipal user, EventCommands commands) =>
            commands.RunAsync(eventId, (ev, now) => ev.ReportObjective(matchId, request.EntryId, TeamOf(user), request.RuleId, now)));
        match.MapDelete("/claims/{ruleId:guid}", (Guid eventId, Guid matchId, Guid ruleId, ClaimsPrincipal user, EventCommands commands) =>
            commands.RunAsync(eventId, (ev, now) => ev.CancelReport(matchId, TeamOf(user), ruleId, now)));
    }

    private static Guid TeamOf(ClaimsPrincipal user) => user.Session()!.TeamId!.Value;

    /// <summary>
    /// "Create team" (slide): the team with its PIN and members, signed in on this phone. Registration must be open
    /// and a slot free.
    /// </summary>
    private static async Task<CreateTeamResponse> CreateTeamAsync(
        Guid eventId, CreateTeamRequest request, EventCommands commands, EventService events, SessionService sessions, MemberPhotos photos)
    {
        events.Get(eventId);
        var hash = Pin.Hash(request.Pin);
        var members = request.Members ?? [];
        var pictures = await photos.SaveAsync(eventId, members);
        try
        {
            return await commands.RunWithResultAsync(eventId, (ev, _) =>
            {
                var team = ev.CreateTeam(request.Name, request.Color, hash);
                foreach (var member in members) Add(ev, team.Id, member, pictures);
                ev.CheckMembers(team.Id);
                return new CreateTeamResponse(team.Id, sessions.StartSession(ev, team, request.DeviceId));
            });
        }
        finally
        {
            // New photos of a rejected (or repeated) request are not used
            await photos.DeleteUnusedAsync(eventId, pictures.Values, events.Find(eventId));
        }
    }

    /// <summary>
    /// Saves the team edit draft: adds the new members, deletes the missing ones (before the first match), renames,
    /// changes photos, switches members on / off and sets the order. All of it or nothing.
    /// </summary>
    private static async Task<IResult> SaveMembersAsync(
        Guid eventId, TeamDraft draft, ClaimsPrincipal user, EventCommands commands, EventService events, MemberPhotos photos)
    {
        var teamId = TeamOf(user);
        var before = MemberPhotos.InUse(events.Get(eventId));
        var pictures = await photos.SaveAsync(eventId, draft.Members);
        try
        {
            return await commands.RunAsync(eventId, (ev, now) => Apply(ev, teamId, draft, pictures, now));
        }
        finally
        {
            await photos.DeleteUnusedAsync(eventId, before.Concat(pictures.Values), events.Find(eventId));
        }
    }

    private static void Apply(GameEvent ev, Guid teamId, TeamDraft draft, Dictionary<Guid, string> pictures, DateTimeOffset now)
    {
        var team = ev.Team(teamId);
        var order = draft.Members.Select(m => m.Id).ToList();
        if (order.Distinct().Count() != order.Count) throw new DomainException("member.orderInvalid", "A member is listed twice.");

        foreach (var removed in team.Members.Where(m => !order.Contains(m.Id)).ToList()) ev.DeleteMember(teamId, removed.Id);
        foreach (var member in draft.Members)
        {
            if (team.Members.FirstOrDefault(m => m.Id == member.Id) is not { } stored)
            {
                Add(ev, teamId, member, pictures);
                continue;
            }
            var picture = pictures.GetValueOrDefault(member.Id) ?? (member.RemovePhoto ? null : stored.Picture);
            if (member.Name.Trim() != stored.Name || picture != stored.Picture || member.PhotoConsent != stored.PhotoConsent)
                ev.UpdateMember(teamId, member.Id, member.Name, picture, member.PhotoConsent);
            if (member.IsActive != stored.IsActive) ev.SetMemberActive(teamId, member.Id, member.IsActive);
        }
        if (!team.Members.Select(m => m.Id).SequenceEqual(order)) ev.ReorderMembers(teamId, order, now);
        ev.CheckMembers(teamId);
    }

    private static void Add(GameEvent ev, Guid teamId, MemberDraft member, Dictionary<Guid, string> pictures)
    {
        ev.AddMember(teamId, member.Name, pictures.GetValueOrDefault(member.Id), member.PhotoConsent, member.Id);
        if (!member.IsActive) ev.SetMemberActive(teamId, member.Id, false);
    }
}
