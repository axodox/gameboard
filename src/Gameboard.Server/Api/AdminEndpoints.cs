using System.Security.Claims;
using Gameboard.Domain;
using Gameboard.Domain.Games;
using Gameboard.Domain.Templates;
using Gameboard.Server.Events;
using Gameboard.Server.Live;
using Gameboard.Server.Security;
using Gameboard.Server.Storage;

namespace Gameboard.Server.Api;

/// <summary>
/// The games and events page and the editors: the library (games, event templates), starting events, and managing
/// started events. Reading is open (the page is read only until it is unlocked), changing needs the admin session.
/// </summary>
/// <remarks>
/// Games and templates are saved whole with <c>PUT</c> (creating them with an id chosen by the browser, so a save sent
/// twice is harmless), and removed or restored with their <c>IsActive</c> flag; nothing is deleted. Reading one and
/// saving it give the tag of its version (<c>ETag</c>); a save with the tag it was made on (<c>If-Match</c>) is refused
/// with <c>409 game.changed</c> / <c>template.changed</c> when another window saved a different version meanwhile.
/// </remarks>
public static class AdminEndpoints
{
    public static void MapAdminEndpoints(this IEndpointRouteBuilder app)
    {
        var admin = app.MapGroup("/api/admin");
        var edit = admin.MapGroup("").RequireAuthorization(SessionPolicies.Admin);

        // ----- Games -----
        admin.MapGet("/games", (DataStore store) => store.Games.All.OrderBy(g => g.Name, StringComparer.CurrentCultureIgnoreCase));
        admin.MapGet("/games/{id:guid}", (Guid id, DataStore store, HttpResponse response) => Tagged(response, Library.Find(store.Games, id, GameNotFound)));
        edit.MapPut("/games/{id:guid}", async (Guid id, Game game, DataStore store, Library library, HttpContext http) =>
            Tagged(http.Response, await library.SaveAsync(store.Games, id, stored =>
            {
                game.Id = id;
                game.Validate();
                if (stored is not null) game.CheckReplaces(stored);
                game.IsActive = stored?.IsActive ?? true;
                Library.CheckVersion(stored, game, BasedOn(http.Request), "game.changed");
                return game;
            })));
        edit.MapDelete("/games/{id:guid}", (Guid id, DataStore store, Library library) => SetActiveAsync(library, store.Games, id, GameNotFound, game => game.IsActive = false));
        edit.MapPost("/games/{id:guid}/restore", (Guid id, DataStore store, Library library) => SetActiveAsync(library, store.Games, id, GameNotFound, game => game.IsActive = true));

        // ----- Event templates -----
        admin.MapGet("/templates", (DataStore store) => store.Templates.All.OrderBy(t => t.Name, StringComparer.CurrentCultureIgnoreCase));
        admin.MapGet("/templates/{id:guid}", (Guid id, DataStore store, HttpResponse response) => Tagged(response, Library.Find(store.Templates, id, TemplateNotFound)));
        edit.MapPut("/templates/{id:guid}", async (Guid id, EventTemplate template, DataStore store, Library library, HttpContext http) =>
            Tagged(http.Response, await library.SaveAsync(store.Templates, id, stored =>
            {
                template.Id = id;
                template.Validate();
                template.IsActive = stored?.IsActive ?? true;
                Library.CheckVersion(stored, template, BasedOn(http.Request), "template.changed");
                return template;
            })));
        edit.MapDelete("/templates/{id:guid}", (Guid id, DataStore store, Library library) => SetActiveAsync(library, store.Templates, id, TemplateNotFound, template => template.IsActive = false));
        edit.MapPost("/templates/{id:guid}/restore", (Guid id, DataStore store, Library library) => SetActiveAsync(library, store.Templates, id, TemplateNotFound, template => template.IsActive = true));
        edit.MapPost("/templates/{id:guid}/start", StartEventAsync);

        // ----- Events -----
        admin.MapGet("/events", (ClaimsPrincipal user, EventService events, TimeProvider time) =>
        {
            var now = time.GetUtcNow();
            var unlocked = user.Session()?.Role == SessionRole.Admin;
            return events.All.OrderByDescending(ev => ev.CreatedAt).Select(ev => EventViews.Summary(ev, now, unlocked)).ToList();
        });
        edit.MapGet("/events/{eventId:guid}", (Guid eventId, EventService events, TimeProvider time) =>
            EventViews.Current(events, eventId, ViewRole.Admin, null, time.GetUtcNow()));
        // Only the details sent change: two windows editing different details do not undo each other's
        edit.MapPut("/events/{eventId:guid}/details", (Guid eventId, EventDetailsRequest request, EventCommands commands) =>
            commands.RunAsync(eventId, (ev, _) => ev.UpdateDetails(request.Name ?? ev.Name, request.Description ?? ev.Description, request.PlannedStart ?? ev.PlannedStart)));
        edit.MapPost("/events/{eventId:guid}/agenda", (Guid eventId, AgendaRequest request, EventCommands commands, DataStore store) =>
            commands.RunAsync(eventId, (ev, _) => AgendaChanges.Apply(ev, request, store)));
        edit.MapDelete("/events/{eventId:guid}", (Guid eventId, EventCommands commands) => commands.RunAsync(eventId, (ev, _) => ev.Remove()));
        edit.MapPost("/events/{eventId:guid}/restore", async (Guid eventId, EventService events) =>
        {
            await events.RestoreAsync(eventId);
            return Results.NoContent();
        });
        edit.MapPost("/events/{eventId:guid}/archive", async (Guid eventId, EventCommands commands, DataStore store) =>
        {
            var result = await commands.RunAsync(eventId, (ev, now) => ev.Archive(now));
            // The event no longer refers to the photos; a failure here is finished on the next start
            await store.Photos.DeleteEventAsync(eventId);
            return result;
        });
    }

