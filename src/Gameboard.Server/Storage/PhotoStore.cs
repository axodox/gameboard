namespace Gameboard.Server.Storage;

/// <summary>Member photos, <c>photos/{event id}/{photo id}.jpg</c> (a new id for every new photo), written with the same safe writes as the documents.</summary>
public sealed class PhotoStore
{
    private readonly string dataFolder;
    private readonly SafeFile files;

    internal PhotoStore(string dataFolder, SafeFile files)
    {
        this.dataFolder = dataFolder;
        this.files = files;
    }

    public Task SaveAsync(Guid eventId, Guid photoId, byte[] jpeg) => files.WriteAsync(PathOf(eventId, photoId), jpeg);

    /// <summary>The photo, null if there is none.</summary>
    public Task<byte[]?> ReadAsync(Guid eventId, Guid photoId) => files.ReadAsync(PathOf(eventId, photoId));

    public Task DeleteAsync(Guid eventId, Guid photoId) => files.DeleteAsync(PathOf(eventId, photoId));

    /// <summary>Deletes every photo of the event (archiving).</summary>
    public Task DeleteEventAsync(Guid eventId) => files.DeleteFolderAsync(Path.Combine(dataFolder, DataLayout.PhotoFolder(eventId)));

    private string PathOf(Guid eventId, Guid photoId) => Path.Combine(dataFolder, DataLayout.Photo(eventId, photoId));
}
