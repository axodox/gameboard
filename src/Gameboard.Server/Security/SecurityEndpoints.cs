using System.Globalization;
using System.Security.Claims;
using Gameboard.Server.Api;

namespace Gameboard.Server.Security;

/// <summary>A PIN entered on the keypad.</summary>
/// <param name="DeviceId">
/// A random id the phone keeps in its storage: signing in again from the same phone keeps its session
/// (see <see cref="SessionService.StartSession"/>).
/// </param>
public sealed record PinRequest(string? Pin = null, Guid? DeviceId = null);

/// <summary>Whether a PIN is set, and how long signing in stays locked after too many wrong PINs.</summary>
/// <param name="RetryAfterSeconds">
/// The seconds of a lockout left (as <c>pin.locked</c> says them), so a page opened or reloaded meanwhile counts down
/// too; null when signing in is not locked (always for the admin, whose page shows no countdown).
/// </param>
public sealed record PinStatus(bool IsSet, int? RetryAfterSeconds = null);

/// <summary>The session token of a sign in, which the device sends with its requests (<c>Authorization: Bearer token</c>).</summary>
public sealed record TokenResponse(string Token);

public sealed record TeamSessionResponse(Guid TeamId);

/// <summary>
/// The sign in endpoints: setting, checking and resetting the PINs of the admin, the referee and the teams.
/// </summary>
/// <remarks>
/// A wrong PIN is a 400 problem with the code <c>pin.wrong</c> and <c>attemptsLeft</c>; a lockout is a 429 with
/// <c>pin.locked</c>, <c>retryAfterSeconds</c> and the <c>Retry-After</c> header, and a sign in which has to wait for
/// other attempts still being checked is the same with <c>pin.busy</c> (a second or so).
/// </remarks>
public static class SecurityEndpoints
{
    public static void MapSecurityEndpoints(this IEndpointRouteBuilder app)
    {
        var admin = app.MapGroup("/api/admin");
        admin.MapGet("/pin", (SessionService sessions) => new PinStatus(sessions.IsAdminPinSet));
        admin.MapPost("/pin", async (PinRequest request, SessionService sessions) => new TokenResponse(await sessions.SetAdminPinAsync(request.Pin)));
        admin.MapPost("/sign-in", async (PinRequest request, SessionService sessions, HttpContext http) =>
            SignedIn(await sessions.SignInAdminAsync(request.Pin), http));
        admin.MapGet("/session", () => Results.NoContent()).RequireAuthorization(SessionPolicies.Admin);

        // The organizer's PIN resets ("Manage · PINs")
        var manage = admin.MapGroup("/events/{eventId:guid}").RequireAuthorization(SessionPolicies.Admin);
        manage.MapDelete("/referee/pin", async (Guid eventId, SessionService sessions) =>
        {
            await sessions.ResetRefereePinAsync(eventId);
            return Results.NoContent();
        });
        manage.MapDelete("/teams/{teamId:guid}/pin", async (Guid eventId, Guid teamId, SessionService sessions) =>
        {
            await sessions.ResetTeamPinAsync(eventId, teamId);
            return Results.NoContent();
        });

        var ev = app.MapGroup("/api/events/{eventId:guid}");
        ev.MapGet("/referee/pin", (Guid eventId, SessionService sessions) => sessions.RefereePinStatus(eventId));
        ev.MapPost("/referee/pin", async (Guid eventId, PinRequest request, SessionService sessions) =>
            new TokenResponse(await sessions.SetRefereePinAsync(eventId, request.Pin, request.DeviceId)));
        ev.MapPost("/referee/sign-in", async (Guid eventId, PinRequest request, SessionService sessions, HttpContext http) =>
            SignedIn(await sessions.SignInRefereeAsync(eventId, request.Pin, request.DeviceId), http));
        ev.MapGet("/referee/session", () => Results.NoContent()).RequireAuthorization(SessionPolicies.Referee);

        ev.MapGet("/teams/{teamId:guid}/pin", (Guid eventId, Guid teamId, SessionService sessions) =>
            sessions.TeamPinStatus(eventId, teamId));
        ev.MapPost("/teams/{teamId:guid}/pin", async (Guid eventId, Guid teamId, PinRequest request, SessionService sessions) =>
            new TokenResponse(await sessions.SetTeamPinAsync(eventId, teamId, request.Pin, request.DeviceId)));
        ev.MapPost("/teams/{teamId:guid}/sign-in", async (Guid eventId, Guid teamId, PinRequest request, SessionService sessions, HttpContext http) =>
            SignedIn(await sessions.SignInTeamAsync(eventId, teamId, request.Pin, request.DeviceId), http));
        ev.MapGet("/team/session", (ClaimsPrincipal user) => new TeamSessionResponse(user.Session()!.TeamId!.Value))
            .RequireAuthorization(SessionPolicies.Team);
    }

    /// <summary>A wait in whole seconds, rounded up (a client waiting that long is never early).</summary>
    public static int Seconds(TimeSpan wait) => (int)Math.Ceiling(wait.TotalSeconds);

    private static IResult SignedIn(SignInResult result, HttpContext http)
    {
        if (result.Token is { } token) return Results.Ok(new TokenResponse(token));
        if (result.Wait is not { } wait)
            return ApiProblem.Create(StatusCodes.Status400BadRequest, "pin.wrong", "Wrong PIN.", new Dictionary<string, object?> { ["attemptsLeft"] = result.AttemptsLeft });

        var seconds = Seconds(wait.RetryAfter);
        http.Response.Headers.RetryAfter = seconds.ToString(CultureInfo.InvariantCulture);
        var extensions = new Dictionary<string, object?> { ["retryAfterSeconds"] = seconds };
        return wait.Busy
            ? ApiProblem.Create(StatusCodes.Status429TooManyRequests, "pin.busy", "Another sign in is being checked, try again in a moment.", extensions)
            : ApiProblem.Create(StatusCodes.Status429TooManyRequests, "pin.locked", "Too many wrong PINs, try again later.", extensions);
    }
}
