using Gameboard.Server.Events;

namespace Gameboard.Server.Live;

/// <summary>
/// Applies the time based transitions (time up, hot seat rounds and spy swaps, breaks starting and ending, scheduled
/// match starts) about every <see cref="Interval"/>, on the injected <see cref="TimeProvider"/>. The event service
/// saves and publishes what changed, and publishes a phase which changed with time alone (a break during a match).
/// </summary>
public sealed class Ticker(EventService events, TimeProvider time, ILogger<Ticker> logger) : BackgroundService
{
    public static readonly TimeSpan Interval = TimeSpan.FromMilliseconds(200);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        // Stopping cancels the wait; the timer is never disposed while it runs, so every wait ends with a tick
        using var timer = new PeriodicTimer(Interval, time);
        while (true)
        {
            await timer.WaitForNextTickAsync(stoppingToken);
            await TickAsync();
        }
    }

    /// <summary>Advances every event which time can still change.</summary>
    public async Task TickAsync()
    {
        foreach (var id in events.Live.ToList())
        {
            try
            {
                await events.UpdateAsync(id, (_, _) => true);
            }
            catch (Exception exception)
            {
                // A file held by another program, an event removed meanwhile: the next tick tries again
                logger.LogWarning(exception, "Could not advance event {Event}.", id);
            }
        }
    }
}
