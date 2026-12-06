using System.IO.Compression;
using System.Net.Http.Json;
using System.Text.Json;
using Gameboard.Desktop.Hosting;
using Gameboard.Desktop.Settings;
using Gameboard.Server.Storage;

namespace Gameboard.Desktop.Tests;

/// <summary>The settings window and the tray menu: what they show, and the outcome of every action.</summary>
public sealed class SettingsViewModelTests : IAsyncLifetime
{
    private readonly HostFixture fixture = new();
    private readonly FakeShell shell = new();
    private SettingsViewModel? model;

    private ServerHost Host => fixture.Host;
    private SettingsViewModel Model => model ??= new SettingsViewModel(Host, shell, fixture.Time, "1.2.3");

    public Task InitializeAsync() => Task.CompletedTask;

    public async Task DisposeAsync()
    {
        model?.Dispose();
        await fixture.DisposeAsync();
    }

    private async Task<int> StartAsync(Func<DataStore, Task>? setup = null)
    {
        _ = Model;
        return await fixture.StartAsync(setup);
    }

    /// <summary>A file in the test folder (which is deleted afterwards).</summary>
    private string FileOf(string name) => fixture.PathOf(name);

    /// <summary>Holds a data file open the way a virus scanner can, so saving it fails once the retries give up.</summary>
    private FileStream Lock(string relativePath) =>
        new(Path.Combine(fixture.Data, relativePath), FileMode.Open, FileAccess.Read, FileShare.None);

    [Fact]
    public void Before_the_website_started_the_window_shows_it_starting_and_only_opening_the_folder_works()
    {
        Assert.Equal("Gameboard is starting…", Model.StatusTitle);
        Assert.Equal("", Model.StatusDetail);
        Assert.Equal("Starting…", Model.TrayStatus);
        Assert.True(Model.IsBusy);
        Assert.False(Model.IsRunning);
        Assert.False(Model.IsFailed);
        Assert.False(Model.CanChangeSettings);
        Assert.Equal(DesktopTexts.En, Model.T);
        Assert.Equal("Copy address", Model.CopyLabel);
        Assert.Equal("Gameboard 1.2.3", Model.AboutTitle);
        Assert.Equal("1.2.3", Model.Version);
        Assert.Equal(["English", "Magyar"], Model.LanguageNames);
        // Not the defaults: the data is not loaded yet
        Assert.Equal("", Model.PortText);
        Assert.False(Model.IsPortInvalid);
        Assert.Equal("Unknown until the data is loaded.", Model.AdminPinDescription);
        Assert.Equal(Host.DataFolder, Model.DataFolder);
        Assert.Equal("Self-signed, created on first start. Install it on the event phones so they trust the website.", Model.CertificateDescription);
        Assert.False(Model.IsTrustOffered);
        foreach (var command in new[]
                 {
                     Model.CopyAddressCommand, Model.OpenScoreboardCommand, Model.RetryCommand, Model.ApplyPortCommand, Model.ExportCertificateCommand,
                     Model.TrustCertificateCommand, Model.ResetAdminPinCommand, Model.ExportCommand, Model.ImportCommand, Model.ShowInFolderCommand
                 })
            Assert.False(command.CanExecute(null));
        Assert.True(Model.OpenDataFolderCommand.CanExecute(null));
    }

    [Fact]
    public async Task A_running_website_shows_its_address_devices_and_running_event()
    {
        var running = Sample.RunningEvent("Friday team building");
        var other = Sample.RunningEvent("Room B");
        var port = await StartAsync(async store => await store.Events.SaveAsync(running));

        Assert.Equal("Gameboard is running", Model.StatusTitle);
        Assert.Equal($"Running on port {port}", Model.TrayStatus);
        var address = Host.Status().Address;
        Assert.Equal($"{address} · No devices connected · Friday team building is running", Model.StatusDetail);
        Assert.True(Model.IsRunning);
        Assert.False(Model.IsBusy);
        Assert.True(Model.CanChangeSettings);
        Assert.Equal($"Self-signed, created on first start, valid until {Host.Status().Certificate!.Expires.Year}. Install it on the event phones so they trust the website. Until this PC trusts it too, browsers here warn about the website.", Model.CertificateDescription);
        Assert.True(Model.IsTrustOffered);
        Assert.Equal(port.ToString(), Model.PortText);
        Assert.Equal("Not set yet. The games and events page asks for it when it is opened.", Model.AdminPinDescription);
        Assert.False(Model.ResetAdminPinCommand.CanExecute(null));
        Assert.True(Model.ExportCommand.CanExecute(null));
        Assert.True(Model.ImportCommand.CanExecute(null));

        // The devices and events are read again every 2 seconds
        await fixture.ScreenAsync(port, running.Id);
        fixture.Time.Advance(SettingsViewModel.RefreshInterval);
        Assert.Equal($"{address} · 1 device connected · Friday team building is running", Model.StatusDetail);

        await fixture.ScreenAsync(port, running.Id);
        fixture.Time.Advance(SettingsViewModel.RefreshInterval);
        Assert.Equal($"{address} · 2 devices connected · Friday team building is running", Model.StatusDetail);

        await Host.ImportAsync(await ExportWithAsync(port, other, running));
        Assert.Equal($"{address} · No devices connected · 2 events are running", Model.StatusDetail);
    }

