using Gameboard.Domain;
using Gameboard.Domain.Events;
using Gameboard.Server.Storage;

namespace Gameboard.Server.Api;

/// <summary>
/// The member photos sent with the team setup and edit drafts. Every new photo gets a new file
/// (<c>{photo id}.jpg</c>, the member's <see cref="Member.Picture"/>), written before the command runs; afterwards
/// the files no member uses any more are deleted (replaced or removed photos, and new ones of a rejected command).
/// </summary>
public sealed class MemberPhotos(DataStore store, ILogger<MemberPhotos> logger)
{
    /// <summary>The largest photo accepted. Phones send a small circle crop, far below this.</summary>
    public const int MaxBytes = 1 << 20;

    private const string DataUrlPrefix = "base64,";

    /// <summary>Checks and saves the new photos of <paramref name="members"/>. Returns member id → picture file name.</summary>
    /// <exception cref="DomainException"><c>photo.invalid</c> (not a base64 JPEG), <c>photo.tooLarge</c>.</exception>
    public async Task<Dictionary<Guid, string>> SaveAsync(Guid eventId, IEnumerable<MemberDraft> members)
    {
        // Every photo is checked before any is written
        var photos = members.Where(m => m.Photo is not null).Select(m => (m.Id, Content: Decode(m.Photo!))).ToList();
        var pictures = new Dictionary<Guid, string>();
        foreach (var (memberId, content) in photos)
        {
            var photoId = Guid.NewGuid();
            await store.Photos.SaveAsync(eventId, photoId, content);
            pictures[memberId] = FileName(photoId);
        }
        return pictures;
    }

    /// <summary>The pictures of the event's members (the ones in use).</summary>
    public static HashSet<string> InUse(GameEvent? ev) =>
        ev?.Teams.SelectMany(t => t.Members).Select(m => m.Picture).OfType<string>().ToHashSet() ?? [];

    /// <summary>Deletes the <paramref name="candidates"/> which <paramref name="ev"/> does not use. A failure is only logged: an unused file does no harm.</summary>
    public async Task DeleteUnusedAsync(Guid eventId, IEnumerable<string> candidates, GameEvent? ev)
    {
        var used = InUse(ev);
        foreach (var picture in candidates.Where(p => !used.Contains(p)).Distinct())
        {
            if (!Guid.TryParse(Path.GetFileNameWithoutExtension(picture), out var photoId)) continue;
            try
            {
                await store.Photos.DeleteAsync(eventId, photoId);
            }
            catch (IOException exception)
            {
                logger.LogWarning(exception, "Could not delete the unused photo {Photo} of event {Event}.", picture, eventId);
            }
        }
    }

    public static string FileName(Guid photoId) => $"{photoId}.jpg";

    private static byte[] Decode(string photo)
    {
        var start = photo.IndexOf(DataUrlPrefix, StringComparison.Ordinal);
        var base64 = start < 0 ? photo : photo[(start + DataUrlPrefix.Length)..];
        byte[] content;
        try
        {
            content = Convert.FromBase64String(base64);
        }
        catch (FormatException)
        {
            throw new DomainException("photo.invalid", "The photo is not a JPEG image.");
        }
        if (content.Length > MaxBytes) throw new DomainException("photo.tooLarge", $"The photo is larger than {MaxBytes / 1024} kB.");
        // Every JPEG starts with the SOI marker and another marker
        if (content is not [0xFF, 0xD8, 0xFF, ..]) throw new DomainException("photo.invalid", "The photo is not a JPEG image.");
        return content;
    }
}
