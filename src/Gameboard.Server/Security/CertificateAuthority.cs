using System.Formats.Asn1;
using System.Net;
using System.Net.NetworkInformation;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using Gameboard.Server.Storage;
using Microsoft.AspNetCore.Connections;

namespace Gameboard.Server.Security;

/// <summary>
/// The HTTPS certificates. A long lived self-signed root (<c>certificates/root.pfx</c> in the data folder, created on
/// the first start and part of the export) signs a server certificate for the current names and addresses of the
/// machine, created when the first connection comes in and again whenever a connection comes in on an address it does
/// not cover (an address the machine got later). The phones install (trust) the root once.
/// </summary>
/// <remarks>
/// The root may only sign for the names the machine had when it was created and for private networks
/// (<see cref="NameConstraints"/>): the server certificate leaves out the names and addresses it may not hold (those
/// of another machine the data moved to, a public address), which a phone then cannot open the website at.
/// </remarks>
/// <remarks>
/// The server certificate follows the rules of the phones (iOS, Android): RSA 2048, SHA-256, the names in the subject
/// alternative names, the server authentication usage and at most 397 days of validity.
/// </remarks>
public sealed class CertificateAuthority(DataStore store, TimeProvider time, ILogger<CertificateAuthority> logger) : IDisposable
{
    public const string RootFile = "root.pfx";

    public static TimeSpan RootLifetime { get; } = TimeSpan.FromDays(20 * 365);
    public static TimeSpan ServerLifetime { get; } = TimeSpan.FromDays(397);

    /// <summary>Certificates start to be valid a day early, so a phone whose clock is a bit behind accepts them.</summary>
    private static readonly TimeSpan ClockSkew = TimeSpan.FromDays(1);

    /// <summary>The host names the server certificate is valid for (see <see cref="DnsNamesOf"/>), from the current settings of the machine.</summary>
    public static IReadOnlyList<string> DnsNames()
    {
        var machine = IPGlobalProperties.GetIPGlobalProperties();
        var suffixes = UpNetworks().Select(network => network.GetIPProperties().DnsSuffix).Prepend(machine.DomainName);
        return DnsNamesOf(Environment.MachineName, machine.HostName, suffixes);
    }

    /// <summary>
    /// <c>localhost</c>, the machine name (on Windows the NetBIOS name, cut to 15 characters), the full host name, its
    /// mDNS name (<c>host.local</c>, which iOS and Android resolve) and the host name with each DNS suffix (the primary
    /// one of a domain, those of the networks such as <c>lan</c> from DHCP), without duplicates.
    /// </summary>
    internal static IReadOnlyList<string> DnsNamesOf(string machineName, string hostName, IEnumerable<string> suffixes) =>
        new[] { "localhost", machineName, hostName, $"{hostName}.local" }
            .Concat(suffixes.Select(suffix => suffix.Trim('.')).Where(suffix => suffix.Length > 0).Select(suffix => $"{hostName}.{suffix}"))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

    /// <summary>The addresses the server certificate is valid for: every address the machine has now, and loopback.</summary>
    public static IEnumerable<IPAddress> Addresses() =>
        UpNetworks()
            .SelectMany(network => network.GetIPProperties().UnicastAddresses.Select(unicast => unicast.Address))
            .Append(IPAddress.Loopback)
            .Append(IPAddress.IPv6Loopback)
            .Select(Normalize)
            .Distinct();

    /// <summary>
    /// The address as a certificate holds it: without the IPv6 scope (link-local addresses), and IPv4 for an IPv4
    /// address mapped to IPv6 (how a dual-mode socket sees IPv4 connections).
    /// </summary>
    internal static IPAddress Normalize(IPAddress address) =>
        address.IsIPv4MappedToIPv6 ? address.MapToIPv4() : new IPAddress(address.GetAddressBytes());

    private static IEnumerable<NetworkInterface> UpNetworks() =>
        NetworkInterface.GetAllNetworkInterfaces().Where(network => network.OperationalStatus == OperationalStatus.Up);

