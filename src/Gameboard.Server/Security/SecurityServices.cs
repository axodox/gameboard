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
        services.AddSingleton<CertificateAuthority>();

        services.AddHttpContextAccessor();
        services.AddAuthentication(SessionAuthenticationHandler.SchemeName)
            .AddScheme<AuthenticationSchemeOptions, SessionAuthenticationHandler>(SessionAuthenticationHandler.SchemeName, null);
        services.AddSingleton<IAuthorizationHandler, SessionRequirementHandler>();
        services.AddAuthorizationBuilder()
            .AddPolicy(SessionPolicies.Admin, policy => policy.AddRequirements(new SessionRequirement(SessionRole.Admin)))
            .AddPolicy(SessionPolicies.Referee, policy => policy.AddRequirements(new SessionRequirement(SessionRole.Referee)))
            .AddPolicy(SessionPolicies.Team, policy => policy.AddRequirements(new SessionRequirement(SessionRole.Team)));

        services.AddProblemDetails();
        services.AddExceptionHandler<DomainExceptionHandler>();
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
        app.Urls.Clear();
        app.Urls.Add($"https://*:{app.Services.GetRequiredService<DataStore>().Settings.Port}");
    }

    /// <summary>
    /// HTTPS uses the server certificate signed by the root. Kestrel reads its options before the store is loaded,
    /// so the certificate is picked when the first connection comes in.
    /// </summary>
    public static void UseGameboardHttps(this IWebHostBuilder host) => host.ConfigureKestrel(options =>
    {
        var authority = options.ApplicationServices.GetRequiredService<CertificateAuthority>();
        options.ConfigureHttpsDefaults(https => https.ServerCertificateSelector = (_, _) => authority.ServerCertificate);
    });
}
