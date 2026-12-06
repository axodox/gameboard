using Gameboard.Domain.Events;
using Gameboard.Server.Events;
using Gameboard.Server.Security;
using Microsoft.AspNetCore.SignalR;

namespace Gameboard.Server.Live;

/// <summary>A live connection following an event.</summary>
/// <param name="Session">The session it joined with (team, referee and admin views), checked again on every change.</param>
public sealed record Subscription(Guid EventId, ViewRole Role, Session? Session);

/// <summary>
/// Pushes every new version of an event to the connections following it, each in the view of its role
/// (<see cref="EventHub.ViewMessage"/>). A connection whose session is no longer the current one (signed in on another
/// phone, PIN reset, team removed) gets <see cref="EventHub.EndedMessage"/> with the reason and is dropped; so does
/// every connection of a removed event.
/// </summary>
/// <remarks>
/// The views are built when the version is published, but every connection is sent to by its own loop, one message
/// at a time: a phone which does not take its updates (offline without the server knowing yet, a slow network) holds
/// up nobody else. Messages coming faster than a connection takes them replace the one waiting for it: every view is
/// complete, only the latest matters.
/// </remarks>
public sealed class LiveUpdates(IHubContext<EventHub> hub, SessionCheck sessions, TimeProvider time, ILogger<LiveUpdates> logger) : IEventPublisher
{
    private readonly Lock sync = new();
    private readonly Dictionary<string, Follower> followers = [];

    /// <summary>The connections following an event (screens, phones, admin pages): the devices the desktop app counts.</summary>
    public int Count
    {
        get
        {
            lock (sync) return followers.Count;
        }
    }

    public void Subscribe(string connectionId, Subscription subscription)
    {
        lock (sync) followers[connectionId] = new Follower(subscription);
    }

    public void Unsubscribe(string connectionId)
    {
        lock (sync) followers.Remove(connectionId);
    }

    public void Publish(GameEvent ev, long revision)
    {
        var now = time.GetUtcNow();
        var views = new Dictionary<(ViewRole, Guid?), EventView>();
        lock (sync)
        {
            foreach (var (connectionId, follower) in followers.Where(f => f.Value.Subscription.EventId == ev.Id).ToList())
            {
                var subscription = follower.Subscription;
                var error = !ev.IsActive ? EventService.NotFoundCode : subscription.Session is { } session ? sessions.Check(session) : null;
                if (error is not null)
                {
                    // The last message of the connection: it is not following the event any more
                    followers.Remove(connectionId);
                    Queue(connectionId, follower, EventHub.EndedMessage, error);
                    continue;
                }
                var key = (subscription.Role, subscription.Session?.TeamId);
                if (!views.TryGetValue(key, out var view))
                    views[key] = view = EventViews.Build(ev, revision, subscription.Role, subscription.Session?.TeamId, now);
                Queue(connectionId, follower, EventHub.ViewMessage, view);
            }
        }
    }

    /// <summary>Makes the message the next one of the connection, and starts its sender if it is idle. Under the lock.</summary>
    private void Queue(string connectionId, Follower follower, string method, object message)
    {
        follower.Waiting = (method, message);
        if (follower.Sending) return;
        follower.Sending = true;
        _ = Task.Run(() => SendAsync(connectionId, follower));
    }

    private async Task SendAsync(string connectionId, Follower follower)
    {
        while (true)
        {
            (string Method, object Message) next;
            lock (sync)
            {
                if (follower.Waiting is not { } waiting)
                {
                    follower.Sending = false;
                    return;
                }
                next = waiting;
                follower.Waiting = null;
            }
            try
            {
                await hub.Clients.Client(connectionId).SendAsync(next.Method, next.Message);
            }
            catch (Exception exception)
            {
                // A broken connection is dropped by SignalR, which unsubscribes it; until then it gets the next version
                logger.LogWarning(exception, "Could not send the update to connection {Connection}.", connectionId);
            }
        }
    }

    /// <summary>A connection following an event, and the message waiting to be sent to it (changed under the lock).</summary>
    private sealed class Follower(Subscription subscription)
    {
        public Subscription Subscription { get; } = subscription;
        public (string Method, object Message)? Waiting { get; set; }
        public bool Sending { get; set; }
    }
}
