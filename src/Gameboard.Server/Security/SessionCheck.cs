using System.Security.Cryptography;
using System.Text;
using Gameboard.Server.Storage;

namespace Gameboard.Server.Security;

/// <summary>
/// Reads session tokens and checks that their session is the current one: used for every request, and for the live
/// connections when they join and whenever their event changes.
/// </summary>
public sealed class SessionCheck(DataStore store, SessionTokens tokens)
{
    /// <summary>The session of a token, or why there is none (a <see cref="SessionErrors"/> code).</summary>
    public (Session? Session, string? Error) Read(string? token)
    {
        if (string.IsNullOrWhiteSpace(token)) return (null, SessionErrors.Required);
        var session = tokens.Read(token.Trim());
        if (session is null) return (null, SessionErrors.Invalid);
        return Check(session) is { } error ? (null, error) : (session, null);
    }

    /// <summary>Null if the session is the current one, otherwise why it is not (a <see cref="SessionErrors"/> code).</summary>
    public string? Check(Session session)
    {
        if (session.Role == SessionRole.Admin)
            return store.Settings.AdminPinHash is { } hash && AdminStamp(hash) == session.Id ? null : SessionErrors.Ended;

        // A removed event or team, or a reset PIN, leaves no current session: the phone has to sign in from the start
        if (store.Events.Find(session.EventId!.Value) is not { IsActive: true } ev) return SessionErrors.Ended;
        var current = session.Role == SessionRole.Referee
            ? ev.RefereeSessionId
            : ev.ActiveTeams.Where(t => t.Id == session.TeamId!.Value).Select(t => t.SessionId).FirstOrDefault();
        return current is null ? SessionErrors.Ended
            : current.ToString() == session.Id ? null
            : SessionErrors.Revoked;
    }

    /// <summary>The token of an <c>Authorization: Bearer token</c> header, null without one.</summary>
    public static string? BearerToken(HttpRequest request)
    {
        const string bearer = "Bearer ";
        string? header = request.Headers.Authorization;
        return header is not null && header.StartsWith(bearer, StringComparison.OrdinalIgnoreCase) ? header[bearer.Length..] : null;
    }

    /// <summary>Identifies the admin PIN in the admin tokens without revealing anything about it.</summary>
    public static string AdminStamp(string hash) => Convert.ToBase64String(SHA256.HashData(Encoding.UTF8.GetBytes(hash)), 0, 12);
}
