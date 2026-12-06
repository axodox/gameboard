using Gameboard.Server.Storage;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.Extensions.FileProviders;
using Microsoft.Net.Http.Headers;

namespace Gameboard.Server.Web;

/// <summary>What the web app needs to know before anything else (<c>GET /api/client-settings</c>).</summary>
/// <param name="DefaultLanguage">The language of the pages until the device picks its own.</param>
public sealed record ClientSettings(Language DefaultLanguage);

/// <summary>
/// Serves the built Angular app (<c>web/</c>): its files, and <c>index.html</c> for the addresses of its screens, so
/// a page opened from a QR code or reloaded loads the app, which shows the screen.
/// </summary>
/// <remarks>
/// The files come from the folder of the <see cref="RootSetting"/> setting (relative to the content root), by default
/// <c>wwwroot</c>, where publishing puts the build. Other addresses opened in the browser get the app with <c>404</c>
/// (its "Page not found"). Development points it at <c>web/dist</c>; with the Angular dev
/// server (<c>npm start</c> in <c>web/</c>), that one serves the app and passes the API calls on to this server.
/// </remarks>
public static class WebApp
{
    public const string RootSetting = "Web:Root";
    public const string IndexFile = "index.html";

    /// <summary>The folder of the app in a published server (next to the program), when the setting is missing or empty.</summary>
    public const string DefaultRoot = "wwwroot";

    /// <summary>The first segments of the app's own addresses (see <c>web/src/app/app.routes.ts</c>).</summary>
    public static readonly IReadOnlyList<string> Routes = ["admin", "screen", "team", "referee", "kit"];

    public static void MapClientSettings(this IEndpointRouteBuilder app) =>
        app.MapGet("/api/client-settings", (DataStore store) => new ClientSettings(store.Settings.DefaultLanguage));

    /// <summary>Serves the app from its folder; without a build only the API is served (and a warning logged).</summary>
    public static void UseWebApp(this WebApplication app)
    {
        var setting = app.Configuration[RootSetting];
        var root = Path.GetFullPath(string.IsNullOrEmpty(setting) ? DefaultRoot : setting, app.Environment.ContentRootPath);
        if (!File.Exists(Path.Combine(root, IndexFile)))
        {
            app.Logger.LogWarning("The web app is not built ({Folder} has no {Index}): only the API is served. Run 'npm run build' in web/.", root, IndexFile);
            return;
        }

        var files = new PhysicalFileProvider(root);
        var options = new StaticFileOptions { FileProvider = files, OnPrepareResponse = Revalidate };
        app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = files });
        app.UseStaticFiles(options);
        // A catch-all parameter is optional, so "/screen/{**path}" also matches "/screen"
        foreach (var route in Routes) app.MapFallbackToFile($"/{route}/{{**path}}", IndexFile, options);
        app.Use((context, next) => ServePageNotFound(context, next, files.GetFileInfo(IndexFile)));
    }

    /// <summary>
    /// A mistyped address opened in the browser (no endpoint, no file) gets the app with <c>404</c>, which shows its
    /// "Page not found". The API, the hub, files and requests which do not ask for a page keep their problems, so a
    /// wrong API call or a missing script is never answered with HTML. An address with an endpoint (an API call
    /// which found nothing) has written its own answer.
    /// </summary>
    private static async Task ServePageNotFound(HttpContext context, Func<Task> next, IFileInfo index)
    {
        await next();
        var request = context.Request;
        if (context.Response.StatusCode != StatusCodes.Status404NotFound
            || context.GetEndpoint() is not null
            || !(HttpMethods.IsGet(request.Method) || HttpMethods.IsHead(request.Method))
            || request.Path.StartsWithSegments("/api")
            || request.Path.StartsWithSegments("/hubs")
            || Path.HasExtension(request.Path.Value)
            || !request.GetTypedHeaders().Accept.Any(type => type.MediaType.Equals("text/html", StringComparison.OrdinalIgnoreCase)))
            return;

        context.Response.ContentType = "text/html";
        context.Response.Headers[HeaderNames.CacheControl] = "no-cache";
        await context.Response.SendFileAsync(index);
    }

    /// <summary>
    /// <c>index.html</c> names the current build's files (their names carry a hash), so it is checked on every load:
    /// a phone which kept the page open over an update loads the new app with the next reload.
    /// </summary>
    private static void Revalidate(StaticFileResponseContext context)
    {
        if (context.File.Name == IndexFile) context.Context.Response.Headers[HeaderNames.CacheControl] = "no-cache";
    }
}
