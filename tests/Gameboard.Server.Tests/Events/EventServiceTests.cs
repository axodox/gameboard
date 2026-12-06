using Gameboard.Domain;
using Gameboard.Domain.Events;
using Gameboard.Server.Events;
using Gameboard.Server.Live;
using Gameboard.Server.Storage;
using Microsoft.Extensions.Time.Testing;

namespace Gameboard.Server.Tests.Events;

public sealed class EventServiceTests : IAsyncLifetime
{
    private readonly TempFolder temp = new();
    private readonly FakeTimeProvider time = new(Sample.T0.AddMinutes(16));
    private readonly RecordingPublisher published;
    private DataStore store = null!;
    private EventService events = null!;
    private GameEvent ev = null!;

    public EventServiceTests() => published = new RecordingPublisher(time);

    public async Task InitializeAsync()
    {
        store = new DataStore(temp.Data, TimeProvider.System);
        await store.LoadAsync();
        events = new EventService(store, time, published);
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

    [Fact]
    public async Task New_versions_and_phase_changes_are_published_with_the_revision()
    {
        Assert.Equal(0, events.Revision(ev.Id));
        await events.UpdateAsync(ev.Id, e => e.Name);
        await events.UpdateAsync(ev.Id, e => e.Name);
        // The first look publishes the phase, the second has nothing new
        Assert.Equal([(EventPhase.Break, 0L)], published.Versions);

        await events.UpdateAsync(ev.Id, e => e.Name = "Renamed");
        Assert.Equal(1, events.Revision(ev.Id));
        Assert.Equal(("Renamed", 1L), (published.Events[^1].Name, published.Versions[^1].Revision));

        // Time based transitions are applied before a command: the break ended at 17:55
        time.SetUtcNow(Sample.T0.AddMinutes(26));
        await events.UpdateAsync(ev.Id, (e, now) =>
        {
            e.StartMatch(now);
            return true;
        });
        Assert.Equal((EventPhase.MatchRunning, 2L), published.Versions[^1]);
        time.SetUtcNow(Sample.T0.AddMinutes(26).AddSeconds(30));
        await events.UpdateAsync(ev.Id, (e, now) => e.RequestBreak(TimeSpan.FromMinutes(2), now));

        // The break starts at the end of the hot seat round (a new round too), and ends without a new fact
        time.SetUtcNow(Sample.T0.AddMinutes(27).AddSeconds(1));
        await events.UpdateAsync(ev.Id, e => e.Name);
        Assert.Equal((EventPhase.MatchPaused, 4L), published.Versions[^1]);
        time.SetUtcNow(Sample.T0.AddMinutes(29).AddSeconds(1));
        await events.UpdateAsync(ev.Id, e => e.Name);
        Assert.Equal((EventPhase.MatchRunning, 4L), published.Versions[^1]);
        Assert.Equal(4, events.Revision(ev.Id));
    }

    [Fact]
    public async Task A_request_sent_again_gets_the_first_result_and_old_ids_are_forgotten()
    {
        var first = Guid.NewGuid();
        Assert.Equal(ev.MaxTeams + 1, await events.UpdateAsync(ev.Id, (e, _) => ++e.MaxTeams, first));
        Assert.Equal(ev.MaxTeams + 1, await events.UpdateAsync(ev.Id, (e, _) => ++e.MaxTeams, first));
        Assert.Equal(ev.MaxTeams + 1, events.Get(ev.Id).MaxTeams);

        for (var i = 0; i < EventService.RememberedRequests; i++) await events.UpdateAsync(ev.Id, (e, _) => e.Name, Guid.NewGuid());
        Assert.Equal(ev.MaxTeams + 2, await events.UpdateAsync(ev.Id, (e, _) => ++e.MaxTeams, first));
    }

    [Fact]
    public async Task A_refused_request_sent_again_is_refused_again_and_a_removal_is_answered_again()
    {
        // Refused while there was no reason to run it: sent again once it would work, it is still refused
        var refused = Guid.NewGuid();
        var allowed = false;
        int Command(GameEvent e, DateTimeOffset _) => allowed ? ++e.MaxTeams : throw new DomainException("test.refused", "Not now.");
        Assert.Equal("test.refused", (await Assert.ThrowsAsync<DomainException>(() => events.UpdateAsync(ev.Id, Command, refused))).Code);
        allowed = true;
        Assert.Equal("test.refused", (await Assert.ThrowsAsync<DomainException>(() => events.UpdateAsync(ev.Id, Command, refused))).Code);
        Assert.Equal(ev.MaxTeams, events.Get(ev.Id).MaxTeams);

        // The answer of a removal is lost: the retry gets it, although the event is gone now
        var removal = Guid.NewGuid();
        Assert.False(await events.UpdateAsync(ev.Id, (e, _) => e.IsActive = false, removal));
        Assert.False(await events.UpdateAsync(ev.Id, (e, _) => e.IsActive = false, removal));
        Assert.Equal("event.notFound", (await Assert.ThrowsAsync<DomainException>(() => events.UpdateAsync(ev.Id, (e, _) => true, Guid.NewGuid()))).Code);
    }

    [Fact]
    public async Task Events_are_created_once_and_restored()
    {
        var created = Sample.Template(Sample.Game()).StartEvent(Sample.T0, Sample.T0);
        Assert.Same(created, await events.CreateAsync(created));
        var duplicate = Sample.Template(Sample.Game()).StartEvent(Sample.T0, Sample.T0);
        duplicate.Id = created.Id;
        Assert.Same(created, await events.CreateAsync(duplicate));
        Assert.Equal([created.Id], published.Events.Select(e => e.Id));

        await events.UpdateAsync(created.Id, e => e.IsActive = false);
        await events.RestoreAsync(created.Id);
        Assert.True(events.Get(created.Id).IsActive);
        Assert.True(published.Events[^1].IsActive);
        Assert.Equal("event.notFound", (await Assert.ThrowsAsync<DomainException>(() => events.RestoreAsync(Guid.NewGuid()))).Code);
        Assert.Null(events.Find(Guid.NewGuid()));
    }

    [Fact]
    public async Task The_ticker_advances_live_events_and_logs_what_fails()
    {
        var logger = new TestLogger<Ticker>();
        var failing = new EventService(store, time, new FailingPublisher());
        time.SetUtcNow(Sample.T0.AddMinutes(26));

        await new Ticker(failing, time, logger).TickAsync();

        Assert.Contains($"Could not advance event {ev.Id}.", logger.Messages);
        Assert.Equal(ev.Id, Assert.Single(events.Live));
        // The break ended: saved before the publisher failed
        Assert.Equal(EventPhase.WaitingForMatch, store.Events.Find(ev.Id)!.Phase(time.GetUtcNow()));

        await events.UpdateAsync(ev.Id, (e, now) =>
        {
            e.RemoveItem(e.Matches.Last().Id);
            e.Finish(now);
            return true;
        });
        Assert.Empty(events.Live);
    }

    /// <summary>Records the published versions with their phase at the time of publishing.</summary>
    private sealed class RecordingPublisher(TimeProvider time) : IEventPublisher
    {
        public List<GameEvent> Events { get; } = [];
        public List<(EventPhase Phase, long Revision)> Versions { get; } = [];

        public void Publish(GameEvent ev, long revision)
        {
            Events.Add(ev);
            Versions.Add((ev.Phase(time.GetUtcNow()), revision));
        }
    }

    private sealed class FailingPublisher : IEventPublisher
    {
        public void Publish(GameEvent ev, long revision) => throw new InvalidOperationException("The push failed.");
    }
}
