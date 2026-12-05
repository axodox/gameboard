namespace Gameboard.Server.Storage;

/// <summary>
/// Retries file operations which fail because another process (antivirus, indexer, backup) briefly holds the file.
/// </summary>
public sealed class FileRetry(TimeProvider time)
{
    /// <summary>About 5 seconds in all: scanners and backup tools may hold a new file for a few seconds.</summary>
    public const int Attempts = 20;

    public static readonly TimeSpan Delay = TimeSpan.FromMilliseconds(250);

    public async Task<T> RunAsync<T>(Func<T> operation)
    {
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                return operation();
            }
            catch (Exception exception) when (attempt < Attempts && IsTransient(exception))
            {
                await Task.Delay(Delay, time);
            }
        }
    }

    public Task RunAsync(Action operation) => RunAsync(() =>
    {
        operation();
        return true;
    });

    // Sharing violations and access denied (e.g. a file pending deletion) pass; a missing file will not appear by waiting
    private static bool IsTransient(Exception exception) =>
        exception is UnauthorizedAccessException
        || exception is IOException and not (FileNotFoundException or DirectoryNotFoundException);
}
