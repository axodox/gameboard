using System.Collections.Concurrent;
using System.Text.Json;
using Gameboard.Domain;
using Gameboard.Domain.Events;
using Gameboard.Server.Storage;

namespace Gameboard.Server.Events;

/// <summary>
/// Runs the commands of the started events, one at a time per event (a lock per event), and saves their changes.
/// </summary>
/// <remarks>
/// A command works on a copy of the event, which replaces the in-memory version once it is saved. So a rejected
/// command or a failed save changes nothing, and readers (sessions, snapshots) always see a complete version.
/// </remarks>
public sealed class EventService(DataStore store)
{
    private readonly ConcurrentDictionary<Guid, SemaphoreSlim> locks = new();

    /// <summary>The current version of an event (do not change it, use <see cref="UpdateAsync"/>).</summary>
    /// <exception cref="DomainException"><c>event.notFound</c>: there is no such event, or it was removed.</exception>
    public GameEvent Get(Guid id) =>
        store.Events.Find(id) is { IsActive: true } ev ? ev : throw new DomainException("event.notFound", "No such event.");

    /// <summary>
    /// Runs <paramref name="command"/> on a copy of the event under the event's lock, and saves the copy if the
    /// command changed it. If the command throws, nothing changes.
    /// </summary>
    public async Task<T> UpdateAsync<T>(Guid id, Func<GameEvent, T> command)
    {
        var gate = locks.GetOrAdd(id, _ => new SemaphoreSlim(1, 1));
        await gate.WaitAsync();
        try
        {
            var stored = JsonSerializer.SerializeToUtf8Bytes(Get(id), DomainJson.Options);
            var copy = JsonSerializer.Deserialize<GameEvent>(stored, DomainJson.Options)!;
            var result = command(copy);

            // Commands which change nothing (a phone signing in again, an entry sent twice) do not write the file
            if (!JsonSerializer.SerializeToUtf8Bytes(copy, DomainJson.Options).AsSpan().SequenceEqual(stored))
                await store.Events.SaveAsync(copy);
            return result;
        }
        finally
        {
            gate.Release();
        }
    }
}
