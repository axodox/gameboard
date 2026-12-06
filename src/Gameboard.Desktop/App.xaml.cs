using System.ComponentModel;
using System.Reflection;
using Gameboard.Desktop.Hosting;
using Gameboard.Desktop.Settings;
using Microsoft.Extensions.Logging;
using Microsoft.UI.Dispatching;
using Microsoft.UI.Xaml;
using Microsoft.Windows.AppLifecycle;

namespace Gameboard.Desktop;

/// <summary>
/// The tray app: it runs the website (<see cref="ServerHost"/>) from the start, shows the tray icon, and opens the
/// settings window from the tray, a second start, or when the website could not start (so the user sees why).
/// It runs until "Quit": closing the window keeps it in the tray.
/// </summary>
public partial class App : Application
{
    private readonly string[] args;
    private readonly string dataFolder;
    private readonly AppInstance instance;
    private DispatcherQueue dispatcher = null!;
    private ServerHost host = null!;
    private SettingsViewModel model = null!;
    private TrayIcon tray = null!;
    private SettingsWindow? window;
    private bool quitting;

    // Warnings and errors also go to the Windows event log (Application, ".NET Runtime")
    private readonly ILoggerFactory logging = LoggerFactory.Create(logging => logging.AddDebug().AddEventLog());

    /// <param name="dataFolder">The data folder, chosen by <see cref="Program"/> (it is the key of the instance).</param>
    public App(string[] args, string dataFolder, AppInstance instance)
    {
        this.args = args;
        this.dataFolder = dataFolder;
        this.instance = instance;
        InitializeComponent();
        UnhandledException += OnUnhandledException;
    }

    protected override void OnLaunched(LaunchActivatedEventArgs e)
    {
        // No window most of the time: the app lives in the tray until Quit
        DispatcherShutdownMode = DispatcherShutdownMode.OnExplicitShutdown;
        dispatcher = DispatcherQueue.GetForCurrentThread();

        host = new ServerHost(new ServerHostOptions
        {
            DataFolder = dataFolder,
            Args = args,
            Logging = logging
        });
        var shell = new DesktopShell(dispatcher, () => window);
        model = new SettingsViewModel(host, shell, TimeProvider.System, Version());
        tray = new TrayIcon(Path.Combine(AppContext.BaseDirectory, "Assets", "Gameboard.ico"), Menu, OnTrayCommand);
        model.PropertyChanged += OnModelChanged;
        UpdateTray();

        // A second start of the app (see Program) opens the settings
        instance.Activated += (_, _) => dispatcher.TryEnqueue(ShowSettings);
        _ = StartAsync();
    }

    private async Task StartAsync()
    {
        await host.StartAsync();
        if (host.State == WebsiteState.Failed) ShowSettings();
    }

    private void ShowSettings()
    {
        if (quitting) return;
        if (window is null)
        {
            window = new SettingsWindow(model);
            window.Closed += (_, _) => window = null;
        }
        window.Show();
    }

    private TrayMenu Menu() => new(
        "Gameboard",
        model.TrayStatus,
        model.T.OpenScoreboard,
        model.OpenScoreboardCommand.CanExecute(null),
        model.T.Settings,
        model.T.Quit);

    private void OnTrayCommand(TrayCommand command)
    {
        switch (command)
        {
            case TrayCommand.OpenScoreboard:
                model.OpenScoreboardCommand.Execute(null);
                break;
            case TrayCommand.Settings:
                ShowSettings();
                break;
            case TrayCommand.Quit:
                _ = QuitAsync();
                break;
        }
    }

    private void OnModelChanged(object? sender, PropertyChangedEventArgs e)
    {
        if (e.PropertyName is nameof(SettingsViewModel.TrayStatus)) UpdateTray();
    }

    private void UpdateTray() => tray.SetToolTip($"Gameboard · {model.TrayStatus}");

    /// <summary>Stops the website (after an import or a port change in progress) and exits.</summary>
    private async Task QuitAsync()
    {
        if (quitting) return;
        quitting = true;
        tray.Dispose();
        window?.Close();
        model.Dispose();
        await host.DisposeAsync();
        logging.Dispose();
        Exit();
    }

    /// <summary>
    /// An error the UI did not expect (a bug) is logged, and the app stays up: the website must keep serving the
    /// event even if a click in the settings failed.
    /// </summary>
    private void OnUnhandledException(object sender, Microsoft.UI.Xaml.UnhandledExceptionEventArgs e)
    {
        logging.CreateLogger<App>().LogError(e.Exception, "Unexpected error in the desktop app");
        e.Handled = true;
    }

    /// <summary>The version of the package, or of the program when it runs from a folder.</summary>
    private static string Version()
    {
        if (!NativeMethods.IsPackaged()) return Assembly.GetExecutingAssembly().GetName().Version!.ToString(3);
        var version = Windows.ApplicationModel.Package.Current.Id.Version;
        return $"{version.Major}.{version.Minor}.{version.Build}";
    }
}
