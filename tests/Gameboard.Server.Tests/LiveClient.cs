using System.Net.WebSockets;
using Gameboard.Domain;
using Gameboard.Server.Live;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.SignalR.Client;
using Microsoft.Extensions.DependencyInjection;

namespace Gameboard.Server.Tests;

/// <summary>A live connection to the event hub of a test server, as a screen or phone has it, recording what it receives.</summary>
public sealed class LiveClient : IAsyncDisposable
{
    public static readonly TimeSpan Timeout = TimeSpan.FromSeconds(10);

    private readonly HubConnection connection;
    private readonly Lock sync = new();
    private readonly List<EventView> views = [];
    private readonly List<string> ended = [];

    private LiveClient(HubConnection connection)
    {
        this.connection = connection;
        connection.On<EventView>(EventHub.ViewMessage, view => { lock (sync) views.Add(view); });
        connection.On<string>(EventHub.EndedMessage, code => { lock (sync) ended.Add(code); });
    }

    /// <summary>
    /// Connects with WebSockets and the token in the query string (as browsers do), or with long polling and the
    /// token in the <c>Authorization</c> header.
    /// </summary>
    public static async Task<LiveClient> ConnectAsync(GameboardServer server, string? token = null, bool longPolling = false)
    {
        var test = server.Factory.Server;
        var connection = new HubConnectionBuilder()
            .WithUrl(new Uri(test.BaseAddress, EventHub.Path.TrimStart('/')), options =>
            {
                if (longPolling)
                {
                    options.Transports = HttpTransportType.LongPolling;
                    options.HttpMessageHandlerFactory = _ => test.CreateHandler();
                    if (token is not null) options.AccessTokenProvider = () => Task.FromResult<string?>(token);
                    return;
                }
                options.Transports = HttpTransportType.WebSockets;
                options.SkipNegotiation = true;
                options.WebSocketFactory = async (context, cancellation) =>
                {
                    var uri = token is null ? context.Uri : new Uri($"{context.Uri}?access_token={Uri.EscapeDataString(token)}");
                    return await test.CreateWebSocketClient().ConnectAsync(uri, cancellation);
                };
            })
            .AddJsonProtocol(options => DomainJson.Configure(options.PayloadSerializerOptions))
            .Build();
        var client = new LiveClient(connection);
        await connection.StartAsync();
        return client;
    }

    /// <summary>Connects and joins; the join must succeed.</summary>
    public static async Task<LiveClient> JoinAsync(GameboardServer server, Guid eventId, ViewRole role, string? token = null)
    {
        var client = await ConnectAsync(server, token);
        var result = await client.JoinAsync(eventId, role);
        Assert.Null(result.Error);
        return client;
    }

    public async Task<JoinResult> JoinAsync(Guid eventId, ViewRole role)
    {
        var result = await connection.InvokeAsync<JoinResult>(nameof(EventHub.Join), eventId, role);
        if (result.View is { } view)
        {
            lock (sync) views.Add(view);
        }
        return result;
    }

    /// <summary>
    /// The newest view received, as the web app keeps it: the highest version, of equal versions (a phase changed by
    /// time alone) the one built later by the server, whatever order they arrived in.
    /// </summary>
    public EventView? Latest
    {
        get
        {
            lock (sync) return views.Aggregate((EventView?)null, (latest, view) => latest is null || IsNewer(view, latest) ? view : latest);
        }
    }

    public static bool IsNewer(EventView view, EventView than) =>
        view.Version > than.Version || (view.Version == than.Version && view.ServerTime >= than.ServerTime);

    public int ViewCount
    {
        get
        {
            lock (sync) return views.Count;
        }
    }

    public IReadOnlyList<string> Ended
    {
        get
        {
            lock (sync) return ended.ToList();
        }
    }

    /// <summary>Waits until the latest view meets <paramref name="condition"/>, and returns it.</summary>
    public async Task<EventView> WaitForAsync(Func<EventView, bool> condition)
    {
        var deadline = DateTime.UtcNow + Timeout;
        while (true)
        {
            if (Latest is { } view && condition(view)) return view;
            if (DateTime.UtcNow > deadline) throw new TimeoutException($"No view met the condition, the latest is version {Latest?.Version} in phase {Latest?.Phase}.");
            await Task.Delay(10);
        }
    }

    /// <summary>Waits for the "ended" message and returns its code.</summary>
    public async Task<string> WaitForEndAsync()
    {
        var deadline = DateTime.UtcNow + Timeout;
        while (Ended.Count == 0)
        {
            if (DateTime.UtcNow > deadline) throw new TimeoutException("The connection did not end.");
            await Task.Delay(10);
        }
        return Ended[0];
    }

    public async ValueTask DisposeAsync() => await connection.DisposeAsync();
}

/// <summary>Sign ins and the common steps of the tests over HTTP.</summary>
public static class Steps
{
    public const string AdminPin = "246810";
    public const string RefereePin = "999999";
    public const string OrangePin = "111111";
    public const string BluePin = "222222";

    public static Task<string> AdminTokenAsync(this GameboardServer server) =>
        server.Store.Settings.AdminPinHash is null
            ? server.Client().TokenAsync("/api/admin/pin", AdminPin)
            : server.Client().TokenAsync("/api/admin/sign-in", AdminPin);

    public static Task<string> RefereeTokenAsync(this GameboardServer server, Guid eventId) =>
        server.Service<Gameboard.Server.Events.EventService>().Get(eventId).RefereePinHash is null
            ? server.Client().TokenAsync($"/api/events/{eventId}/referee/pin", RefereePin)
            : server.Client().TokenAsync($"/api/events/{eventId}/referee/sign-in", RefereePin);

    public static Task<string> TeamTokenAsync(this GameboardServer server, Guid eventId, Guid teamId, string pin) =>
        server.Client().TokenAsync($"/api/events/{eventId}/teams/{teamId}/sign-in", pin);

    /// <summary>Sends a request and checks that it succeeded.</summary>
    public static async Task<HttpResponseMessage> OkAsync(this Task<HttpResponseMessage> request)
    {
        var response = await request;
        if (!response.IsSuccessStatusCode) Assert.Fail($"{response.StatusCode}: {await response.Content.ReadAsStringAsync()}");
        return response;
    }
}
