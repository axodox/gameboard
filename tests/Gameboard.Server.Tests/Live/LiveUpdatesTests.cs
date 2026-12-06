using Gameboard.Domain.Events;
using Gameboard.Server.Live;
using Gameboard.Server.Security;
using Gameboard.Server.Storage;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Time.Testing;

namespace Gameboard.Server.Tests.Live;

/// <summary>Sending the versions to the connections, with a hub which can fail or be slow.</summary>
public sealed class LiveUpdatesTests : IDisposable
{
    private readonly TempFolder temp = new();
    private readonly FakeHub hub = new();
    private readonly TestLogger<LiveUpdates> logger = new();
    private readonly LiveUpdates live;
    private readonly GameEvent ev = Sample.PlayedEvent();

    public LiveUpdatesTests()
    {
        var store = new DataStore(temp.Data, TimeProvider.System);
        live = new LiveUpdates(hub, new SessionCheck(store, new SessionTokens(store)), new FakeTimeProvider(Sample.T0.AddMinutes(16)), logger);
    }

    public void Dispose() => temp.Dispose();

    [Fact]
    public async Task A_failing_connection_does_not_keep_the_others_from_the_update()
    {
        live.Subscribe("broken", new Subscription(ev.Id, ViewRole.Screen, null));
        live.Subscribe("screen", new Subscription(ev.Id, ViewRole.Screen, null));
        live.Subscribe("other event", new Subscription(Guid.NewGuid(), ViewRole.Screen, null));
        hub.Failing.Add("broken");

        live.Publish(ev, 1);

        var sent = await hub.WaitForAsync("screen", 1);
        Assert.Equal((EventHub.ViewMessage, 1L), (sent[0].Method, ((EventView)sent[0].Argument).Version));
        Assert.Contains(logger.Messages, m => m.Contains("connection broken"));
        Assert.Empty(hub.Sent("other event"));
    }

    [Fact]
    public async Task Versions_coming_faster_than_they_are_sent_are_skipped_but_the_latest()
    {
        live.Subscribe("slow", new Subscription(ev.Id, ViewRole.Screen, null));
        var gate = new TaskCompletionSource();
        hub.Gates["slow"] = gate.Task;

        live.Publish(ev, 1);
        await hub.WaitForAsync("slow", 1);
        live.Publish(ev, 2);
        live.Publish(ev, 3);
        gate.SetResult();

        var sent = await hub.WaitForAsync("slow", 2);
        Assert.Equal([1L, 3L], sent.Select(s => ((EventView)s.Argument).Version));
        live.Unsubscribe("slow");
        live.Publish(ev, 4);
        await Task.Delay(50);
        Assert.Equal(2, hub.Sent("slow").Count);
    }

    [Fact]
    public async Task A_connection_which_does_not_take_its_updates_holds_up_nobody_else()
    {
        // An offline phone the server does not know about yet: sending to it never ends
        live.Subscribe("offline", new Subscription(ev.Id, ViewRole.Screen, null));
        live.Subscribe("screen", new Subscription(ev.Id, ViewRole.Screen, null));
        hub.Gates["offline"] = new TaskCompletionSource().Task;

        for (var version = 1; version <= 3; version++)
        {
            live.Publish(ev, version);
            Assert.Equal(version, ((EventView)(await hub.WaitForAsync("screen", version))[^1].Argument).Version);
        }
        Assert.Single(hub.Sent("offline"));
    }

    /// <summary>A hub context recording what is sent to each connection.</summary>
    private sealed class FakeHub : IHubContext<EventHub>, IHubClients
    {
        private readonly Lock sync = new();
        private readonly List<(string Connection, string Method, object Argument)> sent = [];

        public HashSet<string> Failing { get; } = [];

        /// <summary>Sends to these connections are recorded, then end when the task completes.</summary>
        public Dictionary<string, Task> Gates { get; } = [];

        public IHubClients Clients => this;
        public IGroupManager Groups => throw new NotSupportedException();
        public IClientProxy All => throw new NotSupportedException();

        public IClientProxy Client(string connectionId) => new Proxy(this, connectionId);
        public IClientProxy AllExcept(IReadOnlyList<string> excludedConnectionIds) => throw new NotSupportedException();
        IClientProxy IHubClients<IClientProxy>.Clients(IReadOnlyList<string> connectionIds) => throw new NotSupportedException();
        public IClientProxy Group(string groupName) => throw new NotSupportedException();
        public IClientProxy GroupExcept(string groupName, IReadOnlyList<string> excludedConnectionIds) => throw new NotSupportedException();
        IClientProxy IHubClients<IClientProxy>.Groups(IReadOnlyList<string> groupNames) => throw new NotSupportedException();
        public IClientProxy User(string userId) => throw new NotSupportedException();
        public IClientProxy Users(IReadOnlyList<string> userIds) => throw new NotSupportedException();

        public List<(string Method, object Argument)> Sent(string connection)
        {
            lock (sync) return sent.Where(s => s.Connection == connection).Select(s => (s.Method, s.Argument)).ToList();
        }

        public async Task<List<(string Method, object Argument)>> WaitForAsync(string connection, int count)
        {
            for (var i = 0; i < 500 && Sent(connection).Count < count; i++) await Task.Delay(10);
            return Sent(connection);
        }

        private sealed class Proxy(FakeHub hub, string connection) : IClientProxy
        {
            public async Task SendCoreAsync(string method, object?[] args, CancellationToken cancellationToken = default)
            {
                if (hub.Failing.Contains(connection)) throw new IOException("The connection broke.");
                Task? gate;
                lock (hub.sync)
                {
                    hub.sent.Add((connection, method, args[0]!));
                    gate = hub.Gates.GetValueOrDefault(connection);
                }
                if (gate is not null) await gate;
            }
        }
    }
}
