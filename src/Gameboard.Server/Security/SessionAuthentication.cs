using System.Security.Claims;
using System.Text.Encodings.Web;
using Gameboard.Server.Api;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authorization;
using Microsoft.Extensions.Options;

namespace Gameboard.Server.Security;

/// <summary>The signed in user of a request: the <see cref="Security.Session"/> of its token.</summary>
public sealed class SessionIdentity(Session session, string authenticationType)
    : ClaimsIdentity([new Claim(ClaimTypes.Role, session.Role.ToString())], authenticationType)
{
    public Session Session { get; } = session;
}

public static class SessionPrincipal
{
    /// <summary>The session of the request, null if it has none.</summary>
    public static Session? Session(this ClaimsPrincipal user) => (user.Identity as SessionIdentity)?.Session;
}

/// <summary>
/// Reads the session token of a request (<c>Authorization: Bearer token</c>) and checks that it is the current session.
/// Answers requests without a valid one with a 401 problem whose code says why (<see cref="SessionErrors"/>), and
/// requests of another role or event with 403.
/// </summary>
public sealed class SessionAuthenticationHandler(
    IOptionsMonitor<AuthenticationSchemeOptions> options,
    ILoggerFactory logger,
    UrlEncoder encoder,
    SessionTokens tokens,
    SessionService sessions)
    : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
    public const string SchemeName = "Session";

    private const string Bearer = "Bearer ";

    /// <summary>Why the request has no session; the challenge answers with it.</summary>
    private string failure = SessionErrors.Required;

    protected override Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        string? header = Request.Headers.Authorization;
        if (header is null || !header.StartsWith(Bearer, StringComparison.OrdinalIgnoreCase)) return Task.FromResult(AuthenticateResult.NoResult());

        var session = tokens.Read(header[Bearer.Length..].Trim());
        if ((session is null ? SessionErrors.Invalid : sessions.Check(session)) is { } error)
        {
            failure = error;
            return Task.FromResult(AuthenticateResult.Fail(error));
        }
        var ticket = new AuthenticationTicket(new ClaimsPrincipal(new SessionIdentity(session!, SchemeName)), SchemeName);
        return Task.FromResult(AuthenticateResult.Success(ticket));
    }

    protected override Task HandleChallengeAsync(AuthenticationProperties properties) =>
        ApiProblem.Create(StatusCodes.Status401Unauthorized, failure, SessionErrors.Messages[failure]).ExecuteAsync(Context);

    protected override Task HandleForbiddenAsync(AuthenticationProperties properties) =>
        ApiProblem.Create(StatusCodes.Status403Forbidden, SessionErrors.Forbidden, SessionErrors.Messages[SessionErrors.Forbidden]).ExecuteAsync(Context);
}

/// <summary>The request needs a session of <see cref="Role"/>; a referee or team session only for its own event.</summary>
public sealed record SessionRequirement(SessionRole Role) : IAuthorizationRequirement;

/// <summary>
/// Checks <see cref="SessionRequirement"/>. The event of a referee or team session has to be the <c>{eventId}</c> of
/// the route, so a phone signed in to one event cannot act on another.
/// </summary>
public sealed class SessionRequirementHandler(IHttpContextAccessor http) : AuthorizationHandler<SessionRequirement>
{
    protected override Task HandleRequirementAsync(AuthorizationHandlerContext context, SessionRequirement requirement)
    {
        var session = context.User.Session();
        if (session?.Role == requirement.Role
            && (session.Role == SessionRole.Admin
                || string.Equals(http.HttpContext!.GetRouteValue("eventId") as string, session.EventId.ToString(), StringComparison.OrdinalIgnoreCase)))
            context.Succeed(requirement);
        return Task.CompletedTask;
    }
}

/// <summary>The authorization policies of the endpoints.</summary>
public static class SessionPolicies
{
    public const string Admin = nameof(Admin);
    public const string Referee = nameof(Referee);
    public const string Team = nameof(Team);
}
