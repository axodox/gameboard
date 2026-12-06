using System.Net;
using System.Net.Http.Json;
using System.Net.NetworkInformation;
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
            await store.UpdateSettingsAsync(settings => settings with { Port = port });
        }

        await using var factory = new WebApplicationFactory<Program>().WithWebHostBuilder(host => host.UseSetting("Storage:DataFolder", temp.Data));
        factory.UseKestrel();
        factory.StartServer();
        var root = X509CertificateLoader.LoadCertificate(factory.Services.GetRequiredService<CertificateAuthority>().Root.RawData);

        // A phone which installed the root: the chain and the name have to be right
        var errors = new List<SslPolicyErrors>();
        RemoteCertificateValidationCallback validate = (_, certificate, _, policyErrors) =>
        {
            using var chain = new X509Chain();
            chain.ChainPolicy.TrustMode = X509ChainTrustMode.CustomRootTrust;
            chain.ChainPolicy.CustomTrustStore.Add(root);
            chain.ChainPolicy.RevocationMode = X509RevocationMode.NoCheck;
            var nameErrors = policyErrors & ~SslPolicyErrors.RemoteCertificateChainErrors;
            errors.Add(nameErrors);
            return chain.Build((X509Certificate2)certificate!) && nameErrors == SslPolicyErrors.None;
        };
        using var phone = new HttpClient(new SocketsHttpHandler { SslOptions = { RemoteCertificateValidationCallback = validate } });

        // 127.0.0.2 reaches this machine but is not one of its network addresses: like an address the machine gets
        // after the start (a hotspot), the first connection on it gets a new certificate, and the others keep working
        foreach (var host in (string[])["localhost", "127.0.0.1", "[::1]", "127.0.0.2", "localhost"])
        {
            var status = await phone.GetFromJsonAsync<PinStatus>($"https://{host}:{port}/api/admin/pin");
            Assert.False(status!.IsSet);
        }

        // Host names other than localhost, as a phone resolves them (the mDNS name, the full host name), go to this machine
        using var named = new HttpClient(new SocketsHttpHandler
        {
            SslOptions = { RemoteCertificateValidationCallback = validate },
            ConnectCallback = async (context, cancellation) =>
            {
                var socket = new Socket(SocketType.Stream, ProtocolType.Tcp);
                await socket.ConnectAsync(IPAddress.Loopback, context.DnsEndPoint.Port, cancellation);
                return new NetworkStream(socket, ownsSocket: true);
            }
        });
        var hostName = IPGlobalProperties.GetIPGlobalProperties().HostName;
        foreach (var host in (string[])[$"{hostName}.local", hostName, Environment.MachineName])
            Assert.False((await named.GetFromJsonAsync<PinStatus>($"https://{host}:{port}/api/admin/pin"))!.IsSet);

        Assert.All(errors, error => Assert.Equal(SslPolicyErrors.None, error));

        // Without the root the connection is refused, and there is no plain HTTP
        using var stranger = new HttpClient();
        await Assert.ThrowsAsync<HttpRequestException>(() => stranger.GetAsync($"https://localhost:{port}/api/admin/pin"));
        await Assert.ThrowsAnyAsync<Exception>(() => stranger.GetAsync($"http://localhost:{port}/api/admin/pin"));

        await factory.DisposeAsync();
        await GameboardServer.WaitForUnlockAsync(temp);
    }

    [Fact]
    public void A_port_another_program_listens_on_is_refused_whatever_the_address()
    {
        var listeners = new[] { new IPEndPoint(IPAddress.Any, 7101), new IPEndPoint(IPAddress.Loopback, 7102), new IPEndPoint(IPAddress.IPv6Any, 7103) };

        SecurityServices.ThrowIfListenedOn(7100, listeners);
        foreach (var listener in listeners)
        {
            var error = Assert.Throws<PortInUseException>(() => SecurityServices.ThrowIfListenedOn(listener.Port, listeners));
            Assert.Equal($"Port {listener.Port} is used by another program (it listens on {listener}).", error.Message);
        }
    }

    [Fact]
    public async Task Other_exceptions_are_left_to_the_default_error_handling()
    {
        var handled = await new ApiExceptionHandler().TryHandleAsync(new DefaultHttpContext(), new IOException("disk full"), CancellationToken.None);

        Assert.False(handled);
    }
}
