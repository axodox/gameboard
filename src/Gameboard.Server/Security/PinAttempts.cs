namespace Gameboard.Server.Security;

/// <summary>
/// The attempt limit of the PIN sign ins: after <see cref="MaxAttempts"/> wrong PINs in a row, signing in to the same
/// team, referee or admin is locked for <see cref="Lockout"/>, whichever phone tries.
/// </summary>
/// <remarks>
/// An attempt is counted when it starts, before the PIN is checked, so many attempts sent at once cannot get past
/// the limit while the first ones are still being checked. Such an attempt is told to wait <see cref="BusyWait"/>
/// (<see cref="PinWait.Busy"/>), not locked out: the attempts being checked may well be right. The counts are kept in
/// memory only: a restart clears them.
/// </remarks>
public sealed class PinAttempts(TimeProvider time)
{
    public const int MaxAttempts = 5;

    public static TimeSpan Lockout { get; } = TimeSpan.FromMinutes(1);

    /// <summary>How long an attempt waits for the attempts still being checked (a PIN check takes tens of milliseconds).</summary>
    public static TimeSpan BusyWait { get; } = TimeSpan.FromSeconds(1);

    private readonly Dictionary<string, State> states = [];

    /// <summary>Starts an attempt. Returns null if it may go on, otherwise how long to wait and why.</summary>
    /// <param name="key">What is signed in to (e.g. one team).</param>
    public PinWait? Begin(string key)
    {
        lock (states)
        {
            var state = StateOf(key);
            var now = time.GetUtcNow();
            if (state.LockedUntil > now) return new PinWait(state.LockedUntil - now, Busy: false);
            if (state.Failures + state.Pending >= MaxAttempts) return new PinWait(BusyWait, Busy: true);
            state.Pending++;
            return null;
        }
    }

    /// <summary>Ends an attempt started with <see cref="Begin"/>. Returns the attempts left, 0 if a lockout started.</summary>
    public int End(string key, bool succeeded)
    {
        lock (states)
        {
            var state = StateOf(key);
            state.Pending--;
            if (succeeded)
            {
                state.Failures = 0;
                return MaxAttempts;
            }

            state.Failures++;
            if (state.Failures < MaxAttempts) return MaxAttempts - state.Failures;
            state.LockedUntil = time.GetUtcNow() + Lockout;
            state.Failures = 0;
            return 0;
        }
    }

    /// <summary>How long signing in to <paramref name="key"/> stays locked after too many wrong PINs, null when it is not.</summary>
    public TimeSpan? LockedFor(string key)
    {
        lock (states)
        {
            var left = states.TryGetValue(key, out var state) ? state.LockedUntil - time.GetUtcNow() : TimeSpan.Zero;
            return left > TimeSpan.Zero ? left : null;
        }
    }

    /// <summary>Forgets the failures and the lockout (a new PIN was set).</summary>
    public void Clear(string key)
    {
        lock (states)
        {
            var state = StateOf(key);
            state.Failures = 0;
            state.LockedUntil = DateTimeOffset.MinValue;
        }
    }

    private State StateOf(string key)
    {
        if (!states.TryGetValue(key, out var state)) states[key] = state = new State();
        return state;
    }

    private sealed class State
    {
        public int Failures { get; set; }

        /// <summary>Attempts started and not ended yet.</summary>
        public int Pending { get; set; }

        public DateTimeOffset LockedUntil { get; set; } = DateTimeOffset.MinValue;
    }
}

/// <summary>Why a PIN attempt may not start now, and how long to wait.</summary>
/// <param name="Busy">
/// True if other attempts are still being checked (try again shortly), false for a lockout after wrong PINs.
/// </param>
public sealed record PinWait(TimeSpan RetryAfter, bool Busy);
