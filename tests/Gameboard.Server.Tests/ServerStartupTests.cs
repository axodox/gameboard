using System.Net;
using Gameboard.Server.Storage;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Time.Testing;

namespace Gameboard.Server.Tests;

/// <summary>The server loads the data folder before it serves anything.</summary>
public sealed class ServerStartupTests : IDisposable
{
    private readonly TempFolder temp = new();

    public void Dispose() => temp.Dispose();

    private WebApplicationFactory<Program> Server() =>
        new WebApplicationFactory<Program>().WithWebHostBuilder(host => host.UseSetting("Storage:DataFolder", temp.Data));

    [Fact]
    public async Task The_server_starts_with_the_data_of_its_data_folder()
    {
        var game = Sample.Game();
        using (var store = new DataStore(temp.Data, new FakeTimeProvider()))
        {
            await store.LoadAsync();
            await store.Games.SaveAsync(game);
        }
        temp.Write($"data/games/{Guid.NewGuid()}.new.json", "partial");

        await using (var server = Server())
        {
            using var client = server.CreateClient();

            Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/admin/pin")).StatusCode);
            var loaded = server.Services.GetRequiredService<DataStore>();
            Assert.Equal(temp.Data, loaded.Folder);
            Assert.Equal(game.Name, loaded.Games.Find(game.Id)!.Name);
            Assert.Equal(["certificates/root.pfx", $"games/{game.Id}.json", "settings.json"], temp.Files("data"));

            // The data folder is locked while the server runs
            var time = new FakeTimeProvider();
            await Assert.ThrowsAsync<DataFolderInUseException>(() => time.Complete(DataStore.ImportAsync(new MemoryStream(), temp.Data, time)));
        }

        // Stopping the server unlocks it (the app disposes its services on its own thread, shortly after the factory)
        await GameboardServer.WaitForUnlockAsync(temp);
        using var restarted = new DataStore(temp.Data, new FakeTimeProvider());
        await restarted.LoadAsync();
        Assert.NotNull(restarted.Games.Find(game.Id));
    }

    [Fact]
    public async Task A_damaged_file_stops_the_start_with_its_name()
    {
        var file = $"{Guid.NewGuid()}.json";
        temp.Write($"data/events/{file}", "{ broken");

        await using var server = Server();
        var error = Assert.Throws<InvalidDataException>(() => server.CreateClient());

        Assert.Contains(file, error.Message);
    }
}
