using Gameboard.Domain;
using Gameboard.Domain.Events;
using Gameboard.Server.Events;
using Gameboard.Server.Storage;

namespace Gameboard.Server.Tests.Events;

public sealed class EventServiceTests : IAsyncLifetime
{
    private readonly TempFolder temp = new();
    private DataStore store = null!;
    private EventService events = null!;
    private GameEvent ev = null!;

    public async Task InitializeAsync()
    {
        store = new DataStore(temp.Data, TimeProvider.System);
        await store.LoadAsync();
        events = new EventService(store);
        ev = Sample.PlayedEvent();
        await store.Events.SaveAsync(ev);
    }

    public Task DisposeAsync()
    {
        store.Dispose();
        temp.Dispose();
        return Task.CompletedTask;
    }

    private DateTime WrittenAt() => File.GetLastWriteTimeUtc(temp.PathOf($"data/events/{ev.Id}.json"));

    [Fact]
    public async Task A_command_runs_on_a_copy_which_replaces_the_event_once_saved()
    {
        var before = events.Get(ev.Id);

        var name = await events.UpdateAsync(ev.Id, e => e.Name = "Renamed");

        Assert.Equal("Renamed", name);
        Assert.NotSame(before, events.Get(ev.Id));
        Assert.Equal("Renamed", events.Get(ev.Id).Name);
        Assert.Equal(ev.Name, before.Name); // readers of the old version see it unchanged
        Assert.Contains("Renamed", File.ReadAllText(temp.PathOf($"data/events/{ev.Id}.json")));
    }

    [Fact]
    public async Task A_rejected_command_changes_nothing()
    {
        var written = WrittenAt();

        var error = await Assert.ThrowsAsync<DomainException>(() => events.UpdateAsync(ev.Id, e =>
        {
            e.Name = "Half done";
            return e.Team(Guid.NewGuid());
        }));

        Assert.Equal("team.notFound", error.Code);
        Assert.Same(ev, events.Get(ev.Id));
        Assert.Equal(written, WrittenAt());
    }

    [Fact]
    public async Task A_command_which_changes_nothing_does_not_write_the_file()
    {
        var written = WrittenAt();

        Assert.Equal(ev.Name, await events.UpdateAsync(ev.Id, e => e.Name));

        Assert.Equal(written, WrittenAt());
        Assert.Same(ev, events.Get(ev.Id));
    }

    [Fact]
    public async Task Commands_of_an_event_run_one_at_a_time()
    {
        var commands = Enumerable.Range(0, 20).Select(_ => Task.Run(() => events.UpdateAsync(ev.Id, e => e.MaxTeams++)));

        await Task.WhenAll(commands);

        Assert.Equal(ev.MaxTeams + 20, events.Get(ev.Id).MaxTeams);
    }

    [Fact]
    public async Task Removed_and_unknown_events_are_not_found()
    {
        await events.UpdateAsync(ev.Id, e => e.IsActive = false);

        Assert.Equal("event.notFound", Assert.Throws<DomainException>(() => events.Get(ev.Id)).Code);
        Assert.Equal("event.notFound", (await Assert.ThrowsAsync<DomainException>(() => events.UpdateAsync(Guid.NewGuid(), e => e))).Code);
    }
}
