using Gameboard.Domain;
using Gameboard.Server.Storage;

namespace Gameboard.Server.Tests.Storage;

public sealed class SettingsUpdateTests : IDisposable
{
    private readonly TempFolder temp = new();

    public void Dispose() => temp.Dispose();

    [Fact]
    public async Task Updates_run_one_at_a_time_and_are_saved()
    {
        using (var store = new DataStore(temp.Data, TimeProvider.System))
        {
            await store.LoadAsync();

            await Task.WhenAll(Enumerable.Range(0, 20).Select(_ => Task.Run(() => store.UpdateSettingsAsync(s => s with { Port = s.Port + 1 }))));

            Assert.Equal(AppSettings.DefaultPort + 20, store.Settings.Port);
        }

        using var restarted = new DataStore(temp.Data, TimeProvider.System);
        await restarted.LoadAsync();
        Assert.Equal(AppSettings.DefaultPort + 20, restarted.Settings.Port);
    }

    [Fact]
    public async Task A_rejected_update_saves_nothing()
    {
        using var store = new DataStore(temp.Data, TimeProvider.System);
        await store.LoadAsync();
        var before = File.ReadAllText(temp.PathOf("data/settings.json"));

        await Assert.ThrowsAsync<DomainException>(() => store.UpdateSettingsAsync(_ => throw new DomainException("pin.alreadySet", "Set")));

        Assert.Equal(before, File.ReadAllText(temp.PathOf("data/settings.json")));
        Assert.Equal(new AppSettings(), store.Settings);

        // The next update is not blocked
        await store.UpdateSettingsAsync(s => s with { DefaultLanguage = Language.Hu });
        Assert.Equal(Language.Hu, store.Settings.DefaultLanguage);
    }
}
