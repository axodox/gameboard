using System.Globalization;
using Gameboard.Desktop.Hosting;
using Gameboard.Desktop.Mvvm;
using Gameboard.Server.Storage;

namespace Gameboard.Desktop.Settings;

public enum MessageSeverity
{
    Success,
    Error
}

/// <summary>
/// The state and actions of the settings window and the tray menu: the status of the website, the settings, and the
/// export / import of the data. It follows the <see cref="ServerHost"/> (its changes, and every
/// <see cref="RefreshInterval"/> for the connected devices and running events), and reports the outcome of every
/// action in the message bar of the window.
/// </summary>
/// <remarks>Used on the UI thread; the host's changes come there through <see cref="IDesktopShell.Post"/>.</remarks>
public sealed class SettingsViewModel : ObservableObject, IDisposable
{
    public const int MinPort = 1024;
    public const int MaxPort = 65535;

    public static readonly TimeSpan RefreshInterval = TimeSpan.FromSeconds(2);

    /// <summary>How long "Copied" shows on the button after copying the address, at least (until the next refresh).</summary>
    public static readonly TimeSpan CopiedTime = TimeSpan.FromSeconds(2);

    private readonly ServerHost host;
    private readonly IDesktopShell shell;
    private readonly TimeProvider time;
    private readonly ITimer refresher;
    private readonly AsyncCommand[] commands;
    private DateTimeOffset copiedUntil;
    private HostStatus status;
    private bool pinResetHere;

    private DesktopTexts texts = DesktopTexts.En;
    private string statusTitle = "";
    private string statusDetail = "";
    private string trayStatus = "";
    private string copyLabel = "";
    private string portText = "";
    private string certificateDescription = "";
    private string adminPinDescription = "";
    private string aboutTitle = "";
    private bool isMessageOpen;
    private string message = "";
    private MessageSeverity messageSeverity;
    private string? messageFile;

    /// <param name="version">The version of the app, for "About".</param>
    public SettingsViewModel(ServerHost host, IDesktopShell shell, TimeProvider time, string version)
    {
        this.host = host;
        this.shell = shell;
        this.time = time;
        Version = version;
        status = host.Status();
        portText = PortString(status.Port);
        CopyAddressCommand = new AsyncCommand(CopyAddressAsync, () => IsRunning);
        OpenScoreboardCommand = new AsyncCommand(OpenScoreboardAsync, () => IsRunning);
        RetryCommand = new AsyncCommand(host.StartAsync, () => IsFailed);
        ApplyPortCommand = new AsyncCommand(ApplyPortAsync, () => CanApplyPort);
        ExportCertificateCommand = new AsyncCommand(ExportCertificateAsync, () => IsRunning);
        ResetAdminPinCommand = new AsyncCommand(ResetAdminPinAsync, () => IsRunning && status.AdminPinSet);
        ExportCommand = new AsyncCommand(ExportAsync, () => status.IsLoaded);
        ImportCommand = new AsyncCommand(ImportAsync, () => IsRunning || IsFailed);
        OpenDataFolderCommand = new AsyncCommand(OpenDataFolderAsync);
        ShowInFolderCommand = new AsyncCommand(ShowInFolderAsync, () => messageFile is not null);
        commands = [CopyAddressCommand, OpenScoreboardCommand, RetryCommand, ApplyPortCommand, ExportCertificateCommand, ResetAdminPinCommand, ExportCommand, ImportCommand, ShowInFolderCommand];

        Refresh();
        host.Changed += OnHostChanged;
        refresher = time.CreateTimer(_ => shell.Post(Refresh), null, RefreshInterval, RefreshInterval);
    }

    public string Version { get; }

    /// <summary>The texts in the language of the settings.</summary>
    public DesktopTexts T
    {
        get => texts;
        private set => Set(ref texts, value);
    }

    // ----- Status -----

    public bool IsRunning => status.State == WebsiteState.Running;
    public bool IsFailed => status.State == WebsiteState.Failed;

    /// <summary>Starting or restarting: the status shows a progress ring.</summary>
    public bool IsBusy => !IsRunning && !IsFailed;

