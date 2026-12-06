using System.Collections.Concurrent;
using System.Text.Json;
using Gameboard.Domain;
using Gameboard.Domain.Events;
using Gameboard.Server.Storage;

namespace Gameboard.Server.Events;

/// <summary>Receives every new version of an event (the live updates push it to the connected screens and phones).</summary>
public interface IEventPublisher
{
    /// <summary>
    /// Called under the event's lock, so versions arrive in order. It must return quickly: sending happens elsewhere.
    /// </summary>
    /// <param name="revision">Counts the saved changes of the event since the server started (see <see cref="EventService.Revision"/>).</param>
    void Publish(GameEvent ev, long revision);
}

/// <summary>
/// Runs the commands of the started events, one at a time per event (a lock per event), saves their changes and
/// publishes the new versions.
/// </summary>
/// <remarks>
/// A command works on a copy of the event, which replaces the in-memory version once it is saved. So a rejected
/// command or a failed save changes nothing, and readers (sessions, snapshots) always see a complete version.
/// Before each command the time based transitions due by now are applied (<see cref="GameEvent.Advance"/>).
/// </remarks>
public sealed class EventService(DataStore store, TimeProvider time, IEventPublisher publisher)
{
    /// <summary>How many request ids are remembered per event (see <see cref="UpdateAsync{T}(Guid, Func{GameEvent, DateTimeOffset, T}, Guid?)"/>).</summary>
    public const int RememberedRequests = 200;

    private readonly ConcurrentDictionary<Guid, EventState> states = new();

    /// <summary>The current version of an event (do not change it, use <see cref="UpdateAsync{T}(Guid, Func{GameEvent, T})"/>).</summary>
    /// <exception cref="DomainException"><c>event.notFound</c>: there is no such event, or it was removed.</exception>
    public GameEvent Get(Guid id) =>
        store.Events.Find(id) is { IsActive: true } ev ? ev : throw NotFound();

    /// <summary>The current version of an event, removed ones included; null if there is none.</summary>
    public GameEvent? Find(Guid id) => store.Events.Find(id);

    /// <summary>Every event, removed ones included.</summary>
    public IEnumerable<GameEvent> All => store.Events.All;

    /// <summary>
    /// The events whose state can still change with time (not removed, finished or archived): the ticker advances them.
    /// </summary>
    public IEnumerable<Guid> Live => store.Events.All
        .Where(ev => ev.IsActive && ev.FinishedAt is null && ev.ArchivedAt is null)
        .Select(ev => ev.Id);

    /// <summary>
    /// Counts the saved changes of the event since the server started. Views carry it, so a client can drop a view
    /// older than the one it has (the count starts again after a restart, when every client reconnects anyway).
    /// </summary>
    public long Revision(Guid id) => states.TryGetValue(id, out var state) ? Interlocked.Read(ref state.Revision) : 0;

    /// <summary>
    /// Runs <paramref name="command"/> on a copy of the event under the event's lock, and saves the copy if the
    /// command changed it. If the command throws, nothing changes.
    /// </summary>
    public Task<T> UpdateAsync<T>(Guid id, Func<GameEvent, T> command) => UpdateAsync(id, (ev, _) => command(ev));

    /// <summary>The same with the time of the command (the time based transitions are applied up to it first).</summary>
    /// <param name="requestId">
    /// An id the client gives the request (<c>X-Request-Id</c>). A request sent again with the same id (a retry after
    /// a lost answer, an offline phone sending its queue) is not run again: it gets the result of the first run, or
    /// the <see cref="DomainException"/> it was refused with. The last <see cref="RememberedRequests"/> ids per event are kept in memory. The result must not be null.
    /// </param>
    public Task<T> UpdateAsync<T>(Guid id, Func<GameEvent, DateTimeOffset, T> command, Guid? requestId = null) =>
        RunAsync(id, Get, command, requestId);

