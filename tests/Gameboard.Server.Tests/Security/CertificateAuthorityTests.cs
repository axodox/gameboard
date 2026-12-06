using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using Gameboard.Server.Security;
using Gameboard.Server.Storage;
using Microsoft.AspNetCore.Connections;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;

namespace Gameboard.Server.Tests.Security;

public sealed class CertificateAuthorityTests : IDisposable
{
    private readonly TempFolder temp = new();
    private readonly List<IDisposable> disposables = [];

    public void Dispose()
    {
        foreach (var disposable in Enumerable.Reverse(disposables)) disposable.Dispose();
        temp.Dispose();
    }

    private async Task<CertificateAuthority> LoadAsync(DateTimeOffset now)
    {
        var store = new DataStore(temp.Data, TimeProvider.System);
        disposables.Add(store);
        await store.LoadAsync();
        var authority = new CertificateAuthority(store, new FakeTimeProvider(now), NullLogger<CertificateAuthority>.Instance);
        disposables.Add(authority);
        await authority.InitializeAsync();
        return authority;
    }

    /// <summary>Releases the data folder, so the next authority can load it.</summary>
    private void Stop()
    {
        foreach (var disposable in Enumerable.Reverse(disposables)) disposable.Dispose();
        disposables.Clear();
    }

    private static bool Chains(X509Certificate2 certificate, X509Certificate2 root, DateTimeOffset at)
    {
        using var chain = new X509Chain();
        chain.ChainPolicy.TrustMode = X509ChainTrustMode.CustomRootTrust;
        chain.ChainPolicy.CustomTrustStore.Add(X509CertificateLoader.LoadCertificate(root.RawData)); // what a phone installs
        chain.ChainPolicy.RevocationMode = X509RevocationMode.NoCheck;
        chain.ChainPolicy.VerificationTime = at.UtcDateTime;
        return chain.Build(certificate) && chain.ChainElements.Count == 2;
    }

    [Fact]
    public async Task The_server_certificate_chains_to_the_root()
    {
        var authority = await LoadAsync(Sample.T0);
        var server = authority.ServerCertificate;

        Assert.True(Chains(server, authority.Root, Sample.T0));
        Assert.True(Chains(server, authority.Root, Sample.T0.AddDays(396)));
        Assert.False(Chains(server, authority.Root, Sample.T0.AddDays(398)));
        Assert.True(server.HasPrivateKey);
        Assert.Same(server, authority.ServerCertificate);

        // Not trusted by anyone who has not installed the root
        using var otherFolder = new TempFolder();
        using var otherStore = new DataStore(otherFolder.Data, TimeProvider.System);
        await otherStore.LoadAsync();
        using var other = new CertificateAuthority(otherStore, new FakeTimeProvider(Sample.T0), NullLogger<CertificateAuthority>.Instance);
        await other.InitializeAsync();
        Assert.False(Chains(server, other.Root, Sample.T0));
    }

    [Fact]
    public async Task The_server_certificate_follows_the_rules_of_the_phones()
    {
        var authority = await LoadAsync(Sample.T0);
        var server = authority.ServerCertificate;

        Assert.Equal(2048, server.GetRSAPublicKey()!.KeySize);
        Assert.Equal("sha256RSA", server.SignatureAlgorithm.FriendlyName);
        Assert.True(server.NotAfter - server.NotBefore <= TimeSpan.FromDays(398));
        Assert.False(server.Extensions.OfType<X509BasicConstraintsExtension>().Single().CertificateAuthority);
        Assert.Equal("1.3.6.1.5.5.7.3.1", Assert.Single(server.Extensions.OfType<X509EnhancedKeyUsageExtension>().Single().EnhancedKeyUsages.Cast<Oid>()).Value);

        var names = server.Extensions.OfType<X509SubjectAlternativeNameExtension>().Single();
        Assert.Equal(CertificateAuthority.DnsNames(), names.EnumerateDnsNames());
        Assert.Contains($"{IPGlobalProperties.GetIPGlobalProperties().HostName}.local", names.EnumerateDnsNames(), StringComparer.OrdinalIgnoreCase);
        var addresses = names.EnumerateIPAddresses().ToList();
        Assert.Contains(IPAddress.Loopback, addresses);
        Assert.Contains(IPAddress.IPv6Loopback, addresses);
        Assert.Equal(CertificateAuthority.Addresses().Count(), addresses.Count);

        var root = authority.Root;
        Assert.True(root.Extensions.OfType<X509BasicConstraintsExtension>().Single().CertificateAuthority);
        Assert.Contains($"Gameboard root ({Environment.MachineName})", root.Subject);
        Assert.True(root.NotAfter >= Sample.T0.AddYears(19).UtcDateTime);
    }

