using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Gameboard.Server.Storage;
using Gameboard.Server.Web;
using Microsoft.AspNetCore.Hosting;

namespace Gameboard.Server.Tests.Web;

/// <summary>The server serves the built web app, and loads it for the addresses of its screens.</summary>
public sealed class WebAppTests : IDisposable
{
    private const string Index = "<!doctype html><title>Gameboard</title>";
    private const string Script = "console.log('app');";

    private readonly TempFolder temp = new();

    public WebAppTests()
    {
        temp.Write("web/index.html", Index);
        temp.Write("web/main-ABC123.js", Script);
    }

    public void Dispose() => temp.Dispose();

    [Theory]
    [InlineData("/")]
    [InlineData("/admin")]
    [InlineData("/admin/")]
    [InlineData("/screen/9b1f0d4e-3c1a-4c55-9a43-2f5e0f6b7a10")]
    [InlineData("/team/9b1f0d4e-3c1a-4c55-9a43-2f5e0f6b7a10")]
    [InlineData("/referee/9b1f0d4e-3c1a-4c55-9a43-2f5e0f6b7a10")]
    [InlineData("/referee/9b1f0d4e-3c1a-4c55-9a43-2f5e0f6b7a10/agenda")]
    [InlineData("/kit")]
    public async Task The_screens_load_the_app_which_is_checked_for_updates_on_every_load(string url)
    {
        await using var server = new GameboardServer(temp, environment: "Production", webRoot: temp.PathOf("web"));

        var response = await server.Client().GetAsync(url);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("text/html", response.Content.Headers.ContentType?.MediaType);
        Assert.Equal(Index, await response.Content.ReadAsStringAsync());
        Assert.True(response.Headers.CacheControl?.NoCache);
    }

    [Fact]
    public async Task The_files_of_the_build_are_served_and_unknown_addresses_are_not_found()
    {
        await using var server = new GameboardServer(temp, environment: "Production", webRoot: temp.PathOf("web"));
        var client = server.Client();

        var script = await client.GetAsync("/main-ABC123.js");
        Assert.Equal(HttpStatusCode.OK, script.StatusCode);
        Assert.Equal(Script, await script.Content.ReadAsStringAsync());
        Assert.Null(script.Headers.CacheControl);

        // Only the app's own addresses load it: the API and other addresses keep their problems
        await (await client.GetAsync("/api/unknown")).ProblemAsync(HttpStatusCode.NotFound);
        await (await client.GetAsync("/missing.js")).ProblemAsync(HttpStatusCode.NotFound);
        await (await client.GetAsync("/other")).ProblemAsync(HttpStatusCode.NotFound);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/admin/pin")).StatusCode);
    }

    [Fact]
    public async Task Without_a_folder_set_the_app_is_served_from_wwwroot_next_to_the_server_as_published()
    {
        temp.Write("app/wwwroot/index.html", Index);
        await using var server = new GameboardServer(temp, environment: "Production", webRoot: "", configure: host => host.UseContentRoot(temp.PathOf("app")));

        Assert.Equal(Index, await server.Client().GetStringAsync("/admin"));
    }

    [Fact]
    public async Task Without_a_build_only_the_API_is_served()
    {
        await using var server = new GameboardServer(temp, webRoot: temp.PathOf("missing"));
        var client = server.Client();

        await (await client.GetAsync("/admin")).ProblemAsync(HttpStatusCode.NotFound);
        await (await client.GetAsync("/")).ProblemAsync(HttpStatusCode.NotFound);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/admin/pin")).StatusCode);
    }

    [Fact]
    public async Task The_client_settings_carry_the_default_language()
    {
        await using var server = new GameboardServer(temp);
        var client = server.Client();

        var settings = await client.GetFromJsonAsync<JsonElement>("/api/client-settings");
        Assert.Equal("en", settings.GetProperty("defaultLanguage").GetString());

        await server.Store.UpdateSettingsAsync(s => s with { DefaultLanguage = Language.Hu });
        settings = await client.GetFromJsonAsync<JsonElement>("/api/client-settings");
        Assert.Equal("hu", settings.GetProperty("defaultLanguage").GetString());
    }
}