    [Fact]
    public async Task Without_a_running_event_the_status_leaves_it_out()
    {
        await StartAsync();

        Assert.Equal($"{Host.Status().Address} · No devices connected", Model.StatusDetail);
    }

    [Fact]
    public async Task Copy_address_copies_it_and_says_so_for_a_moment()
    {
        await StartAsync();

        await Model.CopyAddressCommand.ExecuteAsync();
        Assert.Equal([Host.Status().Address], shell.Copied);
        Assert.Equal("Copied", Model.CopyLabel);

        // Until the first refresh after a moment
        fixture.Time.Advance(TimeSpan.FromSeconds(1.5));
        Model.Refresh();
        Assert.Equal("Copied", Model.CopyLabel);
        fixture.Time.Advance(SettingsViewModel.CopiedTime);
        Assert.Equal("Copy address", Model.CopyLabel);

        // Another program holds the clipboard: nothing was copied
        shell.ClipboardFree = false;
        await Model.CopyAddressCommand.ExecuteAsync();
        Assert.Equal("Copy address", Model.CopyLabel);
    }

    [Fact]
    public async Task Open_scoreboard_opens_the_big_screen_in_the_browser()
    {
        var planned = Sample.PlannedEvent("Friday team building");
        var port = await StartAsync(async store => await store.Events.SaveAsync(planned));

        await Model.OpenScoreboardCommand.ExecuteAsync();

        Assert.Equal([$"https://localhost:{port}/screen/{planned.Id}"], shell.Urls);
    }

    [Fact]
    public async Task Choosing_a_language_saves_it_and_switches_the_texts()
    {
        await StartAsync();
        var changed = new List<string?>();
        Model.PropertyChanged += (_, e) => changed.Add(e.PropertyName);

        Model.LanguageIndex = 1;
        await fixture.UntilAsync(() => Model.T == DesktopTexts.Hu);

        Assert.Contains(nameof(SettingsViewModel.T), changed);
        Assert.Equal(Language.Hu, Host.Status().Language);
        Assert.Equal(1, Model.LanguageIndex);
        Assert.Equal("A Gameboard fut", Model.StatusTitle);
        Assert.Equal($"Fut · port: {Host.Status().Port}", Model.TrayStatus);
        Assert.Equal("Cím másolása", Model.CopyLabel);

        // The list sets the index it shows again, or none while it is rebuilt: nothing is saved
        changed.Clear();
        Model.LanguageIndex = 1;
        Model.LanguageIndex = -1;
        Assert.Empty(changed);
    }

    [Fact]
    public async Task A_language_which_cannot_be_saved_shows_why()
    {
        await StartAsync();
        using var locked = Lock("settings.json");

        Model.LanguageIndex = 1;
        await fixture.UntilAsync(() => Model.IsMessageOpen);

        Assert.Equal(MessageSeverity.Error, Model.MessageSeverity);
        Assert.StartsWith("The change could not be saved: ", Model.Message);
        Assert.Equal(DesktopTexts.En, Model.T);
        Assert.Equal(0, Model.LanguageIndex);
    }

    [Theory]
    [InlineData("")]
    [InlineData("80")]
    [InlineData("70000")]
    [InlineData("7200.5")]
    [InlineData("-7200")]
    [InlineData("port")]
    public async Task Only_another_valid_port_can_be_applied(string value)
    {
        var port = await StartAsync();
        Assert.Equal(port.ToString(), Model.PortText);
        Assert.False(Model.IsPortWarningShown);
        Assert.False(Model.IsPortInvalid);

        Model.PortText = value;

        Assert.False(Model.IsPortWarningShown);
        Assert.False(Model.ApplyPortCommand.CanExecute(null));
        // The hint says why
        Assert.True(Model.IsPortInvalid);
        Assert.Equal("Use a port between 1024 and 65535.", Model.PortHint);
    }

