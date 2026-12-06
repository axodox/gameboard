namespace Gameboard.Server.Storage;

public enum Language
{
    En,
    Hu
}

/// <summary>The settings of the installation (<c>settings.json</c>), created with the defaults on the first start.</summary>
public sealed record AppSettings
{
    public const int DefaultPort = 7100;

    /// <summary>The port of the website.</summary>
    public int Port { get; init; } = DefaultPort;

    /// <summary>Null on the first run, or after "Reset admin PIN" in the settings window.</summary>
    public string? AdminPinHash { get; init; }

    /// <summary>
    /// The key signing the session tokens of the phones and admin browsers (base64, created on the first start).
    /// Exported with the data, so signed in phones stay signed in after an import.
    /// </summary>
    public string? SessionKey { get; init; }

    /// <summary>The language of the settings window, and of the web pages until a device picks its own.</summary>
    public Language DefaultLanguage { get; init; } = Language.En;
}
