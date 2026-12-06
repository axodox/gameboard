using Gameboard.Server.Events;
using Gameboard.Server.Security;
using Microsoft.AspNetCore.SignalR;

namespace Gameboard.Server.Live;

/// <summary>
/// The live connection of the screens and phones (<see cref="Path"/>). A client calls <see cref="Join"/> after
/// connecting and again after every reconnect: it answers with the full view, then the client receives
/// <see cref="ViewMessage"/> with every new version, and <see cref="EndedMessage"/> if it has to stop following.
/// </summary>
/// <remarks>
/// Team, referee and admin views need the session token: <c>access_token</c> in the query string (WebSockets cannot
/// send headers; the SignalR client's <c>accessTokenFactory</c> does this) or <c>Authorization: Bearer</c>.
/// </remarks>
public sealed class EventHub(EventService events, LiveUpdates live, SessionCheck sessions, TimeProvider time) : Hub
{
    public const string Path = "/hubs/events";

    /// <summary>Sent with an <see cref="EventView"/>.</summary>
    public const string ViewMessage = "view";

    /// <summary>
    /// Sent with a code when the connection stops following its event: <c>session.revoked</c> ("Signed in on another
    /// phone"), <c>session.ended</c> (sign in from the start), or <c>event.notFound</c> (the event was removed).
    /// </summary>
    public const string EndedMessage = "ended";

    /// <summary>Follows an event in the view of <paramref name="role"/>, instead of what the connection followed before.</summary>
    public JoinResult Join(Guid eventId, ViewRole role)
    {
        live.Unsubscribe(Context.ConnectionId);
        // A removed event is not found whoever asks, as in the pushed updates (not "session ended" for its phones),
        // so the phones keep looking for it until the organizer restores it
        if (events.Find(eventId) is { IsActive: false }) return new JoinResult(null, EventService.NotFoundCode);
        Session? session = null;
        if (role != ViewRole.Screen)
        {
            (session, var error) = sessions.Read(Token());
            if (session is null) return new JoinResult(null, error);
            if (!Allows(session, role, eventId)) return new JoinResult(null, SessionErrors.Forbidden);
        }

        // Subscribed first, so a change made while the view is built is pushed afterwards
        live.Subscribe(Context.ConnectionId, new Subscription(eventId, role, session));
        try
        {
            return new JoinResult(EventViews.Current(events, eventId, role, session?.TeamId, time.GetUtcNow()), null);
        }
        catch (Domain.DomainException rejected)
        {
            live.Unsubscribe(Context.ConnectionId);
            return new JoinResult(null, rejected.Code);
        }
    }

    public override Task OnDisconnectedAsync(Exception? exception)
    {
        live.Unsubscribe(Context.ConnectionId);
        return base.OnDisconnectedAsync(exception);
    }

    private static bool Allows(Session session, ViewRole role, Guid eventId) => role switch
    {
        ViewRole.Admin => session.Role == SessionRole.Admin,
        // Referee and team sessions always name their event
        ViewRole.Referee => session.Role == SessionRole.Referee && session.EventId.GetValueOrDefault() == eventId,
        _ => session.Role == SessionRole.Team && session.EventId.GetValueOrDefault() == eventId
    };

    private string? Token()
    {
        var request = Context.GetHttpContext()!.Request;
        return SessionCheck.BearerToken(request) ?? request.Query["access_token"];
    }
}
