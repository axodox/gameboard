using System.Text.RegularExpressions;

namespace Gameboard.Server.Storage;

/// <summary>
/// The files of the data folder, as paths relative to it with <c>/</c> separators (the same as the entries of an export):
/// <code>
/// settings.json
/// games/{id}.json, templates/{id}.json, events/{id}.json
/// photos/{event id}/{member id}.jpg
/// certificates/{name}.pfx (or .cer, .crt, .pem, .key)
/// </code>
/// </summary>
public static partial class DataLayout
{
    public const string Settings = "settings.json";
    public const string Games = "games";
    public const string Templates = "templates";
    public const string Events = "events";
    public const string Photos = "photos";
    public const string Certificates = "certificates";

    private const string Id = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

    public static string PhotoFolder(Guid eventId) => $"{Photos}/{eventId}";

    public static string Photo(Guid eventId, Guid memberId) => $"{PhotoFolder(eventId)}/{memberId}.jpg";

    public static string Certificate(string fileName) => $"{Certificates}/{fileName}";

    /// <summary>
    /// True for the files which belong to the data. Temporary files of interrupted writes (<c>x.new.json</c>) and
    /// anything else (stray files, <c>..</c> or rooted paths in an imported zip) are not.
    /// </summary>
    public static bool IsKnown(string relativePath) => KnownPath().IsMatch(relativePath);

    [GeneratedRegex(
        $@"^(settings\.json|({Games}|{Templates}|{Events})/{Id}\.json|{Photos}/{Id}/{Id}\.jpg|{Certificates}/[\w-]+\.(pfx|cer|crt|pem|key))$",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex KnownPath();
}
