using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using Gameboard.Desktop.Settings;
using Microsoft.UI.Dispatching;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Windows.ApplicationModel.DataTransfer;
using Windows.Storage.Pickers;

namespace Gameboard.Desktop;

/// <summary>Windows' side of the settings: the UI thread, the clipboard, the browser, Explorer, file pickers and dialogs.</summary>
/// <param name="window">The settings window, which the pickers and dialogs belong to (actions only come from it).</param>
internal sealed class DesktopShell(DispatcherQueue dispatcher, Func<SettingsWindow?> window) : IDesktopShell
{
    private static readonly Guid DownloadsFolderId = new("374DE290-123F-4565-9164-39C4925E467B");

    /// <summary>HRESULT_FROM_WIN32(ERROR_CANCELLED): "No" in the security warning of Windows.</summary>
    private const int ErrorCancelled = unchecked((int)0x800704C7);

    /// <summary>
    /// The pickers' own history of folders: without it an unpackaged app shares one with other apps, and the pickers
    /// opened wherever another app saved last. They start in Downloads (where the organizer finds the file to send it
    /// on), then in the folder used last.
    /// </summary>
    private const string PickerHistory = "Gameboard";

    public void Post(Action action) => dispatcher.TryEnqueue(() => action());

    public void OpenUrl(string url) => Start(url);

    public bool CopyText(string text)
    {
        var content = new DataPackage();
        content.SetText(text);
        try
        {
            Clipboard.SetContent(content);
            // Kept on the clipboard after the app quits
            Clipboard.Flush();
            return true;
        }
        catch (COMException)
        {
            // Another program has the clipboard open
            return false;
        }
    }

    public void OpenFolder(string folder)
    {
        Directory.CreateDirectory(folder);
        Start("explorer.exe", $"\"{folder}\"");
    }

    public void ShowInFolder(string file) => Start("explorer.exe", $"/select,\"{file}\"");

    public string DownloadsFolder
    {
        get
        {
            if (NativeMethods.SHGetKnownFolderPath(DownloadsFolderId, 0, 0, out var path) != 0)
                return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads");
            try
            {
                return Marshal.PtrToStringUni(path)!;
            }
            finally
            {
                Marshal.FreeCoTaskMem(path);
            }
        }
    }

    public async Task<string?> PickSaveFileAsync(string suggestedName, string fileType, string extension)
    {
        var picker = new FileSavePicker
        {
            SuggestedFileName = Path.GetFileNameWithoutExtension(suggestedName),
            DefaultFileExtension = extension,
            SettingsIdentifier = PickerHistory,
            SuggestedStartLocation = PickerLocationId.Downloads
        };
        picker.FileTypeChoices.Add(fileType, [extension]);
        WinRT.Interop.InitializeWithWindow.Initialize(picker, window()!.Handle);
        return (await picker.PickSaveFileAsync())?.Path;
    }

    public async Task<string?> PickOpenFileAsync(string extension)
    {
        var picker = new FileOpenPicker { SettingsIdentifier = PickerHistory, SuggestedStartLocation = PickerLocationId.Downloads };
        picker.FileTypeFilter.Add(extension);
        WinRT.Interop.InitializeWithWindow.Initialize(picker, window()!.Handle);
        return (await picker.PickSingleFileAsync())?.Path;
    }

    public async Task<DialogResult> ConfirmAsync(ConfirmDialog dialog)
    {
        var content = new StackPanel { Spacing = 12 };
        content.Children.Add(new TextBlock { Text = dialog.Text, TextWrapping = TextWrapping.Wrap });
        if (dialog.FileName is not null)
        {
            content.Children.Add(new Border
            {
                Background = (Microsoft.UI.Xaml.Media.Brush)Application.Current.Resources["CardBackgroundFillColorSecondaryBrush"],
                CornerRadius = new CornerRadius(4),
                Padding = new Thickness(10, 6, 10, 6),
                Child = new TextBlock { Text = dialog.FileName, FontFamily = new Microsoft.UI.Xaml.Media.FontFamily("Consolas"), TextTrimming = TextTrimming.CharacterEllipsis }
            });
        }
        CheckBox? checkbox = null;
        if (dialog.Checkbox is not null)
        {
            checkbox = new CheckBox { Content = dialog.Checkbox, IsChecked = true };
            content.Children.Add(checkbox);
        }

        var owner = window()!;
        var contentDialog = new ContentDialog
        {
            Title = dialog.Title,
            Content = content,
            PrimaryButtonText = dialog.Action,
            CloseButtonText = dialog.Cancel,
            DefaultButton = ContentDialogButton.Primary,
            XamlRoot = owner.Content.XamlRoot,
            RequestedTheme = ((FrameworkElement)owner.Content).ActualTheme
        };

        // Closing the window over the dialog cancels it: ShowAsync would never return, and the button which opened
        // it would stay disabled while the app runs
        var closed = new TaskCompletionSource();
        void OnClosed(object sender, WindowEventArgs e)
        {
            closed.TrySetResult();
            contentDialog.Hide();
        }
        owner.Closed += OnClosed;
        try
        {
            var shown = contentDialog.ShowAsync().AsTask();
            var confirmed = await Task.WhenAny(shown, closed.Task) == shown && await shown == ContentDialogResult.Primary;
            return new DialogResult(confirmed, confirmed && checkbox?.IsChecked == true);
        }
        finally
        {
            owner.Closed -= OnClosed;
        }
    }

    public bool IsTrusted(byte[] certificate)
    {
        using var root = X509CertificateLoader.LoadCertificate(certificate);
        // The current user's roots include the machine's
        using var store = new X509Store(StoreName.Root, StoreLocation.CurrentUser);
        store.Open(OpenFlags.ReadOnly | OpenFlags.OpenExistingOnly);
        var found = store.Certificates.Find(X509FindType.FindByThumbprint, root.Thumbprint, validOnly: false);
        foreach (var match in found) match.Dispose();
        return found.Count > 0;
    }

    /// <remarks>
    /// On the UI thread, which owns the settings window: Windows' warning then opens in front of it (from another
    /// thread it opened behind the other windows). Its own message loop keeps the window drawn meanwhile.
    /// </remarks>
    public Task<bool> TrustAsync(byte[] certificate)
    {
        using var root = X509CertificateLoader.LoadCertificate(certificate);
        using var store = new X509Store(StoreName.Root, StoreLocation.CurrentUser);
        store.Open(OpenFlags.ReadWrite);
        try
        {
            // Windows shows its own security warning first, and adds the root only if the user says yes
            store.Add(root);
            return Task.FromResult(true);
        }
        catch (CryptographicException exception) when (exception.HResult == ErrorCancelled)
        {
            return Task.FromResult(false);
        }
    }

    private static void Start(string file, string? arguments = null)
    {
        try
        {
            Process.Start(new ProcessStartInfo(file, arguments ?? "") { UseShellExecute = true })?.Dispose();
        }
        catch (Exception exception) when (exception is System.ComponentModel.Win32Exception or InvalidOperationException)
        {
            // No browser or Explorer to open it with: nothing more to do
            Debug.WriteLine(exception);
        }
    }
}
