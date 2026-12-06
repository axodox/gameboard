using System.IO.Compression;
using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography.X509Certificates;
using System.Text.Json;
using Gameboard.Desktop.Hosting;
using Gameboard.Server.Security;
using Gameboard.Server.Storage;

namespace Gameboard.Desktop.Tests;

/// <summary>The website running in the desktop app's process, restarted for port changes and imports.</summary>
public sealed class ServerHostTests : IAsyncLifetime
{
    private readonly HostFixture fixture = new();
    private ServerHost Host => fixture.Host;

    public Task InitializeAsync() => Task.CompletedTask;

    public async Task DisposeAsync() => await fixture.DisposeAsync();

    [Fact]
    public async Task The_website_runs_on_the_port_of_the_settings_until_the_host_stops()
    {
        var states = new List<WebsiteState>();
        Host.Changed += (_, _) => states.Add(Host.State);
        Assert.Equal(WebsiteState.Stopped, Host.Status().State);
        Assert.False(Host.Status().IsLoaded);

        var port = await fixture.StartAsync();

        Assert.Equal([WebsiteState.Starting, WebsiteState.Running], states);
        Assert.True(await fixture.AnswersAsync(port));
        var status = Host.Status();
        Assert.Equal(port, status.Port);
        Assert.Null(status.Failure);
        Assert.True(status.IsLoaded);
        Assert.EndsWith($":{port}", status.Address);
        Assert.Equal(0, status.Devices);
        Assert.Empty(status.RunningEvents);
        Assert.Equal($"https://localhost:{port}/admin", status.ScoreboardUrl);
        Assert.False(status.AdminPinSet);
        Assert.Equal(Language.En, status.Language);
        Assert.Equal(Path.GetFullPath(fixture.Data), Host.DataFolder);

        // The root certificate the phones install
        var certificate = X509CertificateLoader.LoadCertificate(status.Certificate!.Content);
        Assert.False(certificate.HasPrivateKey);
        Assert.Contains("Gameboard root", certificate.Subject);
        Assert.Equal(new DateTimeOffset(certificate.NotAfter), status.Certificate.Expires);
        Assert.True(status.Certificate.Expires > HostFixture.T0.AddYears(19));

        await Host.DisposeAsync();

        Assert.Equal(WebsiteState.Stopped, Host.State);
        Assert.Null(Host.Status().Certificate);
        Assert.False(await fixture.AnswersAsync(port));
        // The data folder is free again
        using var store = new DataStore(fixture.Data, TimeProvider.System);
        await store.LoadAsync();
    }

    [Fact]
    public async Task A_host_which_never_started_stops_without_doing_anything()
    {
        await Host.DisposeAsync();

        Assert.Equal(WebsiteState.Stopped, Host.State);
        Assert.False(Directory.Exists(fixture.Data));
    }

    [Fact]
    public async Task The_status_counts_the_devices_and_names_the_running_events()
    {
        var running = Sample.RunningEvent("Friday team building");
        var planned = Sample.PlannedEvent("Next week");
        var port = await fixture.StartAsync(async store =>
        {
            await store.Events.SaveAsync(running);
            await store.Events.SaveAsync(planned);
        });

        await fixture.ScreenAsync(port, running.Id);
        await fixture.ScreenAsync(port, planned.Id);

        var status = Host.Status();
        Assert.Equal(2, status.Devices);
        Assert.Equal(["Friday team building"], status.RunningEvents);
        // The big screen of the running event
        Assert.Equal($"https://localhost:{port}/screen/{running.Id}", status.ScoreboardUrl);
    }

    [Fact]
    public async Task Open_scoreboard_opens_the_only_planned_event_before_its_first_match()
    {
        var planned = Sample.PlannedEvent("Friday team building");
        var removed = Sample.PlannedEvent("Removed");
        removed.IsActive = false;
        var finished = Sample.RunningEvent("Finished");
        finished.FinishedAt = HostFixture.T0;
        var archived = Sample.PlannedEvent("Archived");
        archived.ArchivedAt = HostFixture.T0;
        var port = await fixture.StartAsync(async store =>
        {
            foreach (var ev in new[] { planned, removed, finished, archived }) await store.Events.SaveAsync(ev);
        });

        Assert.Equal($"https://localhost:{port}/screen/{planned.Id}", Host.Status().ScoreboardUrl);
        Assert.Empty(Host.Status().RunningEvents);
    }

