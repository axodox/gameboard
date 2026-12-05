using System.Collections.Concurrent;

namespace Gameboard.Server.Storage;

/// <summary>
/// Documents stored as <c>{folder}/{id}.json</c>, all of them kept in memory. Documents are never deleted:
/// they are removed with their <c>IsActive</c> flag, which keeps them restorable.
/// </summary>
/// <remarks>
/// The collection holds the instances it was given or loaded. Callers which change a document must save it
/// (the event service does it under the event's lock).
/// </remarks>
public sealed class DocumentCollection<T> where T : class
{
    private readonly ConcurrentDictionary<Guid, T> documents = new();
    private readonly string folder;
    private readonly Func<T, Guid> idOf;
    private readonly SafeFile files;
    private readonly Func<string, string> nameOf;

    /// <param name="nameOf">How errors name a file (its full path, or its path in an imported zip).</param>
    internal DocumentCollection(string folder, Func<T, Guid> idOf, SafeFile files, Func<string, string> nameOf)
    {
        this.folder = folder;
        this.idOf = idOf;
        this.files = files;
        this.nameOf = nameOf;
    }

    /// <summary>Every document, removed ones included.</summary>
    public ICollection<T> All => documents.Values;

    public T? Find(Guid id) => documents.GetValueOrDefault(id);

    /// <summary>Writes the document to its file, then makes it the in-memory version.</summary>
    public Task SaveAsync(T document)
    {
        var id = idOf(document);
        return files.WriteAsync(PathOf(id), StoredJson.Serialize(document), () => documents[id] = document);
    }

    internal async Task LoadAsync()
    {
        documents.Clear();
        Directory.CreateDirectory(folder);
        foreach (var path in Directory.EnumerateFiles(folder, "*.json"))
        {
            // Only {id}.json files are documents, anything else was put there by hand
            if (!Guid.TryParse(Path.GetFileNameWithoutExtension(path), out var id)) continue;
            var document = StoredJson.Parse<T>((await files.ReadAsync(path))!, nameOf(path));
            if (idOf(document) != id) throw new InvalidDataException($"{nameOf(path)} contains another id ({idOf(document)}).");
            documents[id] = document;
        }
    }

    private string PathOf(Guid id) => Path.Combine(folder, $"{id}.json");
}