    public string StatusTitle
    {
        get => statusTitle;
        private set => Set(ref statusTitle, value);
    }

    /// <summary>The address, the devices and the running event, or why the website is not running.</summary>
    public string StatusDetail
    {
        get => statusDetail;
        private set => Set(ref statusDetail, value);
    }

    /// <summary>The second line of the tray menu.</summary>
    public string TrayStatus
    {
        get => trayStatus;
        private set => Set(ref trayStatus, value);
    }

    public string CopyLabel
    {
        get => copyLabel;
        private set => Set(ref copyLabel, value);
    }

    public AsyncCommand CopyAddressCommand { get; }
    public AsyncCommand OpenScoreboardCommand { get; }
    public AsyncCommand RetryCommand { get; }

    // ----- General -----

    public IReadOnlyList<string> LanguageNames => DesktopTexts.LanguageNames;

    /// <summary>The index of the language in <see cref="LanguageNames"/>; choosing one saves it.</summary>
    public int LanguageIndex
    {
        get => (int)status.Language;
        set
        {
            if (value < 0 || value == (int)status.Language) return;
            _ = SetLanguageAsync((Language)value);
        }
    }

    /// <summary>The settings can be changed once the data is loaded.</summary>
    public bool CanChangeSettings => status.IsLoaded;

    // ----- Website -----

    /// <summary>The port in the text box, as typed (checked while typing, so "Apply" is enabled at once).</summary>
    public string PortText
    {
        get => portText;
        set
        {
            Set(ref portText, value);
            OnPropertyChanged(nameof(IsPortWarningShown));
            ApplyPortCommand.Refresh();
        }
    }

    /// <summary>The text box holds another valid port than the website's: "Apply" restarts it.</summary>
    public bool IsPortWarningShown => NewPort is not null;

    /// <summary>The port typed, if it is a valid one other than the website's.</summary>
    private int? NewPort =>
        int.TryParse(portText, NumberStyles.None, CultureInfo.InvariantCulture, out var port) && port is >= MinPort and <= MaxPort && port != status.Port
            ? port
            : null;

    private bool CanApplyPort => status.IsLoaded && IsPortWarningShown;

    public AsyncCommand ApplyPortCommand { get; }

    // ----- Security -----

    public string CertificateDescription
    {
        get => certificateDescription;
        private set => Set(ref certificateDescription, value);
    }

    public AsyncCommand ExportCertificateCommand { get; }

    public string AdminPinDescription
    {
        get => adminPinDescription;
        private set => Set(ref adminPinDescription, value);
    }

    public AsyncCommand ResetAdminPinCommand { get; }

    // ----- Data -----

    public string DataFolder => host.DataFolder;
    public AsyncCommand ExportCommand { get; }
    public AsyncCommand ImportCommand { get; }
    public AsyncCommand OpenDataFolderCommand { get; }

    // ----- About -----

    public string AboutTitle
    {
        get => aboutTitle;
        private set => Set(ref aboutTitle, value);
    }

    // ----- Message bar -----

    /// <summary>Whether the message bar shows; its close button sets it to false.</summary>
    public bool IsMessageOpen
    {
        get => isMessageOpen;
        set => Set(ref isMessageOpen, value);
    }

    public string Message
    {
        get => message;
        private set => Set(ref message, value);
    }

    public MessageSeverity MessageSeverity
    {
        get => messageSeverity;
        private set => Set(ref messageSeverity, value);
    }

    /// <summary>The file the message is about ("Show in folder"), if any.</summary>
    public bool HasMessageFile => messageFile is not null;

    public AsyncCommand ShowInFolderCommand { get; }

