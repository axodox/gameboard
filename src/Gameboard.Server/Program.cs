using Gameboard.Server.Events;
using Gameboard.Server.Security;
using Gameboard.Server.Storage;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddSingleton(TimeProvider.System);
// The container disposes the store on shutdown, which unlocks the data folder
builder.Services.AddSingleton(services => new DataStore(
    builder.Configuration.GetValue("Storage:DataFolder", DataStore.DefaultFolder),
    services.GetRequiredService<TimeProvider>(),
    services.GetRequiredService<ILogger<DataStore>>()));
builder.Services.AddSingleton<EventService>();
builder.Services.AddGameboardSecurity();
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
app.UseAuthentication();
app.UseAuthorization();

app.MapGet("/", () => "Hello World!");
app.MapSecurityEndpoints();

app.Run();
