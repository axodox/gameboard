using Gameboard.Server.Storage;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Time.Testing;

namespace Gameboard.Server.Tests;

/// <summary>A folder of its own for each test, deleted afterwards.</summary>
public sealed class TempFolder : IDisposable
{
    public TempFolder() => Directory.CreateDirectory(Root);

    public string Root { get; } = Path.Combine(Path.GetTempPath(), "gameboard-tests", Guid.NewGuid().ToString("N"));

    /// <summary>The data folder of the test (not created): a subfolder, so its siblings (<c>data.new</c>) stay inside the test folder.</summary>
    public string Data => Path.Combine(Root, "data");

    public string PathOf(string relativePath) => Path.GetFullPath(Path.Combine(Root, relativePath));

    /// <summary>Writes a text file, creating its folder.</summary>
    public string Write(string relativePath, string content)
    {
        var path = PathOf(relativePath);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, content);
        return path;
    }

    /// <summary>Every file below <paramref name="relativeFolder"/>, relative to it with '/' separators, sorted.</summary>
    public IReadOnlyList<string> Files(string relativeFolder = "")
    {
        var folder = PathOf(relativeFolder);
        return Directory.Exists(folder)
            ? Directory.EnumerateFiles(folder, "*", SearchOption.AllDirectories)
                .Select(path => Path.GetRelativePath(folder, path).Replace('\\', '/'))
                .Order(StringComparer.Ordinal)
                .ToList()
            : [];
    }

    public void Dispose()
    {
        if (Directory.Exists(Root)) Directory.Delete(Root, recursive: true);
    }
}

public static class FakeTimeExtensions
{
    /// <summary>
    /// Advances the fake time in retry delay steps until <paramref name="task"/> completes, so operations waiting
    /// for a locked file go on. The short real delay lets continuations run between the steps.
    /// </summary>
    public static async Task Complete(this FakeTimeProvider time, Task task)
    {
        for (var step = 0; step < 1000 && !task.IsCompleted; step++)
        {
            time.Advance(FileRetry.Delay);
            await Task.Delay(1);
        }
        await task;
    }

    public static async Task<T> Complete<T>(this FakeTimeProvider time, Task<T> task)
    {
        await time.Complete((Task)task);
        return await task;
    }
}

/// <summary>Collects the messages logged, to check what recovery reports.</summary>
public class TestLogger : ILogger
{
    private readonly List<string> messages = [];

    public IReadOnlyList<string> Messages
    {
        get
        {
            lock (messages) return messages.ToList();
        }
    }

    public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

    public bool IsEnabled(LogLevel logLevel) => true;

    public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
    {
        lock (messages) messages.Add(formatter(state, exception));
    }
}

/// <summary>A <see cref="TestLogger"/> for the services which take the logger of their type.</summary>
public sealed class TestLogger<T> : TestLogger, ILogger<T>;
