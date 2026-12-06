using System.ComponentModel;
using Gameboard.Desktop.Settings;
using Microsoft.UI;
using Microsoft.UI.Windowing;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Input;
using Windows.Graphics;
using Windows.System;

namespace Gameboard.Desktop;

/// <summary>
/// The settings window (Windows 11 look: Mica, settings cards). Everything it shows and does is in the
/// <see cref="SettingsViewModel"/>; this only places it on the screen.
/// </summary>
public sealed partial class SettingsWindow : Window
{
    /// <summary>The size of the mockup, in effective pixels (scaled with the display).</summary>
    private static readonly SizeInt32 DefaultSize = new(860, 820);

    private static readonly SizeInt32 MinimumSize = new(520, 480);

    public SettingsWindow(SettingsViewModel viewModel)
    {
        ViewModel = viewModel;
        InitializeComponent();
        ExtendsContentIntoTitleBar = true;
        SetTitleBar(TitleBar);
        AppWindow.SetIcon(Path.Combine(AppContext.BaseDirectory, "Assets", "Gameboard.ico"));
        Title = viewModel.T.WindowTitle;
        viewModel.PropertyChanged += OnViewModelChanged;
        Closed += (_, _) =>
        {
            viewModel.PropertyChanged -= OnViewModelChanged;
            // An old outcome would greet the next opening of the window
            viewModel.IsMessageOpen = false;
            // The view model outlives the window: its bindings must not update a closed window
            Bindings.StopTracking();
        };

        var scale = NativeMethods.GetDpiForWindow(Handle) / 96.0;
        if (AppWindow.Presenter is OverlappedPresenter presenter)
        {
            presenter.PreferredMinimumWidth = (int)(MinimumSize.Width * scale);
            presenter.PreferredMinimumHeight = (int)(MinimumSize.Height * scale);
        }
        PlaceOnScreen(scale);
    }

    public SettingsViewModel ViewModel { get; }

    /// <summary>The window handle, which file pickers need.</summary>
    public nint Handle => WinRT.Interop.WindowNative.GetWindowHandle(this);

    /// <summary>Shows the window in front, restored if it was minimized.</summary>
    public void Show()
    {
        if (AppWindow.Presenter is OverlappedPresenter { State: OverlappedPresenterState.Minimized } presenter) presenter.Restore();
        Activate();
        NativeMethods.SetForegroundWindow(Handle);
    }

    public static InfoBarSeverity SeverityOf(MessageSeverity severity) =>
        severity == MessageSeverity.Success ? InfoBarSeverity.Success : InfoBarSeverity.Error;

    /// <summary>The size of the mockup, at most the work area of the display, in its middle.</summary>
    private void PlaceOnScreen(double scale)
    {
        var area = DisplayArea.GetFromWindowId(AppWindow.Id, DisplayAreaFallback.Primary).WorkArea;
        var width = Math.Min((int)(DefaultSize.Width * scale), area.Width);
        var height = Math.Min((int)(DefaultSize.Height * scale), area.Height);
        AppWindow.MoveAndResize(new RectInt32(area.X + (area.Width - width) / 2, area.Y + (area.Height - height) / 2, width, height));
    }

    private void OnViewModelChanged(object? sender, PropertyChangedEventArgs e)
    {
        if (e.PropertyName == nameof(SettingsViewModel.T)) Title = ViewModel.T.WindowTitle;
    }

    /// <summary>Enter in the port box applies the port, like the button.</summary>
    private void OnPortKeyDown(object sender, KeyRoutedEventArgs e)
    {
        if (e.Key != VirtualKey.Enter) return;
        e.Handled = true;
        ViewModel.ApplyPortCommand.Execute(null);
    }
}