    [Fact]
    public async Task Open_scoreboard_opens_the_games_and_events_page_when_several_events_could_be_meant()
    {
        var port = await fixture.StartAsync(async store =>
        {
            await store.Events.SaveAsync(Sample.RunningEvent("Room A"));
            await store.Events.SaveAsync(Sample.RunningEvent("Room B"));
        });

        Assert.Equal($"https://localhost:{port}/admin", Host.Status().ScoreboardUrl);
        Assert.Equal(["Room A", "Room B"], Host.Status().RunningEvents.Order());
    }

    [Fact]
    public async Task A_new_port_restarts_the_website_on_it()
    {
        var old = await fixture.StartAsync();
        var port = HostFixture.FreePort();
        var states = new List<WebsiteState>();
        Host.Changed += (_, _) => states.Add(Host.State);

        Assert.Null(await Host.ChangePortAsync(port));

        Assert.Equal([WebsiteState.Restarting, WebsiteState.Restarting, WebsiteState.Running], states);
        Assert.Equal(port, Host.Status().Port);
        Assert.True(await fixture.AnswersAsync(port));
        Assert.False(await fixture.AnswersAsync(old));
        Assert.Contains($"\"port\": {port}", await File.ReadAllTextAsync(Path.Combine(fixture.Data, "settings.json")));
    }

    [Fact]
    public async Task A_port_which_cannot_be_used_is_not_kept_and_the_website_stays_on_the_old_one()
    {
        var old = await fixture.StartAsync();
        var taken = HostFixture.FreePort();
        using var other = HostFixture.Occupy(taken);

        var failure = await Host.ChangePortAsync(taken);

        Assert.Equal(new HostFailure(FailureKind.PortUnavailable, taken, failure!.Detail), failure);
        Assert.Equal(WebsiteState.Running, Host.State);
        Assert.Equal(old, Host.Status().Port);
        Assert.True(await fixture.AnswersAsync(old));
    }

    [Fact]
    public async Task A_port_another_program_holds_on_ipv4_only_cannot_be_used()
    {
        // Phones connect with IPv4: Gameboard listening on IPv6 only would leave them to the other program
        var old = await fixture.StartAsync();
        var taken = HostFixture.FreePort();
        using var other = HostFixture.OccupyIPv4(taken);

        Assert.Equal(FailureKind.PortUnavailable, (await Host.ChangePortAsync(taken))!.Kind);
        Assert.Equal(old, Host.Status().Port);
        Assert.True(await fixture.AnswersAsync(old));

        // Also at the start
        await Host.DisposeAsync();
        await using var host = new ServerHost(new ServerHostOptions { DataFolder = fixture.Data, ContentRoot = fixture.Root, Time = fixture.Time });
        await fixture.PrepareAsync(port: taken);
        await host.StartAsync();
        Assert.Equal(FailureKind.PortUnavailable, host.Status().Failure!.Kind);
    }

    [Fact]
    public async Task A_port_bound_but_not_listened_on_yet_stops_the_start_when_the_website_binds_it()
    {
        // No listener shows it (as a port Windows reserves): Kestrel finds out when it binds
        var taken = await fixture.PrepareAsync();
        using var other = new System.Net.Sockets.Socket(System.Net.Sockets.SocketType.Stream, System.Net.Sockets.ProtocolType.Tcp);
        other.Bind(new IPEndPoint(IPAddress.IPv6Any, taken));

        await Host.StartAsync();

        Assert.Equal(WebsiteState.Failed, Host.State);
        Assert.Equal(FailureKind.PortUnavailable, Host.Status().Failure!.Kind);
    }

    [Fact]
    public async Task Try_again_while_a_port_change_starts_the_website_keeps_it_running()
    {
        var taken = await fixture.PrepareAsync();
        using var other = HostFixture.Occupy(taken);
        await Host.StartAsync();
        Assert.Equal(WebsiteState.Failed, Host.State);
        var port = HostFixture.FreePort();

        // Enter in the port box, then "Try again" at once: the second waits for the first
        var change = Host.ChangePortAsync(port);
        var retry = Host.StartAsync();
        Assert.Null(await change);
        await retry;

        Assert.Equal(WebsiteState.Running, Host.State);
        Assert.Null(Host.Status().Failure);
        Assert.Equal(port, Host.Status().Port);
        Assert.True(await fixture.AnswersAsync(port));
    }