    /// <summary>Reads the state of the host again and updates everything which depends on it.</summary>
    public void Refresh()
    {
        var previous = status;
        status = host.Status();
        // The port changed (applied here, or imported): the number box shows the new one
        if (status.Port != previous.Port) PortText = PortString(status.Port);
        if (status.AdminPinSet) pinResetHere = false;

        T = DesktopTexts.Of(status.Language);
        StatusTitle = status.State switch
        {
            WebsiteState.Running => T.StatusRunning,
            WebsiteState.Failed => T.StatusFailed,
            WebsiteState.Restarting => T.StatusRestarting,
            _ => T.StatusStarting
        };
        StatusDetail = status.State switch
        {
            WebsiteState.Running => RunningDetail(),
            WebsiteState.Failed => FailureText(status.Failure!),
            _ => ""
        };
        TrayStatus = status.State switch
        {
            WebsiteState.Running => T.Format(T.TrayRunning, status.Port),
            WebsiteState.Failed => T.TrayNotRunning,
            _ => T.TrayStarting
        };
        CopyLabel = time.GetUtcNow() < copiedUntil ? T.Copied : T.CopyAddress;
        CertificateDescription = status.Certificate is { } certificate
            ? T.Format(T.CertificateDescription, certificate.Expires.Year)
            : T.CertificateNotLoaded;
        AdminPinDescription = status.AdminPinSet ? T.AdminPinSet : pinResetHere ? T.AdminPinWasReset : T.AdminPinNotSet;
        AboutTitle = T.Format(T.AboutTitle, Version);

        foreach (var property in new[] { nameof(IsRunning), nameof(IsFailed), nameof(IsBusy), nameof(LanguageIndex), nameof(CanChangeSettings), nameof(IsPortWarningShown) })
            OnPropertyChanged(property);
        foreach (var command in commands) command.Refresh();
    }

    public void Dispose()
    {
        host.Changed -= OnHostChanged;
        refresher.Dispose();
    }

    private void OnHostChanged(object? sender, EventArgs e) => shell.Post(Refresh);

    private static string PortString(int port) => port.ToString(CultureInfo.InvariantCulture);

    private string RunningDetail()
    {
        var devices = status.Devices switch
        {
            0 => T.NoDevices,
            1 => T.OneDevice,
            var count => T.Format(T.Devices, count)
        };
        var events = status.RunningEvents switch
        {
            [] => null,
            [var name] => T.Format(T.EventRunning, name),
            var names => T.Format(T.EventsRunning, names.Count)
        };
        return string.Join(" · ", new[] { status.Address, devices, events }.OfType<string>());
    }

    private string FailureText(HostFailure failure) => failure.Kind switch
    {
        FailureKind.PortUnavailable => T.Format(T.PortUnavailable, failure.Port),
        FailureKind.DataFolderInUse => T.DataFolderInUse,
        FailureKind.DataDamaged => T.Format(T.DataDamaged, failure.Detail),
        _ => T.Format(T.StartFailed, failure.Detail)
    };

    private Task CopyAddressAsync()
    {
        if (!shell.CopyText(status.Address)) return Task.CompletedTask;
        copiedUntil = time.GetUtcNow() + CopiedTime;
        CopyLabel = T.Copied;
        return Task.CompletedTask;
    }

    private Task OpenScoreboardAsync()
    {
        shell.OpenUrl(status.ScoreboardUrl);
        return Task.CompletedTask;
    }

    private async Task SetLanguageAsync(Language language)
    {
        await RunAsync(() => host.SetLanguageAsync(language), T.SaveFailed);
        Refresh();
    }

    private async Task ApplyPortAsync()
    {
        var port = NewPort!.Value;
        await RunAsync(async () =>
        {
            if (await host.ChangePortAsync(port)) ShowMessage(MessageSeverity.Success, T.Format(T.PortChanged, port));
            else ShowMessage(MessageSeverity.Error, T.Format(T.PortRefused, port, host.Status().Port));
        }, T.SaveFailed);
        Refresh();
    }

    private async Task ExportCertificateAsync()
    {
        // Taken before the file dialog: the website could stop while it is open
        var certificate = status.Certificate!.Content;
        if (await shell.PickSaveFileAsync("gameboard-root.cer", T.CertificateFileType, ".cer") is not { } path) return;
        await RunAsync(async () =>
        {
            await File.WriteAllBytesAsync(path, certificate);
            ShowMessage(MessageSeverity.Success, T.Format(T.CertificateExported, path), path);
        }, T.CertificateFailed);
    }

