namespace Gameboard.Domain;

/// <summary>A command was rejected by the game rules. <see cref="Code"/> is stable, used by the UI for translated messages.</summary>
public sealed class DomainException(string code, string message) : Exception(message)
{
    public string Code { get; } = code;
}
