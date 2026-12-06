using System.Net;
using System.Net.NetworkInformation;
using Gameboard.Server.Api;
using Gameboard.Server.Storage;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authorization;

namespace Gameboard.Server.Security;

public static class SecurityServices
{
    /// <summary>PINs, sessions, the session authentication with its policies, and the HTTPS certificates.</summary>
    public static IServiceCollection AddGameboardSecurity(this IServiceCollection services)
    {
        services.AddSingleton<PinAttempts>();
        services.AddSingleton<SessionTokens>();
        services.AddSingleton<SessionService>();
        services.AddSingleton<SessionCheck>();
        services.AddSingleton<CertificateAuthority>();

        services.AddHttpContextAccessor();
        services.AddAuthentication(SessionAuthenticationHandler.SchemeName)
            .AddScheme<AuthenticationSchemeOptions, SessionAuthenticationHandler>(SessionAuthenticationHandler.SchemeName, null);
        services.AddSingleton<IAuthorizationHandler, SessionRequirementHandler>();
        services.AddAuthorizationBuilder()
            .AddPolicy(SessionPolicies.Admin, policy => policy.AddRequirements(new SessionRequirement(SessionRole.Admin)))
            .AddPolicy(SessionPolicies.Referee, policy => policy.AddRequirements(new SessionRequirement(SessionRole.Referee)))
            .AddPolicy(SessionPolicies.Team, policy => policy.AddRequirements(new SessionRequirement(SessionRole.Team)));

        services.AddProblemDetails(options => options.CustomizeProblemDetails = context =>
        {
            // Another content type than JSON is refused before the body is read (an empty 415, see UseStatusCodePages)
            if (context.ProblemDetails.Status == StatusCodes.Status415UnsupportedMediaType)
                context.ProblemDetails.Extensions.TryAdd("code", ApiExceptionHandler.InvalidRequest);
        });
        services.AddExceptionHandler<ApiExceptionHandler>();
        // A body which cannot be read becomes a problem with a code in every environment, not an empty 400 (Production) or a 500 (Development)
        services.Configure<RouteHandlerOptions>(options => options.ThrowOnBadRequest = true);
        return services;
    }

    /// <summary>
    /// Creates the session key and the root certificate on the first start, then makes the website listen on the
    /// port of the settings, on every address, with HTTPS only. Call it once the store is loaded.
    /// </summary>
    public static async Task InitializeSecurityAsync(this WebApplication app)
    {
        await app.Services.GetRequiredService<SessionTokens>().InitializeAsync();
        await app.Services.GetRequiredService<CertificateAuthority>().InitializeAsync();

        // Replaces the addresses of the launch profile or the command line: the port is a setting of the app
        var port = app.Services.GetRequiredService<DataStore>().Settings.Port;
        ThrowIfListenedOn(port, IPGlobalProperties.GetIPGlobalProperties().GetActiveTcpListeners());
        app.Urls.Clear();
        app.Urls.Add($"https://*:{port}");
    }

    /// <summary>
    /// Refuses a port another program listens on, on any address. Kestrel's socket (IPv6 and IPv4 in one) cannot
    /// bind while another one of its kind holds the port, but Windows lets it bind next to a program which listens on
    /// IPv4 only (<c>0.0.0.0</c>, as Python's or Node's servers do), on IPv6 only or on a single address; that program
    /// would then get the connections of the phones (or of the browser on this machine).
    /// </summary>
    /// <param name="listeners">The addresses and ports programs listen on (the website is not running).</param>
    /// <exception cref="PortInUseException">A program listens on <paramref name="port"/>.</exception>
    internal static void ThrowIfListenedOn(int port, IEnumerable<IPEndPoint> listeners)
    {
        if (listeners.FirstOrDefault(listener => listener.Port == port) is { } taken) throw new PortInUseException(port, taken);
    }

    /// <summary>
    /// HTTPS uses the server certificate signed by the root. Kestrel reads its options before the store is loaded,
    /// so the certificate is picked for each connection: it is made when the first one comes in, and made again when
    /// one comes in on an address it does not cover.
    /// </summary>
    public static void UseGameboardHttps(this IWebHostBuilder host) => host.ConfigureKestrel(options =>
    {
        var authority = options.ApplicationServices.GetRequiredService<CertificateAuthority>();
        options.ConfigureHttpsDefaults(https => https.ServerCertificateSelector = authority.SelectServerCertificate);
    });
}
