using System.Windows.Input;

namespace Gameboard.Desktop.Mvvm;

/// <summary>
/// A button's action. It cannot run again while it runs, so a double click (or a click while the first one waits for
/// a dialog) does it once; its button is disabled meanwhile.
/// </summary>
/// <param name="execute">The action; it handles its own errors.</param>
/// <param name="canExecute">Whether the button is enabled, apart from running; see <see cref="Refresh"/>.</param>
public sealed class AsyncCommand(Func<Task> execute, Func<bool>? canExecute = null) : ICommand
{
    private bool running;

    public event EventHandler? CanExecuteChanged;

    public bool CanExecute(object? parameter) => !running && (canExecute?.Invoke() ?? true);

    public async void Execute(object? parameter) => await ExecuteAsync();

    /// <summary>Runs the action unless it is running or disabled.</summary>
    public async Task ExecuteAsync()
    {
        if (!CanExecute(null)) return;
        running = true;
        Refresh();
        try
        {
            await execute();
        }
        finally
        {
            running = false;
            Refresh();
        }
    }

    /// <summary>Tells the button that whether it is enabled may have changed.</summary>
    public void Refresh() => CanExecuteChanged?.Invoke(this, EventArgs.Empty);
}
