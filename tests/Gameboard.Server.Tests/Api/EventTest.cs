using System.Net.Http.Json;
using Gameboard.Domain.Events;
using Gameboard.Domain.Games;
using Gameboard.Server.Events;
using Gameboard.Server.Live;

namespace Gameboard.Server.Tests.Api;

/// <summary>
/// A server with the sample event (Team Orange with Anna, Team Blue), the referee, both team phones and a big screen
/// signed in, for the tests of the commands.
/// </summary>
public abstract class EventTest : IAsyncLifetime
{
    private readonly TempFolder temp = new();

    protected GameboardServer Server { get; private set; } = null!;
    protected GameEvent Event { get; private set; } = null!;
    protected Guid EventId => Event.Id;
    protected Guid OrangeId => Event.Teams[0].Id;
    protected Guid BlueId => Event.Teams[1].Id;
    protected HttpClient Referee { get; private set; } = null!;
    protected HttpClient Orange { get; private set; } = null!;
    protected HttpClient Blue { get; private set; } = null!;
    protected LiveClient Screen { get; private set; } = null!;
    protected string RefereeToken { get; private set; } = null!;
    protected string OrangeToken { get; private set; } = null!;

    protected string RefereeUrl => $"/api/events/{EventId}/referee";
    protected string TeamUrl => $"/api/events/{EventId}/team";

    /// <summary>The scoring address of the match a team phone scores in now: the current agenda item, as its view shows it.</summary>
    protected string MatchUrl => MatchUrlOf(PhoneMatchId);

    protected string MatchUrlOf(Guid matchId) => $"{TeamUrl}/matches/{matchId}";

    protected Guid PhoneMatchId
    {
        get
        {
            var ev = Server.Service<EventService>().Get(EventId);
            return (ev.CurrentItem ?? ev.Matches.Last()).Id;
        }
    }

    /// <summary>The rules of the first match (the sample game).</summary>
    protected ScoringRule Rule(string name) => Event.Matches.First().Game.Rules.Single(r => r.Name == name);

    public virtual async Task InitializeAsync()
    {
        Server = new GameboardServer(temp);
        Event = await Server.AddEventAsync();
        RefereeToken = await Server.RefereeTokenAsync(EventId);
        OrangeToken = await Server.TeamTokenAsync(EventId, OrangeId, Steps.OrangePin);
        Referee = Server.Client(RefereeToken);
        Orange = Server.Client(OrangeToken);
        Blue = Server.Client(await Server.TeamTokenAsync(EventId, BlueId, Steps.BluePin));
        Screen = await LiveClient.JoinAsync(Server, EventId, ViewRole.Screen);
    }

    public async Task DisposeAsync()
    {
        await Screen.DisposeAsync();
        await Server.DisposeAsync();
        temp.Dispose();
    }

    /// <summary>Approves both teams and starts the first match now.</summary>
    protected async Task StartMatchAsync()
    {
        await Referee.PutAsJsonAsync($"{RefereeUrl}/teams/{OrangeId}/approval", new { approved = true }).OkAsync();
        await Referee.PutAsJsonAsync($"{RefereeUrl}/teams/{BlueId}/approval", new { approved = true }).OkAsync();
        await Referee.PostAsync($"{RefereeUrl}/match/start", null).OkAsync();
        await Screen.WaitForAsync(v => v.Phase == EventPhase.MatchRunning);
    }

    /// <summary>Adds an instance of a counted rule for a team.</summary>
    protected Task<HttpResponseMessage> ScoreAsync(HttpClient team, Guid ruleId, Guid? entryId = null, Guid? memberId = null) =>
        team.PostAsJsonAsync($"{MatchUrl}/scores", new { entryId = entryId ?? Guid.NewGuid(), ruleId, memberId });

    /// <summary>Moves the fake time on, which lets the ticker apply what became due.</summary>
    protected void Wait(TimeSpan time) => Server.Time.Advance(time);

    /// <summary>The breakdown line of a rule in a team's match view.</summary>
    protected static RuleScoreView Line(EventView view, Guid teamId, Guid ruleId) =>
        view.Match!.Teams.Single(t => t.TeamId == teamId).Rules!.Single(r => r.RuleId == ruleId);
}
