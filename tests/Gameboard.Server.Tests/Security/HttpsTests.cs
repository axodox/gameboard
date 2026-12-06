using System.Net;
using System.Net.Http.Json;
using System.Net.Security;
using System.Net.Sockets;
using System.Security.Cryptography.X509Certificates;
using Gameboard.Server.Api;
using Gameboard.Server.Security;
using Gameboard.Server.Storage;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;

namespace Gameboard.Server.Tests.Security;

/// <summary>The real web server (Kestrel) on the network.</summary>
public sealed class HttpsTests : IDisposable
{
    private readonly TempFolder temp = new();

    public void Dispose() => temp.Dispose();

    private static int FreePort()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        return ((IPEndPoint)listener.LocalEndpoint).Port;
    }

    [Fact]
    public async Task The_website_listens_on_the_port_of_the_settings_with_https_signed_by_the_root()
    {
        var port = FreePort();
        using (var store = new DataStore(temp.Data, TimeProvider.System))
        {
            await store.LoadAsync();
            await store.SaveSettingsAsync(store.Settings with { Port = port });
        }

        await using var factory = new WebApplicationFactory<Program>().WithWebHostBuilder(host => host.UseSetting("Storage:DataFolder", temp.Data));
        factory.UseKestrel();
        factory.StartServer();
        var root = X509CertificateLoader.LoadCertificate(factory.Services.GetRequiredService<CertificateAuthority>().Root.RawData);

        // A phone which installed the root: the chain and the name have to be right
        var errors = new List<SslPolicyErrors>();
        using var handler = new HttpClientHandler
        {
            ServerCertificateCustomValidationCallback = (_, certificate, _, policyErrors) =>
            {
                using var chain = new X509Chain();
                chain.ChainPolicy.TrustMode = X509ChainTrustMode.CustomRootTrust;
                chain.ChainPolicy.CustomTrustStore.Add(root);
                chain.ChainPolicy.RevocationMode = X509RevocationMode.NoCheck;
                errors.Add(policyErrors & ~SslPolicyErrors.RemoteCertificateChainErrors);
                return chain.Build(certificate!) && (policyErrors & ~SslPolicyErrors.RemoteCertificateChainErrors) == SslPolicyErrors.None;
            }
        };
        using var phone = new HttpClient(handler);

        foreach (var host in (string[])["localhost", "127.0.0.1", "[::1]"])
        {
            var status = await phone.GetFromJsonAsync<PinStatus>($"https://{host}:{port}/api/admin/pin");
            Assert.False(status!.IsSet);
        }
        Assert.All(errors, error => Assert.Equal(SslPolicyErrors.None, error));

        // Without the root the connection is refused, and there is no plain HTTP
        using var stranger = new HttpClient();
        await Assert.ThrowsAsync<HttpRequestException>(() => stranger.GetAsync($"https://localhost:{port}/api/admin/pin"));
        await Assert.ThrowsAnyAsync<Exception>(() => stranger.GetAsync($"http://localhost:{port}/api/admin/pin"));

        await factory.DisposeAsync();
        await GameboardServer.WaitForUnlockAsync(temp);
    }

    [Fact]
    public async Task Other_exceptions_are_left_to_the_default_error_handling()
    {
        var handled = await new DomainExceptionHandler().TryHandleAsync(new DefaultHttpContext(), new IOException("disk full"), CancellationToken.None);

        Assert.False(handled);
    }
}
