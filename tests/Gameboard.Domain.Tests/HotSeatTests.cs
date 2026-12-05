using Gameboard.Domain.Events;
using Gameboard.Domain.Logic;
using static Gameboard.Domain.Tests.TestData;

namespace Gameboard.Domain.Tests;

public sealed class HotSeatTests
{
    private readonly TestData data = new();

    private static List<Member> Members(params string[] names) => names.Select(n => new Member { Name = n }).ToList();

    private static string Name(IReadOnlyList<Member> members, Guid? id) => members.FirstOrDefault(m => m.Id == id)?.Name ?? "-";

    /// <summary>Plays <paramref name="rounds"/> rounds and returns "player/spy" per round.</summary>
    private static List<string> Rotation(IReadOnlyList<Member> members, int rounds, bool spies = true)
    {
        var roles = HotSeat.Initial(members, hotSeat: true, spies);
        var result = new List<string>();
        for (var i = 0; i < rounds; i++)
        {
            result.Add(Name(members, roles.PlayerId) + "/" + Name(members, roles.SpyId));
            roles = HotSeat.NextRound(members, roles, spies);
        }
        return result;
    }

    [Fact]
    public void Three_members_follow_the_design_table()
    {
        var members = Members("A", "B", "C");
        Assert.Equal(["A/C", "B/C", "A/B", "C/B", "B/A", "C/A", "A/C"], Rotation(members, 7));
    }

    [Fact]
    public void Two_members_take_turns_playing_and_spying()
    {
        Assert.Equal(["A/B", "B/A", "A/B"], Rotation(Members("A", "B"), 3));
    }

    [Fact]
    public void A_single_member_is_player_and_spy()
    {
        var members = Members("A");
        Assert.Equal(["A/-", "A/-"], Rotation(members, 2));
        var tags = HotSeat.Describe(members, HotSeat.Initial(members, true, true), hotSeat: true, spies: true);
        Assert.Equal(CurrentRole.PlayerAndSpy, tags.Single().Current);
    }

    [Fact]
    public void Without_spies_everyone_plays_in_order()
    {
        Assert.Equal(["A/-", "B/-", "C/-", "A/-"], Rotation(Members("A", "B", "C"), 4, spies: false));
    }

    [Fact]
    public void No_active_members_means_no_roles()
    {
        var members = Members("A", "B");
        members.ForEach(m => m.IsActive = false);
        Assert.Equal(["-/-"], Rotation(members, 1));
        Assert.Null(HotSeat.NextSpy(members, new TeamRoles()).SpyId);
    }

    [Fact]
    public void Disabled_members_are_skipped()
    {
        var members = Members("A", "B", "C", "D");
        members[1].IsActive = false;
        Assert.Equal(["A/D", "C/D", "A/C"], Rotation(members, 3));
    }

    [Fact]
    public void A_disabled_spy_is_replaced_by_the_previous_member()
    {
        var members = Members("A", "B", "C", "D");
        var roles = HotSeat.Initial(members, true, true); // A plays, D spies
        members[3].IsActive = false;

        var next = HotSeat.NextRound(members, roles, spies: true);
        Assert.Equal("C", Name(members, next.SpyId));
        Assert.Equal("B", Name(members, next.PlayerId));
    }

    [Fact]
    public void A_replaced_spy_does_not_rotate_again_when_play_wraps_around()
    {
        var members = Members("A", "B", "C");
        var roles = new TeamRoles { PlayerId = members[1].Id, SpyId = members[2].Id }; // B plays, C spies
        members[2].IsActive = false;

        var next = HotSeat.NextRound(members, roles, spies: true);
        Assert.Equal("B", Name(members, next.SpyId));
        Assert.Equal("A", Name(members, next.PlayerId));
    }

    [Fact]
    public void A_member_joining_a_single_member_team_becomes_the_spy()
    {
        var members = Members("A");
        var roles = HotSeat.Initial(members, true, true);
        members.Add(new Member { Name = "B" });

        var next = HotSeat.NextRound(members, roles, spies: true);
        Assert.Equal("B", Name(members, next.SpyId));
        Assert.Equal("A", Name(members, next.PlayerId));
    }

