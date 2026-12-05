namespace Gameboard.Server.Storage;

/// <summary>Another Gameboard (the desktop app or a server) uses the data folder, so this one must not touch it.</summary>
public sealed class DataFolderInUseException(string folder, Exception inner)
    : IOException($"The data folder {folder} is used by another Gameboard (the desktop app or a server). Close it first.", inner);
