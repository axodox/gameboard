using Gameboard.Domain;
using Microsoft.AspNetCore.Diagnostics;

namespace Gameboard.Server.Api;

/// <summary>
/// Error responses: problem details with a stable <c>code</c> (e.g. <c>pin.wrong</c>), which the web app translates.
/// </summary>
public static class ApiProblem
{
    public static IResult Create(int status, string code, string message, IDictionary<string, object?>? extensions = null)
    {
        var all = new Dictionary<string, object?>(extensions ?? new Dictionary<string, object?>()) { ["code"] = code };
        return Results.Problem(detail: message, statusCode: status, extensions: all);
    }
}

/// <summary>A rejected command (<see cref="DomainException"/>) becomes a 400 problem with its code, 404 for <c>*.notFound</c>.</summary>
public sealed class DomainExceptionHandler : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext httpContext, Exception exception, CancellationToken cancellationToken)
    {
        if (exception is not DomainException rejected) return false;
        var status = rejected.Code.EndsWith(".notFound", StringComparison.Ordinal) ? StatusCodes.Status404NotFound : StatusCodes.Status400BadRequest;
        await ApiProblem.Create(status, rejected.Code, rejected.Message).ExecuteAsync(httpContext);
        return true;
    }
}
