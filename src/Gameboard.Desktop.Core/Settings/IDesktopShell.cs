namespace Gameboard.Desktop.Settings;

/// <summary>A confirmation dialog, optionally with the name of the file it is about and a checkbox (on by default).</summary>
public sealed record ConfirmDialog(string Title, string Text, string Action, string Cancel, string? FileName = null, string? Checkbox = null);

/// <param name="Checked">Whether the checkbox was on (false without one).</param>
public sealed record DialogResult(bool Confirmed, bool Checked);

/// <summary>What the view model needs from Windows and the window: the UI thread, dialogs, pickers, the browser and Explorer.</summary>
public interface IDesktopShell
{
    /// <summary>Runs <paramref name="action"/> on the UI thread, where the bindings of the window change.</summary>
    void Post(Action action);

    void OpenUrl(string url);
    /// <returns>False if the clipboard is held by another program.</returns>
    bool CopyText(string text);
    void OpenFolder(string folder);

    /// <summary>Opens the folder of the file in Explorer, with the file selected.</summary>
    void ShowInFolder(string file);

    /// <summary>Where backups go before an import (the user's Downloads folder).</summary>
    string DownloadsFolder { get; }

    /// <returns>The path chosen, null if cancelled.</returns>
    Task<string?> PickSaveFileAsync(string suggestedName, string fileType, string extension);

    /// <returns>The path chosen, null if cancelled.</returns>
    Task<string?> PickOpenFileAsync(string extension);

    Task<DialogResult> ConfirmAsync(ConfirmDialog dialog);
}
