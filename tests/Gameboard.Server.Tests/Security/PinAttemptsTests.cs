using Gameboard.Server.Security;
using Microsoft.Extensions.Time.Testing;

namespace Gameboard.Server.Tests.Security;

public sealed class PinAttemptsTests
{
    private readonly FakeTimeProvider time = new(Sample.T0);
    private readonly PinAttempts attempts;

    public PinAttemptsTests() => attempts = new PinAttempts(time);

    private int Fail(string key = "team")
    {
        Assert.Null(attempts.Begin(key));
        return attempts.End(key, succeeded: false);
    }

    [Fact]
    public void Five_wrong_pins_in_a_row_lock_out_for_a_minute()
    {
        Assert.Equal([4, 3, 2, 1, 0], Enumerable.Range(0, PinAttempts.MaxAttempts).Select(_ => Fail()));

        Assert.Equal(PinAttempts.Lockout, attempts.Begin("team"));
        time.Advance(TimeSpan.FromSeconds(45));
        Assert.Equal(TimeSpan.FromSeconds(15), attempts.Begin("team"));

        // After the lockout the count starts again
        time.Advance(TimeSpan.FromSeconds(15));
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

        Assert.Equal(PinAttempts.Lockout, attempts.Begin("team"));
        Assert.Null(attempts.Begin("referee"));

        // The burst was wrong: the last failure starts the lockout
        for (var i = 0; i < PinAttempts.MaxAttempts - 1; i++) attempts.End("team", succeeded: false);
        Assert.Equal(0, attempts.End("team", succeeded: false));
        Assert.Equal(PinAttempts.Lockout, attempts.Begin("team"));
    }

    [Fact]
    public void Clear_forgets_the_failures_and_the_lockout()
    {
        for (var i = 0; i < PinAttempts.MaxAttempts; i++) Fail();

        attempts.Clear("team");

        Assert.Equal(4, Fail());
    }
}
