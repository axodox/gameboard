using Gameboard.Desktop.Hosting;
using Microsoft.UI.Dispatching;
using Microsoft.UI.Xaml;
using Microsoft.Windows.AppLifecycle;

namespace Gameboard.Desktop;

/// <summary>
/// Starts the app, once: a second start (from the Start menu while it runs in the tray) hands over to the running one,
/// which opens its settings window, and exits. Two copies would fight over the data folder and the port; a copy on
/// another data folder (<c>--Storage:DataFolder=</c>, the smoke test) runs on its own.
/// </summary>
public static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        WinRT.ComWrappersSupport.InitializeComWrappers();
        var dataFolder = Path.GetFullPath(ServerHost.DataFolderFor(args, PackageFolder()));
        var instance = AppInstance.FindOrRegisterForKey(ServerHost.InstanceKey(dataFolder));
        if (!instance.IsCurrent)
        {
            // Off this (STA) thread: waiting for the redirection on it could block the call
            var activation = AppInstance.GetCurrent().GetActivatedEventArgs();
            Task.Run(() => instance.RedirectActivationToAsync(activation).AsTask()).Wait();
            return 0;
        }

        Application.Start(callback =>
        {
            SynchronizationContext.SetSynchronizationContext(new DispatcherQueueSynchronizationContext(DispatcherQueue.GetForCurrentThread()));
            _ = new App(args, dataFolder, instance);
        });
        return 0;
    }

    /// <summary>The app's own data folder when it is installed (MSIX), null when it runs from a folder.</summary>
    private static string? PackageFolder() =>
        NativeMethods.IsPackaged() ? Windows.Storage.ApplicationData.Current.LocalFolder.Path : null;
}
