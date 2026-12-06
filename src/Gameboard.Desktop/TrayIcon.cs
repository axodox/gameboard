using System.Runtime.InteropServices;
using static Gameboard.Desktop.NativeMethods;

namespace Gameboard.Desktop;

public enum TrayCommand
{
    OpenScoreboard = 1,
    Settings,
    Quit
}

/// <summary>The texts of the tray menu when it opens.</summary>
/// <param name="Status">"Running on port 7100", under the app name.</param>
public sealed record TrayMenu(string Title, string Status, string OpenScoreboard, bool CanOpenScoreboard, string Settings, string Quit);

/// <summary>
/// The icon in the notification area with its menu: the app name and port, "Open scoreboard", "Settings" and "Quit".
/// A click opens the settings (the menu's default item, in bold). WinUI has no tray icon, so this is Win32: a hidden
/// window receives the icon's messages on the UI thread, and the icon is added again when Explorer restarts.
/// </summary>
internal sealed class TrayIcon : IDisposable
{
    private const string ClassName = "GameboardTrayWindow";
    private const int CallbackMessage = WM_APP + 1;
    private const int IconId = 1;

    /// <summary>Menu items which are not commands: the app name (opens the settings) and the status line.</summary>
    private const int TitleItem = 100;
    private const int StatusItem = 101;

    private readonly Func<TrayMenu> menu;
    private readonly Action<TrayCommand> run;

    // Kept in a field: Windows calls it for as long as the window lives, the garbage collector must not take it
    private readonly WindowProcedure procedure;
    private readonly uint taskbarCreated = RegisterWindowMessage("TaskbarCreated");
    private readonly nint window;
    private readonly nint icon;
    private string toolTip = "Gameboard";

    /// <param name="iconFile">The .ico file of the icon.</param>
    /// <param name="menu">The texts of the menu, read whenever it opens.</param>
    /// <param name="run">Runs a menu command.</param>
    public TrayIcon(string iconFile, Func<TrayMenu> menu, Action<TrayCommand> run)
    {
        this.menu = menu;
        this.run = run;
        procedure = OnMessage;
        AllowDarkMenus();

        var instance = GetModuleHandle(null);
        var windowClass = new WNDCLASSEX
        {
            cbSize = Marshal.SizeOf<WNDCLASSEX>(),
            lpfnWndProc = Marshal.GetFunctionPointerForDelegate(procedure),
            hInstance = instance,
            lpszClassName = ClassName
        };
        RegisterClassEx(ref windowClass);
        // A top level window which is never shown (not a message-only one): only those get the TaskbarCreated broadcast
        window = CreateWindowEx(0, ClassName, "Gameboard", 0, 0, 0, 0, 0, 0, 0, instance, 0);
        icon = LoadImage(0, iconFile, IMAGE_ICON, GetSystemMetrics(SM_CXSMICON), GetSystemMetrics(SM_CYSMICON), LR_LOADFROMFILE);
        Add();
    }

    /// <summary>The text shown when the mouse rests on the icon.</summary>
    public void SetToolTip(string text)
    {
        toolTip = text;
        var data = Data();
        Shell_NotifyIcon(NIM_MODIFY, ref data);
    }

    public void Dispose()
    {
        var data = Data();
        Shell_NotifyIcon(NIM_DELETE, ref data);
        DestroyWindow(window);
        UnregisterClass(ClassName, GetModuleHandle(null));
        DestroyIcon(icon);
    }

    private void Add()
    {
        var data = Data();
        Shell_NotifyIcon(NIM_ADD, ref data);
        // Version 4: clicks come as NIN_SELECT and WM_CONTEXTMENU, with the position of the icon
        data.uVersion = NOTIFYICON_VERSION_4;
        Shell_NotifyIcon(NIM_SETVERSION, ref data);
    }

    private NOTIFYICONDATA Data() => new()
    {
        cbSize = Marshal.SizeOf<NOTIFYICONDATA>(),
        hWnd = window,
        uID = IconId,
        uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP | NIF_SHOWTIP,
        uCallbackMessage = CallbackMessage,
        hIcon = icon,
        szTip = toolTip,
        szInfo = "",
        szInfoTitle = ""
    };

    private nint OnMessage(nint hwnd, uint message, nint wParam, nint lParam)
    {
        if (message == CallbackMessage)
        {
            switch ((int)(lParam & 0xFFFF))
            {
                case NIN_SELECT or NIN_KEYSELECT:
                    run(TrayCommand.Settings);
                    break;
                case WM_CONTEXTMENU:
                    // The position of the click (or of the icon, from the keyboard)
                    ShowMenu((short)(wParam & 0xFFFF), (short)((wParam >> 16) & 0xFFFF));
                    break;
            }
            return 0;
        }
        if (message == taskbarCreated)
        {
            // Explorer restarted: the icons of the old taskbar are gone
            Add();
            return 0;
        }
        return DefWindowProc(hwnd, message, wParam, lParam);
    }

    private void ShowMenu(int x, int y)
    {
        var texts = menu();
        var popup = CreatePopupMenu();
        AppendMenu(popup, MF_STRING, TitleItem, texts.Title);
        AppendMenu(popup, MF_STRING | MF_GRAYED, StatusItem, texts.Status);
        AppendMenu(popup, MF_SEPARATOR, 0, null);
        AppendMenu(popup, MF_STRING | (texts.CanOpenScoreboard ? 0u : MF_GRAYED), (int)TrayCommand.OpenScoreboard, texts.OpenScoreboard);
        AppendMenu(popup, MF_STRING, (int)TrayCommand.Settings, texts.Settings);
        AppendMenu(popup, MF_SEPARATOR, 0, null);
        AppendMenu(popup, MF_STRING, (int)TrayCommand.Quit, texts.Quit);
        SetMenuDefaultItem(popup, TitleItem, 0);

        // The menu closes when clicking elsewhere only if its window is in the foreground; WM_NULL lets it close properly
        SetForegroundWindow(window);
        var chosen = TrackPopupMenuEx(popup, TPM_RETURNCMD | TPM_RIGHTBUTTON | TPM_BOTTOMALIGN, x, y, window, 0);
        PostMessage(window, WM_NULL, 0, 0);
        DestroyMenu(popup);

        if (chosen == TitleItem) run(TrayCommand.Settings);
        else if (chosen > 0 && chosen != StatusItem) run((TrayCommand)chosen);
    }
}
