using Gameboard.Server;
using Gameboard.Server.Storage;

var builder = WebApplication.CreateBuilder(args).AddGameboard();
// The container disposes the store on shutdown, which unlocks the data folder
builder.Services.AddSingleton(services => new DataStore(
    builder.Configuration.GetValue("Storage:DataFolder", DataStore.DefaultFolder),
    services.GetRequiredService<TimeProvider>(),
    services.GetRequiredService<ILogger<DataStore>>()));

var app = builder.Build();

// Recovers interrupted writes and loads the data before anything is served; a damaged file stops the start with its name
await app.Services.GetRequiredService<DataStore>().LoadAsync();
await app.UseGameboardAsync();

app.Run();