    private readonly Lock serverGate = new();
    private NameConstraints? constraints;
    private X509Certificate2? server;
    private HashSet<IPAddress> serverAddresses = [];

    /// <summary>Certificates replaced by a newer one: connections may still use them, so they are disposed at the end.</summary>
    private readonly List<X509Certificate2> replaced = [];

    /// <summary>The root with its private key (set by <see cref="InitializeAsync"/>).</summary>
    public X509Certificate2 Root { get; private set; } = null!;

    /// <summary>The current certificate of the website, signed by <see cref="Root"/> (created if there is none yet).</summary>
    public X509Certificate2 ServerCertificate => ServerCertificateFor(null);

    /// <summary>Kestrel's certificate selector: the certificate for the local address of the connection.</summary>
    public X509Certificate2 SelectServerCertificate(ConnectionContext? connection, string? hostName) =>
        ServerCertificateFor((connection?.LocalEndPoint as IPEndPoint)?.Address);

    /// <summary>
    /// The certificate for a connection which came in on <paramref name="localAddress"/>: the current one, or a new one
    /// if it does not cover that address, because the machine got it after the certificate was made (a hotspot turned
    /// on, another network, a new DHCP lease). Created once, even if connections come in at once.
    /// </summary>
    public X509Certificate2 ServerCertificateFor(IPAddress? localAddress)
    {
        var address = localAddress is null ? null : Normalize(localAddress);
        // An address the root may not sign for (a public one) gets the current certificate, without it
        if (address is not null && !Covers(address)) address = null;
        lock (serverGate)
        {
            if (server is not null && (address is null || serverAddresses.Contains(address))) return server;
            if (server is not null)
            {
                logger.LogInformation("A connection came in on {Address}, which the HTTPS certificate does not cover: creating a new one.", address);
                replaced.Add(server);
            }

            // The address of the connection is the machine's, even if the network list does not show it (yet)
            var addresses = address is null ? Addresses() : Addresses().Append(address);
            serverAddresses = addresses.Where(Covers).ToHashSet();
            return server = CreateServerCertificate(serverAddresses);
        }
    }

    /// <summary>Loads the root, or creates it on the first start (or when it expired).</summary>
    /// <exception cref="InvalidDataException">The root file is damaged (it is not replaced: the phones trust it).</exception>
    public async Task InitializeAsync()
    {
        if (await store.ReadCertificateAsync(RootFile) is { } stored)
        {
            Root = Load(stored);
            if (Root.NotAfter > time.GetUtcNow()) return;
            logger.LogWarning("The root certificate expired on {Date}, a new one is created: the phones have to install it again.", Root.NotAfter);
            Root.Dispose();
        }

        using var created = CreateRoot();
        var pfx = created.Export(X509ContentType.Pkcs12);
        await store.SaveCertificateAsync(RootFile, pfx);
        Root = Load(pfx);
        logger.LogInformation("Created the root certificate {Subject}, valid until {Date}.", Root.Subject, Root.NotAfter);
    }

    public void Dispose()
    {
        foreach (var certificate in replaced) certificate.Dispose();
        server?.Dispose();
        Root?.Dispose();
    }

    private X509Certificate2 Load(byte[] pfx)
    {
        X509Certificate2 root;
        try
        {
            // The root only signs, so its key does not have to go to the key store of Windows
            root = X509CertificateLoader.LoadPkcs12(pfx, null, X509KeyStorageFlags.EphemeralKeySet);
            constraints = NameConstraints.Of(root);
        }
        catch (Exception exception) when (exception is CryptographicException or AsnContentException)
        {
            throw Damaged(exception.Message, exception);
        }
        if (root.HasPrivateKey) return root;
        root.Dispose();
        throw Damaged("it has no private key", null);
    }

    /// <summary>Whether the root may sign for the name or address (a root without constraints signs anything).</summary>
    private bool Covers(string dnsName) => constraints?.Permits(dnsName) ?? true;

    private bool Covers(IPAddress address) => constraints?.Permits(address) ?? true;

