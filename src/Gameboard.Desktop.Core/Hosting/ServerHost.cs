using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using Gameboard.Server;
using Gameboard.Server.Live;
using Gameboard.Server.Security;
using Gameboard.Server.Storage;
using Gameboard.Server.Web;
using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;

namespace Gameboard.Desktop.Hosting;

/// <summary>Where the website is in its life.</summary>
public enum WebsiteState
{
    /// <summary>Not started yet, or stopped for good (the app quits).</summary>
    Stopped,
    Starting,
    Running,

    /// <summary>Stopped for a moment: a port change or an import.</summary>
    Restarting,

    /// <summary>It could not start, see <see cref="HostStatus.Failure"/>; it starts again with "Try again" or a port change.</summary>
    Failed
}

public enum FailureKind
{
    /// <summary>The port cannot be listened on: another program uses it, or Windows reserves it.</summary>
    PortUnavailable,

    /// <summary>Another Gameboard (a second copy of the app, or the server) uses the data folder.</summary>
    DataFolderInUse,

    /// <summary>A data file (or the root certificate) cannot be read; the detail names it.</summary>
    DataDamaged,
    Other
}

/// <summary>Why the website is not running.</summary>
/// <param name="Port">The port it tried to listen on.</param>
/// <param name="Detail">The error, in English (the messages of the server).</param>
public sealed record HostFailure(FailureKind Kind, int Port, string Detail);

/// <summary>The settings of a <see cref="ServerHost"/>.</summary>
public sealed record ServerHostOptions
{
    /// <summary>The data folder (see <see cref="DataFolderFor"/>).</summary>
    public required string DataFolder { get; init; }

    /// <summary>The folder of the web app's files (<c>wwwroot</c>) and the settings files: the app's own folder.</summary>
    public string ContentRoot { get; init; } = AppContext.BaseDirectory;

    /// <summary>The command line, which may override the website's settings like the server's.</summary>
    public string[] Args { get; init; } = [];

    public TimeProvider Time { get; init; } = TimeProvider.System;
    public ILoggerFactory Logging { get; init; } = NullLoggerFactory.Instance;

    /// <summary>Changes the website's settings after the ones above (tests).</summary>
    public Action<WebApplicationBuilder>? Configure { get; init; }
}

/// <summary>What the tray menu and the settings window show, read at once (<see cref="ServerHost.Status"/>).</summary>
/// <param name="Port">The port of the settings, the website's when it runs.</param>
/// <param name="Address">The address phones open (the machine's network address), as the QR codes show it.</param>
/// <param name="Devices">The screens, phones and admin pages following an event.</param>
/// <param name="RunningEvents">The names of the events with a match started and not finished yet.</param>
/// <param name="ScoreboardUrl">What "Open scoreboard" opens: the big screen of the current event, or the games and events page.</param>
/// <param name="AdminPinSet">False on the first run and after "Reset admin PIN".</param>
/// <param name="Certificate">The root certificate the phones install, null while the website does not run.</param>
/// <param name="IsLoaded">Whether the data is loaded (it can be exported), also when the website could not start.</param>
public sealed record HostStatus(
    WebsiteState State,
    HostFailure? Failure,
    int Port,
    string Address,
    int Devices,
    IReadOnlyList<string> RunningEvents,
    string ScoreboardUrl,
    bool AdminPinSet,
    Language Language,
    RootCertificate? Certificate,
    bool IsLoaded);

/// <param name="Content">The certificate without its key (DER, the content of a <c>.cer</c> file).</param>
public sealed record RootCertificate(byte[] Content, DateTimeOffset Expires);

/// <summary>
/// Runs the website in this process (see <see cref="Website"/>), and restarts it for a port change or an import. It
/// keeps the data store loaded between restarts (the data folder stays locked), and reports why the website could not
/// start instead of throwing, so the settings window can show it and let the user fix it.
/// </summary>
/// <remarks>Operations run one at a time: a second click waits for the first one to finish.</remarks>
public sealed class ServerHost(ServerHostOptions options) : IAsyncDisposable
{
    /// <summary>How long stopping waits for the open requests (live connections are closed at once).</summary>
    public static readonly TimeSpan ShutdownTimeout = TimeSpan.FromSeconds(5);

    private readonly SemaphoreSlim gate = new(1, 1);
    private readonly ILogger logger = options.Logging.CreateLogger<ServerHost>();
    private WebApplication? app;
    private SessionService? sessions;
    private volatile Running? running;
    private volatile DataStore? store;

    /// <summary>The state and its failure, replaced together, so a snapshot never sees one without the other.</summary>
    private volatile Phase phase = new(WebsiteState.Stopped, null);

