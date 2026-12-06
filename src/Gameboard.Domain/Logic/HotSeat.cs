using Gameboard.Domain.Events;

namespace Gameboard.Domain.Logic;

public enum CurrentRole { None, Playing, Spying, PlayerAndSpy, Off }

public enum NextRole { None, Player, Spy }

public sealed record MemberRoles(Guid MemberId, CurrentRole Current, NextRole Next);

/// <summary>
/// Hot seat and spy rotation (see design.md, Spies). The next state depends only on
/// the member order, the current player and the current spy.
/// </summary>
public static class HotSeat
{
    /// <summary>Roles at the start of a match: the last member spies, the first other member plays.</summary>
    public static TeamRoles Initial(IReadOnlyList<Member> members, bool hotSeat, bool spies)
    {
        var eligible = members.Where(m => m.IsActive).ToList();
        if (eligible.Count == 0) return new TeamRoles();
        if (eligible.Count == 1) return new TeamRoles { PlayerId = hotSeat ? eligible[0].Id : null };

        var spy = spies ? eligible[^1].Id : (Guid?)null;
        var player = hotSeat ? eligible.First(m => m.Id != spy).Id : (Guid?)null;
        return new TeamRoles { PlayerId = player, SpyId = spy };
    }

    /// <summary>Roles of the next hot seat round.</summary>
    public static TeamRoles NextRound(IReadOnlyList<Member> members, TeamRoles current, bool spies)
    {
        var eligible = members.Where(m => m.IsActive).ToList();
        if (eligible.Count == 0) return new TeamRoles();
        if (eligible.Count == 1) return new TeamRoles { PlayerId = eligible[0].Id };

        if (!spies)
        {
            return new TeamRoles { PlayerId = NextAfter(members, current.PlayerId, skip: null) ?? eligible[0].Id };
        }

        var (spy, spyReplaced) = CurrentSpy(members, eligible, current.SpyId);
        var player = NextAfter(members, current.PlayerId, skip: spy);
        if (player is null)
        {
            // Wrapped around: the spy's turn is over, unless the spy was just replaced
            if (!spyReplaced) spy = PreviousEligible(members, spy);
            player = eligible.First(m => m.Id != spy).Id;
        }
        return new TeamRoles { PlayerId = player, SpyId = spy };
    }

    /// <summary>
    /// The spy of the round which ends. If the spy was switched off the previous member takes over, if there was none
    /// (a member joined a single member team) the last member; both count as replaced.
    /// </summary>
    private static (Guid Spy, bool Replaced) CurrentSpy(IReadOnlyList<Member> members, List<Member> eligible, Guid? spy) => spy switch
    {
        null => (eligible[^1].Id, true),
        { } id when eligible.Any(m => m.Id == id) => (id, false),
        { } id => (PreviousEligible(members, id), true)
    };

    /// <summary>Spy swap without hot seat: the spy role moves to the previous member.</summary>
    public static TeamRoles NextSpy(IReadOnlyList<Member> members, TeamRoles current)
    {
        var eligible = members.Where(m => m.IsActive).ToList();
        if (eligible.Count < 2) return new TeamRoles();
        var spy = current.SpyId is { } id ? PreviousEligible(members, id) : eligible[^1].Id;
        return new TeamRoles { SpyId = spy };
    }

    /// <summary>Each member's role now and in the next round (for the scoreboard tags).</summary>
    public static IReadOnlyList<MemberRoles> Describe(IReadOnlyList<Member> members, TeamRoles current, bool hotSeat, bool spies)
    {
        var eligibleCount = members.Count(m => m.IsActive);
        var next = hotSeat ? NextRound(members, current, spies) : null;
        var result = new List<MemberRoles>();
        foreach (var member in members)
        {
            if (!member.IsActive)
            {
                result.Add(new MemberRoles(member.Id, CurrentRole.Off, NextRole.None));
                continue;
            }
            var now = hotSeat && eligibleCount == 1 && current.PlayerId == member.Id ? CurrentRole.PlayerAndSpy
                : current.PlayerId == member.Id ? CurrentRole.Playing
                : current.SpyId == member.Id ? CurrentRole.Spying
                : CurrentRole.None;
            var then = NextRole.None;
            if (next is not null && eligibleCount > 1)
            {
                // With more than one active member the next hot seat round always has a player
                if (next.PlayerId!.Value == member.Id && current.PlayerId != member.Id) then = NextRole.Player;
                // Next spy is only shown when the spy changes
                else if (next.SpyId == member.Id && current.SpyId != member.Id) then = NextRole.Spy;
            }
            result.Add(new MemberRoles(member.Id, now, then));
        }
        return result;
    }

    /// <summary>Hot seat rounds until the spy changes (1 = after the current round).</summary>
    public static int RoundsUntilSpySwap(IReadOnlyList<Member> members, TeamRoles current)
    {
        var state = current;
        for (var rounds = 1; rounds <= members.Count + 1; rounds++)
        {
            var next = NextRound(members, state, spies: true);
            if (next.SpyId != current.SpyId) return rounds;
            state = next;
        }
        return 0;
    }

    /// <summary>Next active member after <paramref name="from"/> in member order, without wrapping around.</summary>
    private static Guid? NextAfter(IReadOnlyList<Member> members, Guid? from, Guid? skip)
    {
        var start = from is { } id ? IndexOf(members, id) + 1 : 0;
        for (var i = start; i < members.Count; i++)
        {
            if (members[i].IsActive && members[i].Id != skip) return members[i].Id;
        }
        return null;
    }

    /// <summary>
    /// The active member before <paramref name="from"/> in member order, wrapping around to the end.
    /// Callers make sure there is another active member.
    /// </summary>
    private static Guid PreviousEligible(IReadOnlyList<Member> members, Guid from)
    {
        var index = IndexOf(members, from);
        return Enumerable.Range(1, members.Count - 1)
            .Select(step => members[(index - step + members.Count) % members.Count])
            .First(m => m.IsActive).Id;
    }

    private static int IndexOf(IReadOnlyList<Member> members, Guid id) => members.Select(m => m.Id).ToList().IndexOf(id);
}
