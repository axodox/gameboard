using System.Text.Json;
using Gameboard.Domain;

namespace Gameboard.Server.Storage;

/// <summary>Reads and writes the JSON files of the data folder (indented, so people can open them).</summary>
public static class StoredJson
{
    private static ReadOnlySpan<byte> ByteOrderMark => [0xEF, 0xBB, 0xBF];

    public static byte[] Serialize<T>(T value) => JsonSerializer.SerializeToUtf8Bytes(value, DomainJson.Indented);

    /// <summary>Reads a stored document, an unreadable one throws <see cref="InvalidDataException"/> naming the file.</summary>
    public static T Parse<T>(byte[] content, string name) where T : class
    {
        // Editors like Notepad may start the file with a byte order mark, which the JSON reader does not skip
        var json = content.AsSpan();
        if (json.StartsWith(ByteOrderMark)) json = json[ByteOrderMark.Length..];
        try
        {
            return JsonSerializer.Deserialize<T>(json, DomainJson.Options) ?? throw new JsonException("The file contains null.");
        }
        catch (Exception exception) when (exception is JsonException or NotSupportedException)
        {
            throw new InvalidDataException($"{name} cannot be read: {exception.Message}", exception);
        }
    }
}
