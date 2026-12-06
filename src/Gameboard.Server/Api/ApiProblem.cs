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

/// <summary>
/// Turns the errors a client can cause into problems with a code: a rejected command (<see cref="DomainException"/>)
/// is a 400 with its code (404 for <c>*.notFound</c>, 409 for <c>*.changed</c>), and a request whose body cannot be read (not JSON, wrong types,
/// missing, another content type) is a <c>request.invalid</c> with the status of <see cref="BadHttpRequestException"/>
/// (400, or e.g. 415).
/// </summary>
/// <remarks>
/// The endpoints throw <see cref="BadHttpRequestException"/> in every environment (see
/// <see cref="Security.SecurityServices.AddGameboardSecurity"/>): by default only Development does, and Production
/// answers with an empty 400.
/// </remarks>
public sealed class ApiExceptionHandler : IExceptionHandler
{
    public const string InvalidRequest = "request.invalid";

    public async ValueTask<bool> TryHandleAsync(HttpContext httpContext, Exception exception, CancellationToken cancellationToken)
    {
        var problem = exception switch
        {
            DomainException rejected => ApiProblem.Create(Status(rejected.Code), rejected.Code, rejected.Message),
            BadHttpRequestException bad => ApiProblem.Create(bad.StatusCode, InvalidRequest, "The request is not valid."),
            _ => null
        };
        if (problem is null) return false;
        await problem.ExecuteAsync(httpContext);
        return true;
    }

    private static int Status(string code) =>
        code.EndsWith(".notFound", StringComparison.Ordinal) ? StatusCodes.Status404NotFound
        : code.EndsWith(".changed", StringComparison.Ordinal) ? StatusCodes.Status409Conflict
        : StatusCodes.Status400BadRequest;
}
