using Gameboard.Server.Storage;
using Microsoft.Extensions.Time.Testing;

namespace Gameboard.Server.Tests.Storage;

public sealed class FileRetryTests
{
    private readonly FakeTimeProvider time = new();

    [Fact]
    public async Task Locked_files_are_retried_until_the_operation_succeeds()
    {
        var retry = new FileRetry(time);
        var calls = 0;
        var started = time.GetUtcNow();

        var result = await time.Complete(retry.RunAsync(() => ++calls switch
        {
            1 => throw new IOException("The process cannot access the file because it is being used by another process."),
            2 => throw new UnauthorizedAccessException("Access is denied."),
            _ => 42
        }));

        Assert.Equal((42, 3), (result, calls));
        Assert.Equal(FileRetry.Delay * 2, time.GetUtcNow() - started);
    }

    [Fact]
    public async Task The_error_is_thrown_after_the_last_attempt()
    {
        var retry = new FileRetry(time);
        var calls = 0;

        var operation = retry.RunAsync(() =>
        {
            calls++;
            throw new IOException("Locked.");
        });

        await Assert.ThrowsAsync<IOException>(() => time.Complete(operation));
        Assert.Equal(FileRetry.Attempts, calls);
    }

    [Theory]
    [InlineData(typeof(FileNotFoundException))]
    [InlineData(typeof(DirectoryNotFoundException))]
    [InlineData(typeof(InvalidOperationException))]
    public async Task Missing_files_and_other_errors_fail_at_once(Type error)
    {
        var retry = new FileRetry(time);
        var calls = 0;

        var operation = retry.RunAsync(() =>
        {
            calls++;
            throw (Exception)Activator.CreateInstance(error)!;
        });

        Assert.True(operation.IsFaulted);
        await Assert.ThrowsAsync(error, () => operation);
        Assert.Equal(1, calls);
    }
}