    [Fact]
    public async Task Applying_a_port_warns_first_then_restarts_the_website_on_it()
    {
        await StartAsync();
        var port = HostFixture.FreePort();
        var titles = new List<string>();
        Model.PropertyChanged += (_, e) =>
        {
            if (e.PropertyName == nameof(SettingsViewModel.StatusTitle)) titles.Add(Model.StatusTitle);
        };

        Model.PortText = port.ToString();
        Assert.True(Model.IsPortWarningShown);
        Assert.True(Model.ApplyPortCommand.CanExecute(null));
        await Model.ApplyPortCommand.ExecuteAsync();

        Assert.Equal(["The website is restarting…", "Gameboard is running"], titles);
        Assert.Equal(port, Host.Status().Port);
        Assert.Equal(port.ToString(), Model.PortText);
        Assert.False(Model.IsPortWarningShown);
        Assert.True(Model.IsMessageOpen);
        Assert.Equal(MessageSeverity.Success, Model.MessageSeverity);
        Assert.Equal($"The website runs on port {port} now.", Model.Message);
        Assert.False(Model.HasMessageFile);
        Assert.False(Model.ShowInFolderCommand.CanExecute(null));
        Assert.True(await fixture.AnswersAsync(port));
    }

    [Fact]
    public async Task A_port_which_cannot_be_used_is_refused_and_the_website_stays()
    {
        var old = await StartAsync();
        var taken = HostFixture.FreePort();
        using var other = HostFixture.Occupy(taken);

        Model.PortText = taken.ToString();
        await Model.ApplyPortCommand.ExecuteAsync();

        Assert.Equal(MessageSeverity.Error, Model.MessageSeverity);
        Assert.Equal($"Port {taken} cannot be used: another program uses it, or Windows reserves it. The website stays on port {old}.", Model.Message);
        Assert.Equal("Gameboard is running", Model.StatusTitle);
    }

    [Fact]
    public async Task A_port_which_cannot_be_used_while_the_website_is_not_running_does_not_say_it_stays()
    {
        _ = Model;
        var taken = await fixture.PrepareAsync();
        using var other = HostFixture.Occupy(taken);
        await Host.StartAsync();
        var alsoTaken = HostFixture.FreePort();
        using var another = HostFixture.Occupy(alsoTaken);

        Model.PortText = alsoTaken.ToString();
        await Model.ApplyPortCommand.ExecuteAsync();

        Assert.Equal(MessageSeverity.Error, Model.MessageSeverity);
        Assert.Equal($"Port {alsoTaken} cannot be used: another program uses it, or Windows reserves it.", Model.Message);
        Assert.Equal(taken.ToString(), Model.PortText);
    }

    [Fact]
    public async Task A_new_port_does_not_help_a_website_which_cannot_start_for_another_reason()
    {
        _ = Model;
        await fixture.PrepareAsync();
        Directory.CreateDirectory(Path.Combine(fixture.Data, "certificates"));
        await File.WriteAllTextAsync(Path.Combine(fixture.Data, "certificates", "root.pfx"), "broken");
        await Host.StartAsync();
        var port = HostFixture.FreePort();

        Model.PortText = port.ToString();
        await Model.ApplyPortCommand.ExecuteAsync();

        Assert.Equal(MessageSeverity.Error, Model.MessageSeverity);
        Assert.StartsWith($"Port {port} was not kept. A data file cannot be read. The root certificate ", Model.Message);
        Assert.DoesNotContain("stays", Model.Message);
    }

    [Fact]
    public async Task A_port_which_cannot_be_saved_shows_why()
    {
        await StartAsync();
        using var locked = Lock("settings.json");

        Model.PortText = HostFixture.FreePort().ToString();
        await fixture.CompleteAsync(Model.ApplyPortCommand.ExecuteAsync());

        Assert.Equal(MessageSeverity.Error, Model.MessageSeverity);
        Assert.StartsWith("The change could not be saved: ", Model.Message);
        Assert.True(Model.IsRunning);
    }

    [Fact]
    public async Task A_port_used_by_another_program_shows_the_problem_until_tried_again()
    {
        _ = Model;
        var taken = await fixture.PrepareAsync();
        var other = HostFixture.Occupy(taken);

        await Host.StartAsync();

        Assert.Equal("Gameboard is not running", Model.StatusTitle);
        Assert.Equal($"Port {taken} cannot be used: another program uses it, or Windows reserves it. Pick another port below.", Model.StatusDetail);
        Assert.Equal("Not running", Model.TrayStatus);
        Assert.True(Model.IsFailed);
        Assert.False(Model.IsBusy);
        Assert.True(Model.RetryCommand.CanExecute(null));
        Assert.False(Model.OpenScoreboardCommand.CanExecute(null));
        // The data is loaded: the port can be changed, the data exported or imported
        Assert.True(Model.CanChangeSettings);
        Assert.True(Model.ExportCommand.CanExecute(null));
        Assert.True(Model.ImportCommand.CanExecute(null));

        other.Stop();
        await Model.RetryCommand.ExecuteAsync();
        Assert.True(Model.IsRunning);
    }

