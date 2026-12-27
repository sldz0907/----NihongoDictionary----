using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Antiforgery;
using Npgsql;
namespace Kotoba.Api.Features.Dictionary;

internal static class HistoryEndpoints
{
    public static void MapHistory(this RouteGroupBuilder api)
    {
        api.MapGet("/history", async (HttpContext ctx, NpgsqlDataSource db, CancellationToken ct) =>
        {
            ctx.Response.Headers.CacheControl="no-store";
            await using var cmd=db.CreateCommand("""
                SELECT coalesce(jsonb_agg(jsonb_build_object('key','word:'||entry_id,'kind','word','id',entry_id,
                'label',coalesce((SELECT text FROM dictionary.entry_forms WHERE entry_id=h.entry_id ORDER BY (kind='written') DESC,display_order LIMIT 1),''),
                'detail',coalesce((SELECT g.text FROM dictionary.sense_glosses g JOIN dictionary.published_senses s ON s.id=g.sense_id
                   WHERE s.entry_id=h.entry_id AND g.lang='vi' AND g.is_published ORDER BY s.display_order,g.display_order,g.id LIMIT 1),'Chưa có bản dịch tiếng Việt')) ORDER BY opened_at DESC),'[]')::text
                FROM (SELECT * FROM auth.lookup_history WHERE user_id=@user ORDER BY opened_at DESC LIMIT 30) h;
                """);
            cmd.Parameters.AddWithValue("user",User(ctx));
            return Results.Ok(JsonSerializer.Deserialize<JsonElement>((string)(await cmd.ExecuteScalarAsync(ct))!));
        }).RequireAuthorization();
        api.MapPost("/history/{entryId:guid}", async (Guid entryId,HttpContext ctx,IAntiforgery anti,NpgsqlDataSource db,CancellationToken ct) =>
        {
            if(!await Csrf(ctx,anti)) return ApiError.Result(ctx,400,"CSRF_INVALID","Mã bảo vệ yêu cầu không hợp lệ.");
            await using var connection=await db.OpenConnectionAsync(ct);
            await using var tx=await connection.BeginTransactionAsync(ct);
            await using var cmd=new NpgsqlCommand("""
                SELECT pg_advisory_xact_lock(hashtextextended(@user::text,0));
                INSERT INTO auth.lookup_history(user_id,entry_id) SELECT @user,@entry
                WHERE EXISTS(SELECT 1 FROM dictionary.published_senses WHERE entry_id=@entry)
                ON CONFLICT(user_id,entry_id) DO UPDATE SET opened_at=now();
                DELETE FROM auth.lookup_history WHERE user_id=@user AND entry_id NOT IN
                (SELECT entry_id FROM auth.lookup_history WHERE user_id=@user ORDER BY opened_at DESC LIMIT 30);
                """,connection,tx);
            cmd.Parameters.AddWithValue("user",User(ctx));cmd.Parameters.AddWithValue("entry",entryId);
            await cmd.ExecuteNonQueryAsync(ct);await tx.CommitAsync(ct);return Results.NoContent();
        }).RequireAuthorization();
        api.MapDelete("/history", async (HttpContext ctx,IAntiforgery anti,NpgsqlDataSource db,CancellationToken ct,Guid? entryId) =>
        {
            if(!await Csrf(ctx,anti)) return ApiError.Result(ctx,400,"CSRF_INVALID","Mã bảo vệ yêu cầu không hợp lệ.");
            await using var cmd=db.CreateCommand(entryId is null ? "DELETE FROM auth.lookup_history WHERE user_id=@user" : "DELETE FROM auth.lookup_history WHERE user_id=@user AND entry_id=@entry");
            cmd.Parameters.AddWithValue("user",User(ctx));if(entryId is not null) cmd.Parameters.AddWithValue("entry",entryId.Value);
            await cmd.ExecuteNonQueryAsync(ct);return Results.NoContent();
        }).RequireAuthorization();
    }
    private static Guid User(HttpContext ctx)=>Guid.Parse(ctx.User.FindFirstValue(ClaimTypes.NameIdentifier)!);
    private static async Task<bool> Csrf(HttpContext ctx,IAntiforgery anti)
    {
        if(!ctx.Request.Headers.ContainsKey("X-CSRF-TOKEN")) return false;
        try{await anti.ValidateRequestAsync(ctx);return true;}catch(AntiforgeryValidationException){return false;}
    }
}
