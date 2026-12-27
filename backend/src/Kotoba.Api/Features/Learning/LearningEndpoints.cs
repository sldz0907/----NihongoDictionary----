using System.Security.Claims;
using Kotoba.Core.Learning;
using Kotoba.Infrastructure.Learning;
using Microsoft.AspNetCore.Antiforgery;

namespace Kotoba.Api.Features.Learning;
internal static class LearningEndpoints
{
    private static Guid User(HttpContext ctx)=>Guid.Parse(ctx.User.FindFirstValue(ClaimTypes.NameIdentifier)!);
    public sealed record CsvInput(string Csv);
    public sealed record MoveInput(Guid DeckId,CardInput Card);
    public static void MapLearning(this RouteGroupBuilder api)
    {
        var group=api.MapGroup("/learning").RequireAuthorization();
        group.AddEndpointFilter(async (context,next)=>{
            var ctx=context.HttpContext;ctx.Response.Headers.CacheControl="no-store";
            if(ctx.Request.Method!="GET"){
                var anti=ctx.RequestServices.GetRequiredService<IAntiforgery>();
                try{if(!ctx.Request.Headers.ContainsKey("X-CSRF-TOKEN"))throw new AntiforgeryValidationException("Missing token");await anti.ValidateRequestAsync(ctx);}
                catch(AntiforgeryValidationException){return ApiError.Result(ctx,400,"CSRF_INVALID","Mã bảo vệ yêu cầu không hợp lệ.");}
            }
            try{return await next(context);}catch(LearningError e){return ApiError.Result(ctx,e.Status,e.Code,e.Message);}
        });
        group.MapGet("/decks",(HttpContext c,PostgresLearningStore s,CancellationToken ct)=>s.Decks(User(c),ct));
        group.MapPost("/decks",async(DeckInput input,HttpContext c,PostgresLearningStore s,CancellationToken ct)=>Results.Ok(new{id=await s.SaveDeck(User(c),null,input,ct)}));
        group.MapPut("/decks/{id:guid}",async(Guid id,DeckInput input,HttpContext c,PostgresLearningStore s,CancellationToken ct)=>Results.Ok(new{id=await s.SaveDeck(User(c),id,input,ct)}));
        group.MapDelete("/decks/{id:guid}",async(Guid id,HttpContext c,PostgresLearningStore s,CancellationToken ct)=>{await s.DeleteDeck(User(c),id,ct);return Results.NoContent();});
        group.MapGet("/decks/{id:guid}/cards",(Guid id,HttpContext c,PostgresLearningStore s,CancellationToken ct,int page=1,int size=50)=>s.Cards(User(c),id,page,size,ct));
        group.MapPost("/decks/{id:guid}/cards",(Guid id,CardInput input,HttpContext c,PostgresLearningStore s,CancellationToken ct)=>s.AddCard(User(c),id,input,ct));
        group.MapPut("/cards/{id:guid}",(Guid id,MoveInput input,HttpContext c,PostgresLearningStore s,CancellationToken ct)=>s.EditCard(User(c),id,input.Card,input.DeckId,ct));
        group.MapDelete("/cards/{id:guid}",async(Guid id,HttpContext c,PostgresLearningStore s,CancellationToken ct)=>{await s.DeleteCard(User(c),id,ct);return Results.NoContent();});
        group.MapGet("/decks/{id:guid}/export",async(Guid id,HttpContext c,PostgresLearningStore s,CancellationToken ct)=>Results.Ok(new{csv=await s.Export(User(c),id,ct)}));
        group.MapPost("/decks/{id:guid}/import",(Guid id,CsvInput input,HttpContext c,PostgresLearningStore s,CancellationToken ct)=>s.Import(User(c),id,input.Csv,ct));
        group.MapGet("/due",(HttpContext c,PostgresLearningStore s,CancellationToken ct,Guid? deckId=null,Guid? lastCardId=null)=>s.Due(User(c),deckId,ct,lastCardId));
        group.MapPost("/cards/{id:guid}/review",(Guid id,ReviewInput input,HttpContext c,PostgresLearningStore s,CancellationToken ct)=>s.Review(User(c),id,input,ct));
        group.MapGet("/stats",(HttpContext c,PostgresLearningStore s,CancellationToken ct,Guid? deckId=null)=>s.Stats(User(c),ct,deckId));
    }
}
