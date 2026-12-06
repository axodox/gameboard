using System.Security.Cryptography;
using System.Text.Json;
using Gameboard.Domain;
using Gameboard.Server.Storage;

namespace Gameboard.Server.Api;

/// <summary>
/// Changes of the games and event templates (the organizer's library), one at a time, so two browsers saving at once
/// cannot both start from the same version.
/// </summary>
/// <remarks>
/// Each version of a document has a tag (its <c>ETag</c>): an editor sends the tag of the version it started from
/// (<c>If-Match</c>), and a save over a version another window saved meanwhile is refused instead of silently undoing
/// that window's changes.
/// </remarks>
public sealed class Library
{
    private readonly SemaphoreSlim gate = new(1, 1);

    /// <summary>
    /// Saves what <paramref name="change"/> makes of the stored document (null if there is none). The stored instance
    /// is a copy, so a rejected change (or a failed save) leaves the library as it was.
    /// </summary>
    public async Task<T> SaveAsync<T>(DocumentCollection<T> documents, Guid id, Func<T?, T> change) where T : class
    {
        await gate.WaitAsync();
        try
        {
            var document = change(documents.Find(id) is { } stored ? Copy(stored) : null);
            await documents.SaveAsync(document);
            return document;
        }
        finally
        {
            gate.Release();
        }
    }

    /// <summary>A document of the library.</summary>
    /// <exception cref="DomainException"><paramref name="notFound"/> when there is none.</exception>
    public static T Find<T>(DocumentCollection<T> documents, Guid id, string notFound) where T : class =>
        documents.Find(id) ?? throw new DomainException(notFound, "No such item.");

    /// <summary>
    /// Refuses to save <paramref name="document"/> over <paramref name="stored"/> when the editor started from another
    /// version (<paramref name="basedOn"/>, the tag it read; null saves over any version). The same content counts as
    /// no conflict: a save sent again after its answer was lost finds its own version.
    /// </summary>
    /// <exception cref="DomainException"><paramref name="changed"/> when another version was saved meanwhile.</exception>
    public static void CheckVersion<T>(T? stored, T document, string? basedOn, string changed) where T : class
    {
        if (basedOn is null || stored is null) return;
        var current = Tag(stored);
        if (basedOn != current && Tag(document) != current)
            throw new DomainException(changed, "Another window saved a newer version meanwhile.");
    }

    /// <summary>
    /// The tag of a version of a document (a quoted <c>ETag</c>): the hash of its content, without whether it is
    /// removed (removing or restoring it in the list is no edit an editor would undo).
    /// </summary>
    public static string Tag<T>(T document)
    {
        var json = JsonSerializer.SerializeToNode(document, DomainJson.Options)!.AsObject();
        json.Remove("isActive");
        var hash = SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(json, DomainJson.Options));
        return $"\"{Convert.ToBase64String(hash, 0, 16).TrimEnd('=').Replace('+', '-').Replace('/', '_')}\"";
    }

    private static T Copy<T>(T document) =>
        JsonSerializer.Deserialize<T>(JsonSerializer.Serialize(document, DomainJson.Options), DomainJson.Options)!;
}