    [Fact]
    public async Task A_port_used_by_another_program_stops_the_start_until_another_port_is_chosen()
    {
        var taken = await fixture.PrepareAsync();
        var other = HostFixture.Occupy(taken);

        await Host.StartAsync();

        var status = Host.Status();
        Assert.Equal(WebsiteState.Failed, status.State);
        Assert.Equal(FailureKind.PortUnavailable, status.Failure!.Kind);
        Assert.Equal(taken, status.Failure.Port);
        Assert.Contains(taken.ToString(), status.Failure.Detail);
        // The data is loaded: it can be exported, and the port changed
        Assert.True(status.IsLoaded);
        Assert.Null(status.Certificate);

        // Another port which cannot be used either: the failure names it, the settings keep the old one
        var alsoTaken = HostFixture.FreePort();
        using (HostFixture.Occupy(alsoTaken))
        {
            Assert.Equal(alsoTaken, (await Host.ChangePortAsync(alsoTaken))!.Port);
            Assert.Equal(WebsiteState.Failed, Host.State);
            Assert.Equal(alsoTaken, Host.Status().Failure!.Port);
            Assert.Equal(taken, Host.Status().Port);
        }

        // "Try again" once the other program released the port
        other.Stop();
        await Host.StartAsync();
        Assert.Equal(WebsiteState.Running, Host.State);
        Assert.True(await fixture.AnswersAsync(taken));

        var port = HostFixture.FreePort();
        Assert.Null(await Host.ChangePortAsync(port));
        Assert.True(await fixture.AnswersAsync(port));
    }

    [Fact]
    public async Task A_data_folder_used_by_another_gameboard_stops_the_start()
    {
        await fixture.PrepareAsync();
        using (var other = new DataStore(fixture.Data, TimeProvider.System))
        {
            await other.LoadAsync();

            await fixture.CompleteAsync(Host.StartAsync());

            var status = Host.Status();
            Assert.Equal(WebsiteState.Failed, status.State);
            Assert.Equal(FailureKind.DataFolderInUse, status.Failure!.Kind);
            Assert.False(status.IsLoaded);
            Assert.Equal(AppSettings.DefaultPort, status.Port);
        }

        await Host.StartAsync();
        Assert.Equal(WebsiteState.Running, Host.State);
    }

    [Fact]
    public async Task A_damaged_data_file_stops_the_start_with_its_name()
    {
        await fixture.PrepareAsync();
        var file = $"{Guid.NewGuid()}.json";
        Directory.CreateDirectory(Path.Combine(fixture.Data, "games"));
        await File.WriteAllTextAsync(Path.Combine(fixture.Data, "games", file), "{ broken");

        await Host.StartAsync();

        var failure = Host.Status().Failure!;
        Assert.Equal(FailureKind.DataDamaged, failure.Kind);
        Assert.Contains(file, failure.Detail);
        Assert.False(Host.Status().IsLoaded);
    }

    [Fact]
    public async Task A_damaged_root_certificate_stops_the_start_after_the_data_loaded()
    {
        await fixture.PrepareAsync();
        Directory.CreateDirectory(Path.Combine(fixture.Data, "certificates"));
        await File.WriteAllTextAsync(Path.Combine(fixture.Data, "certificates", CertificateAuthority.RootFile), "broken");

        await Host.StartAsync();

        var status = Host.Status();
        Assert.Equal(FailureKind.DataDamaged, status.Failure!.Kind);
        Assert.Contains(CertificateAuthority.RootFile, status.Failure.Detail);
        Assert.True(status.IsLoaded);
    }

    [Fact]
    public async Task Other_problems_stop_the_start_with_their_message()
    {
        // The data folder's parent is a file
        await File.WriteAllTextAsync(fixture.Data, "not a folder");
        await using var host = new ServerHost(new ServerHostOptions { DataFolder = Path.Combine(fixture.Data, "data"), Time = fixture.Time });

        await host.StartAsync();

        Assert.Equal(FailureKind.Other, host.Status().Failure!.Kind);
        Assert.False(string.IsNullOrEmpty(host.Status().Failure!.Detail));
    }