    [Fact]
    public void The_names_cover_the_full_host_name_its_mdns_name_and_the_dns_suffixes()
    {
        // Windows cuts the machine name to 15 characters; phones use the full name, mDNS (.local) or a DHCP suffix
        var names = CertificateAuthority.DnsNamesOf("CONFERENCE-ROOM", "conference-room-laptop", ["corp.example.com", "", "lan.", "LAN", "local"]);

        Assert.Equal(
            ["localhost", "CONFERENCE-ROOM", "conference-room-laptop", "conference-room-laptop.local", "conference-room-laptop.corp.example.com", "conference-room-laptop.lan"],
            names);
        Assert.Equal(["localhost", "PC", "pc.local"], CertificateAuthority.DnsNamesOf("PC", "pc", []));
    }

    private static List<IPAddress> AddressesOf(X509Certificate2 certificate) =>
        certificate.Extensions.OfType<X509SubjectAlternativeNameExtension>().Single().EnumerateIPAddresses().ToList();

    [Fact]
    public async Task A_connection_on_an_address_the_certificate_does_not_cover_gets_a_new_one()
    {
        var authority = await LoadAsync(Sample.T0);
        var first = authority.ServerCertificateFor(IPAddress.Loopback);
        Assert.Same(first, authority.ServerCertificate);
        Assert.Same(first, authority.ServerCertificateFor(IPAddress.Parse("::ffff:127.0.0.1"))); // IPv4 on a dual-mode socket

        // The machine got a new address (a hotspot turned on, another network): a phone connects to it
        var hotspot = IPAddress.Parse("192.0.2.10");
        Assert.DoesNotContain(hotspot, AddressesOf(first));
        var renewed = authority.ServerCertificateFor(hotspot);

        Assert.NotSame(first, renewed);
        Assert.Contains(hotspot, AddressesOf(renewed));
        Assert.Contains(IPAddress.Loopback, AddressesOf(renewed));
        Assert.True(Chains(renewed, authority.Root, Sample.T0));
        Assert.Same(renewed, authority.ServerCertificateFor(hotspot));
        Assert.Same(renewed, authority.ServerCertificate);

        // A link-local address is the same whatever its scope (the certificate holds the address only)
        var linkLocal = authority.ServerCertificateFor(IPAddress.Parse("fe80::1234%7"));
        Assert.Contains(IPAddress.Parse("fe80::1234"), AddressesOf(linkLocal));
        Assert.Same(linkLocal, authority.ServerCertificateFor(IPAddress.Parse("fe80::1234%9")));

        // The replaced certificates stay usable for the connections which have them
        Assert.True(first.HasPrivateKey);
    }

