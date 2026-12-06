using System.Security.Cryptography;
using System.Text;
using Gameboard.Domain;
using Gameboard.Domain.Events;
using Gameboard.Server.Events;
using Gameboard.Server.Storage;

namespace Gameboard.Server.Security;

/// <summary>The outcome of a PIN sign in: a token, or the wrong PIN with the attempts left, or a wait (a lockout, or other attempts being checked).</summary>
public sealed record SignInResult(string? Token, int AttemptsLeft = 0, PinWait? Wait = null);

/// <summary>
/// The PINs and sessions of the admin, the referee and the teams.
/// </summary>
/// <remarks>
/// <list type="bullet">
/// <item>A team and the referee of an event have one session each: signing in (or setting the PIN) starts a new one,
/// which signs out the other phone. A PIN reset clears the PIN and the session; the next phone sets a new PIN.</item>
/// <item>The admin may be signed in on several browsers: an admin session is valid while the admin PIN stays the same.</item>
/// <item>Wrong PINs are limited by <see cref="PinAttempts"/>, per team, per referee and for the admin.</item>
/// </list>
/// </remarks>
public sealed class SessionService(DataStore store, EventService events, SessionTokens tokens, PinAttempts attempts)
{
    private const string AdminKey = "admin";

    // ----- Admin -----

    public bool IsAdminPinSet => store.Settings.AdminPinHash is not null;

    /// <summary>Sets the admin PIN on the first run (or after a reset) and signs this browser in.</summary>
    /// <exception cref="DomainException"><c>pin.invalid</c>, <c>pin.alreadySet</c>.</exception>
    public async Task<string> SetAdminPinAsync(string? pin)
    {
        var hash = Pin.Hash(pin);
        await store.UpdateSettingsAsync(settings => settings.AdminPinHash is null
            ? settings with { AdminPinHash = hash }
            : throw AlreadySet());
        attempts.Clear(AdminKey);
        return AdminToken(hash);
    }

    /// <exception cref="DomainException"><c>pin.notSet</c>: the admin PIN has to be set first.</exception>
    public Task<SignInResult> SignInAdminAsync(string? pin)
    {
        if (!IsAdminPinSet) throw NotSet();
        return SignInAsync(AdminKey, () =>
        {
            var hash = store.Settings.AdminPinHash;
            return Task.FromResult(Pin.Verify(pin, hash) ? AdminToken(hash!) : null);
        });
    }

    /// <summary>"Reset admin PIN" in the settings window: ends every admin session, the next browser sets a new PIN.</summary>
    public async Task ResetAdminPinAsync()
    {
        await store.UpdateSettingsAsync(settings => settings with { AdminPinHash = null });
        attempts.Clear(AdminKey);
    }

    // ----- Referee and teams -----

    public bool IsRefereePinSet(Guid eventId) => events.Get(eventId).RefereePinHash is not null;

    /// <exception cref="DomainException"><c>event.notFound</c>, <c>team.notFound</c>.</exception>
    public bool IsTeamPinSet(Guid eventId, Guid teamId) => events.Get(eventId).Team(teamId).PinHash is not null;

    /// <summary>The first phone opening the referee link (or the first after a reset) sets the PIN and becomes the referee.</summary>
    /// <param name="deviceId">See <see cref="StartSession"/>. The phone holding the session may send its PIN again (a double tap, a retry after a lost answer) and gets its session back.</param>
    /// <exception cref="DomainException"><c>pin.invalid</c>, <c>pin.alreadySet</c>, <c>event.notFound</c>.</exception>
    public Task<string> SetRefereePinAsync(Guid eventId, string? pin, Guid? deviceId = null) => SetPinAsync(eventId, teamId: null, pin, deviceId);

    /// <summary>After a reset, the next phone picking the team sets its new PIN.</summary>
    /// <param name="deviceId">See <see cref="SetRefereePinAsync"/>.</param>
    /// <exception cref="DomainException"><c>pin.invalid</c>, <c>pin.alreadySet</c>, <c>event.notFound</c>, <c>team.notFound</c>.</exception>
    public Task<string> SetTeamPinAsync(Guid eventId, Guid teamId, string? pin, Guid? deviceId = null) => SetPinAsync(eventId, teamId, pin, deviceId);

