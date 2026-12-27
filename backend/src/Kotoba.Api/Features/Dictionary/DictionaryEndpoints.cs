using System.Text;
using Kotoba.Core.Dictionary;
using Microsoft.AspNetCore.Mvc;

namespace Kotoba.Api.Features.Dictionary;

internal static class DictionaryEndpoints
{
    public static void MapDictionary(this RouteGroupBuilder api)
    {
        api.MapGet("/entries", Search);
        api.MapGet("/kanji/{character}", async (string character, HttpContext ctx, IDictionaryStore store, CancellationToken ct) =>
        {
            if (character.EnumerateRunes().Count() != 1)
                return ApiError.Result(ctx, 400, "INVALID_KANJI", "Hãy chọn một chữ Hán.");
            return await store.GetKanjiAsync(character, ct) is { } kanji ? Results.Ok(kanji) :
                ApiError.Result(ctx, 404, "KANJI_NOT_FOUND", "Chưa có dữ liệu cho chữ Hán này.");
        });
        api.MapGet("/entries/{entryId}", Detail);
        api.MapGet("/entries/{entryId}/senses/{senseId}/card-preview", Preview);
    }

    private static async Task<IResult> Search(HttpContext ctx, IDictionaryStore store, CancellationToken ct,
        string? q, string? direction, [FromQuery] string[]? completion,
        int page = 1, int pageSize = 20, string scope = "jmdict", bool suggest = false)
    {
        q = q?.Trim();
        if (string.IsNullOrEmpty(q) || q.Length > 200 || q.EnumerateRunes().Count() > 100 ||
            scope is not ("all" or "jmdict") || direction is not ("ja-vi" or "vi-ja") || page is < 1 or > 1000 || pageSize is < 1 or > 50)
            return ApiError.Result(ctx, 400, "INVALID_QUERY", "Từ khóa, chiều tra hoặc phân trang không hợp lệ.");
        var key = direction == "ja-vi" ? LookupText.Japanese(q) : LookupText.Vietnamese(q);
        if (key.Length == 0) return ApiError.Result(ctx, 400, "INVALID_QUERY", "Từ khóa không hợp lệ.");
        string[] prefixes = [];
        if (completion is { Length: > 0 })
        {
            if (!suggest || direction != "ja-vi" || completion.Length > 5 ||
                completion.Any(candidate => candidate.Length > 200))
                return ApiError.Result(ctx, 400, "INVALID_QUERY", "Gợi ý romaji không hợp lệ.");
            prefixes = completion.Select(LookupText.Japanese).ToArray();
            if (prefixes.Any(prefix => prefix.Length <= key.Length || !prefix.StartsWith(key, StringComparison.Ordinal)))
                return ApiError.Result(ctx, 400, "INVALID_QUERY", "Gợi ý romaji không hợp lệ.");
        }
        else if (direction == "ja-vi")
        {
            // Automatically convert ASCII romaji queries (e.g. "sanpo" -> "さんぽ") for ja-vi lookup
            var hira = LookupText.RomajiToHiragana(q);
            if (!string.IsNullOrEmpty(hira))
                key = hira;
        }
        return Results.Ok(await store.SearchAsync(key, direction, page, pageSize, ct, q, scope, suggest, prefixes));
    }

    private static async Task<IResult> Detail(HttpContext ctx, IDictionaryStore store, Guid entryId, CancellationToken ct) =>
        await store.GetAsync(entryId, ct) is { } entry ? Results.Ok(entry) :
            ApiError.Result(ctx, 404, "ENTRY_NOT_FOUND", "Không tìm thấy mục từ.");

    private static async Task<IResult> Preview(HttpContext ctx, IDictionaryStore store, Guid entryId, Guid senseId,
        CancellationToken ct, Guid? writtenFormId, Guid? readingFormId, Guid? exampleId)
    {
        var entry = await store.GetAsync(entryId, ct);
        if (entry is null) return ApiError.Result(ctx, 404, "ENTRY_NOT_FOUND", "Không tìm thấy mục từ.");
        var sense = entry.Senses.FirstOrDefault(s => s.Id == senseId);
        if (sense is null) return ApiError.Result(ctx, 404, "SENSE_NOT_FOUND", "Không tìm thấy nghĩa trong mục từ.");
        return PreviewBuilder.Build(entry, sense, writtenFormId, readingFormId, exampleId) is { } preview
            ? Results.Ok(preview)
            : ApiError.Result(ctx, 400, "INVALID_PREVIEW_SELECTION", "Cách viết, cách đọc hoặc ví dụ không thuộc nghĩa đã chọn.");
    }
}
