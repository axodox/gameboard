using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Gameboard.Domain.Events;
using Gameboard.Server.Events;
using Gameboard.Server.Security;
using Gameboard.Server.Storage;
using Gameboard.Server.Web;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Time.Testing;

namespace Gameboard.Server.Tests;

/// <summary>The server in memory (no network) on the data folder of a test, with fake time.</summary>
public sealed class GameboardServer : IAsyncDisposable
{
    private readonly TempFolder temp;

    /// <param name="environment">The hosting environment, Development unless given.</param>
    /// <param name="webRoot">The folder of the web app's files, by default one without a build (only the API is served).</param>
    /// <param name="configure">Changes the host settings after the ones above.</param>
    public GameboardServer(
        TempFolder temp,
        FakeTimeProvider? time = null,
        string? environment = null,
        string? webRoot = null,
        Action<IWebHostBuilder>? configure = null)
    {
        this.temp = temp;
        Time = time ?? new FakeTimeProvider(Sample.T0);
        Factory = new WebApplicationFactory<Program>().WithWebHostBuilder(host =>
        {
            if (environment is not null) host.UseEnvironment(environment);
            host.UseSetting("Storage:DataFolder", temp.Data);
            // Not the build of web/dist which Development serves: the tests must not depend on whether there is one
            host.UseSetting(WebApp.RootSetting, webRoot ?? temp.PathOf("web"));
            host.ConfigureTestServices(services =>
            {
                services.AddSingleton<TimeProvider>(Time);
                // File retries (a file briefly held by a virus scanner) wait in real time, the fake time never gets there
                services.AddSingleton(_ => new DataStore(temp.Data, TimeProvider.System));
            });
            configure?.Invoke(host);
        });
    }

    public FakeTimeProvider Time { get; }
    public WebApplicationFactory<Program> Factory { get; }
    public DataStore Store => Service<DataStore>();

    public T Service<T>() where T : notnull => Factory.Services.GetRequiredService<T>();

    /// <summary>A client of its own (a phone or a browser), sending <paramref name="token"/> if it has one.</summary>
    public HttpClient Client(string? token = null)
    {
        var client = Factory.CreateClient();
        if (token is not null) client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return client;
    }

    /// <summary>
    /// Saves an event which has not started yet, with Team Orange (PIN 111111, Anna) and Team Blue (PIN 222222, Gergő).
    /// </summary>
    public async Task<GameEvent> AddEventAsync()
    {
        _ = Store; // starts the server
        var ev = Sample.Template(Sample.Game()).StartEvent(Sample.T0.AddHours(-1), Sample.T0);
        var orange = ev.CreateTeam("Team Orange", "#FF8A3D", Pin.Hash("111111"));
        ev.AddMember(orange.Id, "Anna");
        var blue = ev.CreateTeam("Team Blue", "#3D8BFF", Pin.Hash("222222"));
        ev.AddMember(blue.Id, "Gergő");
        await Store.Events.SaveAsync(ev);
        return ev;
    }

    public Task<T> UpdateEventAsync<T>(Guid eventId, Func<GameEvent, T> command) => Service<EventService>().UpdateAsync(eventId, command);

    public async ValueTask DisposeAsync()
    {
        await Factory.DisposeAsync();
        await WaitForUnlockAsync(temp);
    }

    /// <summary>
    /// Waits until the stopped server unlocked the data folder: the app disposes its services on its own thread,
    /// shortly after the factory returned.
    /// </summary>
    public static async Task WaitForUnlockAsync(TempFolder temp)
    {
        var lockFile = temp.Data + ".lock";
        for (var i = 0; i < 400 && File.Exists(lockFile); i++) await Task.Delay(25);
    }
}

public static class HttpExtensions
{
    /// <summary>POSTs a PIN and returns the token of the response, which must be a success.</summary>
    public static Task<string> TokenAsync(this HttpClient client, string url, string pin) => client.TokenAsync(url, new { pin });

    /// <summary>POSTs <paramref name="body"/> and returns the token of the response, which must be a success.</summary>
    public static async Task<string> TokenAsync(this HttpClient client, string url, object body)
    {
        var response = await client.PostAsJsonAsync(url, body);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("token").GetString()!;
    }

    /// <summary>Checks the status and returns the problem of an error response.</summary>
    public static async Task<JsonElement> ProblemAsync(this HttpResponseMessage response, HttpStatusCode status)
    {
        Assert.Equal(status, response.StatusCode);
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    /// <summary>Checks the status and the problem code of an error response.</summary>
    public static async Task<JsonElement> ProblemAsync(this HttpResponseMessage response, HttpStatusCode status, string code)
    {
        var problem = await response.ProblemAsync(status);
        Assert.Equal(code, problem.GetProperty("code").GetString());
        return problem;
    }

    public static async Task<JsonElement> ProblemAsync(this Task<HttpResponseMessage> response, HttpStatusCode status, string code) =>
        await (await response).ProblemAsync(status, code);
}
