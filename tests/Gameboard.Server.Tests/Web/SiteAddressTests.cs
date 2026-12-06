using System.Net;
using System.Net.Http.Json;
using Gameboard.Server.Web;
using Microsoft.AspNetCore.Http;

namespace Gameboard.Server.Tests.Web;

/// <summary>The QR codes of the big screen link to an address phones can open.</summary>
public sealed class SiteAddressTests : IDisposable
{
    private readonly TempFolder temp = new();

    public void Dispose() => temp.Dispose();

    private static LocalAddress Lan(string address, bool gateway = true) => new(IPAddress.Parse(address), gateway);

    [Theory]
    [InlineData("192.168.1.20:7100", "https://192.168.1.20:7100")]
    [InlineData("10.0.0.5", "https://10.0.0.5")]
    [InlineData("[fe80::1]:7100", "https://[fe80::1]:7100")]
    public void A_page_opened_at_a_network_address_links_to_that_address(string host, string expected)
    {
        Assert.Equal(expected, SiteAddress.Choose(new HostString(host), 7100, [Lan("192.168.50.2")]));
    }

    [Theory]
    [InlineData("localhost:7100")]
    [InlineData("127.0.0.1:7100")]
    [InlineData("[::1]:7100")]
    [InlineData("laptop:7100")]
    public void A_page_opened_on_the_laptop_links_to_its_LAN_address(string host)
    {
        Assert.Equal("https://192.168.50.2:7100", SiteAddress.Choose(new HostString(host), 7100, [Lan("192.168.50.2")]));
    }

    [Fact]
    public void Addresses_on_a_network_with_a_gateway_come_first_and_unreachable_ones_are_never_used()
    {
        LocalAddress[] addresses =
        [
            Lan("127.0.0.1"),
            Lan("::1"),
            Lan("fd00::5"),
            Lan("169.254.10.3"),
            Lan("172.20.0.1", gateway: false),
            Lan("169.1.2.3"),
        ];

        Assert.Equal("https://169.1.2.3:7100", SiteAddress.Choose(new HostString("localhost"), 7100, addresses));
        Assert.Equal("https://172.20.0.1:7100", SiteAddress.Choose(new HostString("localhost"), 7100, addresses[..^1]));
        // Without any network address a phone cannot reach the laptop anyway: the page's own address is shown
        Assert.Equal("https://localhost:7100", SiteAddress.Choose(new HostString("localhost:7100"), 7100, addresses[..4]));
    }

    [Theory]
    [InlineData("localhost:5000", 0, "https://192.168.50.2:5000")]
    [InlineData("localhost", 0, "https://192.168.50.2")]
    [InlineData("localhost:4200", 443, "https://192.168.50.2")]
    public void The_port_is_the_one_the_server_took_the_connection_on(string host, int localPort, string expected)
    {
        // Behind the development proxy the page's port is the proxy's: the connection's port is the server's
        Assert.Equal(expected, SiteAddress.Choose(new HostString(host), localPort, [Lan("192.168.50.2")]));
    }

    [Fact]
    public async Task The_address_is_served_to_anyone()
    {
        await using var server = new GameboardServer(temp);
        var client = server.Client();
        client.DefaultRequestHeaders.Host = "192.168.7.7:7100";

        var address = await client.GetFromJsonAsync<SiteAddressResponse>("/api/site-address");
        Assert.Equal("https://192.168.7.7:7100", address!.Url);

        // From the laptop itself: one of its addresses (whichever networks the test machine has), always HTTPS
        client.DefaultRequestHeaders.Host = "localhost";
        address = await client.GetFromJsonAsync<SiteAddressResponse>("/api/site-address");
        Assert.StartsWith("https://", address!.Url);
    }
}