    [Fact]
    public async Task Each_kind_of_start_problem_is_explained()
    {
        _ = Model;
        await fixture.PrepareAsync();
        using (var other = new DataStore(fixture.Data, TimeProvider.System))
        {
            await other.LoadAsync();
            await fixture.CompleteAsync(Host.StartAsync());
            Assert.Equal("The data folder is used by another Gameboard (a second copy of the app, or the server). Close it, then try again.", Model.StatusDetail);
            Assert.False(Model.CanChangeSettings);
            Assert.False(Model.ExportCommand.CanExecute(null));
            Assert.True(Model.ImportCommand.CanExecute(null));
            // The settings are not known: no defaults which may well be wrong
            Assert.Equal("", Model.PortText);
            Assert.Equal("Unknown until the data is loaded.", Model.AdminPinDescription);
        }

        await File.WriteAllTextAsync(Path.Combine(fixture.Data, "settings.json"), "{ broken");
        await Host.StartAsync();
        Assert.StartsWith("A data file cannot be read. ", Model.StatusDetail);
        Assert.Contains("settings.json", Model.StatusDetail);

        await File.WriteAllTextAsync(fixture.PathOf("file"), "not a folder");
        await using var host = new ServerHost(new ServerHostOptions { DataFolder = fixture.PathOf("file/data"), Time = fixture.Time });
        using var model = new SettingsViewModel(host, shell, fixture.Time, "1.2.3");
        await host.StartAsync();
        Assert.StartsWith("The website could not start: ", model.StatusDetail);
    }

    [Fact]
    public async Task The_certificate_is_exported_for_the_phones()
    {
        await StartAsync();
        shell.SavePath = FileOf("root.cer");

        await Model.ExportCertificateCommand.ExecuteAsync();

        Assert.Equal(("gameboard-root.cer", "Certificate", ".cer"), shell.SavePickers.Single());
        Assert.Equal(Host.Status().Certificate!.Content, await File.ReadAllBytesAsync(shell.SavePath));
        Assert.Equal(MessageSeverity.Success, Model.MessageSeverity);
        Assert.Equal($"Certificate exported to {shell.SavePath}", Model.Message);
        Assert.True(Model.HasMessageFile);

        await Model.ShowInFolderCommand.ExecuteAsync();
        Assert.Equal([shell.SavePath], shell.Shown);
    }

    [Fact]
    public async Task A_certificate_export_can_be_cancelled_or_fail()
    {
        await StartAsync();

        shell.SavePath = null;
        await Model.ExportCertificateCommand.ExecuteAsync();
        Assert.False(Model.IsMessageOpen);

        shell.SavePath = FileOf("missing/root.cer");
        await Model.ExportCertificateCommand.ExecuteAsync();
        Assert.Equal(MessageSeverity.Error, Model.MessageSeverity);
        Assert.StartsWith("The certificate could not be exported: ", Model.Message);
        Assert.False(Model.HasMessageFile);
    }

    [Fact]
    public async Task Resetting_the_admin_pin_asks_first_and_then_says_a_new_one_is_asked_for()
    {
        var port = await StartAsync();
        using var client = fixture.Client(port);
        await client.PostAsync("/api/admin/pin", new StringContent("""{"pin":"123456"}""", System.Text.Encoding.UTF8, "application/json"));
        Model.Refresh();
        Assert.Equal("Unlocks editing games and events on the website", Model.AdminPinDescription);
        Assert.True(Model.ResetAdminPinCommand.CanExecute(null));

        shell.Answer = new DialogResult(false, false);
        await Model.ResetAdminPinCommand.ExecuteAsync();
        Assert.True(Host.Status().AdminPinSet);
        var dialog = shell.Dialogs.Single();
        Assert.Equal(new ConfirmDialog(
            "Reset the admin PIN?",
            "The games and events page locks, and asks for a new admin PIN the next time it is opened. Running events, team and referee PINs are not affected.",
            "Reset PIN",
            "Cancel"), dialog);

        shell.Answer = new DialogResult(true, false);
        await Model.ResetAdminPinCommand.ExecuteAsync();
        Assert.False(Host.Status().AdminPinSet);
        Assert.Equal("Reset. A new PIN is asked for on the games and events page.", Model.AdminPinDescription);
        Assert.False(Model.ResetAdminPinCommand.CanExecute(null));

        // Set again on the games and events page
        await client.PostAsync("/api/admin/pin", new StringContent("""{"pin":"654321"}""", System.Text.Encoding.UTF8, "application/json"));
        fixture.Time.Advance(SettingsViewModel.RefreshInterval);
        Assert.Equal("Unlocks editing games and events on the website", Model.AdminPinDescription);
    }

