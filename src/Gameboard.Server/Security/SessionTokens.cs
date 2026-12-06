using System.Buffers.Text;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;
using Gameboard.Server.Storage;

namespace Gameboard.Server.Security;

public enum SessionRole
{
    Admin,
    Referee,
    Team
}

/// <summary>What a session token says: who signed in, and the session it belongs to.</summary>
/// <param name="Id">
/// Compared with the current session when the token is used: the team's or the referee's session id, or for the admin
/// a stamp of the admin PIN hash (a new or reset admin PIN ends every admin session).
/// </param>
public sealed record Session(SessionRole Role, string Id, Guid? EventId = null, Guid? TeamId = null);

/// <summary>
/// Creates and reads the session tokens stored on the devices: the session as JSON and its HMAC-SHA256 signature,
/// both base64url (<c>payload.signature</c>). The key is in the settings, created on the first start.
/// </summary>
public sealed class SessionTokens(DataStore store)
{
    private const int KeyBytes = 32;

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) },
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull
    };

    /// <summary>Null until <see cref="InitializeAsync"/>: signing with an empty key would make tokens anyone can forge.</summary>
    private byte[]? key;

    /// <summary>Reads the key from the settings. Creates it if there is none, or if it was damaged (signing everyone out).</summary>
    public async Task InitializeAsync()
    {
        var stored = new byte[KeyBytes];
        if (!Convert.TryFromBase64String(store.Settings.SessionKey ?? "", stored, out var length) || length != KeyBytes)
        {
            stored = RandomNumberGenerator.GetBytes(KeyBytes);
            await store.UpdateSettingsAsync(settings => settings with { SessionKey = Convert.ToBase64String(stored) });
        }
        key = stored;
    }

    /// <exception cref="InvalidOperationException"><see cref="InitializeAsync"/> has not run yet.</exception>
    public string Create(Session session)
    {
        var payload = JsonSerializer.SerializeToUtf8Bytes(session, Json);
        return $"{Base64Url.EncodeToString(payload)}.{Base64Url.EncodeToString(Sign(payload))}";
    }

    /// <summary>The session of a token signed with the key, null for anything else.</summary>
    /// <exception cref="InvalidOperationException"><see cref="InitializeAsync"/> has not run yet.</exception>
    public Session? Read(string token)
    {
        if (token.Split('.') is not [var payloadText, var signatureText]
            || !Base64Url.IsValid(payloadText)
            || !Base64Url.IsValid(signatureText))
            return null;

        var payload = Base64Url.DecodeFromChars(payloadText);
        if (!CryptographicOperations.FixedTimeEquals(Sign(payload), Base64Url.DecodeFromChars(signatureText))) return null;

        // Only this server signs tokens, so a signed payload is always a session
        return JsonSerializer.Deserialize<Session>(payload, Json)!;
    }

    private byte[] Sign(byte[] payload) =>
        HMACSHA256.HashData(key ?? throw new InvalidOperationException("The session key is not loaded yet: initialize the security services first."), payload);
}