    private async Task ResetAdminPinAsync()
    {
        if (!(await shell.ConfirmAsync(new ConfirmDialog(T.ResetTitle, T.ResetText, T.ResetAction, T.Cancel))).Confirmed) return;
        await RunAsync(async () =>
        {
            await host.ResetAdminPinAsync();
            pinResetHere = true;
        }, T.SaveFailed);
        Refresh();
    }

    private async Task ExportAsync()
    {
        var name = $"gameboard-export-{time.GetLocalNow():yyyy-MM-dd}.zip";
        if (await shell.PickSaveFileAsync(name, T.ZipFileType, ".zip") is not { } path) return;
        await RunAsync(async () =>
        {
            var size = await ExportToAsync(path);
            ShowMessage(MessageSeverity.Success, T.Format(T.DataExported, path, T.Size(size)), path);
        }, T.ExportFailed);
    }

    private async Task ImportAsync()
    {
        if (await shell.PickOpenFileAsync(".zip") is not { } path) return;
        // Without loaded data there is nothing to back up
        var dialog = new ConfirmDialog(T.ImportTitle, T.ImportText, T.ImportAction, T.Cancel, Path.GetFileName(path), status.IsLoaded ? T.ImportBackup : null);
        var choice = await shell.ConfirmAsync(dialog);
        if (!choice.Confirmed) return;

        string? backup = null;
        if (choice.Checked)
        {
            backup = Path.Combine(shell.DownloadsFolder, $"gameboard-backup-{time.GetLocalNow():yyyy-MM-dd-HHmmss}.zip");
            if (!await RunAsync(async () =>
            {
                Directory.CreateDirectory(shell.DownloadsFolder);
                await ExportToAsync(backup);
            }, T.BackupFailed)) return;
        }
        var saved = backup is null ? "" : T.Format(T.BackupSaved, backup);
        await RunAsync(async () =>
        {
            await ImportFileAsync(path);
            ShowMessage(MessageSeverity.Success, saved + T.DataImported, backup);
        }, T.ImportFailed, backup, saved);
        Refresh();
    }

    private async Task ImportFileAsync(string path)
    {
        await using var zip = File.OpenRead(path);
        await host.ImportAsync(zip);
    }

    /// <summary>Exports the data to a file, which is deleted if the export fails (no half written zip). Returns its size.</summary>
    private async Task<long> ExportToAsync(string path)
    {
        try
        {
            return await WriteExportAsync(path);
        }
        catch
        {
            File.Delete(path);
            throw;
        }
    }

    private async Task<long> WriteExportAsync(string path)
    {
        await using var file = File.Create(path);
        await host.ExportAsync(file);
        return file.Length;
    }

    private Task OpenDataFolderAsync()
    {
        shell.OpenFolder(host.DataFolder);
        return Task.CompletedTask;
    }

    private Task ShowInFolderAsync()
    {
        shell.ShowInFolder(messageFile!);
        return Task.CompletedTask;
    }

    /// <summary>Runs an action, showing its error in the message bar (<paramref name="failed"/> with the error).</summary>
    /// <param name="file">The file the error message is about.</param>
    /// <param name="before">What the message says first (the backup an import made).</param>
    /// <returns>Whether it succeeded.</returns>
    private async Task<bool> RunAsync(Func<Task> action, string failed, string? file = null, string before = "")
    {
        try
        {
            await action();
            return true;
        }
        catch (Exception exception)
        {
            ShowMessage(MessageSeverity.Error, before + T.Format(failed, exception.Message), file);
            return false;
        }
    }

    private void ShowMessage(MessageSeverity severity, string text, string? file = null)
    {
        MessageSeverity = severity;
        Message = text;
        messageFile = file;
        OnPropertyChanged(nameof(HasMessageFile));
        ShowInFolderCommand.Refresh();
        // Closed and opened again, so a new message shows even if the bar was open
        IsMessageOpen = false;
        IsMessageOpen = true;
    }
}
