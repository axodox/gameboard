using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;

namespace Gameboard.Server.Web;

/// <summary>The address phones open the website at (<c>GET /api/site-address</c>), for the QR codes of the big screen.</summary>
/// <param name="Url">The scheme, host and port, e.g. <c>https://192.168.1.20:7100</c>, without a trailing slash.</param>
public sealed record SiteAddressResponse(string Url);

/// <summary>An IPv4 address of the machine, and whether its network has a default gateway (a real LAN, not a virtual adapter).</summary>
public sealed record LocalAddress(IPAddress Address, bool HasGateway);

/// <summary>
/// Picks the address of the QR codes. The big screen usually runs on the event laptop itself (<c>localhost</c>),
/// which a phone cannot open, so the links use an IP address of the machine on the event network: phones often cannot
/// resolve the bare machine name, and <c>.local</c> may be blocked on event Wi-Fi.
/// </summary>
public static class SiteAddress
{
    public static void MapSiteAddress(this IEndpointRouteBuilder app) =>
        app.MapGet("/api/site-address", (HttpContext context) =>
            new SiteAddressResponse(Choose(context.Request.Host, context.Connection.LocalPort, LocalAddresses())));

    /// <summary>The address phones open the website at, as the big screen opened on this machine shows it.</summary>
    public static string ForThisMachine(int port) => Choose(new HostString("localhost", port), port, LocalAddresses());

    /// <summary>
    /// The page's own host when it was opened at a network address (phones reach it the same way), otherwise the
    /// first LAN address of the machine (one with a gateway first; loopback and link-local addresses never), and the
    /// page's host when the machine has none (no network: nothing would work from a phone anyway).
    /// </summary>
    /// <param name="host">The host of the request, as the browser sent it.</param>
    /// <param name="localPort">The port the server took the connection on (0 when unknown: the host's port then).</param>
    public static string Choose(HostString host, int localPort, IEnumerable<LocalAddress> addresses)
    {
        if (IPAddress.TryParse(host.Host.Trim('[', ']'), out var address) && !IPAddress.IsLoopback(address))
            return $"https://{host}";

        var lan = addresses
            .Where(a => a.Address.AddressFamily == AddressFamily.InterNetwork && !IPAddress.IsLoopback(a.Address) && !IsLinkLocal(a.Address))
            .OrderByDescending(a => a.HasGateway)
            .FirstOrDefault();
        if (lan is null) return $"https://{host}";

        var port = localPort > 0 ? localPort : host.Port ?? 443;
        return port == 443 ? $"https://{lan.Address}" : $"https://{lan.Address}:{port}";
    }

    /// <summary>169.254.x.x: an address a network adapter gives itself without DHCP, which no phone reaches.</summary>
    private static bool IsLinkLocal(IPAddress address)
    {
        var bytes = address.GetAddressBytes();
        return bytes[0] == 169 && bytes[1] == 254;
    }

    /// <summary>The IPv4 addresses of the machine's networks which are up.</summary>
    private static IEnumerable<LocalAddress> LocalAddresses() =>
        NetworkInterface.GetAllNetworkInterfaces()
            .Where(network => network.OperationalStatus == OperationalStatus.Up)
            .Select(network => network.GetIPProperties())
            .SelectMany(properties => properties.UnicastAddresses.Select(unicast => new LocalAddress(
                unicast.Address,
                properties.GatewayAddresses.Any(gateway => !gateway.Address.Equals(IPAddress.Any)))));
}