    [Fact]
    public async Task Kestrel_gets_the_certificate_for_the_local_address_of_the_connection()
    {
        var authority = await LoadAsync(Sample.T0);
        var current = authority.ServerCertificate;

        Assert.Same(current, authority.SelectServerCertificate(null, null));
        Assert.Same(current, authority.SelectServerCertificate(new DefaultConnectionContext { LocalEndPoint = new UnixDomainSocketEndPoint("gameboard") }, "localhost"));
        Assert.Same(current, authority.SelectServerCertificate(new DefaultConnectionContext { LocalEndPoint = new IPEndPoint(IPAddress.Loopback, 7100) }, "localhost"));

        var other = authority.SelectServerCertificate(new DefaultConnectionContext { LocalEndPoint = new IPEndPoint(IPAddress.Parse("192.0.2.20"), 7100) }, null);
        Assert.NotSame(current, other);
        Assert.Contains(IPAddress.Parse("192.0.2.20"), AddressesOf(other));
    }

    [Fact]
    public async Task The_root_is_created_on_the_first_start_and_kept()
    {
        var thumbprint = (await LoadAsync(Sample.T0)).Root.Thumbprint;
        Assert.Equal(["root.pfx"], temp.Files("data/certificates"));
        Stop();

        var restarted = await LoadAsync(Sample.T0.AddYears(5));

        Assert.Equal(thumbprint, restarted.Root.Thumbprint);
        Assert.True(restarted.Root.HasPrivateKey);
        Assert.True(Chains(restarted.ServerCertificate, restarted.Root, Sample.T0.AddYears(5)));
    }

    [Fact]
    public async Task An_expired_root_is_replaced()
    {
        var first = await LoadAsync(Sample.T0);
        var thumbprint = first.Root.Thumbprint;
        var expiry = new DateTimeOffset(first.Root.NotAfter);
        Stop();

        var renewed = await LoadAsync(expiry.AddDays(1));

        Assert.NotEqual(thumbprint, renewed.Root.Thumbprint);
        Assert.True(Chains(renewed.ServerCertificate, renewed.Root, expiry.AddDays(1)));
    }

    [Fact]
    public async Task The_server_certificate_stays_within_the_validity_of_the_root()
    {
        // A root about to expire: the server certificate ends with it
        var root = (await LoadAsync(Sample.T0)).Root;
        var (notBefore, notAfter) = (new DateTimeOffset(root.NotBefore), new DateTimeOffset(root.NotAfter));
        var nearExpiry = notAfter.AddDays(-10);
        Stop();
        var late = await LoadAsync(nearExpiry);
        Assert.Equal(late.Root.NotAfter, late.ServerCertificate.NotAfter);
        Assert.True(Chains(late.ServerCertificate, late.Root, nearExpiry));
        Stop();

        // A root made on a machine whose clock was ahead: the server certificate starts with it
        var early = await LoadAsync(notBefore.AddHours(-1));
        Assert.Equal(early.Root.NotBefore, early.ServerCertificate.NotBefore);
    }

    [Fact]
    public async Task A_damaged_root_stops_the_start_with_its_name()
    {
        temp.Write("data/certificates/root.pfx", "not a certificate");
        var error = await Assert.ThrowsAsync<InvalidDataException>(() => LoadAsync(Sample.T0));
        Assert.Contains(Path.Combine(temp.Data, "certificates", "root.pfx"), error.Message);
        Stop();

        // A root without its private key cannot sign the server certificate
        using (var key = RSA.Create(2048))
        {
            var request = new CertificateRequest("CN=Public only", key, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
            using var withKey = request.CreateSelfSigned(Sample.T0, Sample.T0.AddYears(1));
            using var publicOnly = X509CertificateLoader.LoadCertificate(withKey.RawData);
            File.WriteAllBytes(temp.PathOf("data/certificates/root.pfx"), publicOnly.Export(X509ContentType.Pkcs12));
        }
        error = await Assert.ThrowsAsync<InvalidDataException>(() => LoadAsync(Sample.T0));
        Assert.Contains("no private key", error.Message);
    }

    [Fact]
    public void An_authority_which_never_started_disposes_without_errors()
    {
        using var store = new DataStore(temp.Data, TimeProvider.System);
        new CertificateAuthority(store, new FakeTimeProvider(), NullLogger<CertificateAuthority>.Instance).Dispose();
    }
}