    private InvalidDataException Damaged(string reason, Exception? inner) =>
        new($"The root certificate {store.CertificatePath(RootFile)} cannot be read ({reason}). Restore it from an export, or delete it to create a new one (the phones then have to install the new one).", inner);

    private X509Certificate2 CreateRoot()
    {
        using var key = RSA.Create(2048);
        var name = new X500DistinguishedNameBuilder();
        name.AddOrganizationName("Gameboard");
        name.AddCommonName($"Gameboard root ({Environment.MachineName})");
        var request = new CertificateRequest(name.Build(), key, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        request.CertificateExtensions.Add(new X509BasicConstraintsExtension(certificateAuthority: true, hasPathLengthConstraint: true, pathLengthConstraint: 0, critical: true));
        request.CertificateExtensions.Add(new X509KeyUsageExtension(X509KeyUsageFlags.KeyCertSign | X509KeyUsageFlags.CrlSign, critical: true));
        request.CertificateExtensions.Add(new X509SubjectKeyIdentifierExtension(request.PublicKey, critical: false));
        request.CertificateExtensions.Add(NameConstraints.For(DnsNames()).ToExtension());
        var now = time.GetUtcNow();
        return request.CreateSelfSigned(now - ClockSkew, now + RootLifetime);
    }

    private X509Certificate2 CreateServerCertificate(IReadOnlyCollection<IPAddress> addresses)
    {
        using var key = RSA.Create(2048);
        // No common name: browsers only read the names below, and a verifier which checked it against the name
        // constraints would refuse the name of another machine the data moved to
        var name = new X500DistinguishedNameBuilder();
        name.AddOrganizationName("Gameboard");
        var request = new CertificateRequest(name.Build(), key, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        request.CertificateExtensions.Add(new X509BasicConstraintsExtension(certificateAuthority: false, hasPathLengthConstraint: false, pathLengthConstraint: 0, critical: true));
        request.CertificateExtensions.Add(new X509KeyUsageExtension(X509KeyUsageFlags.DigitalSignature | X509KeyUsageFlags.KeyEncipherment, critical: true));
        request.CertificateExtensions.Add(new X509EnhancedKeyUsageExtension([Oid.FromOidValue("1.3.6.1.5.5.7.3.1", OidGroup.EnhancedKeyUsage)], critical: false));
        request.CertificateExtensions.Add(new X509SubjectKeyIdentifierExtension(request.PublicKey, critical: false));
        request.CertificateExtensions.Add(X509AuthorityKeyIdentifierExtension.CreateFromCertificate(Root, includeKeyIdentifier: true, includeIssuerAndSerial: false));

        var names = new SubjectAlternativeNameBuilder();
        var dnsNames = DnsNames().Where(Covers).ToList();
        foreach (var dnsName in dnsNames) names.AddDnsName(dnsName);
        foreach (var address in addresses) names.AddIpAddress(address);
        request.CertificateExtensions.Add(names.Build());

        // Within the validity of the root, which may have been created on a machine whose clock was ahead
        var now = time.GetUtcNow();
        var notBefore = now - ClockSkew > Root.NotBefore ? now - ClockSkew : Root.NotBefore;
        var notAfter = now + ServerLifetime < Root.NotAfter ? now + ServerLifetime : Root.NotAfter;
        var serial = RandomNumberGenerator.GetBytes(16);
        serial[0] &= 0x7F; // a positive number

        using var signed = request.Create(Root, notBefore, notAfter, serial);
        using var withKey = signed.CopyWithPrivateKey(key);

        // Loaded from a PFX, so the key is one Windows TLS (SChannel) can use: the in-memory key is not
        var certificate = X509CertificateLoader.LoadPkcs12(withKey.Export(X509ContentType.Pkcs12), null);
        logger.LogInformation("HTTPS certificate for {Names} and {Addresses}, valid until {Date}.", string.Join(", ", dnsNames), string.Join(", ", addresses), certificate.NotAfter);
        return certificate;
    }
}
