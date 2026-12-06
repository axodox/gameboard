using Gameboard.Server.Security;
using Microsoft.Extensions.Time.Testing;

namespace Gameboard.Server.Tests.Security;

public sealed class PinAttemptsTests
{
    private readonly FakeTimeProvider time = new(Sample.T0);
    private readonly PinAttempts attempts;

    public PinAttemptsTests() => attempts = new PinAttempts(time);

    private static PinWait Locked(TimeSpan retryAfter) => new(retryAfter, Busy: false);

    private static readonly PinWait Busy = new(PinAttempts.BusyWait, Busy: true);

    private int Fail(string key = "team")
    {
        Assert.Null(attempts.Begin(key));
        return attempts.End(key, succeeded: false);
    }

    [Fact]
    public void Five_wrong_pins_in_a_row_lock_out_for_a_minute()
    {
        Assert.Equal([4, 3, 2, 1, 0], Enumerable.Range(0, PinAttempts.MaxAttempts).Select(_ => Fail()));

        Assert.Equal(Locked(PinAttempts.Lockout), attempts.Begin("team"));
        Assert.Equal(PinAttempts.Lockout, attempts.LockedFor("team"));
        time.Advance(TimeSpan.FromSeconds(45));
        Assert.Equal(Locked(TimeSpan.FromSeconds(15)), attempts.Begin("team"));
        Assert.Equal(TimeSpan.FromSeconds(15), attempts.LockedFor("team"));
        Assert.Null(attempts.LockedFor("referee"));

        // After the lockout the count starts again
        time.Advance(TimeSpan.FromSeconds(15));
        Assert.Null(attempts.LockedFor("team"));
        Assert.Equal(4, Fail());
    }

    [Fact]
    public void A_sign_in_resets_the_count()
    {
        Fail();
        Fail();
        Assert.Null(attempts.Begin("team"));
        Assert.Equal(PinAttempts.MaxAttempts, attempts.End("team", succeeded: true));

        Assert.Equal(4, Fail());
    }

    [Fact]
    public void Attempts_being_checked_count_so_a_burst_cannot_get_past_the_limit()
    {
        for (var i = 0; i < PinAttempts.MaxAttempts; i++) Assert.Null(attempts.Begin("team"));

        // Not a lockout: the attempts being checked may be right, so the next one only waits a moment
        Assert.Equal(Busy, attempts.Begin("team"));
        Assert.Null(attempts.Begin("referee"));

        // The burst was wrong: the last failure starts the lockout
        for (var i = 0; i < PinAttempts.MaxAttempts - 1; i++) attempts.End("team", succeeded: false);
        Assert.Equal(0, attempts.End("team", succeeded: false));
        Assert.Equal(Locked(PinAttempts.Lockout), attempts.Begin("team"));
    }

    [Fact]
    public void After_four_wrong_pins_an_attempt_being_checked_makes_the_next_one_wait_a_moment()
    {
        for (var i = 0; i < PinAttempts.MaxAttempts - 1; i++) Fail();
        Assert.Null(attempts.Begin("team"));

        Assert.Equal(Busy, attempts.Begin("team"));

        // The right PIN: the next attempt goes on with the full count
        Assert.Equal(PinAttempts.MaxAttempts, attempts.End("team", succeeded: true));
        Assert.Null(attempts.Begin("team"));
    }

    [Fact]
    public void Clear_forgets_the_failures_and_the_lockout()
    {
        for (var i = 0; i < PinAttempts.MaxAttempts; i++) Fail();

        attempts.Clear("team");

        Assert.Equal(4, Fail());
    }
}