    /// <param name="deviceId">See <see cref="StartSession"/>.</param>
    /// <exception cref="DomainException"><c>pin.notSet</c>, <c>event.notFound</c>.</exception>
    public Task<SignInResult> SignInRefereeAsync(Guid eventId, string? pin, Guid? deviceId = null) => SignInAsync(eventId, teamId: null, pin, deviceId);

    /// <param name="deviceId">See <see cref="StartSession"/>.</param>
    /// <exception cref="DomainException"><c>pin.notSet</c>, <c>event.notFound</c>, <c>team.notFound</c>.</exception>
    public Task<SignInResult> SignInTeamAsync(Guid eventId, Guid teamId, string? pin, Guid? deviceId = null) => SignInAsync(eventId, teamId, pin, deviceId);

    /// <summary>The organizer's reset: signs out the referee phone, the next phone opening the link sets a new PIN.</summary>
    public Task ResetRefereePinAsync(Guid eventId) => ResetPinAsync(eventId, teamId: null);

    /// <summary>The organizer's reset: keeps scores and members, signs out the team's phone, the next one sets a new PIN.</summary>
    public Task ResetTeamPinAsync(Guid eventId, Guid teamId) => ResetPinAsync(eventId, teamId);

    /// <summary>Signs a phone in to a team of <paramref name="ev"/> (a copy being changed), signing out its other phone.</summary>
    /// <param name="deviceId">
    /// The id the phone keeps in its storage. It becomes the session id, so the same phone signing in again (a double
    /// tap, a retry after a lost answer, a second tab) keeps its session instead of signing itself out. Without it every
    /// sign in starts a new session.
    /// </param>
    public string StartSession(GameEvent ev, Team team, Guid? deviceId = null) => Start(ev, new TeamSeat(team), deviceId);

    // ----- Checking sessions -----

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

    // ----- Shared -----

    private async Task<string> SetPinAsync(Guid eventId, Guid? teamId, string? pin, Guid? deviceId)
    {
        var hash = Pin.Hash(pin);
        var token = await events.UpdateAsync(eventId, ev =>
        {
            var seat = Seat.Of(ev, teamId);
            if (seat.PinHash is null)
            {
                seat.PinHash = hash;
                return Start(ev, seat, deviceId);
            }

            // The phone holding the session sent its PIN again: it keeps its session. Only that phone knows its device
            // id (the session id), so no other phone can use this to try PINs past the attempt limit.
            if (deviceId is { } device && seat.SessionId == device && Pin.Verify(pin, seat.PinHash)) return Start(ev, seat, device);
            throw AlreadySet();
        });
        attempts.Clear(AttemptKey(eventId, teamId));
        return token;
    }

    private Task<SignInResult> SignInAsync(Guid eventId, Guid? teamId, string? pin, Guid? deviceId)
    {
        var hash = Seat.Of(events.Get(eventId), teamId).PinHash ?? throw NotSet();

        // The PIN check (PBKDF2, tens of milliseconds) runs outside the event's lock, so sign ins, wrong PINs above all,
        // do not hold up the commands of the event. Under the lock the PIN must still be the one checked: a reset
        // meanwhile (with a new PIN or none) makes the old PIN wrong.
        return SignInAsync(AttemptKey(eventId, teamId), async () => Pin.Verify(pin, hash)
            ? await events.UpdateAsync(eventId, ev =>
            {
                var seat = Seat.Of(ev, teamId);
                return seat.PinHash == hash ? Start(ev, seat, deviceId) : null;
            })
            : null);
    }

    /// <summary>Counts the attempt, runs <paramref name="signIn"/> (a token, or null for a wrong PIN) and ends the attempt.</summary>
    private async Task<SignInResult> SignInAsync(string attemptKey, Func<Task<string?>> signIn)
    {
        if (attempts.Begin(attemptKey) is { } wait) return new SignInResult(null, Wait: wait);

        string? token = null;
        int left;
        try
        {
            token = await signIn();
        }
        finally
        {
            // Anything but a sign in counts as a failure, so an attempt never stays open
            left = attempts.End(attemptKey, succeeded: token is not null);
        }
        return token is not null ? new SignInResult(token)
            : left > 0 ? new SignInResult(null, left)
            : new SignInResult(null, Wait: new PinWait(PinAttempts.Lockout, Busy: false));
    }

