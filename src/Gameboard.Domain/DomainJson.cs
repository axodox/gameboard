using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.Json.Serialization.Metadata;

namespace Gameboard.Domain;

/// <summary>
/// JSON settings of the domain model, used for copies and for storage. Only stored facts are written:
/// computed properties (all of them without a setter) are skipped. Enums are written as camelCase strings, so files
/// stay readable and do not depend on the order of enum members. Null is rejected where the model does not allow it.
/// </summary>
public static class DomainJson
{
    public static JsonSerializerOptions Options { get; } = Create(forFiles: false);

    /// <summary>The same settings for files people may open: indented, with accented letters as they are.</summary>
    public static JsonSerializerOptions Indented { get; } = Create(forFiles: true);

    private static JsonSerializerOptions Create(bool forFiles)
    {
        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web)
        {
            WriteIndented = forFiles,
            // The files are never embedded in HTML, so only what JSON itself requires is escaped ("Gergő", not "Gerg\u0151")
            Encoder = forFiles ? JavaScriptEncoder.UnsafeRelaxedJsonEscaping : null
        };
        Configure(options);
        options.MakeReadOnly();
        return options;
    }

    /// <summary>
    /// Applies the domain settings to <paramref name="options"/> (made with <see cref="JsonSerializerDefaults.Web"/>),
    /// so the API and the live updates send the model the way it is stored.
    /// </summary>
    public static void Configure(JsonSerializerOptions options)
    {
        options.TypeInfoResolver = new DefaultJsonTypeInfoResolver { Modifiers = { SkipComputedProperties } };
        // A hand edited "rules": null fails on reading, naming the file, instead of breaking later
        options.RespectNullableAnnotations = true;
        // Hand edited or merged files may not have the agenda item "kind" first
        options.AllowOutOfOrderMetadataProperties = true;
        options.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.CamelCase));
    }

    /// <summary>
    /// Removes the properties without a setter. <see cref="JsonSerializerOptions.IgnoreReadOnlyProperties"/> is not
    /// enough: it still writes read-only collections such as <c>ActiveTeams</c>.
    /// </summary>
    private static void SkipComputedProperties(JsonTypeInfo type)
    {
        foreach (var property in type.Properties.Where(p => p.Set is null).ToList()) type.Properties.Remove(property);
    }
}
