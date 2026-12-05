namespace Gameboard.Server.Storage;

/// <summary>Member photos, <c>photos/{event id}/{member id}.jpg</c>, written with the same safe writes as the documents.</summary>
public sealed class PhotoStore
{
    private readonly string dataFolder;
    private readonly SafeFile files;

    internal PhotoStore(string dataFolder, SafeFile files)
    {
        this.dataFolder = dataFolder;
        this.files = files;
    }

    public Task SaveAsync(Guid eventId, Guid memberId, byte[] jpeg) => files.WriteAsync(PathOf(eventId, memberId), jpeg);

    /// <summary>The photo, null if there is none.</summary>
    public Task<byte[]?> ReadAsync(Guid eventId, Guid memberId) => files.ReadAsync(PathOf(eventId, memberId));

    public Task DeleteAsync(Guid eventId, Guid memberId) => files.DeleteAsync(PathOf(eventId, memberId));

    /// <summary>Deletes every photo of the event (archiving).</summary>
    public Task DeleteEventAsync(Guid eventId) => files.DeleteFolderAsync(Path.Combine(dataFolder, DataLayout.PhotoFolder(eventId)));

    private string PathOf(Guid eventId, Guid memberId) => Path.Combine(dataFolder, DataLayout.Photo(eventId, memberId));
}
