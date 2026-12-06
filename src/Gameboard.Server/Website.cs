using Gameboard.Domain;
using Gameboard.Server.Api;
using Gameboard.Server.Events;
using Gameboard.Server.Live;
using Gameboard.Server.Security;
using Gameboard.Server.Storage;
using Gameboard.Server.Web;

namespace Gameboard.Server;

/// <summary>
/// Puts the website together: its services, middleware and endpoints. The server (<c>Program.cs</c>) and the desktop
/// app, which runs the website in its own process, build it the same way.
/// </summary>
public static class Website
{
    /// <summary>
    /// Adds the services of the website. The <see cref="DataStore"/> is registered by the caller: the server makes it
    /// from the configuration, the desktop app passes the one it keeps between restarts of the website.
    /// </summary>
    public static WebApplicationBuilder AddGameboard(this WebApplicationBuilder builder)
    {
        builder.Services.AddSingleton(TimeProvider.System);
        builder.Services.AddSingleton<LiveUpdates>();
        builder.Services.AddSingleton<IEventPublisher>(services => services.GetRequiredService<LiveUpdates>());
        builder.Services.AddSingleton<EventService>();
        builder.Services.AddSingleton<EventCommands>();
        builder.Services.AddSingleton<MemberPhotos>();
        builder.Services.AddSingleton<Library>();
        builder.Services.AddHostedService<Ticker>();
        builder.Services.AddGameboardSecurity();
        // Short keep alives, so a phone which left the Wi-Fi notices it within seconds (its client waits 12 s for a message,
        // see web/src/app/core/live/hub.ts), and the server drops a silent phone after 15 s
        builder.Services.AddSignalR(options =>
        {
            options.KeepAliveInterval = TimeSpan.FromSeconds(5);
            options.ClientTimeoutInterval = TimeSpan.FromSeconds(15);
        }).AddJsonProtocol(options => DomainJson.Configure(options.PayloadSerializerOptions));
        // The API sends and reads the model the way it is stored; a body without a required property is a bad request
        builder.Services.ConfigureHttpJsonOptions(options =>
        {
            DomainJson.Configure(options.SerializerOptions);
            options.SerializerOptions.RespectRequiredConstructorParameters = true;
        });
        builder.WebHost.UseGameboardHttps();
        return builder;
    }

    /// <summary>
    /// Sets up security (session key, certificates, the port of the settings) and maps the middleware and endpoints.
    /// The store must be loaded: nothing is served before the data is.
    /// </summary>
    public static async Task UseGameboardAsync(this WebApplication app)
    {
        app.Logger.LogInformation("Data folder: {Folder}", app.Services.GetRequiredService<DataStore>().Folder);
        await app.InitializeSecurityAsync();

        app.UseExceptionHandler();
        // Error answers without a body (an unknown address, an unsupported content type) become problems too
        app.UseStatusCodePages();
        app.UseWebApp();
        app.UseAuthentication();
        app.UseAuthorization();

        app.MapClientSettings();
        app.MapSiteAddress();
        app.MapSecurityEndpoints();
        app.MapAdminEndpoints();
        app.MapTeamEndpoints();
        app.MapRefereeEndpoints();
        app.MapHub<EventHub>(EventHub.Path);
    }
}
