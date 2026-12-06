using System.Text.Json;
using Gameboard.Domain;
using Gameboard.Server.Storage;

namespace Gameboard.Server.Api;

/// <summary>
/// Changes of the games and event templates (the organizer's library), one at a time, so two browsers saving at once
/// cannot both start from the same version.
/// </summary>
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

    private static T Copy<T>(T document) =>
        JsonSerializer.Deserialize<T>(JsonSerializer.Serialize(document, DomainJson.Options), DomainJson.Options)!;
}
