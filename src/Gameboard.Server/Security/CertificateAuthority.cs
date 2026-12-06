using System.Net;
using System.Net.NetworkInformation;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using Gameboard.Server.Storage;

namespace Gameboard.Server.Security;

/// <summary>
/// The HTTPS certificates. A long lived self-signed root (<c>certificates/root.pfx</c> in the data folder, created on
/// the first start and part of the export) signs a server certificate created at each start for the current names and
/// addresses of the machine. The phones install (trust) the root once.
/// </summary>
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

    /// <summary>The host names the server certificate is valid for.</summary>
    public static IReadOnlyList<string> DnsNames { get; } = ["localhost", Environment.MachineName];

    /// <summary>The addresses the server certificate is valid for: every address the machine has now, and loopback.</summary>
    public static IEnumerable<IPAddress> Addresses() =>
        NetworkInterface.GetAllNetworkInterfaces()
            .Where(network => network.OperationalStatus == OperationalStatus.Up)
            .SelectMany(network => network.GetIPProperties().UnicastAddresses.Select(unicast => unicast.Address))
            .Append(IPAddress.Loopback)
            .Append(IPAddress.IPv6Loopback)
            .Distinct();

    private readonly Lock serverGate = new();
    private X509Certificate2? server;

    /// <summary>The root with its private key (set by <see cref="InitializeAsync"/>).</summary>
    public X509Certificate2 Root { get; private set; } = null!;

    /// <summary>The certificate of the website, created on first use (once, even if connections come in at once), signed by <see cref="Root"/>.</summary>
    public X509Certificate2 ServerCertificate
    {
        get
        {
            lock (serverGate) return server ??= CreateServerCertificate();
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
        }
        catch (CryptographicException exception)
        {
            throw Damaged(exception.Message, exception);
        }
        if (root.HasPrivateKey) return root;
        root.Dispose();
        throw Damaged("it has no private key", null);
    }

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
        var now = time.GetUtcNow();
        return request.CreateSelfSigned(now - ClockSkew, now + RootLifetime);
    }

    private X509Certificate2 CreateServerCertificate()
    {
        using var key = RSA.Create(2048);
        var name = new X500DistinguishedNameBuilder();
        name.AddOrganizationName("Gameboard");
        name.AddCommonName(Environment.MachineName);
        var request = new CertificateRequest(name.Build(), key, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        request.CertificateExtensions.Add(new X509BasicConstraintsExtension(certificateAuthority: false, hasPathLengthConstraint: false, pathLengthConstraint: 0, critical: true));
        request.CertificateExtensions.Add(new X509KeyUsageExtension(X509KeyUsageFlags.DigitalSignature | X509KeyUsageFlags.KeyEncipherment, critical: true));
        request.CertificateExtensions.Add(new X509EnhancedKeyUsageExtension([Oid.FromOidValue("1.3.6.1.5.5.7.3.1", OidGroup.EnhancedKeyUsage)], critical: false));
        request.CertificateExtensions.Add(new X509SubjectKeyIdentifierExtension(request.PublicKey, critical: false));
        request.CertificateExtensions.Add(X509AuthorityKeyIdentifierExtension.CreateFromCertificate(Root, includeKeyIdentifier: true, includeIssuerAndSerial: false));

        var names = new SubjectAlternativeNameBuilder();
        foreach (var dnsName in DnsNames) names.AddDnsName(dnsName);
        var addresses = Addresses().ToList();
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
        logger.LogInformation("HTTPS certificate for {Names} and {Addresses}, valid until {Date}.", string.Join(", ", DnsNames), string.Join(", ", addresses), certificate.NotAfter);
        return certificate;
    }
}
