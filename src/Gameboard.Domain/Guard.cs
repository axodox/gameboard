namespace Gameboard.Domain;

/// <summary>Validation shared by several commands.</summary>
internal static class Guard
{
    public static void BreakDuration(TimeSpan duration)
    {
        if (duration <= TimeSpan.Zero) throw new DomainException("break.duration", "The break must have a length.");
    }

    /// <summary>Returns the trimmed name, or throws with <paramref name="code"/> when it is empty.</summary>
    public static string Name(string name, string code, string message)
    {
        var trimmed = name.Trim();
        if (trimmed.Length == 0) throw new DomainException(code, message);
        return trimmed;
    }

    public static void PhotoConsent(string? picture, bool consent)
    {
        if (picture is not null && !consent) throw new DomainException("member.consent", "A photo needs the member's consent.");
    }
}