    [Fact]
    public async Task Without_a_build_of_the_web_app_in_its_folder_the_website_serves_the_api()
    {
        var port = await fixture.PrepareAsync();
        await using var host = new ServerHost(new ServerHostOptions { DataFolder = fixture.Data, ContentRoot = fixture.Root, Time = fixture.Time });

        await host.StartAsync();

        Assert.Equal(WebsiteState.Running, host.State);
        Assert.True(await fixture.AnswersAsync(port));
    }

    [Fact]
    public async Task The_language_is_saved_for_the_website_and_the_window()
    {
        var port = await fixture.StartAsync();
        var changes = 0;
        Host.Changed += (_, _) => changes++;

        await Host.SetLanguageAsync(Language.Hu);

        Assert.Equal(1, changes);
        Assert.Equal(Language.Hu, Host.Status().Language);
        using var client = fixture.Client(port);
        var settings = await client.GetFromJsonAsync<JsonElement>("/api/client-settings");
        Assert.Equal("hu", settings.GetProperty("defaultLanguage").GetString());
    }

    [Fact]
    public async Task Resetting_the_admin_pin_ends_the_admin_sessions()
    {
        var port = await fixture.StartAsync();
        using var client = fixture.Client(port);
        var created = await client.PostAsJsonAsync("/api/admin/pin", new { pin = "123456" });
        var token = (await created.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("token").GetString();
        Assert.True(Host.Status().AdminPinSet);

        await Host.ResetAdminPinAsync();

        Assert.False(Host.Status().AdminPinSet);
        using var request = new HttpRequestMessage(HttpMethod.Get, "/api/admin/session");
        request.Headers.Authorization = new("Bearer", token);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.SendAsync(request)).StatusCode);
    }

    [Fact]
    public async Task An_import_replaces_the_data_and_restarts_the_website()
    {
        var game = Sample.Game();
        var port = HostFixture.FreePort();
        var export = await ExportOfAsync(async store =>
        {
            await store.Games.SaveAsync(game);
            await store.UpdateSettingsAsync(settings => settings with { Port = port });
        });
        var old = await fixture.StartAsync();
        var states = new List<WebsiteState>();
        Host.Changed += (_, _) => states.Add(Host.State);

        Assert.True(await Host.ImportAsync(new MemoryStream(export)));

        Assert.Equal([WebsiteState.Restarting, WebsiteState.Restarting, WebsiteState.Running], states);
        // The settings are imported too, the port with them
        Assert.Equal(port, Host.Status().Port);
        Assert.True(await fixture.AnswersAsync(port));
        Assert.False(await fixture.AnswersAsync(old));
        using var client = fixture.Client(port);
        var games = await client.GetFromJsonAsync<JsonElement>("/api/admin/games");
        Assert.Equal(game.Id, games.EnumerateArray().Single().GetProperty("id").GetGuid());
    }

    [Fact]
    public async Task An_invalid_import_changes_nothing_and_the_website_runs_on()
    {
        var game = Sample.Game();
        var port = await fixture.StartAsync(async store => await store.Games.SaveAsync(game));

        await Assert.ThrowsAsync<InvalidDataException>(() => Host.ImportAsync(new MemoryStream("not a zip"u8.ToArray())));

        Assert.Equal(WebsiteState.Running, Host.State);
        using var client = fixture.Client(port);
        var games = await client.GetFromJsonAsync<JsonElement>("/api/admin/games");
        Assert.Equal(game.Id, games.EnumerateArray().Single().GetProperty("id").GetGuid());
    }

    [Fact]
    public async Task An_import_repairs_data_which_could_not_be_loaded()
    {
        // On a free port: the default one may be used by a Gameboard running on this PC
        var export = await ExportOfAsync(store => store.UpdateSettingsAsync(settings => settings with { Port = HostFixture.FreePort() }));
        await fixture.PrepareAsync();
        await File.WriteAllTextAsync(Path.Combine(fixture.Data, "settings.json"), "{ broken");
        await Host.StartAsync();
        Assert.Equal(FailureKind.DataDamaged, Host.Status().Failure!.Kind);

        Assert.True(await Host.ImportAsync(new MemoryStream(export)));

        Assert.Equal(WebsiteState.Running, Host.State);
    }

    [Fact]
    public async Task An_import_whose_port_is_used_here_replaces_the_data_but_the_website_cannot_start()
    {
        var taken = HostFixture.FreePort();
        using var other = HostFixture.Occupy(taken);
        var game = Sample.Game();
        var export = await ExportOfAsync(async store =>
        {
            await store.Games.SaveAsync(game);
            await store.UpdateSettingsAsync(settings => settings with { Port = taken });
        });
        await fixture.StartAsync();

        Assert.False(await Host.ImportAsync(new MemoryStream(export)));

        Assert.Equal(WebsiteState.Failed, Host.State);
        Assert.Equal(new HostFailure(FailureKind.PortUnavailable, taken, Host.Status().Failure!.Detail), Host.Status().Failure);
        Assert.True(File.Exists(Path.Combine(fixture.Data, "games", $"{game.Id}.json")));
    }

    [Fact]
    public async Task The_backup_before_an_import_is_an_export_of_loaded_data()
    {
        var game = Sample.Game();
        await fixture.StartAsync(async store => await store.Games.SaveAsync(game));
        using var zip = new MemoryStream();

        await Host.BackupAsync(zip);

        zip.Position = 0;
        using var archive = new ZipArchive(zip);
        Assert.Equal(["certificates/root.pfx", $"games/{game.Id}.json", "settings.json"], archive.Entries.Select(e => e.FullName).Order());
    }

    [Fact]
    public async Task The_backup_of_data_which_could_not_be_loaded_holds_its_files_as_they_are()
    {
        // A damaged file, next to the readable ones: those would be lost with the import otherwise
        var running = Sample.RunningEvent("Friday team building");
        await fixture.PrepareAsync(async store => await store.Events.SaveAsync(running));
        Directory.CreateDirectory(Path.Combine(fixture.Data, "games"));
        await File.WriteAllTextAsync(Path.Combine(fixture.Data, "games", $"{Guid.NewGuid()}.json"), "{ broken");
        await Host.StartAsync();
        Assert.Equal(FailureKind.DataDamaged, Host.Status().Failure!.Kind);
        using var zip = new MemoryStream();

        await Host.BackupAsync(zip);

        zip.Position = 0;
        using var archive = new ZipArchive(zip);
        var entries = archive.Entries.Select(e => e.FullName.Replace('\\', '/')).ToList();
        Assert.Contains($"events/{running.Id}.json", entries);
        Assert.Contains("settings.json", entries);
        using var broken = new StreamReader(archive.Entries.Single(e => e.FullName.StartsWith("games")).Open());
        Assert.Equal("{ broken", await broken.ReadToEndAsync());
    }

    [Fact]
    public async Task The_export_is_a_zip_of_the_data()
    {
        var game = Sample.Game();
        await fixture.StartAsync(async store => await store.Games.SaveAsync(game));
        using var zip = new MemoryStream();

        await Host.ExportAsync(zip);

        zip.Position = 0;
        using var archive = new ZipArchive(zip);
        Assert.Equal(["certificates/root.pfx", $"games/{game.Id}.json", "settings.json"], archive.Entries.Select(e => e.FullName).Order());
    }

    [Theory]
    [InlineData(new[] { "--Storage:DataFolder=D:\\events" }, null, "D:\\events")]
    [InlineData(new string[0], "C:\\Packages\\Gameboard\\LocalState", "C:\\Packages\\Gameboard\\LocalState\\data")]
    public void The_data_folder_is_the_command_lines_or_the_packages(string[] args, string? package, string expected) =>
        Assert.Equal(expected, ServerHost.DataFolderFor(args, package));

    [Fact]
    public void The_data_folder_of_an_app_which_is_not_installed_is_the_servers() =>
        Assert.Equal(DataStore.DefaultFolder, ServerHost.DataFolderFor([], null));

    [Fact]
    public void One_instance_runs_per_data_folder()
    {
        var key = ServerHost.InstanceKey(@"C:\Data\Gameboard");
        Assert.StartsWith("Gameboard-", key);
        Assert.Equal(key, ServerHost.InstanceKey(@"c:\data\gameboard\"));
        Assert.Equal(key, ServerHost.InstanceKey(@"C:\Data\Other\..\Gameboard"));
        Assert.NotEqual(key, ServerHost.InstanceKey(@"C:\Data\Other"));
    }

    /// <summary>An export of other data, made in a folder of its own.</summary>
    private async Task<byte[]> ExportOfAsync(Func<DataStore, Task> setup)
    {
        using var store = new DataStore(fixture.PathOf("other"), TimeProvider.System);
        await store.LoadAsync();
        await setup(store);
        using var zip = new MemoryStream();
        await store.ExportAsync(zip);
        return zip.ToArray();
    }
}
