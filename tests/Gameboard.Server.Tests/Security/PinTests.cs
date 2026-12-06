using Gameboard.Domain;
using Gameboard.Server.Security;

namespace Gameboard.Server.Tests.Security;

public sealed class PinTests
{
    [Theory]
    [InlineData("123456")]
    [InlineData("000000000000")]
    public void A_pin_verifies_against_its_hash(string pin)
    {
        var hash = Pin.Hash(pin);

        Assert.True(Pin.Verify(pin, hash));
        Assert.False(Pin.Verify("654321", hash));
        Assert.StartsWith($"pbkdf2-sha256${Pin.Iterations}$", hash);
        Assert.DoesNotContain(pin, hash);
    }

    [Fact]
    public void The_same_pin_gets_a_different_salt_each_time() => Assert.NotEqual(Pin.Hash("123456"), Pin.Hash("123456"));

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("12345")]
    [InlineData("1234567890123")]
    [InlineData("12345a")]
    [InlineData(" 123456")]
    [InlineData("123456\n")]
    [InlineData("١٢٣٤٥٦")] // digits of other scripts are not on the keypad
    public void Pins_are_6_to_12_digits(string? pin)
    {
        Assert.False(Pin.IsValid(pin));
        Assert.Equal("pin.invalid", Assert.Throws<DomainException>(() => Pin.Hash(pin)).Code);
        Assert.False(Pin.Verify(pin, Pin.Hash("123456")));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("orange-hash")]
    [InlineData("sha1$100000$c2FsdA==$aGFzaA==")]
    [InlineData("pbkdf2-sha256$many$c2FsdA==$aGFzaA==")]
    [InlineData("pbkdf2-sha256$0$c2FsdA==$aGFzaA==")]
    [InlineData("pbkdf2-sha256$-5$c2FsdA==$aGFzaA==")]
    [InlineData("pbkdf2-sha256$1000$not base64$aGFzaA==")]
    [InlineData("pbkdf2-sha256$1000$c2FsdA==$")] // an empty hash must not match every PIN
    [InlineData("pbkdf2-sha256$1000$c2FsdA==$aGFzaA==$extra")]
    public void Missing_or_unreadable_hashes_match_no_pin(string? hash) => Assert.False(Pin.Verify("123456", hash));

    [Fact]
    public void Hashes_with_other_iterations_still_verify()
    {
        var salt = new byte[16];
        var derived = System.Security.Cryptography.Rfc2898DeriveBytes.Pbkdf2("123456", salt, 1000, System.Security.Cryptography.HashAlgorithmName.SHA256, 32);

        Assert.True(Pin.Verify("123456", $"pbkdf2-sha256$1000${Convert.ToBase64String(salt)}${Convert.ToBase64String(derived)}"));
    }
}