    [Fact]
    public void Free_play_spies_swap_in_reverse_member_order()
    {
        var members = Members("A", "B", "C");
        var roles = HotSeat.Initial(members, hotSeat: false, spies: true);
        Assert.Null(roles.PlayerId);
        var spies = new List<string>();
        for (var i = 0; i < 4; i++)
        {
            spies.Add(Name(members, roles.SpyId));
            roles = HotSeat.NextSpy(members, roles);
        }
        Assert.Equal(["C", "B", "A", "C"], spies);
        Assert.Equal("C", Name(members, HotSeat.NextSpy(members, new TeamRoles()).SpyId));
    }

    [Fact]
    public void Tags_show_the_current_and_the_next_role()
    {
        var members = Members("A", "B", "C");
        var round2 = new TeamRoles { PlayerId = members[1].Id, SpyId = members[2].Id };
        var tags = HotSeat.Describe(members, round2, hotSeat: true, spies: true);
        Assert.Equal((CurrentRole.None, NextRole.Player), (tags[0].Current, tags[0].Next));
        Assert.Equal((CurrentRole.Playing, NextRole.Spy), (tags[1].Current, tags[1].Next));
        Assert.Equal((CurrentRole.Spying, NextRole.None), (tags[2].Current, tags[2].Next));

        members[0].IsActive = false;
        Assert.Equal(CurrentRole.Off, HotSeat.Describe(members, round2, true, true)[0].Current);
        Assert.All(HotSeat.Describe(members, round2, hotSeat: false, spies: true), t => Assert.Equal(NextRole.None, t.Next));
    }

    [Fact]
    public void Rounds_until_the_spy_swap()
    {
        var members = Members("A", "B", "C");
        var round1 = HotSeat.Initial(members, true, true);
        Assert.Equal(2, HotSeat.RoundsUntilSpySwap(members, round1));
        Assert.Equal(1, HotSeat.RoundsUntilSpySwap(members, HotSeat.NextRound(members, round1, true)));

        var single = Members("A");
        Assert.Equal(0, HotSeat.RoundsUntilSpySwap(single, HotSeat.Initial(single, true, true)));
    }

    [Fact]
    public void Rounds_rotate_with_the_match_time()
    {
        var (ev, orange, _, match) = data.Started();
        Assert.Equal("Anna", Name(orange.Members, match.State.Roles[orange.Id].PlayerId));
        Assert.Equal("Emese", Name(orange.Members, match.State.Roles[orange.Id].SpyId));

        ev.Advance(At(2, 30));
        Assert.Equal(2, match.State.Rotations);
        Assert.Equal("Csaba", Name(orange.Members, match.State.Roles[orange.Id].PlayerId));
    }

    [Fact]
    public void Rounds_do_not_rotate_during_a_break_or_at_the_end()
    {
        var (ev, _, _, match) = data.Started(data.Platformer(minutes: 3));
        ev.RequestBreak(TimeSpan.FromMinutes(10), At(0, 30)); // starts at the end of round 1
        ev.Advance(At(5));
        // Round 1 ended when the break started, the next round waits for the break to end
        Assert.Equal(1, match.State.Rotations);

        ev.Advance(At(20));
        // 3 minute match: boundaries at 1 and 2 minutes, none at the end
        Assert.Equal(2, match.State.Rotations);
        Assert.Equal(MatchStatus.Ended, match.Status(At(20)));
    }

    [Fact]
    public void Free_play_spies_swap_on_their_interval()
    {
        var (ev, orange, _, match) = data.Started(data.Platformer(hotSeat: false));
        Assert.Equal("Emese", Name(orange.Members, match.State.Roles[orange.Id].SpyId));
        ev.Advance(At(3));
        Assert.Equal("Dóra", Name(orange.Members, match.State.Roles[orange.Id].SpyId));
    }

