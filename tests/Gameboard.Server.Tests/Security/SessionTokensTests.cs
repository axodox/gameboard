using System.Buffers.Text;
using System.Text;
using Gameboard.Server.Security;
using Gameboard.Server.Storage;

namespace Gameboard.Server.Tests.Security;

public sealed class SessionTokensTests : IDisposable
{
    private readonly TempFolder temp = new();

    public void Dispose() => temp.Dispose();

    private async Task<(DataStore Store, SessionTokens Tokens)> LoadAsync()
    {
        var store = new DataStore(temp.Data, TimeProvider.System);
        await store.LoadAsync();
        var tokens = new SessionTokens(store);
        await tokens.InitializeAsync();
        return (store, tokens);
    }

    [Fact]
    public async Task A_token_gives_back_its_session()
    {
        var (store, tokens) = await LoadAsync();
        using var _ = store;
        var team = new Session(SessionRole.Team, Guid.NewGuid().ToString(), Guid.NewGuid(), Guid.NewGuid());
        var admin = new Session(SessionRole.Admin, "stamp");

        Assert.Equal(team, tokens.Read(tokens.Create(team)));
        Assert.Equal(admin, tokens.Read(tokens.Create(admin)));
    }

    [Fact]
    public async Task The_key_is_created_once_and_kept()
    {
        string token;
        string? key;
        {
            var (store, tokens) = await LoadAsync();
            using var _ = store;
            key = store.Settings.SessionKey;
            Assert.Equal(32, Convert.FromBase64String(key!).Length);
            token = tokens.Create(new Session(SessionRole.Admin, "stamp"));
        }

        var (restarted, again) = await LoadAsync();
        using var __ = restarted;
        Assert.Equal(key, restarted.Settings.SessionKey);
        Assert.NotNull(again.Read(token));
    }

    [Theory]
    [InlineData("broken!")]
    [InlineData("c2hvcnQ=")] // valid base64, but too short to be a key
    public async Task A_damaged_key_is_replaced_which_signs_everyone_out(string damaged)
    {
        string token;
        {
            var (store, tokens) = await LoadAsync();
            using var _ = store;
            token = tokens.Create(new Session(SessionRole.Admin, "stamp"));
            await store.UpdateSettingsAsync(settings => settings with { SessionKey = damaged });
        }

        var (restarted, again) = await LoadAsync();
        using var __ = restarted;
        Assert.NotEqual(damaged, restarted.Settings.SessionKey);
        Assert.Null(again.Read(token));
    }

    [Fact]
    public async Task Tokens_cannot_be_made_or_read_before_the_key_is_loaded()
    {
        // An empty key would sign tokens which anyone can make: a host which forgot to initialize fails instead
        using var store = new DataStore(temp.Data, TimeProvider.System);
        await store.LoadAsync();
        var tokens = new SessionTokens(store);

        Assert.Throws<InvalidOperationException>(() => tokens.Create(new Session(SessionRole.Admin, "stamp")));
        Assert.Throws<InvalidOperationException>(() => tokens.Read("e30.AAAA"));
    }

    [Fact]
    public async Task Tokens_which_were_not_signed_with_the_key_are_rejected()
    {
        var (store, tokens) = await LoadAsync();
        using var _ = store;
        var token = tokens.Create(new Session(SessionRole.Team, Guid.NewGuid().ToString(), Guid.NewGuid(), Guid.NewGuid()));
        var parts = token.Split('.');
        var forged = Base64Url.EncodeToString(Encoding.UTF8.GetBytes("""{"role":"admin","id":"stamp"}"""));

        Assert.Null(tokens.Read(""));
        Assert.Null(tokens.Read(parts[0]));
        Assert.Null(tokens.Read(token + ".more"));
        Assert.Null(tokens.Read($"{parts[0]}!.{parts[1]}"));
        Assert.Null(tokens.Read($"{parts[0]}.{parts[1]}!"));
        Assert.Null(tokens.Read($"{forged}.{parts[1]}"));
        Assert.Null(tokens.Read($"{parts[0]}.{parts[1][..^2]}"));
    }
}
