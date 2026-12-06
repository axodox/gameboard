using System.Net;
using System.Reflection;
using System.Net.Sockets;
using Gameboard.Desktop.Hosting;
using Gameboard.Desktop.Settings;
using Gameboard.Domain.Events;
using Gameboard.Domain.Games;
using Gameboard.Domain.Templates;
using Gameboard.Server.Storage;
using Microsoft.AspNetCore.SignalR.Client;
using Microsoft.Extensions.Time.Testing;

namespace Gameboard.Desktop.Tests;

/// <summary>
/// A data folder of its own for a test and a host on it (not started), with fake time. The website really listens
/// (Kestrel), on a free port.
/// </summary>
public sealed class HostFixture : IAsyncDisposable
{
    public static readonly DateTimeOffset T0 = new(2026, 12, 4, 17, 30, 0, TimeSpan.FromHours(1));

    private readonly List<IAsyncDisposable> disposables = [];

    public HostFixture()
    {
        Directory.CreateDirectory(Root);
        Host = new ServerHost(new ServerHostOptions
        {
            DataFolder = Data,
            ContentRoot = Root,
            Time = Time,
            // No web app build: only the API is served
            Configure = builder => builder.Configuration["Web:Root"] = Path.Combine(Root, "web")
        });
    }

    public string Root { get; } = Path.Combine(Path.GetTempPath(), "gameboard-desktop-tests", Guid.NewGuid().ToString("N"));
    public string Data => Path.Combine(Root, "data");
    public FakeTimeProvider Time { get; } = new(T0);
    public ServerHost Host { get; }

    public string PathOf(string relativePath) => Path.Combine(Root, relativePath);

    /// <summary>Prepares the data folder before the host starts: the settings with a free port, and <paramref name="setup"/>.</summary>
    public async Task<int> PrepareAsync(Func<DataStore, Task>? setup = null, int? port = null)
    {
        var chosen = port ?? FreePort();
        using var store = new DataStore(Data, TimeProvider.System);
        await store.LoadAsync();
        await store.UpdateSettingsAsync(settings => settings with { Port = chosen });
        if (setup is not null) await setup(store);
        return chosen;
    }

    /// <summary>Prepares the data folder and starts the host, which must then run.</summary>
    public async Task<int> StartAsync(Func<DataStore, Task>? setup = null)
    {
        var port = await PrepareAsync(setup);
        await Host.StartAsync();
        Assert.Equal(WebsiteState.Running, Host.State);
        return port;
    }

    /// <summary>A client of the website on this machine, trusting its certificate.</summary>
    public HttpClient Client(int port)
    {
        var client = new HttpClient(new SocketsHttpHandler
        {
            SslOptions = { RemoteCertificateValidationCallback = (_, _, _, _) => true },
            // A new connection for every request, so a stopped website is noticed at once
            PooledConnectionLifetime = TimeSpan.Zero
        })
        {
            BaseAddress = new Uri($"https://localhost:{port}"),
            Timeout = TimeSpan.FromSeconds(10)
        };
        return client;
    }

    /// <summary>Whether the website answers on the port.</summary>
    public async Task<bool> AnswersAsync(int port)
    {
        using var client = Client(port);
        try
        {
            return (await client.GetAsync("/api/client-settings")).IsSuccessStatusCode;
        }
        catch (HttpRequestException)
        {
            return false;
        }
    }

    /// <summary>A screen following the event live (a device the status counts).</summary>
    public async Task<HubConnection> ScreenAsync(int port, Guid eventId)
    {
        var connection = new HubConnectionBuilder()
            .WithUrl($"https://localhost:{port}/hubs/events", options =>
            {
                options.HttpMessageHandlerFactory = _ => new HttpClientHandler { ServerCertificateCustomValidationCallback = HttpClientHandler.DangerousAcceptAnyServerCertificateValidator };
                options.WebSocketConfiguration = socket => socket.RemoteCertificateValidationCallback = (_, _, _, _) => true;
            })
            .Build();
        disposables.Add(connection);
        await connection.StartAsync();
        await connection.InvokeAsync<object>("Join", eventId, "screen");
        return connection;
    }

    public static int FreePort()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        return ((IPEndPoint)listener.LocalEndpoint).Port;
    }

    /// <summary>Takes a port the way another program would, on every address.</summary>
    public static TcpListener Occupy(int port)
    {
        var listener = new TcpListener(IPAddress.IPv6Any, port);
        listener.Server.DualMode = true;
        listener.Start();
        return listener;
    }

    /// <summary>Takes a port on IPv4 only (<c>0.0.0.0</c>), as many servers do (Python's http.server, Node).</summary>
    public static TcpListener OccupyIPv4(int port)
    {
        var listener = new TcpListener(IPAddress.Any, port);
        listener.Start();
        return listener;
    }

    /// <summary>
    /// Advances the fake time in steps until <paramref name="task"/> completes, so file operations retrying a locked
    /// file give up. The short real delay lets continuations run between the steps.
    /// </summary>
    public async Task CompleteAsync(Task task)
    {
        for (var step = 0; step < 2000 && !task.IsCompleted; step++)
        {
            Time.Advance(FileRetry.Delay);
            await Task.Delay(2);
        }
        await task;
    }

    /// <summary>Advances the fake time in steps until <paramref name="condition"/> holds.</summary>
    public async Task UntilAsync(Func<bool> condition)
    {
        for (var step = 0; step < 2000 && !condition(); step++)
        {
            Time.Advance(FileRetry.Delay);
            await Task.Delay(2);
        }
        Assert.True(condition());
    }

    public async ValueTask DisposeAsync()
    {
        foreach (var disposable in disposables) await disposable.DisposeAsync();
        await Host.DisposeAsync();
        if (Directory.Exists(Root)) Directory.Delete(Root, recursive: true);
    }
}