    /// <summary>
    /// The data folder: the one of the command line (<c>--Storage:DataFolder=</c>, like the server), the app's own
    /// folder when it is installed (<paramref name="packageFolder"/>: AppData of a packaged app is redirected, so
    /// "Open folder" would show another folder), or the server's default.
    /// </summary>
    public static string DataFolderFor(string[] args, string? packageFolder) =>
        new ConfigurationBuilder().AddCommandLine(args).Build()["Storage:DataFolder"]
        ?? (packageFolder is null ? DataStore.DefaultFolder : Path.Combine(packageFolder, "data"));

    /// <summary>
    /// The key of the app instance running on <paramref name="dataFolder"/>: a second start on the same folder hands
    /// over to it (two copies would fight over its lock and port), one on another folder (tests) runs on its own.
    /// Windows paths ignore case and a trailing separator, so the key does too.
    /// </summary>
    public static string InstanceKey(string dataFolder)
    {
        var path = Path.TrimEndingDirectorySeparator(Path.GetFullPath(dataFolder)).ToUpperInvariant();
        return "Gameboard-" + Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(path)))[..16];
    }

    /// <summary>Raised (on any thread) when the state or the settings changed.</summary>
    public event EventHandler? Changed;

    public string DataFolder { get; } = Path.GetFullPath(options.DataFolder);

    public WebsiteState State => phase.State;

    /// <summary>A snapshot of everything the tray menu and the settings window show.</summary>
    public HostStatus Status()
    {
        var data = store;
        var website = running;
        var current = phase;
        var settings = data?.Settings ?? new AppSettings();
        var live = data?.Events.All.Where(ev => ev.IsActive && ev.FinishedAt is null && ev.ArchivedAt is null).ToList() ?? [];
        var started = live.Where(ev => ev.IsRunning).ToList();
        // On the event day the big screen is opened before the first match, when the event is the only planned one
        var shown = started.Count > 0 ? started : live;
        var local = $"https://localhost:{settings.Port}";
        return new HostStatus(
            current.State,
            current.Failure,
            settings.Port,
            SiteAddress.ForThisMachine(settings.Port),
            website?.Live.Count ?? 0,
            started.Select(ev => ev.Name).ToList(),
            shown.Count == 1 ? $"{local}/screen/{shown[0].Id}" : $"{local}/admin",
            settings.AdminPinHash is not null,
            settings.DefaultLanguage,
            website?.Certificate,
            data is not null);
    }

    /// <summary>
    /// Loads the data and starts the website; on failure the state is <see cref="WebsiteState.Failed"/>. Nothing
    /// happens if it runs already ("Try again" clicked while a port change which started it was saved).
    /// </summary>
    public Task StartAsync() => RunAsync(() => State == WebsiteState.Running ? Task.FromResult(true) : StartCoreAsync(WebsiteState.Starting));

    /// <summary>
    /// Saves the new port and restarts the website on it. A port which cannot be used is not kept: the old one is put
    /// back, and the website runs on it again if it ran before.
    /// </summary>
    /// <returns>Null if the website runs on the new port, otherwise why it could not start on it.</returns>
    public Task<HostFailure?> ChangePortAsync(int port) => RunAsync(async () =>
    {
        var data = store!;
        var old = data.Settings.Port;
        var wasRunning = State == WebsiteState.Running;
        await data.UpdateSettingsAsync(settings => settings with { Port = port });
        await StopWebsiteAsync(WebsiteState.Restarting);
        if (await StartCoreAsync(WebsiteState.Restarting)) return null;

        var failure = phase.Failure;
        await data.UpdateSettingsAsync(settings => settings with { Port = old });
        // Otherwise it stays failed with the new port's problem; "Try again" starts it on the old port
        if (wasRunning) await StartCoreAsync(WebsiteState.Restarting);
        return failure;
    });

    public Task SetLanguageAsync(Language language) => RunAsync(async () =>
    {
        await store!.UpdateSettingsAsync(settings => settings with { DefaultLanguage = language });
        Raise();
    });

    /// <summary>"Reset admin PIN": ends every admin session; the games and events page asks for a new PIN. The website must run.</summary>
    public Task ResetAdminPinAsync() => RunAsync(async () =>
    {
        await sessions!.ResetAdminPinAsync();
        Raise();
    });

    /// <summary>Writes a zip of all data. The data must be loaded.</summary>
    public Task ExportAsync(Stream destination) => RunAsync(() => store!.ExportAsync(destination));

    /// <summary>
    /// Writes the backup made before an import: an export when the data is loaded, otherwise a zip of every file of the
    /// data folder as it is, so data which could not be loaded (a damaged file) is not lost with the import.
    /// </summary>
    public Task BackupAsync(Stream destination) => RunAsync(() =>
    {
        if (store is { } data) return data.ExportAsync(destination);
        ZipFile.CreateFromDirectory(DataFolder, destination);
        return Task.CompletedTask;
    });

    /// <summary>
    /// Stops the website, replaces the data with the content of an export and starts the website again. An invalid
    /// export changes nothing (the website starts again on the old data) and is thrown.
    /// </summary>
    /// <returns>Whether the website runs again (the imported settings may name a port in use on this PC).</returns>
    /// <exception cref="InvalidDataException">The zip is not a valid export.</exception>
    /// <exception cref="IOException">The files could not be written or swapped in; the data folder is unchanged.</exception>
    public Task<bool> ImportAsync(Stream zip) => RunAsync(async () =>
    {
        await StopWebsiteAsync(WebsiteState.Restarting);
        store?.Dispose();
        store = null;
        try
        {
            await DataStore.ImportAsync(zip, DataFolder, options.Time, options.Logging.CreateLogger<DataStore>());
        }
        catch
        {
            await StartCoreAsync(WebsiteState.Restarting);
            throw;
        }
        return await StartCoreAsync(WebsiteState.Restarting);
    });

    /// <summary>Stops the website and unlocks the data folder (the app quits).</summary>
    public async ValueTask DisposeAsync() => await RunAsync(async () =>
    {
        await StopWebsiteAsync(WebsiteState.Stopped);
        store?.Dispose();
        store = null;
    });

    private async Task RunAsync(Func<Task> operation) => await RunAsync(async () =>
    {
        await operation();
        return true;
    });

    /// <summary>Runs one operation at a time, off the UI thread (building and starting the website takes a moment).</summary>
    private async Task<T> RunAsync<T>(Func<Task<T>> operation)
    {
        await gate.WaitAsync();
        try
        {
            return await Task.Run(operation);
        }
        finally
        {
            gate.Release();
        }
    }

    /// <summary>Loads the data if it is not loaded, then builds and starts the website. Returns whether it runs.</summary>
    private async Task<bool> StartCoreAsync(WebsiteState starting)
    {
        SetState(starting);
        WebApplication? website = null;
        try
        {
            if (store is null)
            {
                // A store which fails to load unlocks the folder itself
                var loaded = new DataStore(DataFolder, options.Time, options.Logging.CreateLogger<DataStore>());
                await loaded.LoadAsync();
                store = loaded;
            }
            website = Build(store);
            await website.UseGameboardAsync();
        }
        catch (Exception exception)
        {
            if (website is not null) await website.DisposeAsync();
            return Fail(KindOf(exception), exception);
        }

        try
        {
            await website.StartAsync();
        }
        catch (Exception exception)
        {
            // Binding the port is all that can fail when the website starts
            await website.DisposeAsync();
            return Fail(FailureKind.PortUnavailable, exception);
        }

        app = website;
        sessions = website.Services.GetRequiredService<SessionService>();
        var root = website.Services.GetRequiredService<CertificateAuthority>().Root;
        running = new Running(website.Services.GetRequiredService<LiveUpdates>(), new RootCertificate(root.RawData, new DateTimeOffset(root.NotAfter)));
        SetState(WebsiteState.Running);
        logger.LogInformation("The website runs on port {Port}.", store.Settings.Port);
        return true;
    }

    private static FailureKind KindOf(Exception exception) => exception switch
    {
        PortInUseException => FailureKind.PortUnavailable,
        DataFolderInUseException => FailureKind.DataFolderInUse,
        InvalidDataException => FailureKind.DataDamaged,
        _ => FailureKind.Other
    };

    private bool Fail(FailureKind kind, Exception exception)
    {
        logger.LogError(exception, "The website could not start ({Kind}).", kind);
        SetState(WebsiteState.Failed, new HostFailure(kind, store?.Settings.Port ?? AppSettings.DefaultPort, exception.Message));
        return false;
    }

    private WebApplication Build(DataStore data)
    {
        var builder = WebApplication.CreateBuilder(new WebApplicationOptions { Args = options.Args, ContentRootPath = options.ContentRoot });
        builder.AddGameboard();
        builder.Services.AddSingleton(options.Time);
        // The host owns the store: the website's container does not dispose instances it did not create
        builder.Services.AddSingleton(data);
        builder.Services.Configure<HostOptions>(host => host.ShutdownTimeout = ShutdownTimeout);
        options.Configure?.Invoke(builder);
        return builder.Build();
    }

    private async Task StopWebsiteAsync(WebsiteState next)
    {
        var website = app;
        app = null;
        sessions = null;
        running = null;
        SetState(next);
        if (website is null) return;
        await website.StopAsync();
        await website.DisposeAsync();
    }

    private void SetState(WebsiteState next, HostFailure? failure = null)
    {
        phase = new Phase(next, failure);
        Raise();
    }

    private void Raise() => Changed?.Invoke(this, EventArgs.Empty);

    /// <summary>What the running website shares with the window: read without the gate, so kept apart from the app.</summary>
    private sealed record Running(LiveUpdates Live, RootCertificate Certificate);

    private sealed record Phase(WebsiteState State, HostFailure? Failure);
}