    [Fact]
    public async Task An_admin_pin_which_cannot_be_reset_shows_why()
    {
        var port = await StartAsync();
        using var client = fixture.Client(port);
        await client.PostAsync("/api/admin/pin", new StringContent("""{"pin":"123456"}""", System.Text.Encoding.UTF8, "application/json"));
        Model.Refresh();
        using var locked = Lock("settings.json");

        await fixture.CompleteAsync(Model.ResetAdminPinCommand.ExecuteAsync());

        Assert.StartsWith("The change could not be saved: ", Model.Message);
        Assert.Equal("Unlocks editing games and events on the website", Model.AdminPinDescription);
    }

    [Fact]
    public async Task The_data_is_exported_to_the_chosen_file()
    {
        await StartAsync();
        shell.SavePath = FileOf("export.zip");

        await Model.ExportCommand.ExecuteAsync();

        Assert.Equal(("gameboard-export-2026-12-04.zip", "Zip archive", ".zip"), shell.SavePickers.Single());
        using (var zip = ZipFile.OpenRead(shell.SavePath))
            Assert.Contains(zip.Entries, entry => entry.FullName == "settings.json");
        var size = new FileInfo(shell.SavePath).Length;
        Assert.Equal($"Data exported to {shell.SavePath} ({DesktopTexts.En.Size(size)}). Keep it private: it holds the keys of the website.", Model.Message);
        Assert.Contains(" kB)", Model.Message);
        Assert.True(Model.HasMessageFile);
    }

    [Fact]
    public async Task An_export_can_be_cancelled_and_a_failed_one_leaves_no_file()
    {
        await StartAsync();

        shell.SavePath = null;
        await Model.ExportCommand.ExecuteAsync();
        Assert.False(Model.IsMessageOpen);

        shell.SavePath = FileOf("export.zip");
        using (Lock("settings.json")) await fixture.CompleteAsync(Model.ExportCommand.ExecuteAsync());
        Assert.Equal(MessageSeverity.Error, Model.MessageSeverity);
        Assert.StartsWith("The data could not be exported: ", Model.Message);
        Assert.False(File.Exists(shell.SavePath));

        shell.SavePath = FileOf("missing/export.zip");
        await Model.ExportCommand.ExecuteAsync();
        Assert.StartsWith("The data could not be exported: ", Model.Message);
    }

    [Fact]
    public async Task An_import_asks_first_saves_a_backup_and_restarts_the_website()
    {
        var port = await StartAsync();
        var game = Sample.Game();
        shell.OpenPath = await ExportFileAsync(port, game);
        shell.DownloadsFolder = FileOf("Downloads");
        var titles = new List<string>();
        Model.PropertyChanged += (_, e) =>
        {
            if (e.PropertyName == nameof(SettingsViewModel.StatusTitle)) titles.Add(Model.StatusTitle);
        };

        await Model.ImportCommand.ExecuteAsync();

        Assert.Equal(new ConfirmDialog(
            "Import data?",
            "All games, events, settings, photos and the HTTPS certificate on this PC are replaced with the content of the zip. Phones need to trust the imported certificate. The website restarts.",
            "Import",
            "Cancel",
            "import.zip",
            "Export the current data first, as a backup"), shell.Dialogs.Single());
        var backup = Path.Combine(shell.DownloadsFolder, "gameboard-backup-2026-12-04-173000.zip");
        using (var zip = ZipFile.OpenRead(backup))
            Assert.DoesNotContain(zip.Entries, entry => entry.FullName.StartsWith("games/"));
        Assert.Equal(MessageSeverity.Success, Model.MessageSeverity);
        Assert.Equal($"Backup saved to {backup} · Data imported, the website restarted", Model.Message);
        Assert.True(Model.HasMessageFile);
        Assert.Equal(["The website is restarting…", "Gameboard is running"], titles);
        Assert.Equal([game.Id], await GameIdsAsync(port));
    }

    [Fact]
    public async Task An_import_without_a_backup_or_cancelled()
    {
        var port = await StartAsync();
        shell.OpenPath = await ExportFileAsync(port, Sample.Game());

        shell.Answer = new DialogResult(false, true);
        await Model.ImportCommand.ExecuteAsync();
        Assert.False(Model.IsMessageOpen);

        shell.Answer = new DialogResult(true, false);
        await Model.ImportCommand.ExecuteAsync();
        Assert.Equal("Data imported, the website restarted", Model.Message);
        Assert.False(Model.HasMessageFile);

        shell.OpenPath = null;
        shell.Dialogs.Clear();
        await Model.ImportCommand.ExecuteAsync();
        Assert.Empty(shell.Dialogs);
    }

