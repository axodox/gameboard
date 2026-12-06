using System.Diagnostics;
using System.Runtime.InteropServices;
using Gameboard.Desktop.Settings;
using Gameboard.Server.Storage;

namespace Gameboard.Desktop.Tests;

/// <summary>
/// Smoke test of the real app (Gameboard.exe, built before the tests): it starts in the tray with the website, and a
/// second start opens the first one's settings window. It runs on a data folder of its own, so a Gameboard the
/// developer runs is not disturbed, and on 127.0.0.1 only (a Kestrel endpoint from the command line replaces the
/// port of the settings), so Windows Firewall does not ask about it.
/// </summary>
public sealed class DesktopAppTests : IAsyncLifetime
{
    private static readonly TimeSpan Patience = TimeSpan.FromSeconds(60);

    private readonly HostFixture fixture = new();
    private readonly List<Process> processes = [];

    public Task InitializeAsync() => Task.CompletedTask;

    public async Task DisposeAsync()
    {
        foreach (var process in processes)
        {
            if (!process.HasExited) process.Kill();
            await process.WaitForExitAsync();
            process.Dispose();
        }
        await fixture.DisposeAsync();
    }

    [Fact]
    public async Task The_app_runs_the_website_in_the_tray_and_a_second_start_opens_its_settings()
    {
        var port = await fixture.PrepareAsync();
        var app = Start(port);

        using var client = fixture.Client(port);
        await Until(app, async () => (await client.GetAsync("/api/client-settings")).IsSuccessStatusCode);
        await Until(app, () => Task.FromResult(TrayWindowOf(app)));
        // Nothing to show at a normal start: the app lives in the tray
        Assert.Equal("", MainWindowTitle(app));

        var second = Start(port);
        await second.WaitForExitAsync().WaitAsync(Patience);
        Assert.Equal(0, second.ExitCode);
        await Until(app, () => Task.FromResult(MainWindowTitle(app) == DesktopTexts.En.WindowTitle));

        // Even when it is killed, Windows releases the data folder's lock: the next start can load it
        app.Kill();
        await app.WaitForExitAsync();
        using var store = new DataStore(fixture.Data, TimeProvider.System);
        await store.LoadAsync();
        Assert.Equal(port, store.Settings.Port);
    }

    private Process Start(int port)
    {
        var process = Process.Start(new ProcessStartInfo(BuildFacts.DesktopApp)
        {
            ArgumentList = { $"--Storage:DataFolder={fixture.Data}", $"--Kestrel:Endpoints:Smoke:Url=https://127.0.0.1:{port}" }
        })!;
        processes.Add(process);
        return process;
    }

    /// <summary>Waits until <paramref name="condition"/> holds, while the app runs.</summary>
    private static async Task Until(Process app, Func<Task<bool>> condition)
    {
        var deadline = DateTime.UtcNow + Patience;
        while (true)
        {
            Assert.False(app.HasExited, "The app exited");
            try
            {
                if (await condition()) return;
            }
            catch (HttpRequestException)
            {
                // The website is not listening yet
            }
            Assert.True(DateTime.UtcNow < deadline, "Timed out");
            await Task.Delay(250);
        }
    }

    private static string MainWindowTitle(Process app)
    {
        app.Refresh();
        return app.MainWindowTitle;
    }

    /// <summary>Whether the app has its tray icon's window (another Gameboard may have one too).</summary>
    private static bool TrayWindowOf(Process app)
    {
        for (var window = FindWindowEx(0, 0, "GameboardTrayWindow", null); window != 0; window = FindWindowEx(0, window, "GameboardTrayWindow", null))
        {
            GetWindowThreadProcessId(window, out var processId);
            if (processId == app.Id) return true;
        }
        return false;
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern nint FindWindowEx(nint parent, nint after, string className, string? windowName);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(nint window, out int processId);
}
