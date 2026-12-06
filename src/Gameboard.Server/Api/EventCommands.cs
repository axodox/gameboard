using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using Gameboard.Domain;
using Gameboard.Domain.Events;
using Gameboard.Server.Events;

namespace Gameboard.Server.Api;

/// <summary>Runs the commands of the endpoints on an event, with the request id of the request (see <see cref="RequestIdHeader"/>).</summary>
public sealed class EventCommands(EventService events, IHttpContextAccessor http)
{
    /// <summary>
    /// A random id the client gives a command, and sends again with a retry: a command which already ran is not run
    /// again (e.g. "+5 min" sent again after the answer was lost adds 5 minutes once).
    /// </summary>
    public const string RequestIdHeader = "X-Request-Id";

    /// <summary>
    /// The revision of the event once the command ran (<see cref="EventService.Revision"/>): the pushed view with this
    /// <c>version</c> or a later one shows the command's effect, so a phone knows when to stop showing it as being sent.
    /// </summary>
    public const string VersionHeader = "X-Event-Version";

    /// <summary>Runs <paramref name="command"/> and answers 204, with the event's revision in <see cref="VersionHeader"/>.</summary>
    public async Task<IResult> RunAsync(Guid eventId, Action<GameEvent, DateTimeOffset> command)
    {
        await RunWithResultAsync(eventId, (ev, now) =>
        {
            command(ev, now);
            return true;
        });
        http.HttpContext!.Response.Headers[VersionHeader] = events.Revision(eventId).ToString(CultureInfo.InvariantCulture);
        return Results.NoContent();
    }

    /// <summary>Runs <paramref name="command"/> and returns its result (not null, see <see cref="EventService.UpdateAsync{T}(Guid, Func{GameEvent, DateTimeOffset, T}, Guid?)"/>).</summary>
    public Task<T> RunWithResultAsync<T>(Guid eventId, Func<GameEvent, DateTimeOffset, T> command) where T : notnull =>
        events.UpdateAsync(eventId, command, RequestId());

    /// <summary>
    /// The request id combined with the endpoint, so an id a client wrongly sends with another command does not
    /// return the result of the first one: the other command runs.
    /// </summary>
    /// <exception cref="DomainException"><c>request.invalid</c>: the header is not an id.</exception>
    private Guid? RequestId()
    {
        var request = http.HttpContext!.Request;
        string? header = request.Headers[RequestIdHeader];
        if (header is null) return null;
        if (!Guid.TryParse(header, out var id)) throw Invalid($"{RequestIdHeader} must be a GUID.");
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes($"{request.Method} {request.Path} {id}"));
        return new Guid(hash.AsSpan(0, 16));
    }

    /// <summary>A request which can be read, but makes no sense (a missing field of an agenda step, an unknown operation).</summary>
    public static DomainException Invalid(string message) => new(ApiExceptionHandler.InvalidRequest, message);
}
