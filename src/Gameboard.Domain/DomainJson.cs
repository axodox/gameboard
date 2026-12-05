using System.Text.Json;
using System.Text.Json.Serialization;

namespace Gameboard.Domain;

/// <summary>
/// JSON settings of the domain model, used for copies and for storage. Only stored facts are written:
/// computed properties (all of them read-only) are skipped. Enums are written as camelCase strings, so files
/// stay readable and do not depend on the order of enum members.
/// </summary>
public static class DomainJson
{
    public static JsonSerializerOptions Options { get; } = Create(writeIndented: false);

    /// <summary>The same settings, indented for files people may open.</summary>
    public static JsonSerializerOptions Indented { get; } = Create(writeIndented: true);

    private static JsonSerializerOptions Create(bool writeIndented)
    {
        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web)
        {
            IgnoreReadOnlyProperties = true,
            WriteIndented = writeIndented,
            // Hand edited or merged files may not have the agenda item "kind" first
            AllowOutOfOrderMetadataProperties = true
        };
        options.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.CamelCase));
        options.MakeReadOnly(populateMissingResolver: true);
        return options;
    }
}