    [Fact]
    public async Task An_invalid_import_keeps_the_data_and_says_where_the_backup_is()
    {
        await StartAsync();
        shell.OpenPath = FileOf("notes.zip");
        await File.WriteAllTextAsync(shell.OpenPath, "not a zip");
        shell.DownloadsFolder = FileOf("Downloads");

        await Model.ImportCommand.ExecuteAsync();

        var backup = Path.Combine(shell.DownloadsFolder, "gameboard-backup-2026-12-04-173000.zip");
        Assert.Equal(MessageSeverity.Error, Model.MessageSeverity);
        Assert.StartsWith($"Backup saved to {backup} · The data was not imported, nothing changed: ", Model.Message);
        Assert.True(Model.HasMessageFile);
        Assert.True(Model.IsRunning);
    }

    [Fact]
    public async Task An_import_whose_backup_fails_imports_nothing()
    {
        var port = await StartAsync();
        shell.OpenPath = await ExportFileAsync(port, Sample.Game());
        // The Downloads folder cannot be made: a file has its name
        await File.WriteAllTextAsync(FileOf("Downloads"), "");
        shell.DownloadsFolder = FileOf("Downloads");

        await Model.ImportCommand.ExecuteAsync();

        Assert.StartsWith("The backup could not be saved, so nothing was imported: ", Model.Message);
        Assert.Empty(await GameIdsAsync(port));
    }

    [Fact]
    public async Task An_import_repairing_data_which_could_not_be_loaded_backs_up_its_files_as_they_are()
    {
        _ = Model;
        var running = Sample.RunningEvent("Friday team building");
        var port = await fixture.PrepareAsync(async store => await store.Events.SaveAsync(running));
        var export = await ExportFileAsync(port, Sample.Game());
        await File.WriteAllTextAsync(Path.Combine(fixture.Data, "settings.json"), "{ broken");
        await Host.StartAsync();
        shell.OpenPath = export;
        shell.DownloadsFolder = FileOf("Downloads");

        await Model.ImportCommand.ExecuteAsync();

        Assert.Equal("Export the current data first, as a backup", shell.Dialogs.Single().Checkbox);
        Assert.True(Model.IsRunning);
        var backup = Path.Combine(shell.DownloadsFolder, "gameboard-backup-2026-12-04-173000.zip");
        Assert.Equal($"Backup saved to {backup} · Data imported, the website restarted", Model.Message);
        // The running event was readable, only the settings were not: both are in the backup
        using var zip = ZipFile.OpenRead(backup);
        Assert.Contains(zip.Entries, entry => entry.FullName.Replace('\\', '/') == $"events/{running.Id}.json");
        using var settings = new StreamReader(zip.Entries.Single(entry => entry.FullName == "settings.json").Open());
        Assert.Equal("{ broken", await settings.ReadToEndAsync());
    }

    [Fact]
    public async Task An_import_whose_website_cannot_start_says_so()
    {
        var taken = HostFixture.FreePort();
        using var other = HostFixture.Occupy(taken);
        await StartAsync();
        shell.OpenPath = FileOf("import.zip");
        await File.WriteAllBytesAsync(shell.OpenPath, (await ExportWithAsync(taken, Sample.Game())).ToArray());
        shell.Answer = new DialogResult(true, false);

        await Model.ImportCommand.ExecuteAsync();

        Assert.Equal(MessageSeverity.Error, Model.MessageSeverity);
        Assert.Equal("Data imported, but the website could not start: see the status at the top.", Model.Message);
        Assert.True(Model.IsFailed);
        Assert.StartsWith($"Port {taken} cannot be used", Model.StatusDetail);
    }

    [Fact]
    public async Task An_import_of_hungarian_settings_says_so_in_hungarian()
    {
        var port = await StartAsync();
        shell.OpenPath = FileOf("import.zip");
        var zip = await ExportWithAsync(port, async store => await store.UpdateSettingsAsync(settings => settings with { DefaultLanguage = Language.Hu }));
        await File.WriteAllBytesAsync(shell.OpenPath, zip.ToArray());
        shell.Answer = new DialogResult(true, false);

        await Model.ImportCommand.ExecuteAsync();

        Assert.Equal(DesktopTexts.Hu, Model.T);
        Assert.True(Model.IsMessageOpen);
        Assert.Equal("Adatok importálva, a weboldal újraindult", Model.Message);
    }

