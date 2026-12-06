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
        // The addresses of private networks (a public IPv6 address of the machine is left out)
        var addresses = names.EnumerateIPAddresses().ToList();
        Assert.Contains(IPAddress.Loopback, addresses);
        Assert.Contains(IPAddress.IPv6Loopback, addresses);
        Assert.Equal(CertificateAuthority.Addresses().Where(IsPrivate).ToHashSet(), addresses.ToHashSet());
        Assert.Equal("O=Gameboard", server.Subject);

        var root = authority.Root;
        Assert.True(root.Extensions.OfType<X509BasicConstraintsExtension>().Single().CertificateAuthority);
        Assert.Contains($"Gameboard root ({Environment.MachineName})", root.Subject);
        Assert.True(root.NotAfter >= Sample.T0.AddYears(19).UtcDateTime);

        // It may only sign for the names of this machine and private networks
        Assert.True(root.Extensions[NameConstraints.Oid]!.Critical);
        var constraints = NameConstraints.Of(root)!;
        Assert.Equal(CertificateAuthority.DnsNames(), constraints.DnsNames);
        Assert.Equal(NameConstraints.PrivateNetworks, constraints.Networks);
    }

    private static bool IsPrivate(IPAddress address) => NameConstraints.For([]).Permits(address);

    [Fact]
    public async Task The_root_cannot_sign_for_other_websites()
    {
        var root = (await LoadAsync(Sample.T0)).Root;
        var hostName = IPGlobalProperties.GetIPGlobalProperties().HostName;

        Assert.True(Chains(Signed(root, dnsName: "localhost"), root, Sample.T0));
        Assert.True(Chains(Signed(root, dnsName: $"{hostName}.local"), root, Sample.T0));
        Assert.True(Chains(Signed(root, address: "192.168.1.20"), root, Sample.T0));
        Assert.True(Chains(Signed(root, address: "fd12:3456::20"), root, Sample.T0));

        // Someone who found an export cannot make a certificate the phones trust for a bank or a public address
        Assert.False(Chains(Signed(root, dnsName: "bank.example.com"), root, Sample.T0));
        Assert.False(Chains(Signed(root, dnsName: "localhost.example.com"), root, Sample.T0));
        Assert.False(Chains(Signed(root, address: "8.8.8.8"), root, Sample.T0));
        Assert.False(Chains(Signed(root, address: "2001:4860:4860::8888"), root, Sample.T0));
    }

    [Theory]
    [InlineData("pc", true)]
    [InlineData("PC", true)]
    [InlineData("www.pc", true)]
    [InlineData("otherpc", false)]
    [InlineData("pc.example.com", false)]
    public void A_name_is_permitted_with_its_subdomains(string dnsName, bool permitted) =>
        Assert.Equal(permitted, NameConstraints.For(["localhost", "pc"]).Permits(dnsName));

    [Theory]
    [InlineData("10.20.30.40", true)]
    [InlineData("172.31.255.255", true)]
    [InlineData("172.32.0.1", false)]
    [InlineData("100.64.0.1", true)]
    [InlineData("127.0.0.2", true)]
    [InlineData("fe80::1", true)]
    [InlineData("fd00::1", true)]
    [InlineData("::1", true)]
    [InlineData("::2", false)]
    [InlineData("::ffff:10.0.0.1", false)] // the certificate holds an IPv4 address as such (see Normalize)
    [InlineData("203.0.113.5", false)]
    public void An_address_is_permitted_in_a_private_network(string address, bool permitted) =>
        Assert.Equal(permitted, IsPrivate(IPAddress.Parse(address)));

    /// <summary>A server certificate for a name or an address, signed by <paramref name="root"/>.</summary>
    private X509Certificate2 Signed(X509Certificate2 root, string? dnsName = null, string? address = null)
    {
        using var key = RSA.Create(2048);
        var request = new CertificateRequest("O=Someone", key, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        var names = new SubjectAlternativeNameBuilder();
        if (dnsName is not null) names.AddDnsName(dnsName);
        if (address is not null) names.AddIpAddress(IPAddress.Parse(address));
        request.CertificateExtensions.Add(names.Build());
        var certificate = request.Create(root, Sample.T0.AddDays(-1), Sample.T0.AddDays(30), [1, 2, 3]);
        disposables.Add(certificate);
        return certificate;
    }

    /// <summary>Writes a root of another machine, or one made before the name constraints, as the root of the data.</summary>
    private void WriteRoot(params X509Extension[] extensions)
    {
        using var key = RSA.Create(2048);
        var request = new CertificateRequest("CN=Gameboard root (OTHER-PC), O=Gameboard", key, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        request.CertificateExtensions.Add(new X509BasicConstraintsExtension(true, true, 0, true));
        request.CertificateExtensions.Add(new X509KeyUsageExtension(X509KeyUsageFlags.KeyCertSign | X509KeyUsageFlags.CrlSign, true));
        request.CertificateExtensions.Add(new X509SubjectKeyIdentifierExtension(request.PublicKey, false));
        foreach (var extension in extensions) request.CertificateExtensions.Add(extension);
        using var root = request.CreateSelfSigned(Sample.T0.AddDays(-1), Sample.T0.AddYears(20));
        Directory.CreateDirectory(temp.PathOf("data/certificates"));
        File.WriteAllBytes(temp.PathOf("data/certificates/root.pfx"), root.Export(X509ContentType.Pkcs12));
    }

    [Fact]
    public async Task Data_moved_from_another_machine_signs_for_localhost_and_the_addresses_only()
    {
        WriteRoot(NameConstraints.For(["localhost", "OTHER-PC", "other-pc.local"]).ToExtension());
        var authority = await LoadAsync(Sample.T0);

        var server = authority.ServerCertificate;

        Assert.Equal(["localhost"], server.Extensions.OfType<X509SubjectAlternativeNameExtension>().Single().EnumerateDnsNames());
        Assert.Contains(IPAddress.Loopback, AddressesOf(server));
        Assert.True(Chains(server, authority.Root, Sample.T0));
    }

    [Fact]
    public async Task A_root_made_before_the_name_constraints_signs_for_any_address()
    {
        WriteRoot();
        var authority = await LoadAsync(Sample.T0);

        var server = authority.ServerCertificateFor(IPAddress.Parse("192.0.2.10"));

        Assert.Contains(IPAddress.Parse("192.0.2.10"), AddressesOf(server));
        Assert.Equal(CertificateAuthority.DnsNames(), server.Extensions.OfType<X509SubjectAlternativeNameExtension>().Single().EnumerateDnsNames());
        Assert.True(Chains(server, authority.Root, Sample.T0));
    }

    [Fact]
    public async Task A_root_with_damaged_name_constraints_stops_the_start()
    {
        WriteRoot(new X509Extension(NameConstraints.Oid, [0x30, 0x03, 0x01], critical: true));

        var error = await Assert.ThrowsAsync<InvalidDataException>(() => LoadAsync(Sample.T0));

        Assert.Contains("root.pfx", error.Message);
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
        var hotspot = IPAddress.Parse("10.255.254.10");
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

        // An address the root may not sign for: the current certificate, without it
        var publicAddress = IPAddress.Parse("192.0.2.10");
        Assert.Same(linkLocal, authority.ServerCertificateFor(publicAddress));
        Assert.DoesNotContain(publicAddress, AddressesOf(linkLocal));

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

        var other = authority.SelectServerCertificate(new DefaultConnectionContext { LocalEndPoint = new IPEndPoint(IPAddress.Parse("10.255.254.20"), 7100) }, null);
        Assert.NotSame(current, other);
        Assert.Contains(IPAddress.Parse("10.255.254.20"), AddressesOf(other));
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
