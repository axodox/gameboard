using Gameboard.Domain;
using Gameboard.Server.Api;
using Gameboard.Server.Events;
using Gameboard.Server.Live;
using Gameboard.Server.Security;
using Gameboard.Server.Storage;
using Gameboard.Server.Web;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddSingleton(TimeProvider.System);
// The container disposes the store on shutdown, which unlocks the data folder
builder.Services.AddSingleton(services => new DataStore(
    builder.Configuration.GetValue("Storage:DataFolder", DataStore.DefaultFolder),
    services.GetRequiredService<TimeProvider>(),
    services.GetRequiredService<ILogger<DataStore>>()));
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

var app = builder.Build();

// Recovers interrupted writes and loads the data before anything is served; a damaged file stops the start with its name
var store = app.Services.GetRequiredService<DataStore>();
await store.LoadAsync();
app.Logger.LogInformation("Data folder: {Folder}", store.Folder);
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

app.Run();
