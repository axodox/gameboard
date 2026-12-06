using Gameboard.Server.Api;
using Gameboard.Server.Storage;
using Microsoft.Extensions.Time.Testing;

namespace Gameboard.Server.Tests.Api;

public sealed class MemberPhotosTests : IDisposable
{
    private readonly TempFolder temp = new();

    public void Dispose() => temp.Dispose();

    [Fact]
    public async Task An_unused_photo_which_cannot_be_deleted_is_left_for_later()
    {
        var time = new FakeTimeProvider(Sample.T0);
        using var store = new DataStore(temp.Data, time);
        await store.LoadAsync();
        var logger = new TestLogger<MemberPhotos>();
        var photos = new MemberPhotos(store, logger);
        var (eventId, photoId) = (Guid.NewGuid(), Guid.NewGuid());
        await store.Photos.SaveAsync(eventId, photoId, [0xFF, 0xD8, 0xFF]);
        var path = temp.PathOf($"data/{DataLayout.Photo(eventId, photoId)}");

        // Held by another program (a viewer, a backup): the request does not fail, the file stays
        using (new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.None))
        {
            // Pictures which are not ours (a name put there by hand) are skipped
            await time.Complete(photos.DeleteUnusedAsync(eventId, ["anna.jpg", MemberPhotos.FileName(photoId)], null));
        }
        Assert.Contains(logger.Messages, m => m.StartsWith("Could not delete the unused photo", StringComparison.Ordinal));
        Assert.True(File.Exists(path));

        await photos.DeleteUnusedAsync(eventId, [MemberPhotos.FileName(photoId)], null);
        Assert.False(File.Exists(path));
    }
}