    private const string GameNotFound = "game.notFound";
    private const string TemplateNotFound = "template.notFound";

    /// <summary>A game or template with the tag of its version (<c>ETag</c>), which the editor sends back when saving.</summary>
    private static T Tagged<T>(HttpResponse response, T document)
    {
        response.Headers.ETag = Library.Tag(document);
        return document;
    }

    /// <summary>The tag of the version an editor's save was made on (<c>If-Match</c>), null without one.</summary>
    private static string? BasedOn(HttpRequest request) =>
        request.Headers.IfMatch.ToString() is { Length: > 0 } tag ? tag : null;

    private static async Task<IResult> SetActiveAsync<T>(Library library, DocumentCollection<T> documents, Guid id, string notFound, Action<T> change) where T : class
    {
        await library.SaveAsync(documents, id, stored =>
        {
            var document = stored ?? throw new DomainException(notFound, "No such item.");
            change(document);
            return document;
        });
        return Results.NoContent();
    }

    /// <summary>
    /// "Start event": a copy of the template, planned for today at the template's start time (local time of this
    /// machine). The browser chooses the event's id, so a start sent twice creates one event.
    /// </summary>
    private static async Task<IResult> StartEventAsync(Guid id, StartEventRequest request, DataStore store, EventService events, TimeProvider time)
    {
        var template = store.Templates.Find(id) is { IsActive: true } active ? active : throw new DomainException(TemplateNotFound, "No such template.");
        var local = time.GetLocalNow();
        var ev = template.StartEvent(time.GetUtcNow(), template.PlannedStartOn(DateOnly.FromDateTime(local.DateTime), local.Offset));
        ev.Id = request.EventId;

        var saved = await events.CreateAsync(ev);
        if (saved.TemplateId.GetValueOrDefault() != id) throw new DomainException("event.idTaken", "Another event has this id.");
        return Results.Created($"/api/admin/events/{saved.Id}", EventViews.Summary(saved, time.GetUtcNow(), admin: true));
    }
}