    [Fact]
    public async Task A_message_closes_when_the_language_changes()
    {
        await StartAsync();
        shell.SavePath = FileOf("root.cer");
        await Model.ExportCertificateCommand.ExecuteAsync();
        Assert.True(Model.IsMessageOpen);

        Model.LanguageIndex = 1;
        await fixture.UntilAsync(() => Model.T == DesktopTexts.Hu);

        Assert.False(Model.IsMessageOpen);
    }

    [Fact]
    public async Task This_pc_can_trust_the_certificate_so_its_browsers_open_the_website_without_a_warning()
    {
        await StartAsync();
        var certificate = Host.Status().Certificate!;
        Assert.True(Model.TrustCertificateCommand.CanExecute(null));

        // "No" in the warning of Windows: nothing changes
        shell.TrustAnswer = false;
        await Model.TrustCertificateCommand.ExecuteAsync();
        Assert.False(Model.IsMessageOpen);
        Assert.True(Model.IsTrustOffered);

        shell.TrustError = new System.Security.Cryptography.CryptographicException("Access denied.");
        await Model.TrustCertificateCommand.ExecuteAsync();
        Assert.Equal(MessageSeverity.Error, Model.MessageSeverity);
        Assert.Equal("The certificate could not be installed on this PC: Access denied.", Model.Message);

        shell.TrustError = null;
        shell.TrustAnswer = true;
        await Model.TrustCertificateCommand.ExecuteAsync();
        Assert.Equal([certificate.Content], shell.Trusted);
        Assert.Equal(MessageSeverity.Success, Model.MessageSeverity);
        Assert.Equal("This PC trusts the certificate now: the scoreboard opens without a warning.", Model.Message);
        Assert.False(Model.IsTrustOffered);
        Assert.False(Model.TrustCertificateCommand.CanExecute(null));
        Assert.EndsWith(" Install it on the event phones so they trust the website. This PC trusts it.", Model.CertificateDescription);

        // Restarted on another port: the same root, still trusted
        Model.PortText = HostFixture.FreePort().ToString();
        await Model.ApplyPortCommand.ExecuteAsync();
        Assert.False(Model.IsTrustOffered);
    }

    [Fact]
    public async Task An_import_bringing_another_root_asks_to_trust_it_again()
    {
        var port = await StartAsync();
        await Model.TrustCertificateCommand.ExecuteAsync();
        Assert.False(Model.IsTrustOffered);
        shell.OpenPath = await ExportFileAsync(port, Sample.Game());
        shell.Answer = new DialogResult(true, false);

        // Data of another PC: another root
        await Model.ImportCommand.ExecuteAsync();

        Assert.True(Model.IsRunning);
        Assert.True(Model.IsTrustOffered);
    }

    [Fact]
    public async Task A_dialog_closed_with_the_window_leaves_its_button_working()
    {
        var port = await StartAsync();
        using var client = fixture.Client(port);
        await client.PostAsync("/api/admin/pin", new StringContent("""{"pin":"123456"}""", System.Text.Encoding.UTF8, "application/json"));
        var answer = new TaskCompletionSource<DialogResult>();
        using var model = new SettingsViewModel(Host, new SlowShell(Task.FromResult<string?>(null), answer.Task), fixture.Time, "1.2.3");

        var reset = model.ResetAdminPinCommand.ExecuteAsync();
        Assert.False(model.ResetAdminPinCommand.CanExecute(null));
        // The window closed over the dialog: the shell answers it as cancelled
        answer.SetResult(new DialogResult(false, false));
        await reset;

        Assert.True(model.ResetAdminPinCommand.CanExecute(null));
        Assert.True(Host.Status().AdminPinSet);
    }

    [Fact]
    public async Task Open_folder_shows_the_data_folder_and_the_message_bar_can_be_closed()
    {
        await StartAsync();

        await Model.OpenDataFolderCommand.ExecuteAsync();
        Assert.Equal([Host.DataFolder], shell.Folders);

        shell.SavePath = FileOf("root.cer");
        await Model.ExportCertificateCommand.ExecuteAsync();
        Model.IsMessageOpen = false;
        Assert.False(Model.IsMessageOpen);
    }

    [Fact]
    public async Task A_button_does_nothing_more_while_its_action_runs()
    {
        await StartAsync();
        var picking = new TaskCompletionSource<string?>();
        var slowShell = new SlowShell(picking.Task, Task.FromResult(new DialogResult(false, false)));
        using var model = new SettingsViewModel(Host, slowShell, fixture.Time, "1.2.3");
        var changes = 0;
        model.ExportCommand.CanExecuteChanged += (_, _) => changes++;

        var first = model.ExportCommand.ExecuteAsync();
        Assert.False(model.ExportCommand.CanExecute(null));
        model.ExportCommand.Execute(null);
        picking.SetResult(null);
        await first;

        Assert.Equal(1, slowShell.Pickers);
        Assert.True(model.ExportCommand.CanExecute(null));
        Assert.Equal(2, changes);
    }

