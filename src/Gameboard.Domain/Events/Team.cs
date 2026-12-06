namespace Gameboard.Domain.Events;

public sealed class Member
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Name { get; set; } = "";

    /// <summary>The on / off switch. Disabled members keep their points, and are skipped by hot seat, spies and scoring.</summary>
    public bool IsActive { get; set; } = true;

    /// <summary>File name of the photo in the data folder, deleted when the event is archived.</summary>
    public string? Picture { get; set; }

    /// <summary>The member accepted the photo consent note, required for a picture.</summary>
    public bool PhotoConsent { get; set; }
}

public sealed class Team
{
    public Guid Id { get; set; } = Guid.NewGuid();

    /// <summary>False when the referee removed the team before the first match.</summary>
    public bool IsActive { get; set; } = true;

    public string Name { get; set; } = "";
    public string Color { get; set; } = "";

    /// <summary>Null after the organizer reset it: the next phone picking the team sets a new one.</summary>
    public string? PinHash { get; set; }

    /// <summary>The one signed in team phone, null when none is (a PIN reset signs it out).</summary>
    public Guid? SessionId { get; set; }

    public bool IsApproved { get; set; }

    /// <summary>Member order is the hot seat order, spies go in reverse order.</summary>
    public List<Member> Members { get; set; } = [];

    public IEnumerable<Member> ActiveMembers => Members.Where(m => m.IsActive);

    public Member Member(Guid id) =>
        Members.FirstOrDefault(m => m.Id == id) ?? throw new DomainException("member.notFound", "No such team member.");
}
