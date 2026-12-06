using System.Net;
using System.Net.Http.Json;
using System.Text;
using Gameboard.Server.Api;

namespace Gameboard.Server.Tests.Api;

/// <summary>Request bodies which cannot be read are problems with a code, the same in every environment.</summary>
public sealed class BadRequestTests : IDisposable
{
    private readonly TempFolder temp = new();

    public void Dispose() => temp.Dispose();

    [Theory]
    [InlineData("Development")]
    [InlineData("Production")]
    public async Task A_body_which_cannot_be_read_is_a_problem_with_a_code(string environment)
    {
        await using var server = new GameboardServer(temp, environment: environment);
        var ev = await server.AddEventAsync();
        var client = server.Client();

        foreach (var url in (string[])["/api/admin/pin", "/api/admin/sign-in", $"/api/events/{ev.Id}/teams/{ev.Teams[0].Id}/sign-in"])
        {
            // Broken JSON, a number instead of the PIN text, null, an empty body, and no body at all
            foreach (var body in (string[])["""{"pin":""", """{"pin":246810}""", "null", ""])
            {
                var response = await client.PostAsync(url, new StringContent(body, Encoding.UTF8, "application/json"));
                await response.ProblemAsync(HttpStatusCode.BadRequest, ApiExceptionHandler.InvalidRequest);
            }
            await client.PostAsync(url, null).ProblemAsync(HttpStatusCode.BadRequest, ApiExceptionHandler.InvalidRequest);

            // Not JSON at all
            var text = await client.PostAsync(url, new StringContent("246810", Encoding.UTF8, "text/plain"));
            await text.ProblemAsync(HttpStatusCode.UnsupportedMediaType, ApiExceptionHandler.InvalidRequest);
        }

        // Other error answers are problems too, without a code
        var unknown = await (await client.GetAsync("/api/unknown")).ProblemAsync(HttpStatusCode.NotFound);
        Assert.False(unknown.TryGetProperty("code", out _));

        // The server is fine afterwards
        Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync("/api/admin/pin", new { pin = "246810" })).StatusCode);
    }
}
