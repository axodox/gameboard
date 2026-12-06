namespace Gameboard.Domain;

/// <summary>Validation shared by several commands.</summary>
internal static class Guard
{
    /// <summary>The longest name (team, member, event, game, rule, template): the screens and phones show them whole.</summary>
    public const int MaxNameLength = 40;

    /// <summary>The most one change of time can add or remove (match time, a running break, overtime).</summary>
    public static readonly TimeSpan MaxTimeChange = TimeSpan.FromHours(1);

    /// <summary>The longest break (a dinner break on the agenda fits).</summary>
    public static readonly TimeSpan MaxBreak = TimeSpan.FromHours(4);

    public static void BreakDuration(TimeSpan duration)
    {
        if (duration <= TimeSpan.Zero) throw new DomainException("break.duration", "The break must have a length.");
        if (duration > MaxBreak) throw new DomainException("break.tooLong", "A break is at most 4 hours long.");
    }

    public static void TimeChange(TimeSpan amount)
    {
        if (amount.Duration() > MaxTimeChange) throw new DomainException("time.tooMuch", "A change of time is at most an hour.");
    }

    /// <summary>
    /// Returns the trimmed name, or throws with <paramref name="code"/> when it is empty, or with <c>name.tooLong</c>
    /// when it is longer than <see cref="MaxNameLength"/>.
    /// </summary>
    public static string Name(string name, string code, string message)
    {
        var trimmed = name.Trim();
        if (trimmed.Length == 0) throw new DomainException(code, message);
        if (trimmed.Length > MaxNameLength) throw new DomainException("name.tooLong", $"A name has at most {MaxNameLength} characters.");
        return trimmed;
    }

    public static void PhotoConsent(string? picture, bool consent)
    {
        if (picture is not null && !consent) throw new DomainException("member.consent", "A photo needs the member's consent.");
    }
}