    private async Task ResetPinAsync(Guid eventId, Guid? teamId)
    {
        await events.UpdateAsync(eventId, ev =>
        {
            var seat = Seat.Of(ev, teamId);
            seat.PinHash = null;
            seat.SessionId = null;
            return seat;
        });
        attempts.Clear(AttemptKey(eventId, teamId));
    }

    private string Start(GameEvent ev, Seat seat, Guid? deviceId)
    {
        var id = deviceId ?? Guid.NewGuid();
        seat.SessionId = id;
        return tokens.Create(new Session(seat.Role, id.ToString(), ev.Id, seat.TeamId));
    }

    private string AdminToken(string hash) => tokens.Create(new Session(SessionRole.Admin, AdminStamp(hash)));

    /// <summary>Identifies the admin PIN in the admin tokens without revealing anything about it.</summary>
    private static string AdminStamp(string hash) => Convert.ToBase64String(SHA256.HashData(Encoding.UTF8.GetBytes(hash)), 0, 12);

    private static string AttemptKey(Guid eventId, Guid? teamId) => $"{eventId}/{teamId?.ToString() ?? "referee"}";

    private static DomainException AlreadySet() => new("pin.alreadySet", "The PIN is already set, sign in with it.");

    private static DomainException NotSet() => new("pin.notSet", "There is no PIN yet, set one first.");

    /// <summary>The PIN and session of the referee or of a team of an event.</summary>
    private abstract class Seat
    {
        public abstract SessionRole Role { get; }
        public abstract Guid? TeamId { get; }
        public abstract string? PinHash { get; set; }
        public abstract Guid? SessionId { get; set; }

        /// <exception cref="DomainException"><c>team.notFound</c>.</exception>
        public static Seat Of(GameEvent ev, Guid? teamId) => teamId is { } id ? new TeamSeat(ev.Team(id)) : new RefereeSeat(ev);
    }

    private sealed class RefereeSeat(GameEvent ev) : Seat
    {
        public override SessionRole Role => SessionRole.Referee;
        public override Guid? TeamId => null;
        public override string? PinHash { get => ev.RefereePinHash; set => ev.RefereePinHash = value; }
        public override Guid? SessionId { get => ev.RefereeSessionId; set => ev.RefereeSessionId = value; }
    }

    private sealed class TeamSeat(Team team) : Seat
    {
        public override SessionRole Role => SessionRole.Team;
        public override Guid? TeamId => team.Id;
        public override string? PinHash { get => team.PinHash; set => team.PinHash = value; }
        public override Guid? SessionId { get => team.SessionId; set => team.SessionId = value; }
    }
}

/// <summary>Why a request has no valid session (the <c>code</c> of the 401 / 403 responses).</summary>
public static class SessionErrors
{
    /// <summary>No token was sent.</summary>
    public const string Required = "session.required";

    /// <summary>The token was not signed by this server (or is damaged).</summary>
    public const string Invalid = "session.invalid";

    /// <summary>The team or referee signed in on another phone ("Signed in on another phone").</summary>
    public const string Revoked = "session.revoked";

    /// <summary>The PIN was reset, the team removed, or the event is gone: sign in from the start.</summary>
    public const string Ended = "session.ended";

    /// <summary>A valid session, but of another role or event.</summary>
    public const string Forbidden = "session.forbidden";

    public static IReadOnlyDictionary<string, string> Messages { get; } = new Dictionary<string, string>
    {
        [Required] = "Sign in first.",
        [Invalid] = "The sign in is not valid, sign in again.",
        [Revoked] = "Signed in on another phone.",
        [Ended] = "The sign in has ended, sign in again.",
        [Forbidden] = "This sign in does not allow it."
    };
}