/// <summary>Sample data: a game, a template and events in different phases.</summary>
public static class Sample
{
    public static Game Game() => new()
    {
        Name = "Platformer race",
        MatchLength = TimeSpan.FromMinutes(25),
        Rules = [new ScoringRule { Name = "Coins collected", Type = RuleType.Positive, Points = 10 }]
    };

    /// <summary>An event planned for <see cref="HostFixture.T0"/>, with two approved teams.</summary>
    public static GameEvent PlannedEvent(string eventName)
    {
        var template = new EventTemplate { Name = eventName, PlannedStartTime = new TimeOnly(17, 30), Agenda = [new TemplateItem { Game = Game() }] };
        var ev = template.StartEvent(HostFixture.T0.AddHours(-1), HostFixture.T0);
        foreach (var (name, color, member) in new[] { ("Team Orange", "#FF8A3D", "Anna"), ("Team Blue", "#3DA5FF", "Gergő") })
        {
            var team = ev.CreateTeam(name, color, null);
            ev.AddMember(team.Id, member);
            ev.ApproveTeam(team.Id, true);
        }
        return ev;
    }

    /// <summary>An event whose first match runs.</summary>
    public static GameEvent RunningEvent(string name)
    {
        var ev = PlannedEvent(name);
        ev.StartMatch(HostFixture.T0);
        return ev;
    }
}

/// <summary>The window's side of the view model: records what it was asked to do, and answers the dialogs as told.</summary>
public sealed class FakeShell : IDesktopShell
{
    public List<string> Urls { get; } = [];
    public List<string> Copied { get; } = [];
    public List<string> Folders { get; } = [];
    public List<string> Shown { get; } = [];
    public List<ConfirmDialog> Dialogs { get; } = [];
    public List<(string Name, string FileType, string Extension)> SavePickers { get; } = [];

    /// <summary>What the next file pickers answer (null: cancelled).</summary>
    public string? SavePath { get; set; }
    public string? OpenPath { get; set; }

    /// <summary>What the next dialogs answer.</summary>
    public DialogResult Answer { get; set; } = new(true, true);

    public string DownloadsFolder { get; set; } = "";

    public void Post(Action action) => action();
    public void OpenUrl(string url) => Urls.Add(url);
    /// <summary>Whether the clipboard takes the text.</summary>
    public bool ClipboardFree { get; set; } = true;

    public bool CopyText(string text)
    {
        if (ClipboardFree) Copied.Add(text);
        return ClipboardFree;
    }
    public void OpenFolder(string folder) => Folders.Add(folder);
    public void ShowInFolder(string file) => Shown.Add(file);

    public Task<string?> PickSaveFileAsync(string suggestedName, string fileType, string extension)
    {
        SavePickers.Add((suggestedName, fileType, extension));
        return Task.FromResult(SavePath);
    }

    public Task<string?> PickOpenFileAsync(string extension) => Task.FromResult(OpenPath);

    public Task<DialogResult> ConfirmAsync(ConfirmDialog dialog)
    {
        Dialogs.Add(dialog);
        return Task.FromResult(Answer);
    }

    /// <summary>The certificates this PC trusts.</summary>
    public List<byte[]> Trusted { get; } = [];

    /// <summary>What the security warning of Windows answers ("Yes": true), or the error adding the certificate fails with.</summary>
    public bool TrustAnswer { get; set; } = true;
    public Exception? TrustError { get; set; }

    public bool IsTrusted(byte[] certificate) => Trusted.Any(trusted => trusted.SequenceEqual(certificate));

    public Task<bool> TrustAsync(byte[] certificate)
    {
        if (TrustError is not null) return Task.FromException<bool>(TrustError);
        if (TrustAnswer) Trusted.Add(certificate);
        return Task.FromResult(TrustAnswer);
    }
}

/// <summary>Facts of the build the test project gets from MSBuild (see its .csproj).</summary>
public static class BuildFacts
{
    /// <summary>The folder of the desktop app's project.</summary>
    public static string DesktopProject => Get("DesktopProject");

    /// <summary>The desktop app's program, Gameboard.exe, as it was built before the tests.</summary>
    public static string DesktopApp => Path.ChangeExtension(Get("DesktopApp"), ".exe");

    private static string Get(string key) =>
        typeof(BuildFacts).Assembly.GetCustomAttributes<AssemblyMetadataAttribute>().Single(attribute => attribute.Key == key).Value!;
}