    [Fact]
    public async Task The_window_stops_following_the_host_when_disposed()
    {
        await StartAsync();
        var changes = 0;
        Model.PropertyChanged += (_, _) => changes++;

        Model.Dispose();
        await Host.SetLanguageAsync(Language.Hu);
        fixture.Time.Advance(SettingsViewModel.RefreshInterval);

        Assert.Equal(0, changes);
    }

    [Fact]
    public void Sizes_are_written_in_the_language()
    {
        Assert.Equal("148 MB", DesktopTexts.En.Size(148L << 20));
        Assert.Equal("1.5 MB", DesktopTexts.En.Size(3L << 19));
        Assert.Equal("1,5 MB", DesktopTexts.Hu.Size(3L << 19));
        Assert.Equal("12 kB", DesktopTexts.En.Size(12 * 1024));
        Assert.Equal(DesktopTexts.Hu, DesktopTexts.Of(Language.Hu));
        Assert.Equal(DesktopTexts.En, DesktopTexts.Of(Language.En));
    }

    [Fact]
    public void Every_text_has_both_languages()
    {
        foreach (var property in typeof(DesktopTexts).GetProperties().Where(p => p.PropertyType == typeof(string)))
        {
            var en = (string)property.GetValue(DesktopTexts.En)!;
            var hu = (string)property.GetValue(DesktopTexts.Hu)!;
            Assert.False(string.IsNullOrWhiteSpace(en), property.Name);
            Assert.False(string.IsNullOrWhiteSpace(hu), property.Name);
            // The same placeholders in both
            Assert.Equal(Placeholders(en), Placeholders(hu));
        }
    }

    private static string Placeholders(string text) =>
        string.Join(",", System.Text.RegularExpressions.Regex.Matches(text, @"\{\d\}").Select(m => m.Value).Order());

    private async Task<List<Guid>> GameIdsAsync(int port)
    {
        using var client = fixture.Client(port);
        var games = await client.GetFromJsonAsync<JsonElement>("/api/admin/games");
        return games.EnumerateArray().Select(game => game.GetProperty("id").GetGuid()).ToList();
    }

    /// <summary>An export of the current data with <paramref name="game"/> added, as a file (import.zip).</summary>
    private async Task<string> ExportFileAsync(int port, Domain.Games.Game game)
    {
        var path = FileOf("import.zip");
        await File.WriteAllBytesAsync(path, (await ExportWithAsync(port, game)).ToArray());
        return path;
    }

    /// <summary>An export of other data on the same port, holding <paramref name="items"/>.</summary>
    private Task<MemoryStream> ExportWithAsync(int port, params object[] items) => ExportWithAsync(port, async store =>
    {
        foreach (var item in items)
        {
            if (item is Domain.Games.Game game) await store.Games.SaveAsync(game);
            else await store.Events.SaveAsync((Domain.Events.GameEvent)item);
        }
    });

    /// <summary>An export of other data on the same port, made by <paramref name="setup"/>.</summary>
    private async Task<MemoryStream> ExportWithAsync(int port, Func<DataStore, Task> setup)
    {
        var folder = fixture.PathOf($"other-{Guid.NewGuid():N}");
        using var store = new DataStore(folder, TimeProvider.System);
        await store.LoadAsync();
        await store.UpdateSettingsAsync(settings => settings with { Port = port });
        await setup(store);
        var zip = new MemoryStream();
        await store.ExportAsync(zip);
        zip.Position = 0;
        return zip;
    }

    /// <summary>A shell whose save file dialog and confirmations stay open until the test answers them.</summary>
    private sealed class SlowShell(Task<string?> picked, Task<DialogResult> confirmed) : IDesktopShell
    {
        public int Pickers { get; private set; }
        public string DownloadsFolder => "";
        public void Post(Action action) => action();
        public void OpenUrl(string url) { }
        public bool CopyText(string text) => true;
        public void OpenFolder(string folder) { }
        public void ShowInFolder(string file) { }

        public Task<string?> PickSaveFileAsync(string suggestedName, string fileType, string extension)
        {
            Pickers++;
            return picked;
        }

        public Task<string?> PickOpenFileAsync(string extension) => Task.FromResult<string?>(null);
        public Task<DialogResult> ConfirmAsync(ConfirmDialog dialog) => confirmed;
        public bool IsTrusted(byte[] certificate) => false;
        public Task<bool> TrustAsync(byte[] certificate) => Task.FromResult(false);
    }
}
