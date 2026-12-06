using Gameboard.Domain.Events;
using Gameboard.Server.Events;
using Gameboard.Server.Live;
using Gameboard.Server.Security;
using Gameboard.Server.Storage;

namespace Gameboard.Server.Api;

/// <summary>
/// The referee phone's commands (<c>/api/events/{eventId}/referee</c>, referee session of the event). Each answers
/// 204; the phones and screens see the result in the next live view.
/// </summary>
public static class RefereeEndpoints
{
    public static void MapRefereeEndpoints(this IEndpointRouteBuilder app)
    {
        var referee = app.MapGroup("/api/events/{eventId:guid}/referee").RequireAuthorization(SessionPolicies.Referee);

        referee.MapGet("/view", (Guid eventId, EventService events, TimeProvider time) =>
            EventViews.Build(events.Get(eventId), events.Revision(eventId), ViewRole.Referee, null, time.GetUtcNow()));

        // ----- Teams before the first match -----
        referee.MapPut("/teams/{teamId:guid}/approval", (Guid eventId, Guid teamId, ApprovalRequest request, EventCommands commands) =>
            commands.RunAsync(eventId, (ev, _) => ev.ApproveTeam(teamId, request.Approved)));
        referee.MapDelete("/teams/{teamId:guid}", (Guid eventId, Guid teamId, EventCommands commands) =>
            commands.RunAsync(eventId, (ev, _) => ev.RemoveTeam(teamId)));

        // ----- Starting matches -----
        referee.MapPost("/match/start", (Guid eventId, EventCommands commands) =>
            commands.RunAsync(eventId, (ev, now) => ev.StartMatch(now)));
        referee.MapPut("/match/start-at-schedule", (Guid eventId, ScheduleRequest request, EventCommands commands) =>
            commands.RunAsync(eventId, (ev, now) => ev.SetStartAtSchedule(request.On, now)));

        // ----- During the match -----
        referee.MapPost("/match/time", (Guid eventId, SecondsRequest request, EventCommands commands) =>
            commands.RunAsync(eventId, (ev, now) => ev.ChangeTime(TimeSpan.FromSeconds(request.Seconds), now)));
        referee.MapPost("/match/break", (Guid eventId, SecondsRequest request, EventCommands commands) =>
            commands.RunAsync(eventId, (ev, now) => ev.RequestBreak(TimeSpan.FromSeconds(request.Seconds), now)));
        referee.MapDelete("/match/break", (Guid eventId, EventCommands commands) =>
            commands.RunAsync(eventId, (ev, now) => ev.CancelBreak(now)));
        referee.MapPost("/break/adjust", (Guid eventId, SecondsRequest request, EventCommands commands) =>
            commands.RunAsync(eventId, (ev, now) => ev.AdjustBreak(TimeSpan.FromSeconds(request.Seconds), now)));
        referee.MapPut("/claims/{entryId:guid}", (Guid eventId, Guid entryId, DecisionRequest request, EventCommands commands) =>
            commands.RunAsync(eventId, (ev, now) => ev.DecideClaim(entryId, request.Approve, now)));
        referee.MapDelete("/claims/{entryId:guid}", (Guid eventId, Guid entryId, EventCommands commands) =>
            commands.RunAsync(eventId, (ev, _) => ev.UndoDecision(entryId)));
        referee.MapPost("/match/keep-playing", (Guid eventId, EventCommands commands) =>
            commands.RunAsync(eventId, (ev, _) => ev.DismissFinishPrompt()));

        // ----- Ending -----
        referee.MapPost("/match/end", (Guid eventId, EndRequest request, EventCommands commands) =>
            commands.RunAsync(eventId, (ev, now) =>
            {
                // The time running out is the ticker's
                if (request.Reason == EndReason.TimeUp) throw EventCommands.Invalid("The referee ends a match with the reason referee or allFinished.");
                ev.EndMatch(request.Reason, now);
            }));
        referee.MapPost("/match/resume", (Guid eventId, ResumeRequest request, EventCommands commands) =>
            commands.RunAsync(eventId, (ev, now) => ev.ResumeMatch(TimeSpan.FromSeconds(request.AddSeconds), now)));
        referee.MapPost("/match/abandon", (Guid eventId, EventCommands commands) =>
            commands.RunAsync(eventId, (ev, now) => ev.AbandonMatch(now)));
        referee.MapPost("/match/certify", (Guid eventId, CertifyRequest request, EventCommands commands) =>
            commands.RunAsync(eventId, (ev, now) => ev.Certify(request.Adjustments ?? [], now)));

        // ----- Agenda and finish -----
        referee.MapPost("/agenda", (Guid eventId, AgendaRequest request, EventCommands commands, DataStore store) =>
            commands.RunAsync(eventId, (ev, _) => AgendaChanges.Apply(ev, request, store)));
        referee.MapPost("/finish", (Guid eventId, EventCommands commands) =>
            commands.RunAsync(eventId, (ev, now) => ev.Finish(now)));
        referee.MapPost("/reveal", (Guid eventId, EventCommands commands) =>
            commands.RunAsync(eventId, (ev, now) => ev.RevealWinner(now)));
    }
}
