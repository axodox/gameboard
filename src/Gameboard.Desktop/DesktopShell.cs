using System.Diagnostics;
using System.Runtime.InteropServices;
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
        var picker = new FileSavePicker { SuggestedFileName = Path.GetFileNameWithoutExtension(suggestedName), DefaultFileExtension = extension };
        picker.FileTypeChoices.Add(fileType, [extension]);
        WinRT.Interop.InitializeWithWindow.Initialize(picker, window()!.Handle);
        return (await picker.PickSaveFileAsync())?.Path;
    }

    public async Task<string?> PickOpenFileAsync(string extension)
    {
        var picker = new FileOpenPicker();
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

        var contentDialog = new ContentDialog
        {
            Title = dialog.Title,
            Content = content,
            PrimaryButtonText = dialog.Action,
            CloseButtonText = dialog.Cancel,
            DefaultButton = ContentDialogButton.Primary,
            XamlRoot = window()!.Content.XamlRoot,
            RequestedTheme = ((FrameworkElement)window()!.Content).ActualTheme
        };
        var confirmed = await contentDialog.ShowAsync() == ContentDialogResult.Primary;
        return new DialogResult(confirmed, confirmed && checkbox?.IsChecked == true);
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
