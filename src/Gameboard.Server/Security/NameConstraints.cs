using System.Formats.Asn1;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography.X509Certificates;

namespace Gameboard.Server.Security;

/// <summary>
/// The names and addresses the root may sign server certificates for (the name constraints of RFC 5280, critical):
/// the names of the machine which created it and the private network ranges. The root's private key is in every
/// export, and the phones trust the root: whoever finds an export can then only make certificates for those, not for
/// any website (a bank, a mail server).
/// </summary>
/// <param name="DnsNames">The host names, each with its subdomains.</param>
/// <param name="Networks">The address ranges: an address and its mask.</param>
internal sealed record NameConstraints(IReadOnlyList<string> DnsNames, IReadOnlyList<(IPAddress Address, IPAddress Mask)> Networks)
{
    public const string Oid = "2.5.29.30";

    /// <summary>
    /// The ranges of the networks a phone reaches the laptop on: the private IPv4 ranges, the shared range of carrier
    /// grade NAT (some hotspots), link-local and loopback, and the IPv6 unique local, link-local and loopback ranges.
    /// </summary>
    public static IReadOnlyList<(IPAddress Address, IPAddress Mask)> PrivateNetworks { get; } =
    [
        Network("10.0.0.0", 8),
        Network("172.16.0.0", 12),
        Network("192.168.0.0", 16),
        Network("100.64.0.0", 10),
        Network("169.254.0.0", 16),
        Network("127.0.0.0", 8),
        Network("fc00::", 7),
        Network("fe80::", 10),
        Network("::1", 128)
    ];

    /// <summary>The constraints of a new root: <paramref name="dnsNames"/> and the <see cref="PrivateNetworks"/>.</summary>
    public static NameConstraints For(IEnumerable<string> dnsNames) => new(dnsNames.ToList(), PrivateNetworks);

    /// <summary>The constraints of a root, null if it has none (made before they were added: it may sign anything).</summary>
    /// <exception cref="AsnContentException">The extension is not one this class writes.</exception>
    public static NameConstraints? Of(X509Certificate2 root) =>
        root.Extensions[Oid] is { } extension ? Parse(extension.RawData) : null;

    /// <summary>Whether a certificate the root signs may hold the host name.</summary>
    public bool Permits(string dnsName) =>
        DnsNames.Any(permitted => dnsName.Equals(permitted, StringComparison.OrdinalIgnoreCase) || dnsName.EndsWith($".{permitted}", StringComparison.OrdinalIgnoreCase));

    /// <summary>Whether a certificate the root signs may hold the address.</summary>
    public bool Permits(IPAddress address)
    {
        var bytes = address.GetAddressBytes();
        return Networks.Any(network =>
        {
            var (start, mask) = (network.Address.GetAddressBytes(), network.Mask.GetAddressBytes());
            return start.Length == bytes.Length && bytes.Select((value, i) => (value & mask[i]) == start[i]).All(matches => matches);
        });
    }

    /// <summary>The critical extension: permitted subtrees only, no minimum or maximum (RFC 5280, 4.2.1.10).</summary>
    public X509Extension ToExtension()
    {
        var writer = new AsnWriter(AsnEncodingRules.DER);
        using (writer.PushSequence())
        using (writer.PushSequence(new Asn1Tag(TagClass.ContextSpecific, 0)))
        {
            foreach (var name in DnsNames)
            {
                using (writer.PushSequence()) writer.WriteCharacterString(UniversalTagNumber.IA5String, name, DnsNameTag);
            }
            foreach (var (address, mask) in Networks)
            {
                using (writer.PushSequence()) writer.WriteOctetString([.. address.GetAddressBytes(), .. mask.GetAddressBytes()], AddressTag);
            }
        }
        return new X509Extension(Oid, writer.Encode(), critical: true);
    }

    /// <summary>GeneralName dNSName [2] and iPAddress [7].</summary>
    private static readonly Asn1Tag DnsNameTag = new(TagClass.ContextSpecific, 2);
    private static readonly Asn1Tag AddressTag = new(TagClass.ContextSpecific, 7);

    private static NameConstraints Parse(byte[] content)
    {
        var dnsNames = new List<string>();
        var networks = new List<(IPAddress, IPAddress)>();
        var permitted = new AsnReader(content, AsnEncodingRules.DER).ReadSequence().ReadSequence(new Asn1Tag(TagClass.ContextSpecific, 0));
        while (permitted.HasData)
        {
            var subtree = permitted.ReadSequence();
            if (subtree.PeekTag().HasSameClassAndValue(DnsNameTag))
            {
                dnsNames.Add(subtree.ReadCharacterString(UniversalTagNumber.IA5String, DnsNameTag));
                continue;
            }
            var range = subtree.ReadOctetString(AddressTag);
            networks.Add((new IPAddress(range[..(range.Length / 2)]), new IPAddress(range[(range.Length / 2)..])));
        }
        return new NameConstraints(dnsNames, networks);
    }

    private static (IPAddress, IPAddress) Network(string address, int prefixLength)
    {
        var start = IPAddress.Parse(address);
        var mask = new byte[start.AddressFamily == AddressFamily.InterNetwork ? 4 : 16];
        for (var bit = 0; bit < prefixLength; bit++) mask[bit / 8] |= (byte)(0x80 >> (bit % 8));
        return (start, new IPAddress(mask));
    }
}