    [Fact]
    public void A_single_member_in_free_play_has_no_role()
    {
        var roles = HotSeat.Initial(Members("A"), hotSeat: false, spies: true);
        Assert.Null(roles.PlayerId);
        Assert.Null(roles.SpyId);
    }

    [Fact]
    public void Members_switched_on_after_the_start_join_the_next_round()
    {
        var members = Members("A", "B", "C");
        members.ForEach(m => m.IsActive = false);
        var roles = HotSeat.Initial(members, hotSeat: true, spies: true);
        members.ForEach(m => m.IsActive = true);

        Assert.Equal(1, HotSeat.RoundsUntilSpySwap(members, roles));
        var tags = HotSeat.Describe(members, roles, hotSeat: true, spies: true);
        Assert.Equal([NextRole.Player, NextRole.None, NextRole.Spy], tags.Select(t => t.Next));

        var next = HotSeat.NextRound(members, roles, spies: true);
        Assert.Equal(("A", "C"), (Name(members, next.PlayerId), Name(members, next.SpyId)));
        Assert.Equal("A", Name(members, HotSeat.NextRound(members, roles, spies: false).PlayerId));
    }

    [Fact]
    public void A_player_who_keeps_the_seat_is_not_tagged_as_the_next_player()
    {
        // A single member team plays without a spy; when a second member joins, the newcomer spies and the player stays
        var members = Members("A", "B");
        var roles = new TeamRoles { PlayerId = members[0].Id };

        var next = HotSeat.NextRound(members, roles, spies: true);
        Assert.Equal(("A", "B"), (Name(members, next.PlayerId), Name(members, next.SpyId)));
        var tags = HotSeat.Describe(members, roles, hotSeat: true, spies: true);
        Assert.Equal([(CurrentRole.Playing, NextRole.None), (CurrentRole.None, NextRole.Spy)], tags.Select(t => (t.Current, t.Next)));
    }

    [Fact]
    public void The_spy_role_skips_switched_off_members()
    {
        var members = Members("A", "B", "C");
        members[1].IsActive = false;
        var roles = HotSeat.Initial(members, hotSeat: false, spies: true);
        Assert.Equal("A", Name(members, HotSeat.NextSpy(members, roles).SpyId));
    }

    [Fact]
    public void Tags_without_spies_or_without_hot_seat()
    {
        var members = Members("A", "B");
        var noSpies = HotSeat.Describe(members, HotSeat.Initial(members, hotSeat: true, spies: false), hotSeat: true, spies: false);
        Assert.Equal([(CurrentRole.Playing, NextRole.None), (CurrentRole.None, NextRole.Player)], noSpies.Select(t => (t.Current, t.Next)));

        var freePlay = HotSeat.Describe(members, HotSeat.Initial(members, hotSeat: false, spies: true), hotSeat: false, spies: true);
        Assert.Equal([CurrentRole.None, CurrentRole.Spying], freePlay.Select(t => t.Current));
    }

    [Fact]
    public void Free_play_without_spies_has_no_rotation()
    {
        var (ev, orange, _, match) = data.Started(data.Platformer(hotSeat: false, spies: false));
        ev.Advance(At(10));
        Assert.Equal(0, match.State.Rotations);
        Assert.Null(match.State.Roles[orange.Id].PlayerId);
        Assert.Null(match.State.Roles[orange.Id].SpyId);
    }

    [Fact]
    public void A_single_member_switched_on_after_the_start_has_no_role_until_the_next_round()
    {
        var members = Members("A");
        members[0].IsActive = false;
        var roles = HotSeat.Initial(members, hotSeat: true, spies: true);
        members[0].IsActive = true;

        Assert.Equal(CurrentRole.None, HotSeat.Describe(members, roles, hotSeat: true, spies: true).Single().Current);
        Assert.Equal("A", Name(members, HotSeat.NextRound(members, roles, spies: true).PlayerId));
    }
}
