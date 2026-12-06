using System.Globalization;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using Gameboard.Domain;

namespace Gameboard.Server.Security;

/// <summary>
/// The PINs of the teams, the referee and the admin: 6 to 12 digits, stored as a salted PBKDF2 hash
/// (<c>pbkdf2-sha256$iterations$salt$hash</c>, so the iterations can be raised later without breaking stored PINs).
/// </summary>
public static partial class Pin
{
    public const int MinLength = 6;
    public const int MaxLength = 12;

    /// <summary>The iterations of new hashes (a sign in takes a few tens of milliseconds).</summary>
    public const int Iterations = 100_000;

    private const string Scheme = "pbkdf2-sha256";
    private const int SaltBytes = 16;
    private const int HashBytes = 32;

    /// <summary>6 to 12 digits (0-9 only).</summary>
    public static bool IsValid(string? pin) => pin is not null && Format().IsMatch(pin);

    /// <summary>Hashes a new PIN with a random salt.</summary>
    /// <exception cref="DomainException"><c>pin.invalid</c>: the PIN is not 6 to 12 digits.</exception>
    public static string Hash(string? pin)
    {
        if (!IsValid(pin)) throw new DomainException("pin.invalid", $"The PIN must be {MinLength} to {MaxLength} digits.");
        var salt = RandomNumberGenerator.GetBytes(SaltBytes);
        var hash = Derive(pin!, salt, Iterations);
        return string.Join('$', Scheme, Iterations.ToString(CultureInfo.InvariantCulture), Convert.ToBase64String(salt), Convert.ToBase64String(hash));
    }

    /// <summary>
    /// True if <paramref name="pin"/> is the PIN of <paramref name="hash"/>. False for a missing or unreadable hash
    /// (e.g. edited by hand): nobody can sign in with it until the organizer resets the PIN.
    /// </summary>
    public static bool Verify(string? pin, string? hash)
    {
        var parts = hash?.Split('$');
        if (!IsValid(pin)
            || parts is not [Scheme, var iterationText, var saltText, var expectedText]
            || !int.TryParse(iterationText, NumberStyles.None, CultureInfo.InvariantCulture, out var iterations)
            || iterations == 0)
            return false;

        byte[] salt, expected;
        try
        {
            salt = Convert.FromBase64String(saltText);
            expected = Convert.FromBase64String(expectedText);
        }
        catch (FormatException)
        {
            return false;
        }

        // The derived length is fixed: an empty stored hash must not match every PIN
        return CryptographicOperations.FixedTimeEquals(Derive(pin!, salt, iterations), expected);
    }

    private static byte[] Derive(string pin, byte[] salt, int iterations) =>
        Rfc2898DeriveBytes.Pbkdf2(pin, salt, iterations, HashAlgorithmName.SHA256, HashBytes);

    // \z, not $: "123456\n" is not a PIN
    [GeneratedRegex(@"^[0-9]{6,12}\z", RegexOptions.CultureInvariant)]
    private static partial Regex Format();
}
