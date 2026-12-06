using Gameboard.Domain;
using Gameboard.Domain.Events;
using Gameboard.Server.Storage;

namespace Gameboard.Server.Api;

/// <summary>Applies an agenda draft (the referee's agenda editor, the organizer's event editor) step by step.</summary>
public static class AgendaChanges
{
    /// <summary>Runs every step on <paramref name="ev"/> (a copy being changed: a rejected step rejects the whole draft).</summary>
    /// <exception cref="DomainException">A step the agenda does not allow, <c>game.notFound</c>, <c>request.invalid</c>.</exception>
    public static void Apply(GameEvent ev, AgendaRequest request, DataStore store)
    {
        foreach (var change in request.Changes) Apply(ev, change, store);
    }

    private static void Apply(GameEvent ev, AgendaChange change, DataStore store)
    {
        switch (change.Op)
        {
            case AgendaOp.Move:
                ev.MoveItem(change.ItemId, change.Index ?? throw Missing(change, nameof(change.Index)));
                break;
            case AgendaOp.Remove:
                ev.RemoveItem(change.ItemId);
                break;
            case AgendaOp.BreakDuration:
                ev.SetBreakDuration(change.ItemId, Seconds(change));
                break;
            case AgendaOp.AddMatch:
                var gameId = change.GameId ?? throw Missing(change, nameof(change.GameId));
                var game = store.Games.Find(gameId) is { IsActive: true } active ? active : throw new DomainException("game.notFound", "No such game.");
                ev.AddMatch(game, change.ItemId);
                break;
            case AgendaOp.AddBreak:
                ev.AddBreak(Seconds(change), change.ItemId);
                break;
            case AgendaOp.Include or AgendaOp.Exclude:
                ev.SetMatchIncluded(change.ItemId, change.Op == AgendaOp.Include);
                break;
            case AgendaOp.Replay:
                ev.ReplayMatch(change.ItemId, change.NewItemId ?? throw Missing(change, nameof(change.NewItemId)));
                break;
            case AgendaOp.Game:
                ev.UpdateMatchGame(change.ItemId, change.Game ?? throw Missing(change, nameof(change.Game)));
                break;
            default:
                throw EventCommands.Invalid($"Unknown agenda change {change.Op}.");
        }
    }

    private static TimeSpan Seconds(AgendaChange change) =>
        TimeSpan.FromSeconds(change.Seconds ?? throw Missing(change, nameof(change.Seconds)));

    private static DomainException Missing(AgendaChange change, string field) =>
        EventCommands.Invalid($"The agenda change {change.Op} needs {char.ToLowerInvariant(field[0])}{field[1..]}.");
}