    /// <summary>Brings back a removed event (the organizer's "Restore").</summary>
    public Task RestoreAsync(Guid id) =>
        RunAsync(id, key => store.Events.Find(key) ?? throw NotFound(), (ev, _) =>
        {
            ev.Restore();
            return true;
        }, requestId: null);

    /// <summary>
    /// Saves a new event, unless one with its id exists already (a start sent twice): then that one is returned.
    /// </summary>
    public async Task<GameEvent> CreateAsync(GameEvent ev)
    {
        var state = State(ev.Id);
        await state.Gate.WaitAsync();
        try
        {
            if (store.Events.Find(ev.Id) is { } existing) return existing;
            await store.Events.SaveAsync(ev);
            Publish(state, ev, ev.Phase(time.GetUtcNow()));
            return ev;
        }
        finally
        {
            state.Gate.Release();
        }
    }

    private async Task<T> RunAsync<T>(Guid id, Func<Guid, GameEvent> find, Func<GameEvent, DateTimeOffset, T> command, Guid? requestId)
    {
        var state = State(id);
        await state.Gate.WaitAsync();
        try
        {
            // Looked up first: the first run may have removed the event. Request ids are per command (see
            // EventCommands), so the result is of the same command.
            if (requestId is { } repeated && state.Results.TryGetValue(repeated, out var earlier))
                return earlier is DomainException refused ? throw new DomainException(refused.Code, refused.Message) : (T)earlier;

            var current = find(id);
            var now = time.GetUtcNow();
            var stored = JsonSerializer.SerializeToUtf8Bytes(current, DomainJson.Options);
            var copy = JsonSerializer.Deserialize<GameEvent>(stored, DomainJson.Options)!;
            copy.Advance(now);
            T value;
            try
            {
                value = command(copy, now);
            }
            catch (DomainException rejected) when (requestId is { } refusedId)
            {
                // A retry gets the same answer, so it never runs a command which was refused when it was sent
                state.Remember(refusedId, rejected);
                throw;
            }

            // Commands which change nothing (a phone signing in again, an entry sent twice) do not write the file
            var changed = !JsonSerializer.SerializeToUtf8Bytes(copy, DomainJson.Options).AsSpan().SequenceEqual(stored);
            if (changed)
            {
                await store.Events.SaveAsync(copy);
                Interlocked.Increment(ref state.Revision);
            }
            if (requestId is { } first) state.Remember(first, value!);

            // A break starting or ending during a match changes the phase without a new fact: the screens need it too
            var latest = changed ? copy : current;
            var phase = latest.Phase(now);
            if (changed || phase != state.PublishedPhase) Publish(state, latest, phase);
            return value;
        }
        finally
        {
            state.Gate.Release();
        }
    }

    private void Publish(EventState state, GameEvent ev, EventPhase phase)
    {
        state.PublishedPhase = phase;
        publisher.Publish(ev, Interlocked.Read(ref state.Revision));
    }

    private EventState State(Guid id) => states.GetOrAdd(id, _ => new EventState());

    /// <summary>The code of a missing or removed event.</summary>
    public const string NotFoundCode = "event.notFound";

    private static DomainException NotFound() => new(NotFoundCode, "No such event.");

    /// <summary>The lock of an event and what is remembered about it in memory.</summary>
    private sealed class EventState
    {
        private readonly Queue<Guid> order = new();

        public SemaphoreSlim Gate { get; } = new(1, 1);

        /// <summary>Changed with <see cref="Interlocked"/>, so <see cref="EventService.Revision"/> reads it without the lock.</summary>
        public long Revision;

        /// <summary>The phase of the last published version (null before the first).</summary>
        public EventPhase? PublishedPhase { get; set; }

        /// <summary>The results (or the <see cref="DomainException"/>) of the last requests with an id, under the lock.</summary>
        public Dictionary<Guid, object> Results { get; } = [];

        public void Remember(Guid requestId, object result)
        {
            Results[requestId] = result;
            order.Enqueue(requestId);
            if (order.Count > RememberedRequests) Results.Remove(order.Dequeue());
        }
    }
}
